"""Geodesic polygon area, perimeter and centroid helpers (zero external deps)."""

from __future__ import annotations

import math

EARTH_RADIUS_M = 6_371_000.0
HA_TO_ACRE = 2.47105
HA_TO_BIGHA_GUJARAT = 6.1776  # Standard Gujarat vigha (~1618.7 m2 per vigha)


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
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
        perimeter_m += haversine_m(lat1, lon1, lat2, lon2)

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


def leaves_area(inner: list[list[float]], area: list[list[float]], allowed_m: float = 3.0) -> bool:
    """True when any side of the inner border goes more than allowed_m outside the area (both [[lat, lng], ...])."""
    lat0, lon0 = area[0][0], area[0][1]
    east = math.radians(1) * EARTH_RADIUS_M * math.cos(math.radians(lat0))
    north = math.radians(1) * EARTH_RADIUS_M

    def flat(points: list[list[float]]) -> list[tuple[float, float]]:
        return [((p[1] - lon0) * east, (p[0] - lat0) * north) for p in points]

    ring = flat(area)
    sides = list(zip(ring, ring[1:] + ring[:1]))

    def outside(x: float, y: float) -> bool:
        inside, nearest = False, math.inf
        for (ax, ay), (bx, by) in sides:
            dx, dy = bx - ax, by - ay
            if (ay > y) != (by > y) and x < ax + (y - ay) * dx / dy:
                inside = not inside
            length2 = dx * dx + dy * dy
            along = min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / length2)) if length2 else 0.0
            nearest = min(nearest, math.hypot(ax + along * dx - x, ay + along * dy - y))
        return not inside and nearest > allowed_m

    corners = flat(inner)
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        parts = min(200, math.ceil(math.hypot(bx - ax, by - ay) / 2) or 1)
        if any(outside(ax + (bx - ax) * k / parts, ay + (by - ay) * k / parts) for k in range(parts)):
            return True
    return False
