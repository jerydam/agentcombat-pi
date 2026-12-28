from datetime import date, timedelta

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from .. import pi_client
from ..auth import current_user, make_token
from ..config import settings
from ..db import get_db
from ..models import User
from ..progress import user_out

router = APIRouter()


class PiLogin(BaseModel):
    access_token: str


class DevLogin(BaseModel):
    username: str


async def _upsert(db: AsyncSession, uid: str, username: str) -> User:
    user = await db.get(User, uid)
    if user is None:
        user = User(uid=uid, username=username)
        db.add(user)
    else:
        user.username = username
    await db.commit()
    return user


@router.post("/auth/pi")
async def login_pi(body: PiLogin, origin: str = Header(default=""), db: AsyncSession = Depends(get_db)):
    """Exchange a Pi accessToken (from Pi.authenticate) for a game session."""
    try:
        me = await pi_client.me(body.access_token)
    except pi_client.PiError:
        raise HTTPException(401, "Pi could not verify this sign-in")
    user = await _upsert(db, pi_client.account_id(me["uid"], settings.is_mainnet(origin)), me.get("username") or "pioneer")
    return {"token": make_token(user.uid), "user": user_out(user)}


@router.post("/auth/dev-login")
async def login_dev(body: DevLogin, db: AsyncSession = Depends(get_db)):
    """Local testing outside the Pi Browser. Disabled unless DEV_LOGIN=true."""
    if not settings.dev_login:
        raise HTTPException(404)
    name = body.username.strip()[:32] or "tester"
    user = await _upsert(db, f"dev-{name.lower()}", name)
    return {"token": make_token(user.uid), "user": user_out(user)}


@router.get("/me")
async def get_me(user: User = Depends(current_user)):
    return user_out(user)


@router.post("/me/daily")
async def claim_daily(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Daily check-in. Streak bonus grows for 7 days, resets if a day is missed."""
    today = date.today()
    if user.last_daily == today:
        raise HTTPException(400, "Already claimed today — come back tomorrow")
    user.streak = user.streak + 1 if user.last_daily == today - timedelta(days=1) else 1
    reward = 50 + min(user.streak, 7) * 10
    user.points += reward
    user.last_daily = today
    await db.commit()
    return {"reward": reward, "user": user_out(user)}
