"""Every season ends with a harvest job and a selling job, so the steps in the app can move to the end."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.database import SessionLocal, prepare_database
from app.main import app
from app.models import PlanTask
from app.services.formatting import today_in_india
from app.services.season_end import add_missing_end_jobs

API = "/api/v1"


@pytest.fixture()
def client():
    prepare_database()
    with TestClient(app) as c:
        yield c


def demo_farm(client):
    token = client.post(f"{API}/auth/demo").json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    return headers, client.get(f"{API}/farms", headers=headers).json()[0]["id"]


@pytest.mark.parametrize("crop, days", [("wheat", 120), ("groundnut", 115), ("cotton", 165), ("tomato", 110)])
def test_season_ends_with_harvest_and_selling(client, crop, days):
    headers, farm_id = demo_farm(client)
    sown = today_in_india() - timedelta(days=30)
    body = {"crop_id": crop, "sowing_date": str(sown), "farming_method": "drip"}
    plan = client.post(f"{API}/farms/{farm_id}/plans", headers=headers, json=body).json()
    harvest, selling = plan["tasks"][-2:]
    assert (harvest["category"], selling["category"]) == ("harvest", "selling")
    assert harvest["due_date"] == str(sown + timedelta(days=days)) < selling["due_date"]
    assert all(set(job["title_i18n"]) == {"en", "gu", "hi"} for job in (harvest, selling))


def test_old_plans_get_the_end_jobs_once(client):
    headers, farm_id = demo_farm(client)
    plan_id = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]["id"]
    with SessionLocal() as db:
        db.query(PlanTask).filter(PlanTask.plan_id == plan_id, PlanTask.category.in_(["harvest", "selling"])).delete()
        db.commit()
        before = db.query(PlanTask).filter(PlanTask.plan_id == plan_id).count()
        assert add_missing_end_jobs(db) >= 1
        assert add_missing_end_jobs(db) == 0
        assert db.query(PlanTask).filter(PlanTask.plan_id == plan_id).count() == before + 2
