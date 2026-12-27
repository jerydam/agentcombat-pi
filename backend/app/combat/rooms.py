"""Live fight rooms and PvP matchmaking.

A Room owns one CombatMatch and ticks it 20 times a second. Each seat is a
connected player or an AI: the house bot, or an agent playing the way its owner
taught it. If a PvP player drops, their agent takes over their seat, so the
other player still gets a full fight.

Modes: bot (against the house), rival (another player's trained agent), pvp,
spar (your own trained agent), watch (your agent against the house) and
train (the tutorial). Only the first three are recorded.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field

from fastapi import WebSocket

from ..db import SessionLocal
from ..learning import learn, mind_row
from ..models import Agent, Match, User
from ..progress import apply_result, elo
from .bot_ai import BotController
from .coach import Coach
from .engine import TUNING, CombatMatch
from .fighter import FighterStats
from .mind import Lesson, Mind, MindController

log = logging.getLogger("arena.rooms")

TICK_MS = 50
COUNTDOWN = 3
RECORDED = ("bot", "rival", "pvp")
#: fights an agent learns from: any its owner plays, except the tutorial
TEACHES = (*RECORDED, "spar")


@dataclass
class Seat:
    stats: FighterStats
    mods: dict
    uid: str | None = None  # None = nobody plays this seat
    username: str = "AI"
    agent_id: int | None = None
    ws: WebSocket | None = None
    mind: Mind | None = None  # how its agent fights without its owner
    bot: BotController | MindController | None = None
    lesson: Lesson | None = None

    @property
    def fighter(self) -> str:
        return self.mods.get("ability", "")

    def card(self) -> dict:
        return {
            "name": self.stats.name,
            "username": self.username,
            "skin": self.fighter,
            "level": self.stats.level,
            "is_ai": self.uid is None,
        }


def _flip_event(e: dict) -> dict:
    if isinstance(e.get("who"), int):
        e = {**e, "who": 1 - e["who"]}
    if isinstance(e.get("dir"), int):
        e = {**e, "dir": -e["dir"]}
    return e


def orient(state: dict, seat: int) -> dict:
    """The fight as this seat sees it: you are always fighter 0, on the left."""
    if seat == 0:
        return state
    a, b = ({**f, "x": round(TUNING["arena_w"]) - f["x"], "move": -f["move"]} for f in state["fighters"])
    return {
        **state,
        "fighters": [b, a],
        "events": [_flip_event(e) for e in state["events"]],
        "winner": None if state["winner"] is None else 1 - state["winner"],
    }


class Room:
    def __init__(self, mode: str, seats: list[Seat]):
        self.mode = mode
        self.seats = seats
        self.match = CombatMatch(seats[0].stats, seats[1].stats, mods_a=seats[0].mods, mods_b=seats[1].mods)
        self.coach = Coach() if mode == "train" else None
        for i, s in enumerate(seats):
            if s.ws is None or mode == "watch":
                self._ai(i)
            elif mode in TEACHES and s.agent_id is not None:
                s.lesson = Lesson(self.match, i)
        self.done = asyncio.Event()
        self.started = False

    def _ai(self, idx: int) -> None:
        s = self.seats[idx]
        s.bot = MindController(self.match, idx, s.mind) if s.mind else BotController(self.match, idx)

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
        a = msg.get("a")
        if a == "forfeit":
            return self._forfeit(idx)
        if not self.started or self.seats[idx].bot is not None:
            return
        m = self.match
        if a in ("light", "heavy"):
            m.input_attack(idx, a)
        elif a == "defend":
            m.input_defend(idx)
        elif a == "jump":
            m.input_jump(idx)
        elif a == "skill":
            m.input_skill(idx)
        elif a == "super":
            m.input_super(idx)

    def drop(self, idx: int) -> None:
        seat = self.seats[idx]
        if seat.ws is None:
            return
        seat.ws = None
        if self.match.over:
            return
        if self.mode != "pvp":
            return self._forfeit(idx)  # leaving counts as a loss
        self.match.input_move(idx, 0)
        self._ai(idx)
        if seat.lesson:
            seat.lesson.close()  # what the AI does next isn't the owner's
        other = self.seats[1 - idx]
        task = asyncio.create_task(self._send(other, {"kind": "opponent_left"}))
        self._note = task  # asyncio keeps only weak references

    def _forfeit(self, idx: int) -> None:
        if self.match.over:
            return
        self.match.over = True
        self.match.winner = 1 - idx
        self.match.win_reason = "forfeit"

    # ----------------------------------------------------------- loop

    async def run(self) -> None:
        m = self.match
        try:
            await self._broadcast(lambda i: {
                "kind": "matched", "mode": self.mode, "duration_ms": TUNING["match_duration_ms"],
                "me": self.seats[i].card(), "opponent": self.seats[1 - i].card(),
            })
            for n in range(COUNTDOWN, 0, -1):
                await self._broadcast(lambda i, n=n: {"kind": "countdown", "n": n})
                await asyncio.sleep(1)
            await self._broadcast(lambda i: {"kind": "fight"})
            self.started = True

            last = time.monotonic()
            while not m.over:
                await asyncio.sleep(TICK_MS / 1000)
                now = time.monotonic()
                dt = min(100.0, (now - last) * 1000)
                last = now
                await self._step(dt)

            extra = await self._finish()
            await self._broadcast(lambda i: {
                "kind": "result",
                "won": m.winner == i,
                "reason": m.win_reason,
                "scores": [m.score(i), m.score(1 - i)],
                "super_finish": bool(m.log) and m.log[-1].get("kind") == "ko" and m.log[-1].get("by") == "super",
                **extra[i],
            })
        except Exception:
            log.exception("Fight crashed")
            await self._broadcast(lambda i: {"kind": "error", "message": "The fight stopped unexpectedly. Nothing was lost."})
        finally:
            m.over = True
            self.done.set()

    async def _step(self, dt: float) -> None:
        m, extra = self.match, {}
        if self.coach:
            self.coach.before_tick(m)
        # A coach can stop the clock. Taps still count, at the stopped time.
        if not m.paused:
            for i, s in enumerate(self.seats):
                if s.bot is None:
                    m.close_in(i)  # players don't steer; a bot does its own footwork
            m.tick(dt)
            for s in self.seats:
                if s.lesson:
                    s.lesson.step()
            for s in self.seats:
                if s.bot:
                    s.bot.update()
        if self.coach:
            self.coach.after_tick(m)
            extra = self.coach.paused_payload(m)
            if (note := self.coach.message(m)) is not None:
                await self._broadcast(lambda i: note)
        # Players act between ticks, so events are taken here, with the state.
        state = {"kind": "state", **m.snapshot(), **extra}
        m.events = []
        await self._broadcast(lambda i: orient(state, i))

    async def _finish(self) -> list[dict]:
        """Record the fight and let the agents learn. Returns extras per seat."""
        out: list[dict] = [{}, {}]
        if self.mode in RECORDED:
            for i, reward in enumerate(await self._record()):
                if reward:
                    out[i]["reward"] = reward
        for i, s in enumerate(self.seats):
            if s.lesson:
                try:
                    out[i]["lesson"] = await learn(s.agent_id, s.lesson)
                except Exception:  # the fight's own result must still go out
                    log.exception("Agent %s could not learn from this fight", s.agent_id)
        return out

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
            if self.mode == "rival" and m.win_reason != "forfeit":
                mind = await mind_row(db, s1.agent_id)
                if m.winner == 1:
                    mind.held += 1
                else:
                    mind.fell += 1
            db.add(
                Match(
                    mode=self.mode,
                    p1_uid=s0.uid or "",
                    p2_uid=s1.uid,
                    agent1_id=s0.agent_id or 0,
                    agent2_id=s1.agent_id,
                    opponent_name=f"{s1.stats.name} ({s1.username})"[:48],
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
