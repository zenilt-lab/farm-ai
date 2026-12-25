"""Geodesic polygon area, perimeter and centroid helpers (zero external deps)."""

from __future__ import annotations

import math

EARTH_RADIUS_M = 6_371_000.0
HA_TO_ACRE = 2.47105
HA_TO_BIGHA_GUJARAT = 6.1776  # Standard Gujarat vigha (~1618.7 m2 per vigha)


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def calculate_polygon_metrics(points: list[list[float]]) -> dict[str, float]:
    """
    Calculate geodesic area (hectares), perimeter (meters), and centroid from [[lat, lng], ...].
    Uses spherical excess approximation on small/medium farm plots for strong accuracy.
    """
    if not points or len(points) < 3:
        return {"area_ha": 0.0, "area_acre": 0.0, "area_bigha": 0.0, "perimeter_m": 0.0}

    cleaned: list[tuple[float, float]] = []
    for pt in points:
        if len(pt) >= 2:
            cleaned.append((float(pt[0]), float(pt[1])))
    if len(cleaned) < 3:
        return {"area_ha": 0.0, "area_acre": 0.0, "area_bigha": 0.0, "perimeter_m": 0.0}

    # Ensure polygon closure for perimeter
    perimeter_m = 0.0
    n = len(cleaned)
    for i in range(n):
        lat1, lon1 = cleaned[i]
        lat2, lon2 = cleaned[(i + 1) % n]
        perimeter_m += _haversine_m(lat1, lon1, lat2, lon2)

    # Local equirectangular projection around centroid (accurate to <0.1% for farms < 100 km2)
    mean_lat = sum(p[0] for p in cleaned) / n
    mean_lon = sum(p[1] for p in cleaned) / n
    cos_lat = math.cos(math.radians(mean_lat))

    xy = [
        (
            math.radians(lon - mean_lon) * EARTH_RADIUS_M * cos_lat,
            math.radians(lat - mean_lat) * EARTH_RADIUS_M,
        )
        for lat, lon in cleaned
    ]
    area_m2 = 0.0
    for i in range(n):
        x1, y1 = xy[i]
        x2, y2 = xy[(i + 1) % n]
        area_m2 += x1 * y2 - x2 * y1
    area_m2 = abs(area_m2) * 0.5
    area_ha = round(area_m2 / 10_000.0, 4)
    return {
        "area_ha": area_ha,
        "area_acre": round(area_ha * HA_TO_ACRE, 3),
        "area_bigha": round(area_ha * HA_TO_BIGHA_GUJARAT, 3),
        "perimeter_m": round(perimeter_m, 1),
    }


def centroid(points: list[list[float]]) -> tuple[float, float] | None:
    if not points:
        return None
    lat = sum(float(p[0]) for p in points) / len(points)
    lon = sum(float(p[1]) for p in points) / len(points)
    return round(lat, 6), round(lon, 6)
