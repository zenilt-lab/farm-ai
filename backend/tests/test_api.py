"""End-to-end API and deterministic rules engine tests for FARM AI."""

from datetime import date
import pytest
from app.services.geometry import calculate_polygon_metrics
from app.services.rules_engine import compute_adjusted_npk, generate_plan_tasks, load_crop, soil_rating


def test_geometry_area_and_perimeter():
    # ~100m x 100m box near Gujarat (~1 hectare)
    pts = [
        [22.0000, 70.8000],
        [22.0000, 70.80097],
        [21.9991, 70.80097],
        [21.9991, 70.8000],
    ]
    m = calculate_polygon_metrics(pts)
    assert 0.85 <= m["area_ha"] <= 1.15
    assert 370 <= m["perimeter_m"] <= 430
    assert m["area_bigha"] > m["area_acre"] > m["area_ha"]


def test_soil_ratings_and_npk_adjustment():
    assert soil_rating("n", 200) == "Low"
    assert soil_rating("n", 350) == "Medium"
    assert soil_rating("n", 600) == "High"

    wheat = load_crop("wheat")
    low_n = compute_adjusted_npk(wheat, area_ha=1.0, soil_test={"nitrogen_kg_ha": 200, "phosphorus_kg_ha": 18, "potassium_kg_ha": 200})
    med_n = compute_adjusted_npk(wheat, area_ha=1.0, soil_test={"nitrogen_kg_ha": 400, "phosphorus_kg_ha": 18, "potassium_kg_ha": 200})
    assert low_n["total_nutrients_kg"]["n"] > med_n["total_nutrients_kg"]["n"]
    assert low_n["bags"]["urea_45kg"] > 0
    assert low_n["bags"]["dap_50kg"] > 0


def test_rules_engine_never_uses_ai():
    cotton = load_crop("cotton")
    summary, tasks = generate_plan_tasks(cotton, sowing_date=date(2026, 6, 15), area_ha=1.5, farming_method="drip")
    assert summary["quantities_from_ai"] is False
    assert summary["seed_kg"] == pytest.approx(3.75, rel=0.01)
    assert len(tasks) >= 6
    assert any(t["category"] == "fertilizer" for t in tasks)
    assert any(t["category"] == "spraying" for t in tasks)
    assert all(t["rule_source"] for t in tasks)


def test_full_api_flow_if_fastapi_installed():
    fastapi = pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient
    from app.main import app

    assert fastapi is not None
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200

        # One-tap Demo Farmer
        demo = client.post("/api/v1/auth/demo")
        assert demo.status_code == 200
        token = demo.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        farms = client.get("/api/v1/farms", headers=headers).json()
        assert len(farms) >= 1
        farm_id = farms[0]["id"]

        recs = client.get(f"/api/v1/crops/recommendations?farm_id={farm_id}&language=gu", headers=headers)
        assert recs.status_code == 200
        assert len(recs.json()["top_3"]) == 3

        plans = client.get(f"/api/v1/farms/{farm_id}/plans", headers=headers).json()
        assert len(plans) >= 1
        plan_id = plans[0]["id"]
        share_token = plans[0]["share_token"]

        # Public no-login shared tasks link
        shared = client.get(f"/api/v1/shared/{share_token}")
        assert shared.status_code == 200
        assert shared.json()["read_only"] is True

        # A found disease adds an urgent job
        pivot = client.post(f"/api/v1/plans/{plan_id}/pivot", json={"event_type": "disease", "disease_name": "Rust"}, headers=headers)
        assert pivot.status_code == 200

        # Organic-first leaf doctor
        lc = client.post(
            f"/api/v1/farms/{farm_id}/leaf-check",
            data={"crop_id": "wheat", "farmer_note": "yellow orange powder stripe on leaf", "language": "en"},
            headers=headers,
        )
        assert lc.status_code == 201
        assert len(lc.json()["organic_options"]) >= 1

        # Harvest estimate & mandis
        hv = client.get(f"/api/v1/farms/{farm_id}/harvest-estimate?crop_id=wheat", headers=headers)
        assert hv.status_code == 200
        assert hv.json()["is_estimate"] is True
        assert len(hv.json()["mandis"]) >= 1

        # Voice/chat assistant grounded reply
        ask = client.post("/api/v1/assistant/ask", json={"farm_id": farm_id, "message": "What are my tasks today?", "language": "en"}, headers=headers)
        assert ask.status_code == 200
        assert len(ask.json()["reply"]) > 5
