"""What a crop cost in Gujarat in every month since 2022, and what that says about the price at harvest."""

from __future__ import annotations

import json
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import PriceMonth
from app.services.formatting import today_in_india
from app.services.price_crops import price_crops

_FILE = Path(__file__).resolve().parents[1] / "data" / "price_history.json"
USUAL_YEARS = 4
CHANGES_BY_MONTH = ("vegetable", "fruit", "stored")
SOON_DAYS = 30  # so close to harvest, today's price is the best guess for every crop
JUMPY = 0.75  # the price fell to this part of the guess, or lower, in 1 of 10 cases
CLEAR_DIFFERENCE = 1.15  # between the best and the worst month, else the month hardly matters


@lru_cache(maxsize=1)
def _bundled() -> dict[str, dict[str, Any]]:
    return json.loads(_FILE.read_text(encoding="utf-8"))["crops"]


def last_bundled_month() -> str:
    return max(max(c["months"]) for c in _bundled().values() if c["months"])


def monthly_prices(db: Session, crop_id: str) -> dict[str, float]:
    """"2025-11" -> rupees per quintal, oldest first. Newer months than the file has come from the database."""
    later = db.query(PriceMonth).filter(PriceMonth.crop_id == crop_id)
    prices = {**_bundled().get(crop_id, {}).get("months", {}), **{m.month: m.price_inr_per_qtl for m in later}}
    return dict(sorted(prices.items()))


def usual_price(prices: dict[str, float], month: int) -> Optional[float]:
    """The middle price of this month in the last years."""
    same = [p for m, p in prices.items() if int(m[5:]) == month][-USUAL_YEARS:]
    return median(same) if same else None


def harvest_price(prices: dict[str, float], crop_id: str, price_now: float, harvest_on: date) -> dict[str, Any]:
    """The best guess of the price on the day of harvest, and between which prices it was 8 of 10 times.

    Tested on every month from 2022 to 2026 in Gujarat, 3 to 5 months ahead. For field crops and spices today's price
    was the best guess (12% wrong on average); changing it by season made it worse. For vegetables, fruit, onion, potato
    and garlic it was 51% wrong, and the middle between today's price and the usual one of that month 30%.
    """
    soon = harvest_on <= today_in_india() + timedelta(days=SOON_DAYS)
    guess = price_now
    if not soon and price_crops()[crop_id]["kind"] in CHANGES_BY_MONTH:
        usual = usual_price(prices, harvest_on.month)
        guess = (price_now * usual) ** 0.5 if usual else price_now
    low, high = _bundled().get(crop_id, {}).get("swing") or (None, None)
    if soon or low is None:
        low = high = None
    return {
        "month": harvest_on.month,
        "price": round(guess),
        "low": round(guess * low) if low else None,
        "high": round(guess * high) if high else None,
    }


def price_jumps(crop_id: str) -> bool:
    swing = _bundled().get(crop_id, {}).get("swing")
    return bool(swing and swing[0] <= JUMPY)


def history_of(prices: dict[str, float]) -> Optional[dict[str, Any]]:
    """For the picture on the Sell page: each month's usual price, and the last twelve months."""
    usual = [usual_price(prices, month) for month in range(1, 13)]
    known = [(p, month) for month, p in enumerate(usual, 1) if p]
    if len(known) < 12:
        return None
    (low, cheap), (high, dear) = min(known), max(known)
    clear = high >= low * CLEAR_DIFFERENCE
    return {
        "usual": [round(p) for p in usual],
        "recent": [{"month": m, "price": round(p)} for m, p in list(prices.items())[-12:]],
        "dear_month": dear if clear else None,
        "cheap_month": cheap if clear else None,
        "first_year": int(next(iter(prices))[:4]),
    }
