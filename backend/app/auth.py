"""Session tokens.

The browser proves who it is once with a Pi accessToken; we check that
with Pi (/v2/me) and hand back our own short signed token, so the game
doesn't call Pi on every request.

Token format: base64url("uid|expires_unix") + "." + hmac_sha256
"""

import base64
import hashlib
import hmac
import time

from fastapi import Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .db import get_db
from .models import User


def _sign(body: str) -> str:
    return hmac.new(settings.secret_key.encode(), body.encode(), hashlib.sha256).hexdigest()


def make_token(uid: str) -> str:
    exp = int(time.time()) + settings.session_hours * 3600
    body = base64.urlsafe_b64encode(f"{uid}|{exp}".encode()).decode()
    return f"{body}.{_sign(body)}"


def read_token(token: str) -> str | None:
    try:
        body, sig = token.rsplit(".", 1)
        if not hmac.compare_digest(sig, _sign(body)):
            return None
        uid, exp = base64.urlsafe_b64decode(body.encode()).decode().rsplit("|", 1)
        if int(exp) < time.time():
            return None
        return uid
    except Exception:
        return None


async def current_user(
    authorization: str = Header(default=""),
    db: AsyncSession = Depends(get_db),
) -> User:
    token = authorization.removeprefix("Bearer ").strip()
    uid = read_token(token) if token else None
    if not uid:
        raise HTTPException(401, "Sign in with Pi again")
    user = await db.get(User, uid)
    if not user:
        raise HTTPException(401, "Unknown user")
    return user
