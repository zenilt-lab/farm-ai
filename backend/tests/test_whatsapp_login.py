"""Sign in with a WhatsApp code: only the person who holds the phone gets in."""

import base64
import hashlib
import uuid

import pytest

from app.config import settings
from app.database import SessionLocal
from app.models import WhatsAppGateway
from app.services import whatsapp
from app.services.phones import india_mobile
from app.services.whatsapp import WhatsAppProblem
from tests.test_farmer_basics import API, client, demo  # noqa: F401

WA = f"{API}/auth/whatsapp"
CODE = "482913"


def new_number():
    return f"8{uuid.uuid4().int % 10**9:09d}"


def bearer(session):
    return {"Authorization": f"Bearer {session['access_token']}"}


@pytest.fixture
def gate(client, monkeypatch):  # noqa: F811
    """A pretend gateway that sends one code and accepts it once."""
    db = SessionLocal()
    db.query(WhatsAppGateway).delete()
    db.add(WhatsAppGateway(id=1, instance="test-copy-1", url="http://gateway.test", api_key="k", linked=True))
    db.commit()
    waiting = {}

    def send(_target, mobile):
        waiting[mobile] = CODE
        return 300

    def check(_target, mobile, code):
        if mobile not in waiting:
            raise WhatsAppProblem("code_expired", 400)
        if waiting[mobile] != code:
            raise WhatsAppProblem("wrong_code", 400)
        del waiting[mobile]

    monkeypatch.setattr(whatsapp, "send_code", send)
    monkeypatch.setattr(whatsapp, "check_code", check)
    monkeypatch.setattr(whatsapp, "wake", lambda _url: None)
    whatsapp._sent.clear()
    yield client
    db.query(WhatsAppGateway).delete()
    db.commit()
    db.close()


def proved(gate, phone):
    assert gate.post(f"{WA}/start", json={"phone": phone}).status_code == 200
    res = gate.post(f"{WA}/verify", json={"phone": phone, "code": CODE})
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize("typed", ["9825012345", "+91 98250 12345", "098250-12345", "91 9825012345"])
def test_one_number_typed_in_many_ways(typed):
    assert india_mobile(typed) == "9825012345"


@pytest.mark.parametrize("typed", ["12345", "1234567890", "+1 415 555 0100 99", "", "98250123456"])
def test_other_numbers_are_refused(typed):
    assert india_mobile(typed) is None


def test_new_person_signs_up_with_a_code_and_a_name(gate):
    phone = new_number()
    first = proved(gate, f"+91 {phone[:5]} {phone[5:]}")
    assert first["session"] is None
    session = gate.post(f"{WA}/finish", json={"ticket": first["ticket"], "name": "Asha", "language": "gu"}).json()
    assert session["user"]["phone"] == phone and session["user"]["language"] == "gu"
    assert gate.get(f"{API}/auth/me", headers=bearer(session)).status_code == 200
    again = proved(gate, phone)
    assert again["session"]["user"]["id"] == session["user"]["id"] and not again["old_password_off"]
    # No password was made, so nobody can sign in with one
    for guess in ("none", "", "secret1"):
        assert gate.post(f"{API}/auth/login", json={"phone": phone, "password": guess}).status_code in (401, 422)


def test_wrong_code_and_used_code_do_not_sign_in(gate):
    phone = new_number()
    gate.post(f"{WA}/start", json={"phone": phone})
    wrong = gate.post(f"{WA}/verify", json={"phone": phone, "code": "111111"})
    assert (wrong.status_code, wrong.json()["detail"]) == (400, "wrong_code")
    assert gate.post(f"{WA}/verify", json={"phone": phone, "code": CODE}).status_code == 200
    used = gate.post(f"{WA}/verify", json={"phone": phone, "code": CODE})
    assert (used.status_code, used.json()["detail"]) == (400, "code_expired")


def test_ticket_is_not_a_sign_in_and_a_sign_in_is_not_a_ticket(gate):
    first = proved(gate, new_number())
    assert gate.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {first['ticket']}"}).status_code == 401
    session = gate.post(f"{WA}/finish", json={"ticket": first["ticket"], "name": "Asha"}).json()
    for bad in (session["access_token"], "x.y.z", ""):
        assert gate.post(f"{WA}/finish", json={"ticket": bad, "name": "Thief"}).status_code == 400
        assert gate.post(f"{WA}/password", json={"ticket": bad, "password": "secret9"}).status_code == 400


def test_owner_of_the_phone_takes_an_account_made_by_someone_else(gate, monkeypatch):
    phone = new_number()
    stranger = gate.post(f"{API}/auth/register", json={"name": "Someone", "phone": f"+91 {phone}", "password": "secret1"}).json()
    later = whatsapp.time.time() + 5
    monkeypatch.setattr("app.routers.whatsapp.time.time", lambda: later)
    owner = proved(gate, phone)
    assert owner["session"]["user"]["id"] == stranger["user"]["id"]  # farms made before stay
    assert owner["old_password_off"] and owner["ask_password"]
    assert gate.get(f"{API}/auth/me", headers=bearer(stranger)).status_code == 401
    assert gate.post(f"{API}/auth/login", json={"phone": phone, "password": "secret1"}).status_code == 401


def test_forgotten_password_is_replaced(gate):
    phone = new_number()
    gate.post(f"{API}/auth/register", json={"name": "Asha", "phone": phone, "password": "secret1"})
    ticket = proved(gate, phone)["ticket"]
    session = gate.post(f"{WA}/password", json={"ticket": ticket, "password": "secret2"})
    assert session.status_code == 200 and gate.get(f"{API}/auth/me", headers=bearer(session.json())).status_code == 200
    assert gate.post(f"{API}/auth/login", json={"phone": f"+91{phone}", "password": "secret2"}).status_code == 200
    assert gate.post(f"{API}/auth/login", json={"phone": phone, "password": "secret1"}).status_code == 401
    assert not proved(gate, phone)["old_password_off"]  # the second time the password stays
    assert gate.post(f"{API}/auth/login", json={"phone": phone, "password": "secret2"}).status_code == 200


def test_same_number_cannot_register_twice(client):  # noqa: F811
    phone = new_number()
    body = {"name": "Asha", "phone": phone, "password": "secret1"}
    assert client.post(f"{API}/auth/register", json=body).status_code == 201
    assert client.post(f"{API}/auth/register", json=body | {"phone": f"+91 {phone}"}).status_code == 400


def test_codes_are_limited(gate):
    phone = new_number()
    answers = [gate.post(f"{WA}/start", json={"phone": phone}) for _ in range(6)]
    assert [a.status_code for a in answers] == [200] * 5 + [429]
    assert answers[-1].json()["detail"] == "too_many" and int(answers[-1].headers["retry-after"]) > 0
    assert gate.post(f"{WA}/start", json={"phone": "12345"}).json()["detail"] == "bad_number"


def test_hidden_until_a_whatsapp_number_is_connected(gate):
    assert gate.get(f"{API}/auth/options").json() == {"whatsapp": True}
    db = SessionLocal()
    db.get(WhatsAppGateway, 1).linked = False
    db.commit()
    db.close()
    assert gate.get(f"{API}/auth/options").json() == {"whatsapp": False}
    assert gate.post(f"{WA}/start", json={"phone": new_number()}).status_code == 503


def test_only_our_gateway_can_use_its_door(gate, monkeypatch):
    door = f"{API}/whatsapp-gateway"
    monkeypatch.setattr(settings, "WHATSAPP_GATEWAY_HASH", hashlib.sha256(b"real-token").hexdigest())
    ours = {"x-gateway-token": "real-token"}
    body = {"instance": "copy-number-2", "url": "http://new.test", "api_key": "k2", "linked": True, "files": base64.b64encode(b"sealed").decode()}
    for headers in ({}, {"x-gateway-token": "guess"}):
        assert gate.post(f"{door}/claim", json={"instance": "copy-number-2"}, headers=headers).status_code == 404
        assert gate.put(f"{door}/files", json=body, headers=headers).status_code == 404
    assert gate.post(f"{door}/claim", json={"instance": "copy-number-2"}, headers=ours).json() == {"files": ""}
    assert gate.put(f"{door}/files", json=body, headers=ours).status_code == 204
    # A newer copy starts: it gets the files, and the older one may no longer save
    assert gate.post(f"{door}/claim", json={"instance": "copy-number-3"}, headers=ours).json() == {"files": body["files"]}
    assert gate.put(f"{door}/files", json=body, headers=ours).status_code == 409
    monkeypatch.setattr(settings, "WHATSAPP_GATEWAY_HASH", "")
    assert gate.post(f"{door}/claim", json={"instance": "copy-number-4"}, headers={"x-gateway-token": ""}).status_code == 404


class Answer:
    def __init__(self, status, body):
        self.status_code, self.body = status, body

    def json(self):
        return self.body


@pytest.mark.parametrize("status,body,code", [
    (429, {"ok": False, "retryAfter": 41}, "wait"),
    (429, {"ok": False, "error": "Too many OTP requests."}, "unavailable"),
    (400, {"ok": False, "error": "This phone number is not registered on WhatsApp."}, "not_on_whatsapp"),
    (502, {"ok": False, "error": "No active WhatsApp sender"}, "unavailable"),
    (200, {}, "unavailable"),
])
def test_what_the_gateway_says_when_sending(monkeypatch, status, body, code):
    monkeypatch.setattr(whatsapp, "_wait_until_ready", lambda _url: None)
    monkeypatch.setattr(whatsapp.httpx, "post", lambda *_a, **_k: Answer(status, body))
    with pytest.raises(WhatsAppProblem) as problem:
        whatsapp.send_code(("http://g", "k"), "9825012345")
    assert problem.value.code == code


@pytest.mark.parametrize("status,body,code", [
    (400, {"ok": False, "verified": False, "error": "Invalid OTP.", "attemptsLeft": 4}, "wrong_code"),
    (400, {"ok": False, "verified": False, "error": "Invalid OTP.", "attemptsLeft": 0}, "code_expired"),
    (400, {"ok": False, "verified": False, "error": "OTP expired. Request a new one."}, "code_expired"),
    (401, {"ok": False}, "unavailable"),
    (200, {"ok": True}, "unavailable"),
])
def test_what_the_gateway_says_when_checking(monkeypatch, status, body, code):
    monkeypatch.setattr(whatsapp.httpx, "post", lambda *_a, **_k: Answer(status, body))
    with pytest.raises(WhatsAppProblem) as problem:
        whatsapp.check_code(("http://g", "k"), "9825012345", "123456")
    assert problem.value.code == code
