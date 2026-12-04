"""Fighter stats fed into the combat engine.

On Pi there are no NFTs: an agent is a database row, and this is the
plain snapshot of it the engine reads at the start of a fight.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum


class Personality(IntEnum):
    AGGRESSIVE = 0
    DEFENSIVE = 1
    TACTICAL = 2


@dataclass
class FighterStats:
    token_id: int  # agent id (name kept so the engine code is unchanged)
    name: str
    personality: Personality
    attack: int
    defense: int
    speed: int
    intelligence: int
    level: int = 1
    tier: int = 1
