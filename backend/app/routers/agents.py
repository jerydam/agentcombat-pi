from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import current_user
from ..catalog import DEFAULT_FIGHTER, FIGHTERS, GEAR
from ..combat.mind import VERSION
from ..db import get_db
from ..learning import describe
from ..models import Agent, AgentMind, Inventory, Match, User
from ..progress import (
    COLORS, MAX_STAT, STARTER, STAT_NAMES, agent_out, fighter_of, level_of, owned_fighters, train_cost, user_out,
)

router = APIRouter()


class Recruit(BaseModel):
    name: str = Field(min_length=2, max_length=24)
    personality: int = Field(ge=0, le=2)
    color: str | None = None
    avatar: str | None = None


class Look(BaseModel):
    avatar: str


class Train(BaseModel):
    stat: str
    times: int = Field(default=1, ge=1, le=20)


class Equip(BaseModel):
    gear_key: str | None = None


async def _mine(db: AsyncSession, user: User, agent_id: int) -> Agent:
    agent = await db.get(Agent, agent_id)
    if not agent or agent.owner_uid != user.uid:
        raise HTTPException(404, "Agent not found")
    return agent


async def _bought(db: AsyncSession, user: User) -> set[str]:
    return set((await db.scalars(select(Inventory.item_key).where(Inventory.uid == user.uid))).all())


async def _need_fighter(db: AsyncSession, user: User, key: str) -> None:
    if key not in FIGHTERS:
        raise HTTPException(400, "Unknown fighter")
    if key not in owned_fighters(await _bought(db, user)):
        raise HTTPException(400, f"Unlock {FIGHTERS[key]['name']} in the Shop first")


@router.get("/agents")
async def list_agents(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Agent).where(Agent.owner_uid == user.uid).order_by(Agent.id))).all()
    minds = {m.agent_id: m for m in (await db.scalars(
        select(AgentMind).where(AgentMind.agent_id.in_([a.id for a in rows])))).all()}
    owned = await _bought(db, user)
    return {
        "agents": [{**agent_out(a), "mind": describe(minds.get(a.id))} for a in rows],
        "gear": sorted(owned & set(GEAR)),
        "fighters": owned_fighters(owned),
        "user": user_out(user),
    }


@router.get("/rivals")
async def rivals(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Other players' trained agents. You can fight them while their owner is away."""
    rows = (await db.execute(
        select(Agent, AgentMind, User.username)
        .join(AgentMind, AgentMind.agent_id == Agent.id)
        .join(User, User.uid == Agent.owner_uid)
        .where(Agent.owner_uid != user.uid, AgentMind.weights.is_not(None), AgentMind.version == VERSION)
        .order_by((AgentMind.held + AgentMind.fell).desc(), AgentMind.fights.desc())
        .limit(20)
    )).all()
    return [
        {"id": a.id, "name": a.name, "owner": name, "avatar": fighter_of(a), "level": level_of(a),
         "fights": m.fights, "held": m.held, "fell": m.fell}
        for a, m, name in rows
    ]


@router.post("/agents")
async def recruit(body: Recruit, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    count = await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_uid == user.uid))
    if count >= user.agent_slots:
        raise HTTPException(400, "No free agent slot — buy one in the Shop")
    fighter = body.avatar or DEFAULT_FIGHTER
    await _need_fighter(db, user, fighter)
    color = body.color if body.color in COLORS else COLORS[count % len(COLORS)]
    agent = Agent(
        owner_uid=user.uid,
        name=body.name.strip(),
        personality=body.personality,
        color=color,
        avatar=fighter,
        active=count == 0,
        **STARTER[body.personality],
    )
    db.add(agent)
    await db.commit()
    return agent_out(agent)


@router.post("/agents/{agent_id}/train")
async def train(agent_id: int, body: Train, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if body.stat not in STAT_NAMES:
        raise HTTPException(400, "Unknown stat")
    agent = await _mine(db, user, agent_id)
    spent = 0
    for _ in range(body.times):
        cur = getattr(agent, body.stat)
        cost = train_cost(cur)
        if cur >= MAX_STAT or user.points < cost:
            break
        user.points -= cost
        spent += cost
        setattr(agent, body.stat, cur + 1)
    if spent == 0:
        raise HTTPException(400, "Not enough points (or stat is maxed)")
    await db.commit()
    return {"agent": agent_out(agent), "user": user_out(user), "spent": spent}


@router.post("/agents/{agent_id}/avatar")
async def change_avatar(agent_id: int, body: Look, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need_fighter(db, user, body.avatar)
    agent = await _mine(db, user, agent_id)
    agent.avatar = body.avatar
    await db.commit()
    return agent_out(agent)


@router.post("/agents/{agent_id}/activate")
async def activate(agent_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    agent = await _mine(db, user, agent_id)
    for a in (await db.scalars(select(Agent).where(Agent.owner_uid == user.uid))).all():
        a.active = a.id == agent.id
    await db.commit()
    return agent_out(agent)


@router.post("/agents/{agent_id}/equip")
async def equip(agent_id: int, body: Equip, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    agent = await _mine(db, user, agent_id)
    key = body.gear_key
    if key is not None:
        if key not in GEAR:
            raise HTTPException(400, "Unknown gear")
        owned = await db.scalar(select(Inventory).where(Inventory.uid == user.uid, Inventory.item_key == key))
        if not owned:
            raise HTTPException(400, "You don't own that gear")
        # one piece of gear sits on one agent at a time
        for a in (await db.scalars(select(Agent).where(Agent.owner_uid == user.uid, Agent.gear_key == key))).all():
            a.gear_key = None
    agent.gear_key = key
    await db.commit()
    return agent_out(agent)


@router.get("/matches")
async def recent_matches(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (
        await db.scalars(
            select(Match)
            .where((Match.p1_uid == user.uid) | (Match.p2_uid == user.uid))
            .order_by(Match.id.desc())
            .limit(15)
        )
    ).all()
    out = []
    for m in rows:
        me = 0 if m.p1_uid == user.uid else 1
        out.append(
            {
                "id": m.id,
                "mode": m.mode,
                "won": m.winner == me,
                "opponent": m.opponent_name if me == 0 else "Challenger",
                "score": [m.score1, m.score2][me],
                "opp_score": [m.score1, m.score2][1 - me],
                "reason": m.reason,
                "at": m.created_at.isoformat(),
            }
        )
    return out
