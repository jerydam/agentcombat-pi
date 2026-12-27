"""Agents learning from their owners: storage and training.

The network itself is in combat/mind.py. Only the signed-in owner's own fights
reach learn(), so nobody can teach another player's agent to lose.
"""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import delete, select

from .combat.mind import FULL_AT, KEEP, VERSION, Lesson, Mind, train
from .db import SessionLocal
from .models import AgentLesson, AgentMind

log = logging.getLogger("arena.learning")

_training = asyncio.Lock()  # one agent at a time: fights share this CPU
_tasks: set[asyncio.Task] = set()  # asyncio keeps only weak references


async def mind_row(db, agent_id: int) -> AgentMind:
    row = await db.get(AgentMind, agent_id)
    if row is None:
        row = AgentMind(agent_id=agent_id, version=VERSION, fights=0, learned=0, style={}, held=0, fell=0)
        db.add(row)
    return row


async def load_mind(agent_id: int | None) -> Mind | None:
    if agent_id is None:
        return None
    async with SessionLocal() as db:
        row = await db.get(AgentMind, agent_id)
    if row is None or not row.weights or row.version != VERSION:
        return None
    return Mind.unpack(row.weights, row.learned)


async def learn(agent_id: int, lesson: Lesson) -> dict | None:
    """Keep this fight and retrain in the background. Returns what to tell the
    player, or None if there was too little in it to learn from."""
    if not lesson.worth_it:
        return None
    packed, style = lesson.pack(), lesson.style()
    async with SessionLocal() as db:
        row = await mind_row(db, agent_id)
        row.fights += 1
        db.add(AgentLesson(agent_id=agent_id, version=VERSION, samples=packed, style=style))
        await db.commit()
        fights = row.fights
    task = asyncio.create_task(retrain(agent_id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return {"fights": fights, "full_at": FULL_AT}


async def retrain(agent_id: int) -> None:
    try:
        async with _training:
            async with SessionLocal() as db:
                rows = (await db.scalars(
                    select(AgentLesson)
                    .where(AgentLesson.agent_id == agent_id, AgentLesson.version == VERSION)
                    .order_by(AgentLesson.id.desc()).limit(KEEP))).all()[::-1]
            if not rows:
                return
            mind = await asyncio.to_thread(train, [r.samples for r in rows])
            if mind is None:
                return
            async with SessionLocal() as db:
                row = await mind_row(db, agent_id)
                row.weights, row.version, row.learned = mind.pack(), VERSION, len(rows)
                row.style = {k: sum(r.style.get(k, 0) for r in rows) for k in rows[-1].style}
                await db.execute(delete(AgentLesson).where(
                    AgentLesson.agent_id == agent_id, AgentLesson.id < rows[0].id))
                await db.commit()
    except Exception:
        log.exception("Training agent %s failed; its next fight tries again", agent_id)


def describe(row: AgentMind | None) -> dict:
    """What an agent has learned, for its page. Averages are null until there
    is something to average."""
    s = (row and row.style) or {}

    def per(a: str, b: str) -> float | None:
        return s[a] / s[b] if s.get(b) else None

    swings = s.get("light", 0) + s.get("heavy", 0)
    guards = s.get("defend", 0) + s.get("jump", 0)
    return {
        "fights": row.fights if row else 0,
        "full_at": FULL_AT,
        "trained": bool(row and row.weights and row.version == VERSION),
        "held": row.held if row else 0,
        "fell": row.fell if row else 0,
        "style": None if not s else {
            "attacks_per_10s": swings / s["ms"] * 10_000 if s["ms"] else 0,
            "kick_share": s["heavy"] / swings if swings else None,
            "answers": per("answered", "faced"),
            "lead_ms": per("lead_ms", "answered"),
            "jump_share": s["jump"] / guards if guards else None,
            "super_wait_ms": per("super_wait_ms", "super_waits"),
        },
    }
