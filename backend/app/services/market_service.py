"""Mandi prices (live from data.gov.in, else labelled samples) and the harvest income estimate."""

from __future__ import annotations

import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal

from app.models import Farm, MandiPrice, SoilTest
from app.services.formatting import today_in_india
from app.services.geometry import haversine_m
from app.services.places import locate_market
from app.services.own_costs import crop_answers, own_trip, transport_known, transport_per_qtl
from app.services.rules_engine import evaluate_crop_fit, load_crop, possible_sowing_date

logger = logging.getLogger(__name__)
logging.getLogger("httpx").setLevel(logging.WARNING)  # its info lines would show the private key in the address

# "Current Daily Price of Various Commodities from Various Markets", Ministry of Agriculture
PRICE_URL = "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070"
PRICE_SOURCE = "data.gov.in (Agmarknet), Government of India"
GOVERNMENT_CROP_NAMES = {"wheat": "Wheat", "groundnut": "Groundnut", "cotton": "Cotton", "tomato": "Tomato"}
REFRESH_SECONDS = 3 * 3600  # markets report through the day
RETRY_SECONDS = 10 * 60
KEEP_DAYS = 7  # a market that did not report today still shows its last price, with the date
NEAR_KM = 200
SHOWN_MARKETS = 6
LOCAL_MARKETS = 3  # the nearest ones, which the farmer knows
FAR_KM = {"tomato": 250}  # it spoils on the way
DEFAULT_FAR_KM = 600
WORTH_GOING = 1.05  # the transport cost is rough, so a small gain far away means nothing
TOO_GOOD = 1.4  # such a price is another quality, or a mistake
FAR_PRICE_DAYS = 2
SAME_PRICE = 0.98  # nobody drives 50 km more for ₹5 a quintal

DEFAULT_MANDIS = [
    # Wheat
    ("wheat", "Gondal APMC", "Rajkot", 18, 2510, 2320, 2650, 45),
    ("wheat", "Rajkot Bedi APMC", "Rajkot", 32, 2580, 2360, 2720, 75),
    ("wheat", "Junagadh APMC", "Junagadh", 64, 2495, 2290, 2600, 120),
    ("wheat", "Anand APMC", "Anand", 110, 2540, 2340, 2680, 160),
    # Groundnut
    ("groundnut", "Gondal APMC", "Rajkot", 18, 6820, 6100, 7200, 50),
    ("groundnut", "Rajkot Bedi APMC", "Rajkot", 32, 6950, 6250, 7350, 80),
    ("groundnut", "Junagadh APMC", "Junagadh", 64, 6880, 6150, 7280, 120),
    # Cotton
    ("cotton", "Rajkot Bedi APMC", "Rajkot", 32, 7240, 6800, 7580, 85),
    ("cotton", "Gondal APMC", "Rajkot", 18, 7180, 6750, 7450, 50),
    ("cotton", "Botad APMC", "Botad", 92, 7320, 6900, 7640, 145),
    # Tomato
    ("tomato", "Rajkot Vegetable Yard", "Rajkot", 32, 1120, 680, 1450, 95),
    ("tomato", "Gondal Sub-Yard", "Rajkot", 18, 980, 620, 1280, 55),
    ("tomato", "Ahmedabad Jamalpur", "Ahmedabad", 185, 1340, 850, 1680, 240),
]


# [latitude, longitude], to show how far each market really is from the farmer's own farm
MANDI_LOCATIONS = {
    "Gondal APMC": (21.96, 70.80), "Gondal Sub-Yard": (21.96, 70.80),
    "Rajkot Bedi APMC": (22.36, 70.83), "Rajkot Vegetable Yard": (22.29, 70.83),
    "Junagadh APMC": (21.52, 70.46), "Anand APMC": (22.56, 72.95),
    "Botad APMC": (22.17, 71.67), "Ahmedabad Jamalpur": (23.01, 72.58),
}
ROAD_FACTOR = 1.3  # roads are longer than a straight line


def rent_for(farm: Farm, area_ha: float) -> float:
    """This land's share of the season's rent. Nothing on the farmer's own land."""
    if farm.ownership != "rented" or not farm.rent_inr:
        return 0
    return farm.rent_inr * min(1.0, area_ha / farm.area_ha) if farm.area_ha else farm.rent_inr


def _straight_km(a: tuple, b: tuple) -> float:
    return haversine_m(*a, *b) / 1000


def road_km(a: tuple, b: tuple) -> int:
    """Rough road distance. There is no road across the gulfs of Gujarat, only around them."""
    straight = _straight_km(a, b)
    for corner, one_side, other_side in (
        # Khambhat: Saurashtra to south Gujarat and Mumbai
        ((22.55, 72.40), lambda p: p[0] < 22.4 and 68.8 < p[1] < 72.4, lambda p: p[0] < 22.4 and p[1] >= 72.4),
        # Kutch: Bhuj to Jamnagar
        ((23.15, 70.75), lambda p: p[0] >= 22.75 and 68 < p[1] < 70.6, lambda p: p[0] < 22.75 and 68.8 < p[1] < 70.6),
    ):
        if (one_side(a) and other_side(b)) or (one_side(b) and other_side(a)):
            straight = max(straight, _straight_km(a, corner) + _straight_km(corner, b))
    return round(straight * ROAD_FACTOR)


def _distance(row: MandiPrice, farm: Farm) -> int:
    lat, lon = (row.latitude, row.longitude) if row.latitude is not None else MANDI_LOCATIONS[row.mandi_name]
    return road_km((farm.latitude, farm.longitude), (lat, lon))


def _rough_transport(km: int) -> float:
    """Only to put the markets in order until the farmer tells their own cost. Never shown as a cost."""
    return 25 + 1.15 * km


def seed_mandi_prices(db: Session) -> None:
    if db.query(MandiPrice).count() > 0:
        return
    today = date.today()
    for row in DEFAULT_MANDIS:
        db.add(
            MandiPrice(
                crop_id=row[0],
                mandi_name=row[1],
                district=row[2],
                distance_km=row[3],
                modal_price_inr_per_qtl=row[4],
                min_price_inr_per_qtl=row[5],
                max_price_inr_per_qtl=row[6],
                transport_cost_per_qtl=row[7],
                price_date=today,
                source="Sample reference mandi prices (connect DATA_GOV_IN_API_KEY for live Agmarknet feed)",
                is_sample=True,
            )
        )
    db.commit()


_refresh_lock = threading.Lock()
_next_refresh = 0.0


def _fetch_prices(crop_id: str) -> list[dict[str, Any]]:
    """Today's rows for one crop in all of India: one price per market, the middle one of its varieties."""
    name = GOVERNMENT_CROP_NAMES[crop_id]
    response = httpx.get(
        PRICE_URL,
        params={"api-key": settings.DATA_GOV_IN_API_KEY, "format": "json", "limit": 2000, "filters[commodity]": name},
        # The server never answers the default name of this library
        headers={"User-Agent": "mandi-prices/1.0", "Accept": "application/json"},
        timeout=10,
    )
    response.raise_for_status()
    markets: dict[tuple, list[dict]] = {}
    for r in response.json().get("records", []):
        try:
            modal = float(r["modal_price"])
            day = datetime.strptime(r["arrival_date"], "%d/%m/%Y").date()
        except (KeyError, TypeError, ValueError):
            continue
        if r.get("commodity") == name and modal > 0:  # the search also finds "Wheat Atta" and "Cotton Seed"
            markets.setdefault((r["state"], r["district"], " ".join(r["market"].split()), day), []).append(r)
    rows = []
    for (state, district, market, day), found in markets.items():
        spot = locate_market(state, district, market)
        if not spot:
            continue
        modals = [float(r["modal_price"]) for r in found]
        rows.append(
            {
                "crop_id": crop_id, "mandi_name": market[:120], "district": district[:100], "state": state[:80],
                "latitude": spot[0], "longitude": spot[1], "price_date": day,
                "modal_price_inr_per_qtl": median(modals),
                "min_price_inr_per_qtl": min([float(r.get("min_price") or 0) or m for r, m in zip(found, modals)]),
                "max_price_inr_per_qtl": max([float(r.get("max_price") or 0) or m for r, m in zip(found, modals)]),
                "source": PRICE_SOURCE, "is_sample": False,
            }
        )
    return rows


def _try_fetch(crop_id: str) -> list[dict[str, Any]]:
    try:
        return _fetch_prices(crop_id)
    except Exception as exc:  # the saved prices are used instead
        # Never log the exception text: it holds the address with the private key
        logger.warning("Mandi prices for %s were not updated: %s", crop_id, type(exc).__name__)
        return []


def refresh_live_prices(db: Session) -> None:
    """Asks the government server at most every 3 hours, for all farmers together."""
    global _next_refresh
    if not settings.DATA_GOV_IN_API_KEY or time.monotonic() < _next_refresh:
        return
    if not _refresh_lock.acquire(blocking=False):
        return  # another request is doing it
    try:
        with ThreadPoolExecutor(len(GOVERNMENT_CROP_NAMES)) as pool:
            results = list(pool.map(_try_fetch, GOVERNMENT_CROP_NAMES))
        for rows in filter(None, results):
            live = db.query(MandiPrice).filter(MandiPrice.crop_id == rows[0]["crop_id"], MandiPrice.is_sample.is_(False))
            # Only the markets in this answer: the government empties and refills its list, so some can be missing for a while
            new = {(r["state"], r["district"], r["mandi_name"], r["price_date"]) for r in rows}
            replaced = [
                p.id
                for p in live.filter(MandiPrice.price_date.in_({r["price_date"] for r in rows}))
                if (p.state, p.district, p.mandi_name, p.price_date) in new
            ]
            db.query(MandiPrice).filter(MandiPrice.id.in_(replaced)).delete(synchronize_session=False)
            live.filter(MandiPrice.price_date < today_in_india() - timedelta(days=KEEP_DAYS)).delete(synchronize_session=False)
            db.bulk_insert_mappings(MandiPrice, rows)
        db.commit()
        _next_refresh = time.monotonic() + (REFRESH_SECONDS if all(results) else RETRY_SECONDS)
    except Exception:
        db.rollback()  # the saved prices still work
        _next_refresh = time.monotonic() + RETRY_SECONDS
        logger.exception("Mandi prices were not saved")
    finally:
        _refresh_lock.release()


def _refresh_in_background() -> None:
    with SessionLocal() as db:
        refresh_live_prices(db)


def _all_markets(db: Session, crop_id: str, farm: Farm) -> list[dict[str, Any]]:
    """Every market with a price this week, as seen from this farm. Samples only if there is no real price."""
    seed_mandi_prices(db)
    oldest = today_in_india() - timedelta(days=KEEP_DAYS)
    if db.query(MandiPrice.id).filter(MandiPrice.is_sample.is_(False), MandiPrice.price_date >= oldest).first():
        # The farmer sees the saved prices at once. The next look shows the new ones.
        if settings.DATA_GOV_IN_API_KEY and time.monotonic() >= _next_refresh:
            threading.Thread(target=_refresh_in_background, daemon=True).start()
    else:
        refresh_live_prices(db)
    rows = db.query(MandiPrice).filter(MandiPrice.crop_id == crop_id)
    latest: dict[tuple, MandiPrice] = {}
    for r in rows.filter(MandiPrice.is_sample.is_(False), MandiPrice.price_date >= oldest).order_by(MandiPrice.price_date):
        latest[(r.state, r.district, r.mandi_name)] = r
    chosen = list(latest.values()) or rows.filter(MandiPrice.is_sample.is_(True)).all()

    mandis = []
    for r in chosen:
        km = _distance(r, farm)
        real = transport_per_qtl(farm, r.mandi_name, r.district, km)
        transport = None if real is None else round(real)
        mandis.append(
            {
                "id": r.id,
                "mandi_name": r.mandi_name,
                "district": r.district,
                "distance_km": km,
                "modal_price_inr_per_qtl": r.modal_price_inr_per_qtl,
                "min_price_inr_per_qtl": r.min_price_inr_per_qtl,
                "max_price_inr_per_qtl": r.max_price_inr_per_qtl,
                "transport_cost_per_qtl": transport,
                "own_trip": own_trip(farm, r.mandi_name, r.district),
                # Before the farmer tells the transport cost this is simply the market price
                "net_price_inr_per_qtl": round(r.modal_price_inr_per_qtl - (transport or 0)),
                "order_price": r.modal_price_inr_per_qtl - (_rough_transport(km) if real is None else real),
                "price_date": str(r.price_date),
                "source": r.source,
                "is_sample": r.is_sample,
            }
        )
    return mandis


def markets_for(db: Session, crop_id: str, farm: Farm) -> list[dict[str, Any]]:
    """Markets near this farm, the best price after transport first."""
    mandis = _all_markets(db, crop_id, farm)
    if mandis and not mandis[0]["is_sample"]:  # nobody drives across India for a better price
        near = [m for m in mandis if m["distance_km"] <= NEAR_KM]
        mandis = near or sorted(mandis, key=lambda m: m["distance_km"])[:3]
    mandis.sort(key=lambda m: m["order_price"], reverse=True)
    return mandis[:SHOWN_MARKETS]


def compare_markets(db: Session, crop_id: str, farm: Farm) -> dict[str, Any]:
    """The nearest markets with the advised one first, then by price after transport, and one farther market if it pays clearly more.

    When prices are almost equal, the closest market is advised.
    """
    everywhere = sorted(_all_markets(db, crop_id, farm), key=lambda m: m["distance_km"])
    local = sorted(everywhere[:LOCAL_MARKETS], key=lambda m: m["order_price"], reverse=True)
    best = local[0]["order_price"] if local else 0
    if local:
        advised = min((m for m in local if m["order_price"] >= best * SAME_PRICE), key=lambda m: m["distance_km"])
        local = [advised, *(m for m in local if m is not advised)]
    far = None
    if local and not local[0]["is_sample"]:
        usual = median(m["modal_price_inr_per_qtl"] for m in local)
        newest = max(m["price_date"] for m in everywhere)
        oldest = str(date.fromisoformat(newest) - timedelta(days=FAR_PRICE_DAYS))
        worth = [
            m
            for m in everywhere[LOCAL_MARKETS:]
            if m["distance_km"] <= FAR_KM.get(crop_id, DEFAULT_FAR_KM)
            and m["order_price"] >= best * WORTH_GOING
            and m["modal_price_inr_per_qtl"] <= usual * TOO_GOOD
            and m["price_date"] >= oldest
        ]
        if worth:
            far = max(worth, key=lambda m: m["order_price"])
            far = {**far, "gain_inr_per_qtl": far["net_price_inr_per_qtl"] - local[0]["net_price_inr_per_qtl"]}
    return {"local": local, "far": far, "all": everywhere, "transport_known": transport_known(farm)}


def income_price(crop: dict[str, Any], mandis: list[dict[str, Any]]) -> float:
    """Price per quintal for the income estimate: the middle one nearby, so one odd price cannot promise too much.

    Sample prices never change the estimate, only the farmer's own transport cost does.
    """
    if mandis and not mandis[0]["is_sample"]:
        return median(m["net_price_inr_per_qtl"] for m in mandis)
    return crop["reference_msp_or_modal_inr_per_qtl"] - ((mandis[0]["transport_cost_per_qtl"] or 0) if mandis else 0)


def crop_outlook(
    db: Session, farm: Farm, crop: dict[str, Any], area_ha: float, method: str = "drip", sowing_date: Optional[date] = None
) -> dict[str, Any]:
    """Harvest, cost, water and profit of one crop on this farm. The crop page and the sell page both use it, so they agree."""
    soil = (
        db.query(SoilTest).filter(SoilTest.farm_id == farm.id).order_by(SoilTest.tested_on.desc(), SoilTest.id.desc()).first()
    )
    today = today_in_india()
    sow_on = possible_sowing_date(crop, sowing_date or today, today)
    outlook = evaluate_crop_fit(
        crop,
        area_ha=area_ha,
        soil_type=farm.soil_type,
        water_availability=farm.water_availability,
        soil_test={"ph": soil.ph} if soil else None,
        farming_method=method,
        sowing_date=sow_on,
        rent_inr=rent_for(farm, area_ha),
        price_per_qtl=income_price(crop, markets_for(db, crop["crop_id"], farm)),
        own=crop_answers(farm, crop["crop_id"]),
    )
    return {**outlook, "sowing_date": sow_on}


def estimate_harvest_and_mandis(
    db: Session, crop_id: str, area_ha: float, farm: Farm, method: str = "drip", sowing_date: Optional[date] = None
) -> dict[str, Any]:
    crop = load_crop(crop_id)
    outlook = crop_outlook(db, farm, crop, area_ha, method, sowing_date)
    mandis = markets_for(db, crop_id, farm)
    compared = compare_markets(db, crop_id, farm)
    harvest, profit, cost = outlook["yield_qtl_range"], outlook["profit_range_inr"], outlook["cost_estimate_inr"]

    return {
        "crop_id": crop_id,
        "crop_name": crop["name"],
        "area_ha": round(area_ha, 4),
        "is_estimate": True,
        "disclaimer": "All yield, income, and mandi values are advisory estimates — never guaranteed profit.",
        "yield_qtl_range": harvest,
        "cost_estimate_inr": cost,
        "cost_breakdown_inr": outlook["cost_breakdown_inr"],
        "own_cost_parts": outlook["own_cost_parts"],
        "own_yield": outlook["own_yield"],
        "transport_known": compared["transport_known"],
        "best_mandi": mandis[0] if mandis else None,
        "income_range_inr": {
            **{f"gross_{k}": v + cost for k, v in profit.items()},
            **{f"net_{k}": v for k, v in profit.items()},
        },
        "mandis": mandis,
        "local_mandis": compared["local"],
        "far_mandi": compared["far"],
    }
