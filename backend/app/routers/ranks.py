from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..models import Agent, User

router = APIRouter()


@router.get("/ranks")
async def ranks(db: AsyncSession = Depends(get_db)):
    rows = (
        await db.scalars(
            select(User)
            .where((User.wins + User.losses) > 0)
            .order_by(User.rating.desc(), User.wins.desc())
            .limit(100)
        )
    ).all()
    # each player's active agent, for the avatar shown next to their name
    uids = [u.uid for u in rows]
    agents = (
        (await db.scalars(select(Agent).where(Agent.owner_uid.in_(uids), Agent.active.is_(True)))).all()
        if uids
        else []
    )
    look = {a.owner_uid: a for a in agents}
    return [
        {
            "rank": i + 1,
            "username": u.username,
            "rating": u.rating,
            "wins": u.wins,
            "losses": u.losses,
            "avatar": look[u.uid].avatar if u.uid in look else None,
            "agent": look[u.uid].name if u.uid in look else None,
        }
        for i, u in enumerate(rows)
    ]
