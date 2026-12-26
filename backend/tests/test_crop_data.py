"""Every crop file must be complete and agree with itself: farmers get doses, water and money from these numbers."""

import re
from datetime import date
from pathlib import Path

import pytest

from app.services.price_crops import has_plan, price_crops
from app.services.rules_engine import (
    evaluate_crop_fit,
    for_sowing,
    generate_plan_tasks,
    load_all_crops,
    load_crop,
    load_treatments,
    usual_sowing_months,
)

CROPS = load_all_crops()
BOTH_SEASONS = [(cid, season) for cid, rule in CROPS.items() for season in (rule, {**rule, **rule["other_season"]} if "other_season" in rule else None) if season]
WEB_CROPS = Path(__file__).resolve().parents[2] / "web" / "src" / "crops.ts"


def test_there_are_18_crops_with_a_plan_and_all_have_prices():
    assert len(CROPS) == 18
    assert all(has_plan(c) and c in price_crops() for c in CROPS)


@pytest.mark.parametrize("cid,rule", BOTH_SEASONS)
def test_crop_file_agrees_with_itself(cid, rule):
    jobs = rule["schedule"]
    kinds = [j["category"] for j in jobs]
    for needed in ("land_preparation", "sowing", "harvest", "selling"):
        assert kinds.count(needed) == 1, needed
    assert "seed_quantity" in kinds or "nursery" in kinds
    assert [j["day_offset"] for j in jobs] == sorted(j["day_offset"] for j in jobs)
    assert next(j["day_offset"] for j in jobs if j["category"] == "harvest") == rule["duration_days"]
    for job in jobs:
        for words in (job["title"], job["description"]):
            assert all(words[lang].strip() for lang in ("en", "gu", "hi")) and "\ufffd" not in str(words)
            assert re.search("[઀-૿]", words["gu"]) and re.search("[ऀ-ॿ]", words["hi"])

    rules = [j.get("quantity_rule") or {} for j in jobs]
    share = lambda key: sum(r.get(key, 0) for r in rules)
    npk = rule["fertilizer_rdf_kg_per_ha"]
    assert share("n_fraction") == pytest.approx(1, abs=0.02)
    assert share("p_fraction") == 1 and (share("k_fraction") == 1 or not npk["k"] or cid in ("tomato", "cotton"))
    assert sum(r["per_ha"] for r in rules if r.get("type") == "fym") == npk["fym_tonnes"] * 1000
    assert [r["per_ha"] for r in rules if r.get("type") == "seed"] == [rule["seed_rate_kg_per_ha"]]

    waterings = [r["per_ha_mm"] for r in rules if r.get("type") == "water_mm"]
    assert rule["irrigation_count"] == len(waterings) and sum(waterings) <= rule["water_need_mm"] * 1.05
    y = rule["yield_qtl_per_ha"]
    assert 0 < y["low"] < y["expected"] < y["high"]
    cost = rule["cost_estimate_inr_per_ha"]
    assert cost["total"] == sum(v for k, v in cost.items() if k not in ("total", "note"))


def test_summer_and_monsoon_crops_get_their_own_plan():
    bajra = load_crop("bajra")
    monsoon, summer = for_sowing(bajra, date(2027, 7, 1)), for_sowing(bajra, date(2027, 2, 20))
    assert summer["yield_qtl_per_ha"]["expected"] > monsoon["yield_qtl_per_ha"]["expected"]
    assert summer["irrigation_count"] == 10 and monsoon["irrigation_count"] == 2
    assert usual_sowing_months(bajra) == (2, 3, 6, 7)
    _, jobs = generate_plan_tasks(summer, date(2027, 2, 20), 1)
    assert sum(j["category"] == "watering" for j in jobs) == 10


def test_wrong_month_is_said_and_unknown_facts_are_left_out():
    fit = lambda month: evaluate_crop_fit(load_crop("cumin"), 1, "loamy", "medium", soil_test={"ph": 7.5}, sowing_date=date(2026, month, 5))
    codes = [n["code"] for n in fit(11)["fit_notes"]]
    assert "season_ok" in codes and "ph_ok" not in codes and "heat" not in codes  # no source gives these for cumin
    assert "season_bad" in [n["code"] for n in fit(1)["fit_notes"]]


def test_a_low_price_is_part_of_a_bad_season():
    onion = load_crop("onion")
    usual = evaluate_crop_fit(onion, 1, "loamy", "high", price_per_qtl=1400)
    swings = evaluate_crop_fit(onion, 1, "loamy", "high", price_per_qtl=1400, price_range=(500, 2500))
    assert swings["profit_range_inr"]["expected"] == usual["profit_range_inr"]["expected"]
    assert swings["profit_range_inr"]["low"] < usual["profit_range_inr"]["low"]
    assert swings["profit_range_inr"]["high"] > usual["profit_range_inr"]["high"]


def test_seed_text_names_the_treatment_of_that_crop():
    text = lambda cid: next(j["quantity_text"] for j in generate_plan_tasks(load_crop(cid), date(2026, 11, 10), 1)[1] if j["quantity_breakdown"].get("seed_kg"))
    assert text("potato") == "2750 kg healthy seed potatoes"
    assert "Trichoderma 6 g/kg" in text("mustard") and "Trichoderma 4 g/kg" in text("wheat")


def test_every_crop_has_leaf_advice():
    crops = {c for t in load_treatments() for c in t["crops"]}
    assert crops >= set(CROPS)


def test_the_app_and_the_server_know_the_same_crops():
    text = WEB_CROPS.read_text(encoding="utf-8")
    names = {m[0]: m[1:] for m in re.findall(r"^  (\w+): \{ en: '([^']+)', gu: '([^']+)', hi: '([^']+)' \},$", text, re.M)}
    assert names == {cid: tuple(c["name"][lang] for lang in ("en", "gu", "hi")) for cid, c in price_crops().items()}
    plans = re.search(r"PLAN_CROPS = \[(.*?)\]", text, re.S).group(1)
    assert set(re.findall(r"'(\w+)'", plans)) == set(CROPS)
