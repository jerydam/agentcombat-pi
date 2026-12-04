"""WebSocket fights.

Connect:  /ws/fight?token=<session>&mode=bot|pvp
Client sends: {"a": "light" | "heavy" | "defend" | "super" | "forfeit" | "cancel"}
Server sends: start, countdown, state (20/s), result — plus queue / no_opponent for PvP.
"""

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from ..auth import read_token
from ..combat.rooms import Room, Seat, Waiting, matchmaker
from ..db import SessionLocal
from ..models import Agent, User
from ..progress import agent_mods, bot_for, random_avatar, to_fighter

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


@router.websocket("/ws/fight")
async def fight(ws: WebSocket, token: str = "", mode: str = "bot"):
    await ws.accept()
    uid = read_token(token)
    if not uid:
        await ws.send_json({"type": "error", "message": "Sign in with Pi again"})
        return await ws.close(4401)

    async with SessionLocal() as db:
        user = await db.get(User, uid)
        agent = await db.scalar(select(Agent).where(Agent.owner_uid == uid, Agent.active.is_(True)))
    if not user or not agent:
        await ws.send_json({"type": "error", "message": "Recruit an agent first"})
        return await ws.close(4400)

    me = Seat(stats=to_fighter(agent), mods=agent_mods(agent), uid=uid, username=user.username, agent_id=agent.id, ws=ws, avatar=agent.avatar or "striker")

    def bot_room() -> Room:
        return Room("bot", [me, Seat(stats=bot_for(agent), mods={}, avatar=random_avatar(agent.avatar))])

    try:
        if mode != "pvp":
            return await _play(ws, bot_room(), 0)

        # ---- PvP: pair with someone waiting, or wait for someone
        other = matchmaker.take(uid)
        if other:
            room = Room("pvp", [other.seat, me])
            other.future.set_result(room)
            return await _play(ws, room, 1)

        waiting = Waiting(seat=me)
        matchmaker.add(waiting)
        await ws.send_json({"type": "queue", "seconds": QUEUE_SECONDS})
        incoming = asyncio.create_task(ws.receive_json())
        deadline = asyncio.get_running_loop().time() + QUEUE_SECONDS
        while True:
            left = deadline - asyncio.get_running_loop().time()
            done, _ = await asyncio.wait({waiting.future, incoming}, timeout=max(0, left), return_when=asyncio.FIRST_COMPLETED)
            if waiting.future in done:
                # paired: the other player's connection runs the room
                return await _play(ws, waiting.future.result(), 0, pending=incoming, owner=False)
            if incoming in done:
                try:
                    msg = incoming.result()
                except Exception:
                    matchmaker.remove(waiting)
                    return  # left the queue by disconnecting
                if isinstance(msg, dict) and msg.get("a") == "cancel":
                    matchmaker.remove(waiting)
                    return await ws.close()
                incoming = asyncio.create_task(ws.receive_json())
                continue
            # nobody came: fight the AI instead
            matchmaker.remove(waiting)
            if waiting.future.done():  # paired at the last instant
                return await _play(ws, waiting.future.result(), 0, pending=incoming, owner=False)
            await ws.send_json({"type": "no_opponent"})
            return await _play(ws, bot_room(), 0, pending=incoming)
    finally:
        try:
            await ws.close()
        except Exception:
            pass
