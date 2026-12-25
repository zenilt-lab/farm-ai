import time
from datetime import timedelta

import httpx
import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import MandiPrice
from app.services import market_service, price_talk
from app.services.formatting import today_in_india
from app.services.places import locate_market
from tests.test_farmer_basics import API, client, demo  # noqa: F401


def record(market, price, day, commodity="Wheat", district="Rajkot", state="Gujarat"):
    return {"state": state, "district": district, "market": market, "commodity": commodity, "variety": "x",
            "arrival_date": day.strftime("%d/%m/%Y"), "min_price": price - 50, "max_price": price + 50, "modal_price": price}


@pytest.fixture
def government(monkeypatch):
    """A pretend government server. Change .records or .down to change its answer."""
    class Server:
        records, down, calls = [], False, 0

    def get(url, params, headers, timeout):
        Server.calls += 1
        if Server.down:
            raise httpx.ReadTimeout("no answer")
        rows = [r for r in Server.records if r["commodity"].startswith(params["filters[commodity]"])]
        return httpx.Response(200, json={"records": rows}, request=httpx.Request("GET", url))

    monkeypatch.setattr(settings, "DATA_GOV_IN_API_KEY", "test-key")
    monkeypatch.setattr(market_service.httpx, "get", get)
    monkeypatch.setattr(market_service, "_next_refresh", 0.0)
    yield Server
    with SessionLocal() as db:
        db.query(MandiPrice).filter(MandiPrice.is_sample.is_(False)).delete()
        db.commit()


def sell(client, headers, farm_id, crop="wheat"):
    return client.get(f"{API}/farms/{farm_id}/harvest-estimate?area_ha=1&crop_id={crop}", headers=headers).json()


def test_real_prices_near_the_farm_replace_samples(client, government):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    government.records = [
        record("Rajkot APMC", 3000, today), record("Rajkot APMC", 3100, today), record("Rajkot APMC", 3040, today),
        record("Upleta APMC", 2900, today), record("Rajkot APMC", 9999, today, commodity="Wheat Atta"),
        record("Sidhi APMC", 9000, today, district="Sidhi", state="Madhya Pradesh"),
        {**record("Broken APMC", 1, today), "modal_price": "NA"},
    ]
    est = sell(client, headers, farm_id)
    assert [m["mandi_name"] for m in est["mandis"]] == ["Rajkot APMC", "Upleta APMC"]
    best = est["mandis"][0]
    assert best["modal_price_inr_per_qtl"] == 3040 and not best["is_sample"] and best["price_date"] == str(today)
    assert 30 < best["distance_km"] < 70
    assert est["income_range_inr"]["gross_expected"] == round(
        est["yield_qtl_range"]["expected"] * sum(m["net_price_inr_per_qtl"] for m in est["mandis"]) / 2
    )
    # no real cotton price today: still a labelled sample
    assert all(m["is_sample"] for m in sell(client, headers, farm_id, "cotton")["mandis"])
    # the crop page shows the same profit
    recs = client.get(f"{API}/crops/recommendations?farm_id={farm_id}&area_ha=1", headers=headers).json()["all_options"]
    wheat = next(c for c in recs if c["crop_id"] == "wheat")
    assert abs(wheat["profit_range_inr"]["expected"] - est["income_range_inr"]["net_expected"]) <= 1


def test_government_server_is_asked_rarely_and_may_be_down(client, government, monkeypatch, caplog):
    _, headers, farm_id = demo(client)
    yesterday = today_in_india() - timedelta(days=1)
    government.records = [record("Rajkot APMC", 3000, yesterday)]
    sell(client, headers, farm_id)
    asked = government.calls
    sell(client, headers, farm_id)
    assert government.calls == asked, "saved prices are used in between"
    government.down = True
    monkeypatch.setattr(market_service, "_next_refresh", 0.0)
    est = sell(client, headers, farm_id)
    assert est["mandis"][0]["price_date"] == str(yesterday), "the last real price stays, with its date"
    assert "test-key" not in caplog.text


def test_saved_prices_show_at_once_and_update_behind(client, government, monkeypatch):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    government.records = [record("Rajkot APMC", 3000, today)]
    sell(client, headers, farm_id)
    government.records = [record("Rajkot APMC", 3500, today)]
    monkeypatch.setattr(market_service, "_next_refresh", 0.0)
    assert sell(client, headers, farm_id)["mandis"][0]["modal_price_inr_per_qtl"] == 3000
    for _ in range(50):
        if sell(client, headers, farm_id)["mandis"][0]["modal_price_inr_per_qtl"] == 3500:
            return
        time.sleep(0.05)
    raise AssertionError("the new price never arrived")



def test_half_filled_government_list_loses_no_market(client, government, monkeypatch):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    government.records = [record("Rajkot APMC", 3000, today), record("Upleta APMC", 2900, today)]
    sell(client, headers, farm_id)
    government.records = [record("Upleta APMC", 2950, today)]
    monkeypatch.setattr(market_service, "_next_refresh", 0.0)
    with SessionLocal() as db:
        market_service.refresh_live_prices(db)
    prices = {m["mandi_name"]: m["modal_price_inr_per_qtl"] for m in sell(client, headers, farm_id)["mandis"]}
    assert prices == {"Rajkot APMC": 3000, "Upleta APMC": 2950}


def ask(client, headers, farm_id, message, language="en", asked=None):
    body = {"farm_id": farm_id, "message": message, "language": language, "asked": asked}
    res = client.post(f"{API}/assistant/ask", json=body, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def market_day(far_price, far_days_ago=0):
    """Three markets near the demo farm in Gondal, and one far away in Palanpur"""
    today = today_in_india()
    return [
        record("Gondal APMC", 7000, today, "Cotton"), record("Rajkot APMC", 7300, today, "Cotton"),
        record("Jetpur APMC", 6900, today, "Cotton"),
        record("Palanpur APMC", far_price, today - timedelta(days=far_days_ago), "Cotton", district="Banaskantha"),
    ]


@pytest.mark.parametrize("price, days_ago, shown", [(8500, 0, True), (7600, 0, False), (20000, 0, False), (8500, 4, False)])
def test_far_market_only_if_it_pays_clearly_more(client, government, price, days_ago, shown):
    _, headers, farm_id = demo(client)
    government.records = market_day(price, days_ago)
    est = sell(client, headers, farm_id, "cotton")
    assert [m["mandi_name"] for m in est["local_mandis"]] == ["Rajkot APMC", "Gondal APMC", "Jetpur APMC"]
    far = est["far_mandi"]
    assert (far is not None) == shown
    if shown:
        assert far["gain_inr_per_qtl"] == far["net_price_inr_per_qtl"] - est["local_mandis"][0]["net_price_inr_per_qtl"] > 300
    reply = ask(client, headers, farm_id, "Where should I sell cotton?")["reply"]
    assert reply.startswith("Sell Cotton at Rajkot") and ("Palanpur" in reply) == shown


def test_almost_equal_prices_send_the_farmer_to_the_closer_market(client, government):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    government.records = [record("Gondal APMC", 7000, today, "Cotton"), record("Rajkot APMC", 7110, today, "Cotton")]
    local = sell(client, headers, farm_id, "cotton")["local_mandis"]
    assert local[0]["mandi_name"] == "Gondal APMC" and local[1]["net_price_inr_per_qtl"] > local[0]["net_price_inr_per_qtl"]
    assert ask(client, headers, farm_id, "Where should I sell cotton?")["reply"].startswith("Sell Cotton at Gondal")


def test_helper_asks_which_crop_then_answers_from_the_farm(client, government):
    _, headers, farm_id = demo(client)
    government.records = market_day(7000)
    for question, language, answer in (
        ("What is the price?", "en", "Cotton"), ("ભાવ શું છે?", "gu", "કપાસ"), ("भाव क्या है?", "hi", "कपास"),
        ("ક્યાં વેચું?", "gu", "કપાસ"), ("कहां बेचूं?", "hi", "कपास"),
    ):
        first = ask(client, headers, farm_id, question, language)
        assert len(first["choices"]) == 4 and answer in " ".join(first["choices"]) and "₹" not in first["reply"]
        second = ask(client, headers, farm_id, answer, language, first["asked"])
        assert "Rajkot" in second["reply"] and "₹" in second["reply"] and "choices" not in second
    # an older app sends only the crop name
    assert "₹7,300" in ask(client, headers, farm_id, "cotton")["reply"]
    # the farmer may change the subject instead
    assert "°C" in ask(client, headers, farm_id, "Will it rain?", asked={"wants": "price"})["reply"]
    for other in ("What is the price of urea?", "ભાવનગર માં વરસાદ આવશે?", "Where is the cotton leaf disease from?"):
        assert "choices" not in ask(client, headers, farm_id, other) and "₹" not in ask(client, headers, farm_id, other)["reply"]


def test_helper_uses_the_place_the_farmer_names(client, government, monkeypatch):
    _, headers, farm_id = demo(client)
    government.records = market_day(7000)
    heard = {}

    async def understand(prompt, seconds):
        return heard

    monkeypatch.setattr(price_talk, "call_structured_ai", understand)
    heard.update(wants="price", crop=None, place="Palanpoor")
    first = ask(client, headers, farm_id, "What is the price in Palanpur?")
    assert first["asked"] == {"wants": "price", "place": "Palanpoor"}
    assert "Palanpur: ₹7,000" in ask(client, headers, farm_id, "Cotton", asked=first["asked"])["reply"]
    heard.update(crop="cotton", place="Delhi")
    reply = ask(client, headers, farm_id, "price of kotan in Delhi")["reply"]
    assert "no Cotton price from Delhi" in reply and "Rajkot ₹7,300" in reply
    heard.update(crop="another", place=None)
    assert ask(client, headers, farm_id, "price of onion")["reply"].startswith("I only have prices for")


def test_road_goes_around_the_gulf():
    rajkot, mumbai, gondal = (22.30, 70.80), (19.08, 72.88), (21.96, 70.80)
    assert 650 < market_service.road_km(rajkot, mumbai) == market_service.road_km(mumbai, rajkot) < 800
    assert 40 < market_service.road_km(rajkot, gondal) < 60


def test_market_places():
    def near(spot, lat, lon):
        return spot and abs(spot[0] - lat) < 0.15 and abs(spot[1] - lon) < 0.15

    assert near(locate_market("Gujarat", "Rajkot", "Gondal(Veg.market Gondal) APMC"), 21.96, 70.80)
    assert near(locate_market("Gujarat", "Gir Somnath", "Una APMC"), 20.82, 71.04)
    assert near(locate_market("Gujarat", "Bhavnagar", "Taleja APMC"), 21.35, 72.03)
    assert locate_market("Nowhere", "Nothing", "None APMC") is None
