"""Brings the government's market prices into our database: all of India, one row for each crop and market.

Two lists of the Ministry of Agriculture (Agmarknet) on data.gov.in are used. "Today" fills up during the day and is
emptied at night. "Daily" goes back many years and is complete the next morning.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any, Iterator, Optional

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.models import MandiPrice, PriceMonth
from app.services.formatting import today_in_india
from app.services.places import locate_market
from app.services.price_crops import crop_of_market_name, plain
from app.services.price_history import last_bundled_month

logger = logging.getLogger(__name__)
logging.getLogger("httpx").setLevel(logging.WARNING)  # its info lines would show the private key in the address

TODAY_URL = "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070"
DAILY_URL = "https://api.data.gov.in/resource/35985678-0d79-46b4-9ed6-6f13308a1d24"
PRICE_SOURCE = "data.gov.in (Agmarknet), Government of India"
PAGE = 2500  # small pages, because the free server has little memory
MOST_PAGES = 16
REFRESH_SECONDS = 3 * 3600  # markets report through the day
RETRY_SECONDS = 10 * 60
KEEP_DAYS = 7  # a market that did not report today still shows its last price, with the date
MISTAKE = 4  # this many times above or below the middle of India is a typing mistake, such as a price for 20 kg
ENOUGH_MARKETS = 5

Market = tuple[str, str, str, str]  # crop, state, district, market
Prices = dict[Market, dict[str, Any]]

_lock = threading.Lock()
_next_refresh = 0.0


def _pages(url: str, timeout: float, **filters: str) -> Iterator[dict[str, Any]]:
    """All rows of a list. The two lists spell their columns differently, so they are made lower case."""
    title_case = url == DAILY_URL
    named = {f"filters[{k.title() if title_case else k}]": v for k, v in filters.items()}
    for page in range(MOST_PAGES):
        response = httpx.get(
            url,
            params={"api-key": settings.DATA_GOV_IN_API_KEY, "format": "json", "limit": PAGE, "offset": page * PAGE, **named},
            # The server never answers the default name of this library
            headers={"User-Agent": "mandi-prices/1.0", "Accept": "application/json"},
            timeout=timeout,
        )
        response.raise_for_status()
        records = response.json().get("records", [])
        for record in records:
            yield {k.lower(): v for k, v in record.items()}
        if len(records) < PAGE:
            return


def _download(url: str, timeout: float = 45, **filters: str) -> Optional[Prices]:
    """The newest price of every market in a list, or None when the server does not answer."""
    crops = crop_of_market_name()
    found: dict[Market, dict[date, list[tuple[float, float, float]]]] = defaultdict(lambda: defaultdict(list))
    try:
        for r in _pages(url, timeout, **filters):
            crop_id = crops.get(plain(str(r.get("commodity"))))
            if not crop_id:
                continue
            try:
                modal = float(r["modal_price"])
                day = datetime.strptime(r["arrival_date"], "%d/%m/%Y").date()
                low, high = float(r.get("min_price") or 0) or modal, float(r.get("max_price") or 0) or modal
            except (KeyError, TypeError, ValueError):
                continue
            if modal > 0 and day <= today_in_india():
                key = (crop_id, r["state"][:80], r["district"][:100], " ".join(r["market"].split())[:120])
                found[key][day].append((low, modal, high))
    except Exception as exc:  # the saved prices are used instead
        # Never log the exception text: it holds the address with the private key
        logger.warning("A price list was not read: %s", type(exc).__name__)
        return None
    prices: Prices = {}
    for key, days in found.items():
        day = max(days)
        lows, modals, highs = zip(*days[day])
        prices[key] = {"day": day, "low": min(lows), "modal": median(modals), "high": max(highs)}  # the middle variety
    return _without_mistakes(prices)


def _without_mistakes(prices: Prices) -> Prices:
    by_crop: dict[str, list[float]] = defaultdict(list)
    for (crop_id, *_), p in prices.items():
        by_crop[crop_id].append(p["modal"])
    middle = {crop_id: median(v) for crop_id, v in by_crop.items() if len(v) >= ENOUGH_MARKETS}
    return {
        key: p
        for key, p in prices.items()
        if key[0] not in middle or middle[key[0]] / MISTAKE <= p["modal"] <= middle[key[0]] * MISTAKE
    }


@lru_cache(maxsize=1)
def _known_places() -> dict[str, list[float]]:
    """Positions worked out before, because finding 2,000 names takes the small server a while."""
    file = Path(__file__).resolve().parents[1] / "data" / "market_places.json"
    return json.loads(file.read_text(encoding="utf-8")) if file.is_file() else {}


def _place(state: str, district: str, market: str):
    return _known_places().get(f"{state}|{district}|{market}") or locate_market(state, district, market)


def _save(db: Session, prices: Prices) -> None:
    """A newer price of a market replaces the older one. Markets missing in this answer stay as they are."""
    crops = {key[0] for key in prices}
    live = db.query(MandiPrice).filter(MandiPrice.is_sample.is_(False))
    replaced = []
    fresh = dict(prices)
    columns = (MandiPrice.id, MandiPrice.crop_id, MandiPrice.state, MandiPrice.district, MandiPrice.mandi_name, MandiPrice.price_date)
    for row_id, crop_id, state, district, market, day in live.filter(MandiPrice.crop_id.in_(crops)).with_entities(*columns):
        new = prices.get((crop_id, state, district, market))
        if not new:
            continue
        if new["day"] >= day:
            replaced.append(row_id)
        else:
            fresh.pop((crop_id, state, district, market), None)
    for i in range(0, len(replaced), 500):
        db.query(MandiPrice).filter(MandiPrice.id.in_(replaced[i : i + 500])).delete(synchronize_session=False)
    live.filter(MandiPrice.price_date < today_in_india() - timedelta(days=KEEP_DAYS)).delete(synchronize_session=False)
    rows = []
    for (crop_id, state, district, market), p in fresh.items():
        spot = _place(state, district, market)
        if spot:
            rows.append(
                {
                    "crop_id": crop_id, "state": state, "district": district, "mandi_name": market,
                    "latitude": spot[0], "longitude": spot[1], "price_date": p["day"], "source": PRICE_SOURCE, "is_sample": False,
                    "modal_price_inr_per_qtl": p["modal"], "min_price_inr_per_qtl": p["low"], "max_price_inr_per_qtl": p["high"],
                }
            )
    db.bulk_insert_mappings(MandiPrice, rows)
    db.commit()


def _text(day: date) -> str:
    return day.strftime("%d/%m/%Y")


def _update(db: Session, lists: list[tuple[str, float, dict[str, str]]], at_once: int) -> bool:
    """Reads the lists and saves each as it arrives. True when all of them answered."""
    complete = True
    with ThreadPoolExecutor(at_once) as pool:
        for prices in pool.map(lambda a: _download(a[0], a[1], **a[2]), lists):
            if prices is None:
                complete = False
            elif prices:
                try:
                    _save(db, prices)
                except Exception:
                    db.rollback()  # the saved prices still work
                    complete = False
                    logger.exception("Mandi prices were not saved")
    return complete


def refresh_state(db: Session, state: str) -> None:
    """Only this state's last two days: quick, for the first farmer who asks while no price is saved."""
    today = today_in_india()
    days = [(DAILY_URL, 10.0, {"state": state, "arrival_date": _text(today - timedelta(days=n))}) for n in (2, 1)]
    _update(db, [*days, (TODAY_URL, 10.0, {"state": state})], at_once=3)


def refresh_india(db: Session) -> bool:
    """Asks the government server at most every 3 hours, for all farmers together. True when it answered."""
    global _next_refresh
    if not due() or not _lock.acquire(blocking=False):
        return False  # not yet, or another request is doing it
    try:
        today = today_in_india()
        old = db.query(MandiPrice.id).filter(MandiPrice.is_sample.is_(False), MandiPrice.price_date < today - timedelta(days=3)).first()
        lists: list[tuple[str, float, dict[str, str]]] = []
        if not old:  # a new database: castor and others are not sold every day, so look back a week
            lists += [(DAILY_URL, 45.0, {"state": "Gujarat", "arrival_date": _text(today - timedelta(days=n))}) for n in range(KEEP_DAYS, 2, -1)]
        lists += [(DAILY_URL, 45.0, {"arrival_date": _text(today - timedelta(days=n))}) for n in (2, 1)]
        complete = _update(db, [*lists, (TODAY_URL, 45.0, {})], at_once=2)
        _next_refresh = time.monotonic() + (REFRESH_SECONDS if complete else RETRY_SECONDS)
        return complete
    finally:
        _lock.release()


MONTH_DAYS = (3, 8, 13, 18, 23, 28)  # the same days as in data/price_history.json


def add_finished_months(db: Session) -> None:
    """After a month ends, its middle price in Gujarat joins the price history."""
    year, month = map(int, last_bundled_month().split("-"))
    today = today_in_india()
    known = {m for (m,) in db.query(PriceMonth.month).distinct()}
    while True:
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
        name = f"{year}-{month:02d}"
        if (year, month) >= (today.year, today.month):
            return
        if name in known:
            continue
        markets: dict[tuple[str, str, str], list[float]] = defaultdict(list)
        for day in MONTH_DAYS:
            prices = _download(DAILY_URL, state="Gujarat", arrival_date=_text(date(year, month, day)))
            if prices is None:
                return  # next time
            for (crop_id, _, district, market), p in prices.items():
                markets[(crop_id, district, market)].append(p["modal"])
        crops: dict[str, list[float]] = defaultdict(list)
        for (crop_id, *_), found in markets.items():
            crops[crop_id].append(median(found))
        db.add_all(PriceMonth(crop_id=c, month=name, price_inr_per_qtl=median(v)) for c, v in crops.items() if len(v) >= 2)
        db.commit()


def due() -> bool:
    return bool(settings.DATA_GOV_IN_API_KEY) and time.monotonic() >= _next_refresh


def _in_background() -> None:
    with SessionLocal() as db:
        if refresh_india(db):
            add_finished_months(db)


def keep_fresh(db: Session, state: str) -> None:
    """Called when a farmer looks at prices. They see the saved ones at once, and the next look shows the new ones."""
    if not due():
        return
    oldest = today_in_india() - timedelta(days=KEEP_DAYS)
    if not db.query(MandiPrice.id).filter(MandiPrice.is_sample.is_(False), MandiPrice.price_date >= oldest).first():
        refresh_state(db, state)
    threading.Thread(target=_in_background, daemon=True).start()
