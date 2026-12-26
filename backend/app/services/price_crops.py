"""The crops the app knows market prices for. More crops have a price than a full season plan."""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.services.rules_engine import load_all_crops

_FILE = Path(__file__).resolve().parents[1] / "rules" / "price_crops.json"


@lru_cache(maxsize=1)
def price_crops() -> dict[str, dict[str, Any]]:
    return json.loads(_FILE.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def crop_of_market_name() -> dict[str, str]:
    """The government's name, made plain -> our crop. The whole name, because "Cotton Seed" and "Wheat Atta" are other goods."""
    return {plain(name): crop_id for crop_id, crop in price_crops().items() for name in crop["market_names"]}


def plain(market_name: str) -> str:
    """Some years it is "Green Gram (Moong)(Whole)", in others "Green Gram(Moong)(Whole)"."""
    return re.sub(r"\s", "", market_name).lower()


def crop_name(crop_id: str, lang: str = "en") -> str:
    return price_crops()[crop_id]["name"][lang]


def has_plan(crop_id: str) -> bool:
    return crop_id in load_all_crops()


@lru_cache(maxsize=1)
def _heard() -> dict[str, re.Pattern]:
    return {crop_id: re.compile(crop["heard"], re.I) for crop_id, crop in price_crops().items()}


def crops_heard(message: str) -> list[str]:
    """Crops named in what the farmer said, in Gujarati, Hindi or English, the first one first."""
    found = [(m.start(), crop_id) for crop_id, words in _heard().items() if (m := words.search(message))]
    return [crop_id for _, crop_id in sorted(found)]
