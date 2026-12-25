"""Finds roughly where a market is from its name, because the government price list has no map positions."""

from __future__ import annotations

import json
import re
from difflib import get_close_matches
from functools import lru_cache
from pathlib import Path
from typing import Optional

from app.services.geometry import haversine_m

PLACES_FILE = Path(__file__).resolve().parents[1] / "data" / "places_in.json"
MAX_FROM_DISTRICT_KM = 120  # a town of the same name further away is a different town

Spot = tuple[float, float]


def _key(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower())


@lru_cache(maxsize=1)
def _places() -> dict:
    return json.loads(PLACES_FILE.read_text(encoding="utf-8"))


def _find(name: str, options: dict, cutoff: float):
    name = _key(name)
    if name in options:
        return options[name]
    close = get_close_matches(name, options, n=1, cutoff=cutoff)
    return options[close[0]] if close else None


@lru_cache(maxsize=4096)
def locate_market(state: str, district: str, market: str) -> Optional[Spot]:
    """The market's town, else the middle of its district, else None."""
    area = _find(state, _places(), 0.75)
    if not area:
        return None
    centre = _find(district, area["districts"], 0.8) or _find(district, area["towns"], 0.85)
    # "Nadiyad(Chaklasi) APMC": the yard's own town first, then the main one
    parts = re.split(r"[()]", re.sub(r"\bAPMC\b", " ", market, flags=re.I))
    for part in [*parts[1:], parts[0]]:
        name = _key(part)
        town = area["towns"].get(name) if len(name) <= 3 else _find(part, area["towns"], 0.82)
        if town and (not centre or haversine_m(*town, *centre) <= MAX_FROM_DISTRICT_KM * 1000):
            return tuple(town)
    return tuple(centre) if centre else None
