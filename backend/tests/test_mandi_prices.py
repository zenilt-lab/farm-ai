import time
from datetime import timedelta

import httpx
import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import MandiPrice
from app.services import market_service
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


def test_market_places():
    def near(spot, lat, lon):
        return spot and abs(spot[0] - lat) < 0.15 and abs(spot[1] - lon) < 0.15

    assert near(locate_market("Gujarat", "Rajkot", "Gondal(Veg.market Gondal) APMC"), 21.96, 70.80)
    assert near(locate_market("Gujarat", "Gir Somnath", "Una APMC"), 20.82, 71.04)
    assert near(locate_market("Gujarat", "Bhavnagar", "Taleja APMC"), 21.35, 72.03)
    assert locate_market("Nowhere", "Nothing", "None APMC") is None
