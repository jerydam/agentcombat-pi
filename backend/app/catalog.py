"""Everything that can be bought with Pi.

Prices live here (not in the frontend) so the server is the only thing
that decides what a payment is worth. Gear bonuses are kept small on
purpose: skill decides fights, gear only nudges them.
"""

# Fighters. The three without a price come with every account. The others are
# bought with Pi, or with points earned by playing. Their skills and supers are
# in combat/abilities.py. `mods` were tuned over thousands of simulated fights:
# the dearest fighter is an edge, but a better player still beats it.
FIGHTERS: dict[str, dict] = {
    "av_voltex": {
        "name": "Voltex",
        "desc": "Speedster. Fast hands, first to land.",
        "mods": {
            "windup_mult": 0.98,
            "power_mult": 1.01,
        },
    },
    "av_titan": {
        "name": "Titan",
        "desc": "Tank. Heavy armour that shrugs off hits.",
        "mods": {
            "damage_taken_mult": 0.984,
            "block_bonus": 0.015,
            "hp_bonus": 2,
        },
    },
    "av_kensei": {
        "name": "Kensei",
        "desc": "Duelist. Ring blades and a patient parry.",
        "mods": {
            "power_mult": 1.02,
            "parry_bonus_ms": 16,
        },
    },
    "av_toxin": {
        "name": "Toxin",
        "desc": "Debuffer. Never runs out of fuel.",
        "price": 0.6, "points_price": 1200,
        "mods": {
            "regen_mult": 1.05,
            "crit_bonus": 0.012,
            "power_mult": 1.014,
        },
    },
    "av_rageon": {
        "name": "Rageon",
        "desc": "Bruiser. Hits hard, but takes more too.",
        "price": 0.75, "points_price": 1500,
        "mods": {
            "power_mult": 1.044,
            "damage_taken_mult": 1.014,
            "super_gain_mult": 1.08,
        },
    },
    "av_orion": {
        "name": "Orion",
        "desc": "Sniper. Finds the weak spot more often.",
        "price": 0.75, "points_price": 1500,
        "mods": {
            "crit_bonus": 0.03,
            "power_mult": 1.02,
        },
    },
    "av_nyx": {
        "name": "Nyx",
        "desc": "Assassin. Quick blades and brutal criticals.",
        "price": 0.9, "points_price": 1800,
        "mods": {
            "windup_mult": 0.965,
            "crit_bonus": 0.02,
            "power_mult": 1.012,
        },
    },
    "av_frostblade": {
        "name": "Frostblade",
        "desc": "Control. Ice guard with a wide parry.",
        "price": 1, "points_price": 2000,
        "mods": {
            "parry_bonus_ms": 30,
            "damage_taken_mult": 0.985,
            "power_mult": 1.018,
            "block_bonus": 0.015,
        },
    },
    "av_nexus": {
        "name": "Nexus",
        "desc": "Strategist. Reads the fight and outlasts it.",
        "price": 1.25, "points_price": 2500,
        "mods": {
            "damage_taken_mult": 0.972,
            "parry_bonus_ms": 38,
            "regen_mult": 1.06,
            "hp_bonus": 4,
        },
    },
    "av_vixen": {
        "name": "Vixen",
        "desc": "Enchanter. Charges the super fastest of all.",
        "price": 1.5, "points_price": 3000,
        "mods": {
            "crit_bonus": 0.036,
            "super_gain_mult": 1.25,
            "parry_bonus_ms": 24,
            "power_mult": 1.03,
        },
    },
    "av_zenith": {
        "name": "Zenith",
        "desc": "Balanced fighter. Strong everywhere, weak nowhere.",
        "price": 1.75, "points_price": 3500,
        "mods": {
            "power_mult": 1.054,
            "damage_taken_mult": 0.962,
            "windup_mult": 0.972,
            "crit_bonus": 0.024,
            "super_gain_mult": 1.1,
        },
    },
    "av_seraph": {
        "name": "Seraph",
        "desc": "Support. The winged legend of the arena.",
        "price": 2, "points_price": 4000,
        "mods": {
            "power_mult": 1.062,
            "damage_taken_mult": 0.958,
            "windup_mult": 0.968,
            "crit_bonus": 0.03,
            "super_gain_mult": 1.18,
            "hp_bonus": 7,
        },
    },
}
FREE_FIGHTERS = [k for k, f in FIGHTERS.items() if "price" not in f]
DEFAULT_FIGHTER = "av_voltex"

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
    """Something with a price. The free fighters aren't for sale."""
    if key in FIGHTERS and key not in FREE_FIGHTERS:
        return {"key": key, "kind": "fighter", **FIGHTERS[key]}
    if key in GEAR:
        return {"key": key, "kind": "gear", **GEAR[key]}
    if key in OTHER:
        return {"key": key, "kind": key.split("_")[0], **OTHER[key]}
    return None


def all_items() -> list[dict]:
    return [get_item(k) for k in [*FIGHTERS, *GEAR, *OTHER] if get_item(k)]


def fighter_mods(fighter: str, gear_key: str | None = None) -> dict:
    """What a fighter and its gear bring to a fight, in one dict for the engine.
    Multipliers multiply and bonuses add, so neither overwrites the other."""
    out: dict = {"ability": fighter}
    for src in (FIGHTERS[fighter]["mods"], GEAR[gear_key]["mods"] if gear_key in GEAR else {}):
        for k, v in src.items():
            out[k] = out.get(k, 1.0) * v if k.endswith("_mult") else out.get(k, 0) + v
    return out
