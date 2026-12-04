from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import current_user
from ..catalog import GEAR
from ..db import get_db
from ..models import Agent, Inventory, Match, User
from ..progress import AVATARS, COLORS, MAX_STAT, STARTER, STAT_NAMES, agent_out, random_avatar, train_cost, user_out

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


@router.get("/agents")
async def list_agents(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Agent).where(Agent.owner_uid == user.uid).order_by(Agent.id))).all()
    owned = (await db.scalars(select(Inventory.item_key).where(Inventory.uid == user.uid))).all()
    return {"agents": [agent_out(a) for a in rows], "gear": sorted(set(owned)), "user": user_out(user)}


@router.post("/agents")
async def recruit(body: Recruit, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    count = await db.scalar(select(func.count()).select_from(Agent).where(Agent.owner_uid == user.uid))
    if count >= user.agent_slots:
        raise HTTPException(400, "No free agent slot — buy one in the Shop")
    color = body.color if body.color in COLORS else COLORS[count % len(COLORS)]
    agent = Agent(
        owner_uid=user.uid,
        name=body.name.strip(),
        personality=body.personality,
        color=color,
        avatar=body.avatar if body.avatar in AVATARS else random_avatar(),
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
    if body.avatar not in AVATARS:
        raise HTTPException(400, "Unknown avatar")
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
