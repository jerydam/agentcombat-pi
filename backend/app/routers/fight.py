"""WebSocket fights.

Connect:  /ws/fight?token=<session>&mode=bot|rival|pvp|spar|watch|train
  bot and watch also take &opponent=av_.. (who the house sends)
  rival takes &rival=<agent id>
  train is the tutorial; it needs no account and records nothing
Client sends: {"a": "light" | "heavy" | "defend" | "jump" | "skill" | "super" | "forfeit" | "cancel"}
Server sends (by "kind"): matched, countdown, fight, state (20/s), result, coach (train),
  queue / no_opponent / opponent_left (pvp), error
"""

import asyncio
import random

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from ..auth import read_token
from ..catalog import FIGHTERS, fighter_mods
from ..combat.fighter import FighterStats, Personality
from ..combat.rooms import Room, Seat, Waiting, matchmaker
from ..db import SessionLocal
from ..learning import load_mind
from ..models import Agent, AgentMind, User
from ..progress import agent_mods, bot_for, to_fighter

router = APIRouter()
QUEUE_SECONDS = 25


async def _pump(ws: WebSocket, room: Room, idx: int, pending: asyncio.Task | None = None) -> None:
    """Feed this player's taps into the room until the fight ends."""
    try:
        while not room.match.over:
            msg = await pending if pending else await ws.receive_json()
            pending = None
            if isinstance(msg, dict):
                room.handle(idx, msg)
    except (WebSocketDisconnect, RuntimeError, ValueError):
        room.drop(idx)


async def _play(ws: WebSocket, room: Room, idx: int, pending: asyncio.Task | None = None, owner: bool = True) -> None:
    runner = asyncio.create_task(room.run()) if owner else None
    pump = asyncio.create_task(_pump(ws, room, idx, pending))
    await room.done.wait()
    pump.cancel()
    if runner:
        await runner


@router.get("/queue")
async def queue_size():
    return {"waiting": matchmaker.size}


async def _agent_seat(agent: Agent, owner: User) -> Seat:
    """An agent fighting on its own, the way its owner taught it."""
    return Seat(stats=to_fighter(agent), mods=agent_mods(agent), username=owner.username,
                agent_id=agent.id, mind=await load_mind(agent.id))


async def _rival(uid: str, agent_id: int | None = None) -> Seat | None:
    """Another player's trained agent: the one asked for, or any."""
    async with SessionLocal() as db:
        q = (select(Agent, User).join(User, User.uid == Agent.owner_uid)
             .join(AgentMind, AgentMind.agent_id == Agent.id)
             .where(Agent.owner_uid != uid, AgentMind.weights.is_not(None)))
        if agent_id is not None:
            q = q.where(Agent.id == agent_id)
        rows = (await db.execute(q.limit(50))).all()
    if not rows:
        return None
    seat = await _agent_seat(*random.choice(rows))
    return seat if seat.mind else None


def _house_seat(agent: Agent, wanted: str = "") -> Seat:
    fighter = wanted if wanted in FIGHTERS else random.choice(list(FIGHTERS))
    return Seat(stats=bot_for(agent), mods=fighter_mods(fighter))


def _trainee(name: str, personality: int, power: int) -> FighterStats:
    return FighterStats(0, name, Personality(personality), power, power, power, power)


async def _train(ws: WebSocket) -> None:
    """Everyone learns on the same stats and fighter: the lessons are timed for it."""
    me = Seat(stats=_trainee("You", 0, 72), mods={"ability": "av_voltex"}, ws=ws, uid="guest", username="you")
    bot = Seat(stats=_trainee("Sparring Bot", 1, 60), mods={"ability": "av_rageon"})
    await _play(ws, Room("train", [me, bot]), 0)


async def _refuse(ws: WebSocket, message: str, code: int = 4400) -> None:
    await ws.send_json({"kind": "error", "message": message})
    await ws.close(code)


@router.websocket("/ws/fight")
async def fight(ws: WebSocket, token: str = "", mode: str = "bot", opponent: str = "", rival: int | None = None):
    await ws.accept()
    try:
        if mode == "train":
            return await _train(ws)

        uid = read_token(token)
        if not uid:
            return await _refuse(ws, "Sign in with Pi again", 4401)
        async with SessionLocal() as db:
            user = await db.get(User, uid)
            agent = await db.scalar(select(Agent).where(Agent.owner_uid == uid, Agent.active.is_(True)))
        if not user or not agent:
            return await _refuse(ws, "Recruit an agent first")

        me = await _agent_seat(agent, user)
        me.uid, me.ws = uid, ws

        if mode == "rival":
            foe = await _rival(uid, rival)
            if not foe:
                return await _refuse(ws, "That agent can't be challenged right now")
            return await _play(ws, Room("rival", [me, foe]), 0)
        if mode in ("spar", "watch"):
            if not me.mind:
                return await _refuse(ws, "Your agent hasn't learned anything yet. Play a fight first.")
            foe = await _agent_seat(agent, user) if mode == "spar" else _house_seat(agent, opponent)
            return await _play(ws, Room(mode, [me, foe]), 0)
        if mode != "pvp":
            return await _play(ws, Room("bot", [me, _house_seat(agent, opponent)]), 0)
        await _pvp(ws, uid, agent, me)
    except WebSocketDisconnect:
        pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass


async def _pvp(ws: WebSocket, uid: str, agent: Agent, me: Seat) -> None:
    """Pair with someone waiting, or wait for someone."""
    other = matchmaker.take(uid)
    if other:
        room = Room("pvp", [other.seat, me])
        other.future.set_result(room)
        return await _play(ws, room, 1)

    waiting = Waiting(seat=me)
    matchmaker.add(waiting)
    incoming: asyncio.Task | None = None
    try:
        await ws.send_json({"kind": "queue", "seconds": QUEUE_SECONDS})
        incoming = asyncio.create_task(ws.receive_json())
        deadline = asyncio.get_running_loop().time() + QUEUE_SECONDS
        while True:
            left = deadline - asyncio.get_running_loop().time()
            done, _ = await asyncio.wait({waiting.future, incoming}, timeout=max(0, left), return_when=asyncio.FIRST_COMPLETED)
            if waiting.future.done():
                # paired: the other player's connection runs the room
                return await _play(ws, waiting.future.result(), 0, pending=incoming, owner=False)
            if incoming in done:
                try:
                    msg = incoming.result()
                except Exception:
                    return  # left the queue by disconnecting
                if isinstance(msg, dict) and msg.get("a") == "cancel":
                    return
                incoming = asyncio.create_task(ws.receive_json())
                continue
            # Nobody came. Fight an agent another player trained, or the house.
            matchmaker.remove(waiting)
            foe = await _rival(uid)
            await ws.send_json({"kind": "no_opponent"})
            room = Room("rival", [me, foe]) if foe else Room("bot", [me, _house_seat(agent)])
            return await _play(ws, room, 0, pending=incoming)
    finally:
        matchmaker.remove(waiting)
        if incoming and not incoming.done():
            incoming.cancel()
