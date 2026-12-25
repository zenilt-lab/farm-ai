"""
Live weather & elevation service powered by free Open-Meteo APIs (no API key required).
Gracefully falls back to clearly-labelled seasonal estimated data if offline/sandboxed.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any
import httpx

logger = logging.getLogger("uvicorn.error")


THUNDER_CODE = 95  # in the weather codes of the World Meteorological Organization
PARTS_OF_DAY = ("night", "morning", "afternoon", "evening")  # six hours each, from midnight


def _day_parts(hourly: dict[str, Any]) -> list[dict[str, Any]]:
    """Turns hourly values into four easy blocks a day, for today and tomorrow."""
    blocks: dict[tuple[str, int], dict[str, list[float]]] = {}
    for i, stamp in enumerate((hourly.get("time") or [])[:48]):
        when = datetime.fromisoformat(stamp)
        block = blocks.setdefault((str(when.date()), when.hour // 6), {"temp": [], "rain": [], "chance": []})
        for key, name in (("temp", "temperature_2m"), ("rain", "precipitation"), ("chance", "precipitation_probability")):
            values = hourly.get(name) or []
            if i < len(values) and values[i] is not None:
                block[key].append(values[i])
    return [
        {
            "date": day,
            "part": PARTS_OF_DAY[part],
            "temp_c": round(max(b["temp"])) if b["temp"] else None,
            "rain_mm": round(sum(b["rain"]), 1),
            "rain_chance_pct": max(b["chance"]) if b["chance"] else None,
        }
        for (day, part), b in sorted(blocks.items())
    ]


def build_live_snapshot(data: dict[str, Any]) -> dict[str, Any]:
    """Turns an Open-Meteo forecast response into the snapshot saved on a farm."""
    cur = data.get("current", {})
    daily = data.get("daily", {})
    forecast = []
    dates = daily.get("time", [])
    tmax = daily.get("temperature_2m_max", [])
    tmin = daily.get("temperature_2m_min", [])
    rain = daily.get("precipitation_sum", [])
    et0 = daily.get("et0_fao_evapotranspiration", [])
    gusts, codes = daily.get("wind_gusts_10m_max") or [], daily.get("weather_code") or []
    by_model, morning_wind = daily.get("rain_by_model") or [], daily.get("morning_wind") or []

    for i in range(min(5, len(dates))):
        forecast.append(
            {
                "date": dates[i],
                "temp_max_c": tmax[i] if i < len(tmax) else None,
                "temp_min_c": tmin[i] if i < len(tmin) else None,
                "rain_mm": rain[i] if i < len(rain) else 0.0,
                "et0_mm": et0[i] if i < len(et0) else None,
                "rain_by_model": by_model[i] if i < len(by_model) else None,
                "gust_kmh": gusts[i] if i < len(gusts) else None,
                "morning_wind_kmh": morning_wind[i] if i < len(morning_wind) else None,
                "storm": i < len(codes) and (codes[i] or 0) >= THUNDER_CODE,
            }
        )

    return {
        "data_label": "LIVE",
        "source": "Open-Meteo Weather & FAO ET0 API (free live feed)",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "elevation_m": data.get("elevation"),
        "current": {
            "temp_c": cur.get("temperature_2m"),
            "humidity_pct": cur.get("relative_humidity_2m"),
            "rain_mm": cur.get("precipitation", 0.0),
            "wind_kmh": cur.get("wind_speed_10m"),
        },
        "forecast_5d": forecast,
        "day_parts": _day_parts(data.get("hourly") or {}),
        "dangers": data.get("dangers") or [],
        "good_days": data.get("good_days") or [],
        "soil_surface_hint": "Estimated regional alluvial / black-cotton / loamy profile — confirm with Soil Health Card.",
        "water_table_hint": "Check nearest borewell/open-well seasonal depth; satellite cannot directly measure deep aquifer level.",
    }


async def fetch_farm_environment(lat: float, lon: float) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": round(lat, 5),
        "longitude": round(lon, 5),
        "current": "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m",
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration",
        "hourly": "temperature_2m,precipitation,precipitation_probability",
        "forecast_days": 5,
        "timezone": "auto",
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()

        return build_live_snapshot(data)
    except Exception as exc:
        reason = exc.response.text[:200] if isinstance(exc, httpx.HTTPStatusError) else ""
        logger.warning("Open-Meteo request failed: %r %s", exc, reason)
        # Clearly labelled fallback when offline or blocked by network policy
        today = date.today()
        fallback_forecast = [
            {
                "date": str(today + timedelta(days=i)),
                "temp_max_c": 29 + (i % 3),
                "temp_min_c": 16 + (i % 2),
                "rain_mm": 0.0 if i != 2 else 14.5,
                "et0_mm": 4.2,
            }
            for i in range(5)
        ]
        return {
            "data_label": "SIMULATED",
            "source": "Offline seasonal fallback (connect internet for live Open-Meteo feed)",
            "fetched_at": now_iso,
            "elevation_m": 82.0,
            "current": {
                "temp_c": 28.4,
                "humidity_pct": 52,
                "rain_mm": 0.0,
                "wind_kmh": 11.2,
            },
            "forecast_5d": fallback_forecast,
            "soil_surface_hint": "Medium loamy / black-cotton estimate — update with Soil Health Card.",
            "water_table_hint": "Sample local water-table note — verify your well depth on the map.",
        }
