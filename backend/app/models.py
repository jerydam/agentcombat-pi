from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    uid: Mapped[str] = mapped_column(String(64), primary_key=True)  # see pi_client.account_id
    username: Mapped[str] = mapped_column(String(64), index=True)
    points: Mapped[int] = mapped_column(Integer, default=200)
    rating: Mapped[int] = mapped_column(Integer, default=1000)
    wins: Mapped[int] = mapped_column(Integer, default=0)
    losses: Mapped[int] = mapped_column(Integer, default=0)
    agent_slots: Mapped[int] = mapped_column(Integer, default=1)
    streak: Mapped[int] = mapped_column(Integer, default=0)
    last_daily: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Agent(Base):
    __tablename__ = "agents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_uid: Mapped[str] = mapped_column(ForeignKey("users.uid"), index=True)
    name: Mapped[str] = mapped_column(String(24))
    personality: Mapped[int] = mapped_column(Integer)  # 0 aggressive, 1 defensive, 2 tactical
    color: Mapped[str] = mapped_column(String(16), default="#38bdf8")
    avatar: Mapped[str] = mapped_column(String(24), default="av_voltex")  # fighter, see catalog.FIGHTERS
    attack: Mapped[int] = mapped_column(Integer)
    defense: Mapped[int] = mapped_column(Integer)
    speed: Mapped[int] = mapped_column(Integer)
    intelligence: Mapped[int] = mapped_column(Integer)
    xp: Mapped[int] = mapped_column(Integer, default=0)
    wins: Mapped[int] = mapped_column(Integer, default=0)
    losses: Mapped[int] = mapped_column(Integer, default=0)
    gear_key: Mapped[str | None] = mapped_column(String(32), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Inventory(Base):
    """Gear and fighters a user owns. Bought once, usable by any of their agents."""

    __tablename__ = "inventory"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uid: Mapped[str] = mapped_column(ForeignKey("users.uid"), index=True)
    item_key: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Payment(Base):
    """One Pi user-to-app payment. The Pi payment id is the primary key,
    which makes granting the item idempotent."""

    __tablename__ = "payments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    uid: Mapped[str] = mapped_column(ForeignKey("users.uid"), index=True)
    item_key: Mapped[str] = mapped_column(String(32))
    amount: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(16), default="approved")  # approved | completed | cancelled
    txid: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Match(Base):
    __tablename__ = "matches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    mode: Mapped[str] = mapped_column(String(8))  # bot | rival | pvp
    p1_uid: Mapped[str] = mapped_column(String(64), index=True)
    p2_uid: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    agent1_id: Mapped[int] = mapped_column(Integer)
    agent2_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    opponent_name: Mapped[str] = mapped_column(String(48))
    winner: Mapped[int] = mapped_column(Integer)  # 0 = p1, 1 = p2/bot
    score1: Mapped[int] = mapped_column(Integer)
    score2: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(12))
    log: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AgentMind(Base):
    """What an agent learned from its owner's fights (combat/mind.py)."""

    __tablename__ = "agent_minds"

    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id"), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)  # of the network's inputs
    fights: Mapped[int] = mapped_column(Integer, default=0)
    learned: Mapped[int] = mapped_column(Integer, default=0)  # fights in the current weights
    weights: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    style: Mapped[dict] = mapped_column(JSON, default=dict)
    held: Mapped[int] = mapped_column(Integer, default=0)  # challenges it won
    fell: Mapped[int] = mapped_column(Integer, default=0)  # and lost


class AgentLesson(Base):
    """One fight an owner played, kept to train their agent on."""

    __tablename__ = "agent_lessons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    samples: Mapped[bytes] = mapped_column(LargeBinary)
    style: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
