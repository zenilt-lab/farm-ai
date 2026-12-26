import uuid

from app.services.rules_engine import evaluate_crop_fit, irrigation_plan, load_all_crops, load_crop, yield_per_ha
from tests.test_farmer_basics import API, client, demo  # noqa: F401


def person(client, name="Asha", digits=None):
    phone = digits or f"9{uuid.uuid4().int % 10**9:09d}"
    res = client.post(f"{API}/auth/register", json={"name": name, "phone": phone, "password": "secret1"})
    assert res.status_code == 201, res.text
    return phone, {"Authorization": f"Bearer {res.json()['access_token']}"}


def farm_with_plan(client, headers):
    border = [[21.96, 70.80], [21.96, 70.801], [21.961, 70.801], [21.961, 70.80]]
    farm = client.post(f"{API}/farms", headers=headers, json={"name": "River farm", "latitude": 21.96, "longitude": 70.80, "boundary_geojson": border}).json()
    plan = client.post(f"{API}/farms/{farm['id']}/plans", headers=headers, json={"crop_id": "wheat", "area_ha": 1}).json()
    return farm["id"], plan


def sell(client, headers, farm_id, crop="wheat"):
    return client.get(f"{API}/farms/{farm_id}/harvest-estimate?area_ha=2&crop_id={crop}", headers=headers).json()


# --- real costs ---


def test_transport_is_asked_and_never_guessed(client):
    _, headers, farm_id = demo(client)
    before = sell(client, headers, farm_id)
    assert not before["transport_known"]
    for m in before["mandis"] + before["local_mandis"]:
        assert m["transport_cost_per_qtl"] is None and m["net_price_inr_per_qtl"] == round(m["modal_price_inr_per_qtl"])
    m = before["local_mandis"][0]
    trip = {"mandi_name": m["mandi_name"], "district": m["district"], "distance_km": m["distance_km"], "trip_inr": 1500, "load_qtl": 20}
    assert client.put(f"{API}/farms/{farm_id}/costs", headers=headers, json={"transport": trip}).status_code == 200
    after = sell(client, headers, farm_id)
    assert after["transport_known"]
    same = next(x for x in after["mandis"] if x["mandi_name"] == m["mandi_name"])
    assert same["transport_cost_per_qtl"] == 75 and same["own_trip"]["trip_inr"] == 1500
    others = [x for x in after["mandis"] if x["distance_km"] > m["distance_km"]]
    assert others and all(x["transport_cost_per_qtl"] > 75 and x["own_trip"] is None for x in others)
    assert after["income_range_inr"]["net_expected"] < before["income_range_inr"]["net_expected"]


def test_own_costs_and_last_harvest_win_on_both_pages(client):
    _, headers, farm_id = demo(client)
    parts = {"seed": 9000, "irrigation": 0, "fertilizer": None}
    body = {"crop": {"crop_id": "wheat", "area_ha": 2, "parts": parts, "harvest_qtl": 50}}
    assert client.put(f"{API}/farms/{farm_id}/costs", headers=headers, json=body).status_code == 200
    est = sell(client, headers, farm_id)
    usual = load_crop("wheat")["cost_estimate_inr_per_ha"]
    assert est["cost_breakdown_inr"]["seed"] == 9000 and est["cost_breakdown_inr"]["irrigation"] == 0
    assert est["cost_breakdown_inr"]["fertilizer"] == usual["fertilizer"] * 2
    assert est["own_cost_parts"] == ["irrigation", "seed"] and est["own_yield"]
    assert est["yield_qtl_range"] == {"low": 37.5, "expected": 50, "high": 60}
    assert est["cost_estimate_inr"] == sum(est["cost_breakdown_inr"].values())
    recs = client.get(f"{API}/crops/recommendations?farm_id={farm_id}&area_ha=2", headers=headers).json()["all_options"]
    wheat = next(c for c in recs if c["crop_id"] == "wheat")
    assert abs(wheat["cost_estimate_inr"] - est["cost_estimate_inr"]) <= 2 and wheat["yield_qtl_range"]["expected"] == 50
    assert not next(c for c in recs if c["crop_id"] == "cotton")["own_cost_parts"]


def test_wrong_costs_and_other_farms_are_refused(client):
    _, headers, farm_id = demo(client)
    _, stranger = person(client)
    url = f"{API}/farms/{farm_id}/costs"
    good = {"crop": {"crop_id": "wheat", "area_ha": 1, "parts": {"seed": 1}}}
    assert client.put(url, headers=stranger, json=good).status_code == 404
    assert client.put(url, headers=headers, json={"crop": {"crop_id": "wheat", "area_ha": 1, "parts": {"total": 1}}}).status_code == 400
    assert client.put(url, headers=headers, json={"crop": {"crop_id": "mango", "area_ha": 1}}).status_code == 400
    assert client.put(url, headers=headers, json={"crop": {"crop_id": "wheat", "area_ha": 1, "parts": {"seed": -5}}}).status_code == 422
    trip = {"mandi_name": "x", "distance_km": 5, "trip_inr": 100, "load_qtl": 0}
    assert client.put(url, headers=headers, json={"transport": trip}).status_code == 422


# --- numbers ---


def test_usual_harvest_is_close_to_the_gujarat_average():
    # kg per hectare: wheat and groundnut from government tables, cotton as kapas, tomato from ICAR-IASRI
    official = {"wheat": (3017, 3248), "groundnut": (2092, 2740), "cotton": (1650, 2312), "tomato": (28430, 29120)}
    for crop_id, (low, high) in official.items():
        expected = load_crop(crop_id)["yield_qtl_per_ha"]["expected"] * 100
        assert low * 0.95 <= expected <= high * 1.05, crop_id


def test_costs_add_up_and_problems_lower_the_harvest():
    for rule in load_all_crops().values():
        costs = rule["cost_estimate_inr_per_ha"]
        assert costs["total"] == sum(v for k, v in costs.items() if k not in ("total", "note"))
        fine, bad = yield_per_ha(rule, []), yield_per_ha(rule, ["soil_bad", "water_short"])
        assert fine == {k: rule["yield_qtl_per_ha"][k] for k in ("low", "expected", "high")}
        assert bad["low"] < fine["low"] and fine["low"] < bad["expected"] < fine["expected"] and bad["high"] < fine["high"]
        worst = yield_per_ha(rule, ["season_bad", "soil_bad", "water_short", "ph_bad"])
        assert 0 < worst["low"] <= worst["expected"] <= worst["high"]


def test_water_on_the_crop_card_is_the_water_in_the_jobs(client):
    _, headers, farm_id = demo(client)
    for method in ("flood", "drip"):
        plan = client.post(f"{API}/farms/{farm_id}/plans", headers=headers, json={"crop_id": "tomato", "area_ha": 1, "farming_method": method}).json()
        jobs = [t["quantity_breakdown"]["liters_total"] for t in plan["tasks"] if t["category"] == "watering"]
        card = evaluate_crop_fit(load_crop("tomato"), 1, "loamy", "medium", farming_method=method)
        assert card["irrigation_count"] == len(jobs) == irrigation_plan(load_crop("tomato"), method)[0] == 10
        assert abs(card["water_liters_total_estimate"] - sum(jobs)) <= 0.01 * sum(jobs)


# --- people ---


def test_a_job_is_given_done_and_shown(client):
    phone, helper = person(client, "Ramesh Real Name")
    _, owner = person(client, "Owner")
    farm_id, plan = farm_with_plan(client, owner)
    people = f"{API}/farms/{farm_id}/helpers"
    added = client.post(people, headers=owner, json={"name": "Ramesh", "phone": f"+91 {phone[:5]} {phone[5:]}"})
    assert added.status_code == 201 and added.json() == {"id": added.json()["id"], "name": "Ramesh", "status": "asked"}
    helper_id = added.json()["id"]
    job, other = [t["id"] for t in plan["tasks"] if t["status"] == "pending"][:2]
    assert client.post(f"{API}/tasks/{job}/assign", headers=owner, json={"helper_id": helper_id}).json()["helper_id"] == helper_id

    # Before the yes: no jobs, no place, and nothing can be finished
    asked = client.get(f"{API}/my-jobs", headers=helper).json()[0]
    assert asked["status"] == "asked" and asked["jobs"] == [] and asked["latitude"] is None and asked["owner_name"] == "Owner"
    assert client.post(f"{API}/tasks/{job}/complete", headers=helper).status_code == 404

    assert client.post(f"{API}/my-jobs/{helper_id}", headers=helper, json={"yes": True}).status_code == 204
    mine = client.get(f"{API}/my-jobs", headers=helper).json()[0]
    assert [j["id"] for j in mine["jobs"]] == [job] and mine["jobs"][0]["crop_id"] == "wheat" and mine["latitude"]
    # Only the given job, and nothing else of the farm
    assert client.post(f"{API}/tasks/{other}/complete", headers=helper).status_code == 404
    assert client.get(f"{API}/farms/{farm_id}/plans", headers=helper).status_code == 404
    assert client.post(f"{API}/tasks/{job}/assign", headers=helper, json={"helper_id": None}).status_code == 404
    done = client.post(f"{API}/tasks/{job}/complete", headers=helper, data={"completed_by": "Somebody"}).json()
    assert done["status"] == "done" and done["completed_by"] == "Ramesh"
    tasks = client.get(f"{API}/farms/{farm_id}/plans", headers=owner).json()[0]["tasks"]
    assert next(t for t in tasks if t["id"] == job)["completed_by"] == "Ramesh"

    # Taking the person away takes the jobs back
    client.post(f"{API}/tasks/{other}/assign", headers=owner, json={"helper_id": helper_id})
    assert client.delete(f"{people}/{helper_id}", headers=owner).status_code == 204
    assert client.get(f"{API}/my-jobs", headers=helper).json() == []
    assert client.post(f"{API}/tasks/{other}/complete", headers=helper).status_code == 404
    tasks = client.get(f"{API}/farms/{farm_id}/plans", headers=owner).json()[0]["tasks"]
    assert all(t["helper_id"] is None for t in tasks)


def test_who_can_be_added(client):
    phone, helper = person(client)
    own_phone, owner = person(client)
    farm_id, plan = farm_with_plan(client, owner)
    people = f"{API}/farms/{farm_id}/helpers"
    ask = lambda p, h=owner, url=people: client.post(url, headers=h, json={"name": "X", "phone": p})  # noqa: E731
    assert (ask("9000000001").status_code, ask("9000000001").json()["detail"]) == (404, "no_account")
    assert ask(own_phone).json()["detail"] == "yourself"
    assert ask(phone, helper).status_code == 404  # somebody else's farm
    first, again = ask(phone).json(), ask(phone).json()
    assert first["id"] == again["id"] and len(client.get(people, headers=owner).json()) == 1
    assert client.post(f"{API}/my-jobs/{first['id']}", headers=owner, json={"yes": True}).status_code == 404  # only that person answers
    assert client.post(f"{API}/my-jobs/{first['id']}", headers=helper, json={"yes": False}).status_code == 204
    assert client.get(people, headers=owner).json() == []
    # A helper of one farm cannot be given a job on another
    _, other_owner = person(client)
    other_farm, other_plan = farm_with_plan(client, other_owner)
    mine = ask(phone).json()["id"]
    task = other_plan["tasks"][-1]["id"]
    assert client.post(f"{API}/tasks/{task}/assign", headers=other_owner, json={"helper_id": mine}).status_code == 404
    _, demo_headers, demo_farm = demo(client)
    assert ask(phone, demo_headers, f"{API}/farms/{demo_farm}/helpers").status_code == 403
    # Deleting the farm works with people and given jobs on it
    client.post(f"{API}/tasks/{plan['tasks'][-1]['id']}/assign", headers=owner, json={"helper_id": mine})
    assert client.delete(f"{API}/farms/{farm_id}", headers=owner).status_code in (200, 204)
    assert client.get(f"{API}/my-jobs", headers=helper).json() == []
