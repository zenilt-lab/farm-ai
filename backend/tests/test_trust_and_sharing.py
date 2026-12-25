"""Results must be real or say they are not, and one visitor must never see another's data."""

from datetime import datetime, timedelta

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import Farm
from app.services import ai_service, leaf_advice, leaf_model, storage
from app.services.formatting import today_in_india
from app.services.rules_engine import load_treatments

API = "/api/v1"
PHOTO = {"photo": ("leaf.jpg", b"photo-bytes", "image/jpeg")}
CARD = {"file": ("card.jpg", b"photo-bytes", "image/jpeg")}


@pytest.fixture(autouse=True)
def offline_services(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    monkeypatch.setattr(settings, "SUPABASE_URL", "")
    monkeypatch.setattr(settings, "SUPABASE_SECRET_KEY", "")
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def demo(client):
    res = client.post(f"{API}/auth/demo").json()
    headers = {"Authorization": f"Bearer {res['access_token']}"}
    farm = client.get(f"{API}/farms", headers=headers).json()[0]
    return res["user"], headers, farm["id"]


def fake_ai(monkeypatch, answer):
    async def call(*_args, **_kwargs):
        return answer

    monkeypatch.setattr(ai_service, "call_structured_ai", call)


def leaf_check(client, headers, farm_id, note="", crop="tomato", language="en"):
    data = {"crop_id": crop, "farmer_note": note, "language": language}
    return client.post(f"{API}/farms/{farm_id}/leaf-check", data=data, files=PHOTO, headers=headers).json()


def test_demo_visitors_get_separate_farms(client):
    user_a, headers_a, farm_a = demo(client)
    user_b, _, farm_b = demo(client)
    assert user_a["id"] != user_b["id"]
    assert client.get(f"{API}/farms/{farm_b}", headers=headers_a).status_code == 404


def test_unread_leaf_photo_gives_no_disease_or_treatment(client):
    _, headers, farm_id = demo(client)
    for crop in ("tomato", "wheat", "cotton", "groundnut"):
        check = leaf_check(client, headers, farm_id, crop=crop)
        assert (check["disease_id"], check["data_label"]) == ("unknown", "NOT_IDENTIFIED")
        assert check["organic_options"] == check["inorganic_options"] == []
        added = client.post(f"{API}/leaf-checks/{check['id']}/add-treatment-task", headers=headers)
        assert added.status_code == 400


def test_leaf_note_match_is_labelled_and_never_says_healthy(client):
    _, headers, farm_id = demo(client)
    check = leaf_check(client, headers, farm_id, note="yellow orange powder stripe", crop="wheat")
    assert (check["disease_id"], check["data_label"], check["confidence"]) == ("yellow_rust", "NOTE_MATCH", 0)
    assert client.post(f"{API}/leaf-checks/{check['id']}/add-treatment-task", headers=headers).status_code == 200
    assert leaf_check(client, headers, farm_id, note="not healthy")["disease_id"] == "unknown"


@pytest.mark.parametrize(
    "answer, expected",
    [
        ({"disease_id": "early_blight", "confidence": 0.9}, "early_blight"),
        ({"disease_id": "early_blight", "confidence": 0.2}, "unknown"),
        ({"disease_id": "unknown", "confidence": 0.9}, "unknown"),
        ({"disease_id": "early_blight", "confidence": "high"}, "unknown"),
        (["unexpected"], "unknown"),
    ],
)
def test_leaf_ai_answer_must_be_confident(client, monkeypatch, answer, expected):
    _, headers, farm_id = demo(client)
    fake_ai(monkeypatch, answer)
    assert leaf_check(client, headers, farm_id)["disease_id"] == expected


def test_leaf_photo_result_is_only_a_maybe(client, monkeypatch):
    _, headers, farm_id = demo(client)
    fake_ai(monkeypatch, {"disease_id": "early_blight", "confidence": 0.99})
    check = leaf_check(client, headers, farm_id)
    assert check["disease_name"].startswith("Maybe: ") and "often wrong" in check["symptoms"]
    assert check["organic_options"][0]["name"] == "Remove the sick leaves"
    assert "after 7 days" in check["inorganic_options"][0]["when"]
    assert leaf_check(client, headers, farm_id, language="gu")["disease_name"].startswith("કદાચ: ")

    # nothing is registered against mosaic virus: natural steps, and no chemical
    fake_ai(monkeypatch, {"disease_id": "mosaic_virus", "confidence": 0.9})
    check = leaf_check(client, headers, farm_id, note="brown ring")
    assert check["disease_name"] == "Maybe: Mosaic virus" and check["organic_options"] and check["inorganic_options"] == []
    assert client.post(f"{API}/leaf-checks/{check['id']}/add-treatment-task", headers=headers).status_code == 200

    fake_ai(monkeypatch, {"disease_id": "jassids", "confidence": 0.9})
    assert leaf_check(client, headers, farm_id, crop="cotton")["disease_name"] == "Maybe: Jassids (leaf hoppers)"
    assert leaf_check(client, headers, farm_id, crop="wheat")["disease_id"] == "unknown"  # not a wheat problem

    fake_ai(monkeypatch, {"disease_id": "healthy_leaf", "confidence": 1})
    assert leaf_check(client, headers, farm_id)["disease_name"] == "No clear problem seen"
    assert leaf_check(client, headers, farm_id, note="yellow orange stripe", crop="wheat")["disease_id"] == "yellow_rust"


def test_second_leaf_check_agrees_or_shows_both_names(client, monkeypatch):
    _, headers, farm_id = demo(client)
    fake_ai(monkeypatch, {"disease_id": "early_blight", "confidence": 0.9})
    monkeypatch.setattr(ai_service, "second_opinion", lambda crop, photo: "early_blight")
    check = leaf_check(client, headers, farm_id)
    assert check["symptoms"].startswith("Two checks gave the same answer.") and check["organic_options"]

    monkeypatch.setattr(ai_service, "second_opinion", lambda crop, photo: "late_blight")
    check = leaf_check(client, headers, farm_id)
    assert check["disease_name"] == "Maybe: Early Blight / Leaf Spot or Late blight"
    assert [o["name"] for o in check["organic_options"]] == ["Remove the sick leaves"] and check["inorganic_options"] == []
    assert "અથવા" in leaf_check(client, headers, farm_id, language="gu")["disease_name"]


def test_every_leaf_problem_has_natural_steps_in_every_language():
    problems = {t["id"]: t["crops"] for t in load_treatments() if t["id"] != "healthy_leaf"}
    problems |= {k: v["crops"] for k, v in ai_service._OTHER_PROBLEMS.items()}
    for problem, crops in problems.items():
        for crop in crops:
            for language in ("en", "gu", "hi"):
                assert leaf_advice.natural_steps(problem, crop, language), (problem, crop)
                for item in leaf_advice.last_choice(problem, crop, language):
                    assert item["name"] and item["dose"] and item["when"]


def test_chemical_dose_is_the_registered_one_for_the_crop():
    cotton = leaf_advice.last_choice("aphids_whitefly", "cotton", "en")[0]
    assert cotton["name"].startswith("Flonicamid") and cotton["dose"].startswith("0.3 g in 1 litre of water (4.5 g ")
    assert "25 days" in cotton["safety_note"] and "bees" in cotton["safety_note"]
    assert "after 2 days" in leaf_advice.last_choice("yellow_rust", "wheat", "en")[0]["when"]  # rust spreads fast
    assert leaf_advice.last_choice("bacterial_spot", "cotton", "en") == []


def test_second_leaf_check_never_breaks_the_first(tmp_path, monkeypatch):
    assert leaf_model.second_opinion("wheat", b"x") is None
    broken = tmp_path / "broken.onnx"
    broken.write_bytes(b"not a model")
    monkeypatch.setattr(leaf_model, "MODEL_FILE", broken)
    assert leaf_model.second_opinion("tomato", b"not a photo") is None


def test_busy_photo_check_does_not_blame_the_photo(client, monkeypatch):
    _, headers, farm_id = demo(client)
    fake_ai(monkeypatch, None)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-key")
    check = leaf_check(client, headers, farm_id)
    assert check["disease_name"] == "Photo not checked" and "Your photo is fine" in check["symptoms"]


def test_second_model_answers_when_the_first_is_busy(monkeypatch):
    asked = []

    def answer(request):
        asked.append(str(request.url))
        if len(asked) == 1:
            return httpx.Response(503)
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": '{"ok": 1}'}]}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(ai_service.httpx, "AsyncClient", lambda **k: real(transport=httpx.MockTransport(answer), **k))
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-key")
    assert asyncio.run(ai_service.call_structured_ai("hi")) == {"ok": 1}
    assert len(asked) == 2 and asked[0] != asked[1] and "test-key" not in "".join(asked)


def test_unread_soil_card_returns_no_numbers(client):
    _, headers, farm_id = demo(client)
    res = client.post(f"{API}/farms/{farm_id}/soil-tests/scan-card", files=CARD, headers=headers).json()
    assert res["data_label"] == "NOT_READ"
    assert all(v is None for v in res["values"].values())


def test_soil_card_keeps_only_plausible_numbers(client, monkeypatch):
    _, headers, farm_id = demo(client)
    fake_ai(monkeypatch, {"ph": "7.4", "nitrogen_kg_ha": 99999, "potassium_kg_ha": None})
    res = client.post(f"{API}/farms/{farm_id}/soil-tests/scan-card", files=CARD, headers=headers).json()
    assert res["data_label"] == "LIVE_AI"
    assert res["values"]["ph"] == 7.4
    assert res["values"]["nitrogen_kg_ha"] is None and res["values"]["potassium_kg_ha"] is None


def test_share_link_opens_without_login_and_escapes_text(client):
    _, headers, farm_id = demo(client)
    client.patch(f"{API}/farms/{farm_id}", json={"name": "<script>x</script>"}, headers=headers)
    plan = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]
    page = client.get(f"/share/{plan['share_token']}?lang=gu")
    assert page.status_code == 200 and "text/html" in page.headers["content-type"]
    assert plan["tasks"][0]["title_i18n"]["gu"] in page.text
    assert "<script>" not in page.text
    assert client.get("/share/wrong-token").status_code == 404


@pytest.mark.parametrize("key, sends_bearer", [("sb_secret_abc", False), ("eyJlegacy", True)])
def test_photos_go_to_supabase_when_configured(monkeypatch, key, sends_bearer):
    sent = {}

    def post(url, content, headers, timeout):
        sent.update(url=url, content=content, headers=headers)
        return storage.httpx.Response(200, request=storage.httpx.Request("POST", url))

    monkeypatch.setattr(settings, "SUPABASE_URL", "https://proj.supabase.co/")
    monkeypatch.setattr(settings, "SUPABASE_SECRET_KEY", key)
    monkeypatch.setattr(storage.httpx, "post", post)
    url = storage.save_photo(b"abc", "x.png", "leaves")
    assert url.startswith("https://proj.supabase.co/storage/v1/object/public/farm-photos/leaves/")
    assert sent["url"] == url.replace("/public/", "/")
    assert sent["headers"]["apikey"] == key and sent["headers"]["Content-Type"] == "image/png"
    assert ("Authorization" in sent["headers"]) is sends_bearer


def test_online_photos_are_kept_in_the_database(client, monkeypatch):
    monkeypatch.setattr(storage, "backend_name", lambda: "DATABASE")
    _, headers, farm_id = demo(client)
    check = leaf_check(client, headers, farm_id)
    assert check["photo_url"].startswith("/photos/leaves/")
    photo = client.get(check["photo_url"])
    assert photo.content == b"photo-bytes" and photo.headers["content-type"] == "image/jpeg"
    assert client.get("/photos/leaves/missing.jpg").status_code == 404


def test_sample_forecast_never_moves_tasks(client):
    _, headers, farm_id = demo(client)
    plan = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]
    res = client.post(f"{API}/plans/{plan['id']}/pivot", json={"event_type": "auto_weather"}, headers=headers).json()
    assert (res["event_type"], res["moved_count"]) == ("none", 0)
    after = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]
    assert [t["due_date"] for t in after["tasks"]] == [t["due_date"] for t in plan["tasks"]]


def forecast(rain):
    days = [str(today_in_india() + timedelta(days=i)) for i in range(5)]
    return {
        "elevation": 135,
        "current": {"time": "x", "temperature_2m": 25.2, "relative_humidity_2m": 40, "precipitation": 0, "wind_speed_10m": 8},
        "daily": {"time": days, "temperature_2m_max": [29] * 5, "temperature_2m_min": [14] * 5,
                  "precipitation_sum": [0, 0, rain, 0, 0], "et0_fao_evapotranspiration": [4] * 5},
    }


def test_forecast_from_phone_is_saved_and_drives_auto_weather(client):
    _, headers, farm_id = demo(client)
    plan = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]
    env_url, pivot_url = f"{API}/farms/{farm_id}/environment", f"{API}/plans/{plan['id']}/pivot"
    for rain, event in ((0, "none"), (30, "rain")):
        saved = client.post(env_url, json=forecast(rain), headers=headers).json()
        assert saved["data_label"] == "LIVE" and saved["forecast_5d"][2]["rain_mm"] == rain
        assert client.get(env_url, headers=headers).json() == saved
        assert client.post(pivot_url, json={"event_type": "auto_weather"}, headers=headers).json()["event_type"] == event

    with SessionLocal() as db:
        db.get(Farm, farm_id).env_updated_at = datetime.utcnow() - timedelta(days=2)
        db.commit()
    assert client.post(pivot_url, json={"event_type": "auto_weather"}, headers=headers).json()["event_type"] == "none"


def test_forecast_is_validated_and_private(client):
    _, headers, farm_id = demo(client)
    _, other_headers, _ = demo(client)
    env_url = f"{API}/farms/{farm_id}/environment"
    assert client.post(env_url, json={"current": {}, "daily": {}}, headers=headers).status_code == 422
    assert client.post(env_url, json=forecast(0), headers=other_headers).status_code == 404
