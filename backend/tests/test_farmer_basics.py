"""Plots, several farms, litres, Indian numbers, risk and cost, and weather jobs."""

from datetime import date, timedelta

import pytest

from app.services.formatting import indian_number, litres_text, today_in_india
from app.services.rules_engine import evaluate_crop_fit, generate_plan_tasks, load_crop
from tests.test_trust_and_sharing import API, client, demo, forecast, offline_services  # noqa: F401

SQUARE = [[22.0, 71.0], [22.0, 71.001], [22.001, 71.001], [22.001, 71.0]]


def fit(crop_id="wheat", sowing=date(2026, 11, 10), **kwargs):
    args = {"area_ha": 1.0, "soil_type": "loamy", "water_availability": "medium", "farming_method": "flood"} | kwargs
    return evaluate_crop_fit(load_crop(crop_id), sowing_date=sowing, **args)


def codes(result):
    return {n["code"] for n in result["fit_notes"]}


def pending(client, headers, farm_id):
    plan = client.get(f"{API}/farms/{farm_id}/plans", headers=headers).json()[0]
    return {t["id"]: t["due_date"] for t in plan["tasks"] if t["status"] == "pending"}


@pytest.mark.parametrize("value,text", [(0, "0"), (999, "999"), (1000, "1,000"), (123456, "1,23,456"), (12345678, "1,23,45,678"), (-250000, "-2,50,000")])
def test_indian_number(value, text):
    assert indian_number(value) == text


def test_water_is_shown_in_litres():
    # 1 mm of water over 1 hectare is 10,000 litres
    result = fit()
    assert result["water_liters_total_estimate"] == 410 * 10_000  # the six waterings in the plan
    assert result["water_liters_per_watering"] == round(4_100_000 / 6)
    assert litres_text(4_500_000) == "45 lakh litres"
    assert litres_text(12_000_000, "hi") == "1.2 करोड़ लीटर"
    _, tasks = generate_plan_tasks(load_crop("wheat"), date(2026, 11, 10), 1.0, farming_method="flood")
    water = [t for t in tasks if t["category"] == "watering"]
    assert water and all("litres" in t["quantity_text"] and "mm" not in t["quantity_text"] for t in water)


def test_cost_parts_add_up_and_risk_is_explained():
    result = fit()
    assert sum(result["cost_breakdown_inr"].values()) == result["cost_estimate_inr"] == 40400
    assert result["risk_level"] == "Low" and "season_ok" in codes(result)
    wrong = fit("cotton", sowing=date(2026, 12, 25))
    assert wrong["risk_level"] == "High" and "season_bad" in codes(wrong) and wrong["score"] < fit("cotton", sowing=date(2026, 6, 20))["score"]
    assert "season_bad" not in codes(fit("tomato", sowing=date(2026, 6, 20), farming_method="polyhouse"))
    assert "water_short" in codes(fit("cotton", sowing=date(2026, 6, 20), water_availability="low"))


def test_second_farm_plots_and_a_plan_for_each_plot(client):
    _, headers, first = demo(client)
    farm = client.post(f"{API}/farms", json={"name": "River farm", "latitude": 22, "longitude": 71, "boundary_geojson": SQUARE}, headers=headers).json()
    assert farm["id"] != first and len(client.get(f"{API}/farms", headers=headers).json()) == 2

    url = f"{API}/farms/{farm['id']}/plots"
    assert client.post(url, json={"name": "A", "boundary_geojson": SQUARE[:2]}, headers=headers).status_code == 422
    assert client.post(url, json={"name": "A"}, headers=headers).status_code == 422
    a = client.post(url, json={"name": "A", "boundary_geojson": SQUARE}, headers=headers).json()
    b = client.post(url, json={"name": "B", "boundary_geojson": SQUARE[:3]}, headers=headers).json()
    assert a["area_ha"] == farm["area_ha"] and b["area_ha"] == pytest.approx(a["area_ha"] / 2, rel=0.01)
    changed = client.patch(f"{url}/{a['id']}", json={"name": "East", "boundary_geojson": SQUARE[:3]}, headers=headers).json()
    assert changed["name"] == "East" and changed["area_ha"] == b["area_ha"]

    plans = f"{API}/farms/{farm['id']}/plans"
    for plot, crop in ((a, "cotton"), (a, "wheat"), (b, "tomato")):
        plan = client.post(plans, json={"crop_id": crop, "plot_id": plot["id"]}, headers=headers).json()
        assert plan["area_ha"] == b["area_ha"]
    assert {(p["plot_id"], p["crop_id"]) for p in client.get(plans, headers=headers).json()} == {(a["id"], "wheat"), (b["id"], "tomato")}

    _, stranger, _ = demo(client)
    assert client.patch(f"{url}/{a['id']}", json={"name": "x"}, headers=stranger).status_code == 404
    assert client.post(f"{API}/farms/{first}/plans", json={"crop_id": "wheat", "plot_id": a["id"]}, headers=headers).status_code == 404


def test_rain_alert_comes_once_and_jobs_move_once(client):
    _, headers, farm_id = demo(client)
    env, moves = f"{API}/farms/{farm_id}/environment", f"{API}/farms/{farm_id}/weather-moves"
    assert client.get(moves, headers=headers).json() == []  # the demo forecast is only a sample
    assert client.post(moves, headers=headers).status_code == 409

    before = pending(client, headers, farm_id)
    for _ in range(2):
        client.post(env, json=forecast(30), headers=headers)
    alerts = client.get(f"{API}/farms/{farm_id}/alerts", headers=headers).json()
    assert sum(a["title"].startswith("Rain expected") for a in alerts) == 1
    assert pending(client, headers, farm_id) == before, "nothing may move before the farmer agrees"

    preview = client.get(moves, headers=headers).json()
    assert preview and client.post(moves, headers=headers).json()["moved_count"] == len(preview)
    after = pending(client, headers, farm_id)
    rain = today_in_india() + timedelta(days=2)
    for m in preview:
        assert after[m["task_id"]] == m["to"] == str(rain + timedelta(days=2))
    assert client.get(moves, headers=headers).json() == []
    assert client.post(moves, headers=headers).json()["moved_count"] == 0
    assert pending(client, headers, farm_id) == after


def test_heat_adds_one_cool_watering(client):
    _, headers, farm_id = demo(client)
    hot = forecast(0)
    hot["daily"]["temperature_2m_max"] = [41] * 5
    client.post(f"{API}/farms/{farm_id}/environment?lang=gu", json=hot, headers=headers)
    url = f"{API}/farms/{farm_id}/weather-moves"
    assert len(client.post(url, headers=headers).json()["urgent_tasks_added"]) == 1
    assert client.post(url, headers=headers).json()["urgent_tasks_added"] == []


def test_day_is_split_into_four_parts(client):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    data = forecast(0)
    data["hourly"] = {
        "time": [f"{today + timedelta(days=h // 24)}T{h % 24:02}:00" for h in range(120)],
        "temperature_2m": [h % 24 for h in range(120)],
        "precipitation": [1 if h % 24 >= 18 else 0 for h in range(120)],
        "precipitation_probability": [70 if h % 24 >= 18 else 0 for h in range(120)],
    }
    parts = client.post(f"{API}/farms/{farm_id}/environment", json=data, headers=headers).json()["day_parts"]
    assert [p["part"] for p in parts] == ["night", "morning", "afternoon", "evening"] * 2
    assert parts[2] == {"date": str(today), "part": "afternoon", "temp_c": 17, "rain_mm": 0, "rain_chance_pct": 0}
    assert (parts[3]["rain_mm"], parts[3]["rain_chance_pct"]) == (6, 70)


def test_rent_counts_as_a_cost(client):
    _, headers, _ = demo(client)
    farm = client.post(f"{API}/farms", json={"name": "Rented", "latitude": 22, "longitude": 71, "boundary_geojson": SQUARE}, headers=headers).json()
    assert (farm["ownership"], farm["setup_step"]) == (None, 1)
    url, half = f"{API}/farms/{farm['id']}", farm["area_ha"] / 2

    def wheat(area):
        recs = client.get(f"{API}/crops/recommendations?farm_id={farm['id']}&area_ha={area}", headers=headers).json()["all_options"]
        return next(r for r in recs if r["crop_id"] == "wheat")

    before = wheat(half)
    assert client.patch(url, json={"ownership": "borrowed"}, headers=headers).status_code == 422
    changed = client.patch(url, json={"ownership": "rented", "rent_inr": 20000, "setup_step": 2}, headers=headers).json()
    assert (changed["ownership"], changed["rent_inr"], changed["setup_step"]) == ("rented", 20000, 2)
    after = wheat(half)
    assert after["cost_breakdown_inr"]["rent"] == 10000, "half the land carries half the rent"
    assert after["cost_estimate_inr"] - before["cost_estimate_inr"] == 10000
    assert before["profit_range_inr"]["low"] - after["profit_range_inr"]["low"] == 10000
    client.patch(url, json={"ownership": "own", "rent_inr": None}, headers=headers)
    assert "rent" not in wheat(half)["cost_breakdown_inr"]


def test_update_keeps_farms_saved_by_the_old_version(tmp_path):
    from sqlalchemy import create_engine, text

    from app.database import Base, prepare_database

    old = create_engine(f"sqlite:///{tmp_path}/old.db")
    Base.metadata.create_all(old)
    with old.begin() as conn:
        for column in ("ownership", "rent_inr", "setup_step"):
            conn.execute(text(f"ALTER TABLE farms DROP COLUMN {column}"))
        conn.execute(text("INSERT INTO users (id, name, phone, password_hash, language, area_unit, is_demo, created_at) VALUES (1,'A','1','x','en','bigha',0,'2026-12-01')"))
        conn.execute(text("INSERT INTO farms (id, user_id, name, village, district, state, latitude, longitude, boundary_geojson, mapping_method, area_ha, perimeter_m, soil_type, water_source, water_availability, env_snapshot, created_at) VALUES (1,1,'Old farm','','','',22,71,'[]','manual',1,1,'loamy','canal','low','{}','2026-12-01')"))
    for _ in range(2):
        prepare_database(old)
    with old.connect() as conn:
        assert conn.execute(text("SELECT name, ownership, setup_step FROM farms")).all() == [("Old farm", None, None)]


def test_new_plan_has_no_late_jobs(client):
    _, headers, farm_id = demo(client)
    today = today_in_india()

    def plan(crop, sowing):
        body = {"crop_id": crop, "sowing_date": str(sowing), "area_ha": 1}
        return client.post(f"{API}/farms/{farm_id}/plans", json=body, headers=headers).json()

    wheat, tomato = plan("wheat", today), plan("tomato", today)
    assert wheat["sowing_date"] == str(today + timedelta(days=3))
    assert tomato["sowing_date"] == str(today + timedelta(days=25)), "seedlings need 25 days"
    for p in (wheat, tomato):
        assert min(t["due_date"] for t in p["tasks"]) == str(today)
    assert plan("wheat", today + timedelta(days=60))["sowing_date"] == str(today + timedelta(days=60))

    growing = plan("wheat", today - timedelta(days=30))
    assert growing["sowing_date"] == str(today - timedelta(days=30))
    assert {t["status"] for t in growing["tasks"] if t["due_date"] < str(today)} == {"skipped"}


def test_profit_is_the_same_on_the_crop_and_sell_pages(client):
    _, headers, farm_id = demo(client)
    recs = client.get(f"{API}/crops/recommendations?farm_id={farm_id}&area_ha=1", headers=headers).json()["all_options"]
    for crop in recs:
        sell = client.get(f"{API}/farms/{farm_id}/harvest-estimate?area_ha=1&crop_id={crop['crop_id']}", headers=headers).json()
        assert sell["income_range_inr"]["net_expected"] == crop["profit_range_inr"]["expected"]
        assert sell["cost_estimate_inr"] == crop["cost_estimate_inr"]
    risks = [c["risk_level"] == "High" for c in recs]
    assert risks == sorted(risks)


def test_helper_answers_the_suggested_questions(client):
    _, headers, farm_id = demo(client)

    def ask(message, language):
        body = {"farm_id": farm_id, "message": message, "language": language}
        return client.post(f"{API}/assistant/ask", json=body, headers=headers).json()["reply"]

    assert "પાણી આપો" in ask("આજે શું કામ છે?", "gu")
    assert "पानी दें" in ask("आज क्या काम है?", "hi")
    for question, language, word in (
        ("What is the market price today?", "en", "Which crop"),
        ("આજે બજાર ભાવ શું છે?", "gu", "કયા પાકનો"),
        ("आज मंडी का भाव क्या है?", "hi", "किस फसल का"),
        ("कपास कहां बेचें?", "hi", "क्विंटल"),
    ):
        assert word in ask(question, language)
    assert "°C" in ask("વરસાદ આવશે?", "gu")


def test_plot_must_be_inside_the_farm(client):
    _, headers, _ = demo(client)
    # an L-shaped farm, about 100 m wide, without its north-east quarter
    shape = [[22.0, 71.0], [22.0, 71.001], [22.0005, 71.001], [22.0005, 71.0005], [22.001, 71.0005], [22.001, 71.0]]
    farm = client.post(f"{API}/farms", json={"name": "L farm", "latitude": 22, "longitude": 71, "boundary_geojson": shape}, headers=headers).json()
    url = f"{API}/farms/{farm['id']}/plots"

    def add(border):
        return client.post(url, json={"name": "A", "boundary_geojson": border}, headers=headers).status_code

    assert add([[22.1, 71.1], [22.1, 71.101], [22.101, 71.101]]) == 400  # far away
    assert add([[22.0002, 71.0008], [22.0002, 71.0015], [22.0004, 71.0015], [22.0004, 71.0008]]) == 400  # partly outside
    assert add([[22.0, 71.0], [22.0, 71.001], [22.0005, 71.001], [22.001, 71.0005], [22.001, 71.0]]) == 400  # cuts across the missing quarter
    assert add([[21.99999, 71.0], [21.99999, 71.0005], [22.001, 71.0005], [22.001, 71.0]]) == 201  # 1 m of rounding is fine
    plot = client.get(f"{API}/farms/{farm['id']}", headers=headers).json()["plots"][0]
    assert client.patch(f"{url}/{plot['id']}", json={"boundary_geojson": SQUARE}, headers=headers).status_code == 400
    assert client.patch(f"{url}/{plot['id']}", json={"name": "East"}, headers=headers).status_code == 200


def test_rain_counts_only_when_two_of_three_forecasts_agree(client):
    _, headers, farm_id = demo(client)
    env, moves = f"{API}/farms/{farm_id}/environment", f"{API}/farms/{farm_id}/weather-moves"
    data = {**forecast(30), "alerts": []}
    for by_model, moved in (([30, 0, 1], False), ([30, 12, 1], True)):
        data["daily"]["rain_by_model"] = [None, None, by_model, None, None]
        day = client.post(env, json=data, headers=headers).json()["forecast_5d"][2]
        assert day["rain_by_model"] == by_model and day["storm"] is False
        assert bool(client.get(moves, headers=headers).json()) == moved
    data["daily"]["rain_by_model"] = [None, None, [1, 2], None, None]
    assert client.post(env, json=data, headers=headers).status_code == 422


def test_dangers_found_by_the_phone_are_kept_once(client):
    _, headers, farm_id = demo(client)
    before = len(client.get(f"{API}/farms/{farm_id}/alerts", headers=headers).json())
    data = {**forecast(30), "alerts": [{"title": "Very cold: Fri 1/1", "message": "Cover small plants."}]}
    for _ in range(2):
        assert client.post(f"{API}/farms/{farm_id}/environment", json=data, headers=headers).status_code == 200
    alerts = client.get(f"{API}/farms/{farm_id}/alerts", headers=headers).json()
    assert len(alerts) == before + 1 and alerts[0]["title"] == "Very cold: Fri 1/1", "the phone's list replaces the server's own"


def test_voice_helper_gets_only_current_real_weather(client, monkeypatch):
    _, headers, farm_id = demo(client)
    seen = {}

    async def answer(message, context, language):
        seen.update(context)
        return {"reply": "ok", "data_label": "LIVE_AI", "language": language}

    monkeypatch.setattr("app.routers.assistant.answer_farm_question", answer)
    question = {"farm_id": farm_id, "message": "Will the weather damage my crop?", "language": "en"}
    ask = lambda: client.post(f"{API}/assistant/ask", json=question, headers=headers).status_code
    assert ask() == 200 and seen["weather_next_days"] == [], "sample weather is not told as real"

    data = forecast(0)
    old = str(date.fromisoformat(data["daily"]["time"][0]) - timedelta(days=3))
    good = [{"date": d, "spray": True, "water": True, "cut": False} for d in (old, data["daily"]["time"][1])]
    data |= {"alerts": [], "dangers": [{"title": "Very cold", "message": "Cover small plants."}], "good_days": good}
    assert client.post(f"{API}/farms/{farm_id}/environment", json=data, headers=headers).status_code == 200
    assert ask() == 200 and seen["weather_next_days"]
    assert seen["weather_dangers_now"] == data["dangers"] and seen["good_days_for_work"] == good[1:]


def test_water_near_the_farm_can_be_saved(client):
    _, headers, farm_id = demo(client)
    place = {"label": "Bhadar River", "latitude": 21.96, "longitude": 70.79}
    for kind, status in (("river", 201), ("canal", 201), ("pond", 201), ("water", 201), ("sea", 422)):
        assert client.post(f"{API}/farms/{farm_id}/landmarks", json={**place, "kind": kind}, headers=headers).status_code == status
