"""Everything that can be bought with Pi.

Prices live here (not in the frontend) so the server is the only thing
that decides what a payment is worth. Gear bonuses are kept small on
purpose: skill decides fights, gear only nudges them.
"""

GEAR: dict[str, dict] = {
    "titan_plating": {
        "name": "Titan Plating",
        "desc": "+25 max HP",
        "price": 1.0,
        "mods": {"hp_bonus": 25},
    },
    "volt_gauntlets": {
        "name": "Volt Gauntlets",
        "desc": "+6% hit power",
        "price": 1.0,
        "mods": {"power_mult": 1.06},
    },
    "reflex_chip": {
        "name": "Reflex Chip",
        "desc": "+40 ms parry window",
        "price": 1.0,
        "mods": {"parry_bonus_ms": 40},
    },
    "overclock_core": {
        "name": "Overclock Core",
        "desc": "6% faster wind-ups",
        "price": 1.0,
        "mods": {"windup_mult": 0.94},
    },
    "second_wind": {
        "name": "Second Wind Pack",
        "desc": "+15% stamina regen",
        "price": 0.8,
        "mods": {"regen_mult": 1.15},
    },
}

OTHER: dict[str, dict] = {
    "agent_slot": {
        "name": "Agent Slot",
        "desc": "Recruit one more agent",
        "price": 0.5,
    },
    "points_500": {
        "name": "500 Training Points",
        "desc": "Spend on stat training",
        "price": 0.3,
        "points": 500,
    },
    "points_2000": {
        "name": "2,000 Training Points",
        "desc": "Best value",
        "price": 1.0,
        "points": 2000,
    },
}

MAX_AGENT_SLOTS = 5


def get_item(key: str) -> dict | None:
    if key in GEAR:
        return {"key": key, "kind": "gear", **GEAR[key]}
    if key in OTHER:
        return {"key": key, "kind": key.split("_")[0], **OTHER[key]}
    return None


def all_items() -> list[dict]:
    return [get_item(k) for k in [*GEAR, *OTHER]]  # type: ignore[misc]


def gear_mods(key: str | None) -> dict:
    return dict(GEAR[key]["mods"]) if key in GEAR else {}
