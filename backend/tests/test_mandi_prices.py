import time
from datetime import date, timedelta

import httpx
import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import MandiPrice, PriceMonth
from app.services import market_service, price_feed, price_history, price_talk
from app.services.formatting import today_in_india
from app.services.places import locate_market
from tests.test_farmer_basics import API, client, demo  # noqa: F401


def record(market, price, day, commodity="Wheat", district="Rajkot", state="Gujarat"):
    return {"state": state, "district": district, "market": market, "commodity": commodity, "variety": "x",
            "arrival_date": day.strftime("%d/%m/%Y"), "min_price": price - 50, "max_price": price + 50, "modal_price": price}


@pytest.fixture
def government(monkeypatch):
    """A pretend government server with both lists. Change .records or .down to change its answer."""
    class Server:
        records, down, calls = [], False, 0

    def get(url, params, headers, timeout):
        Server.calls += 1
        if Server.down:
            raise httpx.ReadTimeout("no answer")
        wanted = {k[8:-1].lower(): v for k, v in params.items() if k.startswith("filters")}
        rows = [r for r in Server.records if all(r[k] == v for k, v in wanted.items())]
        if url == price_feed.DAILY_URL:  # this list writes its columns another way, and does not have today yet
            rows = [{k.title(): v for k, v in r.items()} for r in rows if r["arrival_date"] != today_in_india().strftime("%d/%m/%Y")]
        else:
            rows = [r for r in rows if r["arrival_date"] == today_in_india().strftime("%d/%m/%Y")]
        return httpx.Response(200, json={"records": rows[params["offset"]:][: params["limit"]]}, request=httpx.Request("GET", url))

    monkeypatch.setattr(settings, "DATA_GOV_IN_API_KEY", "test-key")
    monkeypatch.setattr(price_feed.httpx, "get", get)
    monkeypatch.setattr(price_feed, "add_finished_months", lambda _db: None)
    monkeypatch.setattr(price_feed, "_next_refresh", 0.0)
    yield Server
    settle()
    with SessionLocal() as db:
        db.query(MandiPrice).filter(MandiPrice.is_sample.is_(False)).delete()
        db.commit()


def settle():
    """Waits until the background update is over."""
    for _ in range(100):
        if price_feed._lock.acquire(blocking=False):
            price_feed._lock.release()
            return
        time.sleep(0.02)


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
    time.sleep(0.1)
    settle()
    asked = government.calls
    sell(client, headers, farm_id)
    assert government.calls == asked, "saved prices are used in between"
    government.down = True
    monkeypatch.setattr(price_feed, "_next_refresh", 0.0)
    est = sell(client, headers, farm_id)
    assert est["mandis"][0]["price_date"] == str(yesterday), "the last real price stays, with its date"
    assert "test-key" not in caplog.text


def test_saved_prices_show_at_once_and_update_behind(client, government, monkeypatch):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    government.records = [record("Rajkot APMC", 3000, today)]
    sell(client, headers, farm_id)
    government.records = [record("Rajkot APMC", 3500, today)]
    monkeypatch.setattr(price_feed, "_next_refresh", 0.0)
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
    monkeypatch.setattr(price_feed, "_next_refresh", 0.0)
    with SessionLocal() as db:
        price_feed.refresh_india(db)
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
        assert len(first["choices"]) == 8 and answer in " ".join(first["choices"]) and "₹" not in first["reply"]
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
    assert ask(client, headers, farm_id, "price of dragon fruit")["reply"].startswith("I do not have the price of that crop")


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


def test_a_typing_mistake_is_not_a_price(client, government):
    _, headers, farm_id = demo(client)
    today = today_in_india()
    good = [record(f"{town} APMC", 7000 + i, today, "Cotton") for i, town in enumerate(("Gondal", "Rajkot", "Jetpur", "Upleta", "Dhoraji"))]
    government.records = [*good, record("Jasdan APMC", 1400, today, "Cotton")]  # the price for 20 kg
    assert "Jasdan APMC" not in {m["mandi_name"] for m in sell(client, headers, farm_id, "cotton")["mandis"]}


def test_a_crop_with_prices_only(client, government):
    _, headers, farm_id = demo(client)
    government.records = [record("Rajkot APMC", 1500, today_in_india(), "Brinjal")]
    est = sell(client, headers, farm_id, "brinjal")
    assert est["local_mandis"][0]["modal_price_inr_per_qtl"] == 1500 and "income_range_inr" not in est
    assert len(est["price_history"]["usual"]) == 12
    assert "₹1,500" in ask(client, headers, farm_id, "રીંગણનો ભાવ શું છે?", "gu")["reply"]
    assert client.get(f"{API}/farms/{farm_id}/harvest-estimate?crop_id=gold", headers=headers).status_code == 404


def test_old_spelling_and_yesterdays_list(client, government):
    _, headers, farm_id = demo(client)
    yesterday = today_in_india() - timedelta(days=1)
    government.records = [record("Rajkot APMC", 7200, yesterday, "Green Gram (Moong)(Whole)"), record("Rajkot APMC", 9000, yesterday, "Green Gram Dal(Moong Dal)")]
    best = sell(client, headers, farm_id, "moong")["local_mandis"][0]
    assert best["modal_price_inr_per_qtl"] == 7200 and best["price_date"] == str(yesterday)


def test_price_at_harvest():
    year = today_in_india().year + 1
    prices = {f"{y}-{m:02d}": (4000 if m == 7 else 1000) for y in range(year - 5, year) for m in range(1, 13)}
    july = date(year, 7, 15) if (date(year, 7, 15) - today_in_india()).days > 40 else date(year + 1, 7, 15)
    assert price_history.harvest_price(prices, "tomato", 1000, july)["price"] == 2000  # between today and a usual July
    assert price_history.harvest_price(prices, "wheat", 1000, july)["price"] == 1000  # today's price is the best guess
    assert price_history.harvest_price(prices, "tomato", 1000, today_in_india())["price"] == 1000
    guess = price_history.harvest_price(prices, "tomato", 1000, july)
    assert guess["low"] < guess["price"] < guess["high"]
    shown = price_history.history_of(prices)
    assert shown["dear_month"] == 7 and shown["usual"][6] == 4000 and len(shown["recent"]) == 12


def test_real_history_is_whole():
    for crop_id in price_history.price_crops():
        months = price_history._bundled()[crop_id]["months"]
        assert len(months) >= 24 and all(100 < p < 60000 for p in months.values()), crop_id


def test_finished_months_join_the_history(client, monkeypatch):
    monkeypatch.setattr(price_feed, "today_in_india", lambda: date(2027, 2, 3))
    monkeypatch.setattr(price_feed, "last_bundled_month", lambda: "2026-11")
    price = lambda p: {"day": date(2026, 12, 3), "low": p, "modal": p, "high": p}  # noqa: E731
    markets = {("onion", "Gujarat", "Rajkot", "A"): price(1000), ("onion", "Gujarat", "Rajkot", "B"): price(2000), ("castor", "Gujarat", "Rajkot", "A"): price(6000)}
    monkeypatch.setattr(price_feed, "_download", lambda *_a, **_k: markets)
    with SessionLocal() as db:
        try:
            price_feed.add_finished_months(db)
            saved = {(m.crop_id, m.month): m.price_inr_per_qtl for m in db.query(PriceMonth)}
            assert saved == {("onion", "2026-12"): 1500, ("onion", "2027-01"): 1500}  # one market is too few for castor
            assert list(price_history.monthly_prices(db, "onion"))[-1] == "2027-01"
        finally:
            db.query(PriceMonth).delete()
            db.commit()


@pytest.mark.parametrize("said,crops", [
    ("મગફળીનો ભાવ શું છે", ["groundnut"]), ("મગનો ભાવ", ["moong"]), ("તલ વેચવા છે", ["sesame"]), ("તલાટી ક્યાં છે", []),
    ("मूंगफली का भाव", ["groundnut"]), ("मूंग का भाव", ["moong"]), ("आमदनी कितनी", []), ("कपास और जीरा", ["cotton", "cumin"]),
    ("cotton seed price", []), ("red chilli price", ["dry_chilli"]), ("price of 5 grams", []), ("total price today", []), ("sweet potato", []),
])
def test_crops_are_heard_in_three_languages(said, crops):
    assert price_talk.crops_heard(said) == crops
