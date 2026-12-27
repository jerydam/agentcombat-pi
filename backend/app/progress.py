"""Agent progression, rewards and AI opponents."""

import random

from .catalog import DEFAULT_FIGHTER, FIGHTERS, FREE_FIGHTERS, fighter_mods
from .combat.fighter import FighterStats, Personality
from .models import Agent, User

XP_PER_LEVEL = 100
MAX_LEVEL = 50
MAX_STAT = 100
STAT_NAMES = ("attack", "defense", "speed", "intelligence")

# (points, xp) by mode and outcome
REWARDS = {
    ("bot", True): (30, 40),
    ("bot", False): (10, 15),
    ("rival", True): (40, 45),
    ("rival", False): (12, 15),
    ("pvp", True): (60, 60),
    ("pvp", False): (15, 20),
}

# Starting stat spreads by personality: 120 points total each
STARTER = {
    0: {"attack": 40, "defense": 25, "speed": 35, "intelligence": 20},
    1: {"attack": 25, "defense": 45, "speed": 25, "intelligence": 25},
    2: {"attack": 30, "defense": 30, "speed": 25, "intelligence": 35},
}

BOT_NAMES = [
    "Rust Warden", "Neon Jackal", "Static Monk", "Iron Kestrel", "Byte Brawler",
    "Ghost Relay", "Circuit Ronin", "Volt Viper", "Chrome Oracle", "Pulse Titan",
]
COLORS = ["#38bdf8", "#f97316", "#a3e635", "#f43f5e", "#e2e8f0", "#facc15"]



def level_of(agent: Agent) -> int:
    return min(MAX_LEVEL, 1 + agent.xp // XP_PER_LEVEL)


def tier_of(agent: Agent) -> int:
    return 3 if agent.wins >= 60 else 2 if agent.wins >= 25 else 1


def train_cost(current: int) -> int:
    """Points to raise one stat by 1. Gets dearer as the stat grows."""
    return 20 + current * 2


def to_fighter(agent: Agent) -> FighterStats:
    return FighterStats(
        token_id=agent.id,
        name=agent.name,
        personality=Personality(agent.personality),
        attack=agent.attack,
        defense=agent.defense,
        speed=agent.speed,
        intelligence=agent.intelligence,
        level=level_of(agent),
        tier=tier_of(agent),
    )


def fighter_of(agent: Agent) -> str:
    """Agents made before fighters existed have an old portrait here."""
    return agent.avatar if agent.avatar in FIGHTERS else DEFAULT_FIGHTER


def agent_mods(agent: Agent) -> dict:
    return fighter_mods(fighter_of(agent), agent.gear_key)


def owned_fighters(inventory: set[str]) -> list[str]:
    return [f for f in FIGHTERS if f in FREE_FIGHTERS or f in inventory]


def bot_for(agent: Agent) -> FighterStats:
    """An AI opponent close to the player's agent, so fights stay fair."""
    lvl = level_of(agent)
    total = agent.attack + agent.defense + agent.speed + agent.intelligence
    p = random.randint(0, 2)
    base = STARTER[p]
    scale = total / 120 * random.uniform(0.9, 1.05)
    stats = {k: max(5, min(MAX_STAT, round(v * scale))) for k, v in base.items()}
    return FighterStats(
        token_id=0,
        name=random.choice(BOT_NAMES),
        personality=Personality(p),
        level=max(1, lvl + random.randint(-1, 1)),
        tier=1 if lvl < 10 else 2,
        **stats,
    )


def apply_result(user: User, agent: Agent, mode: str, won: bool, forfeited: bool = False) -> dict:
    """Mutates user + agent. Returns what was earned, for the result screen.
    Whoever forfeits earns nothing, so quitting can't be used to farm points."""
    pts, xp = (0, 0) if forfeited else REWARDS[(mode, won)]
    before_level, before_tier = level_of(agent), tier_of(agent)
    user.points += pts
    agent.xp += xp
    if won:
        user.wins += 1
        agent.wins += 1
    else:
        user.losses += 1
        agent.losses += 1
    return {
        "points": pts,
        "xp": xp,
        "level_up": level_of(agent) > before_level,
        "evolved": tier_of(agent) > before_tier,
        "level": level_of(agent),
        "tier": tier_of(agent),
    }


def elo(r_a: int, r_b: int, a_won: bool, k: int = 32) -> tuple[int, int]:
    exp_a = 1 / (1 + 10 ** ((r_b - r_a) / 400))
    delta = round(k * ((1 if a_won else 0) - exp_a))
    return r_a + delta, r_b - delta


def agent_out(agent: Agent) -> dict:
    return {
        "id": agent.id,
        "name": agent.name,
        "personality": agent.personality,
        "color": agent.color,
        "avatar": fighter_of(agent),
        "attack": agent.attack,
        "defense": agent.defense,
        "speed": agent.speed,
        "intelligence": agent.intelligence,
        "xp": agent.xp,
        "level": level_of(agent),
        "xp_into_level": agent.xp % XP_PER_LEVEL,
        "tier": tier_of(agent),
        "wins": agent.wins,
        "losses": agent.losses,
        "gear_key": agent.gear_key,
        "active": agent.active,
        "train_costs": {s: train_cost(getattr(agent, s)) for s in STAT_NAMES},
    }


def user_out(user: User) -> dict:
    return {
        "uid": user.uid,
        "username": user.username,
        "points": user.points,
        "rating": user.rating,
        "wins": user.wins,
        "losses": user.losses,
        "agent_slots": user.agent_slots,
        "streak": user.streak,
        "last_daily": user.last_daily.isoformat() if user.last_daily else None,
    }
