"""Live fight rooms and PvP matchmaking.

A Room owns one CombatMatch and ticks it 20 times a second. Each seat is
either a connected player or the bot AI. If a PvP player drops, the bot
takes over their seat so the other player still gets a full fight.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field

from fastapi import WebSocket

from ..db import SessionLocal
from ..models import Agent, Match, User
from ..progress import apply_result, elo
from .bot_ai import BotController
from .engine import TUNING, CombatMatch
from .fighter import FighterStats

TICK_MS = 50
COUNTDOWN = 3


@dataclass
class Seat:
    stats: FighterStats
    mods: dict
    uid: str | None = None  # None = AI opponent
    username: str = "AI"
    avatar: str = "striker"
    agent_id: int | None = None
    ws: WebSocket | None = None
    bot: BotController | None = None


class Room:
    def __init__(self, mode: str, seats: list[Seat]):
        self.mode = mode
        self.seats = seats
        self.match = CombatMatch(seats[0].stats, seats[1].stats, mods_a=seats[0].mods, mods_b=seats[1].mods)
        for i, s in enumerate(seats):
            if s.ws is None:
                s.bot = BotController(self.match, i)
        self.done = asyncio.Event()
        self.started = False

    # ------------------------------------------------------------ io

    async def _send(self, seat: Seat, msg: dict) -> None:
        if seat.ws is None:
            return
        try:
            await seat.ws.send_json(msg)
        except Exception:
            self.drop(self.seats.index(seat))

    async def _broadcast(self, build) -> None:
        await asyncio.gather(*(self._send(s, build(i)) for i, s in enumerate(self.seats)))

    def handle(self, idx: int, msg: dict) -> None:
        if not self.started:
            return
        a = msg.get("a")
        if a in ("light", "heavy"):
            self.match.input_attack(idx, a)
        elif a == "defend":
            self.match.input_defend(idx)
        elif a == "super":
            self.match.input_super(idx)
        elif a == "forfeit":
            self._forfeit(idx)

    def drop(self, idx: int) -> None:
        seat = self.seats[idx]
        if seat.ws is None:
            return
        seat.ws = None
        if self.match.over:
            return
        if self.mode == "bot":
            self._forfeit(idx)  # leaving a bot fight counts as a loss
        else:
            seat.bot = BotController(self.match, idx)  # AI finishes the PvP fight

    def _forfeit(self, idx: int) -> None:
        if self.match.over:
            return
        self.match.over = True
        self.match.winner = 1 - idx
        self.match.win_reason = "forfeit"

    # ----------------------------------------------------------- loop

    def _intro(self, i: int) -> dict:
        return {
            "type": "start",
            "you": i,
            "mode": self.mode,
            "duration_ms": TUNING["match_duration_ms"],
            "parry_window_ms": TUNING["parry_window_ms"],
            "fighters": [
                {
                    "name": s.stats.name,
                    "username": s.username,
                    "personality": int(s.stats.personality),
                    "level": s.stats.level,
                    "avatar": s.avatar,
                    "is_bot": s.uid is None,
                }
                for s in self.seats
            ],
        }

    async def run(self) -> None:
        try:
            await self._broadcast(self._intro)
            for n in range(COUNTDOWN, 0, -1):
                await self._broadcast(lambda i, n=n: {"type": "countdown", "n": n})
                await asyncio.sleep(1)
            self.started = True

            last = time.monotonic()
            while not self.match.over:
                await asyncio.sleep(TICK_MS / 1000)
                now = time.monotonic()
                dt = min(100.0, (now - last) * 1000)
                last = now
                for s in self.seats:
                    if s.bot:
                        s.bot.update()
                self.match.tick(dt)
                snap = self.match.snapshot()
                await self._broadcast(lambda i: {"type": "state", "you": i, **snap})

            rewards = await self._record()
            await self._broadcast(
                lambda i: {
                    "type": "result",
                    "you": i,
                    "winner": self.match.winner,
                    "reason": self.match.win_reason,
                    "scores": [self.match.score(0), self.match.score(1)],
                    "final": self.match.snapshot()["fighters"],
                    "rewards": rewards[i],
                }
            )
        finally:
            self.done.set()

    async def _record(self) -> list[dict | None]:
        """Save the match and pay out points/XP. Returns rewards per seat."""
        m = self.match
        out: list[dict | None] = [None, None]
        async with SessionLocal() as db:
            users: list[User | None] = []
            for i, s in enumerate(self.seats):
                if s.uid is None:
                    users.append(None)
                    continue
                user = await db.get(User, s.uid)
                agent = await db.get(Agent, s.agent_id) if s.agent_id else None
                users.append(user)
                if user and agent:
                    won = m.winner == i
                    out[i] = apply_result(user, agent, self.mode, won, forfeited=m.win_reason == "forfeit" and not won)

            if self.mode == "pvp" and users[0] and users[1]:
                r0, r1 = elo(users[0].rating, users[1].rating, m.winner == 0)
                for i, new in ((0, r0), (1, r1)):
                    if out[i] is not None:
                        out[i]["rating_change"] = new - users[i].rating
                    users[i].rating = new

            s0, s1 = self.seats
            db.add(
                Match(
                    mode=self.mode,
                    p1_uid=s0.uid or "",
                    p2_uid=s1.uid,
                    agent1_id=s0.agent_id or 0,
                    agent2_id=s1.agent_id,
                    opponent_name=f"{s1.stats.name} ({s1.username})",
                    winner=m.winner if m.winner is not None else 1,
                    score1=m.score(0),
                    score2=m.score(1),
                    reason=m.win_reason or "score",
                    log=m.result_log(),
                )
            )
            await db.commit()
        return out


# ------------------------------------------------------------- matchmaking


@dataclass
class Waiting:
    seat: Seat
    future: asyncio.Future = field(default_factory=lambda: asyncio.get_running_loop().create_future())


class Matchmaker:
    def __init__(self) -> None:
        self.queue: list[Waiting] = []

    def take(self, uid: str) -> Waiting | None:
        for w in self.queue:
            if w.seat.uid != uid and not w.future.done():
                self.queue.remove(w)
                return w
        return None

    def add(self, w: Waiting) -> None:
        self.queue.append(w)

    def remove(self, w: Waiting) -> None:
        if w in self.queue:
            self.queue.remove(w)

    @property
    def size(self) -> int:
        return len(self.queue)


matchmaker = Matchmaker()
