"""Run: DEV_LOGIN=true python -m pytest -q   (from the backend folder)"""

import os

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test.db"
os.environ["DEV_LOGIN"] = "true"
os.environ["PI_API_KEY"] = "test-key"
if os.path.exists("test.db"):
    os.remove("test.db")

from fastapi.testclient import TestClient  # noqa: E402

from app import pi_client  # noqa: E402
from app.combat import rooms  # noqa: E402
from app.combat.bot_ai import BotController  # noqa: E402
from app.combat.engine import CombatMatch  # noqa: E402
from app.combat.fighter import FighterStats, Personality  # noqa: E402
from app.main import app  # noqa: E402

rooms.COUNTDOWN = 0


def fighter(p: int) -> FighterStats:
    return FighterStats(1, "A", Personality(p), 30, 30, 30, 30)


def test_bot_vs_bot_finishes():
    m = CombatMatch(fighter(0), fighter(2), seed=1)
    bots = [BotController(m, 0, 1), BotController(m, 1, 2)]
    while not m.over:
        for b in bots:
            b.update()
        m.tick(50)
    assert m.winner in (0, 1) and m.win_reason


def test_autoclicker_loses():
    """Spamming light attacks every tick must not beat a defensive AI."""
    wins = 0
    for seed in range(10):
        m = CombatMatch(fighter(0), fighter(1), seed=seed)
        bot = BotController(m, 1, seed)
        while not m.over:
            m.input_attack(0, "light")
            bot.update()
            m.tick(50)
        wins += m.winner == 0
    assert wins <= 3


def _login(c: TestClient, name: str) -> dict:
    r = c.post("/auth/dev-login", json={"username": name})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}, r.json()


def test_full_flow(monkeypatch):
    with TestClient(app) as c:
        h, body = _login(c, "alice")
        uid = body["user"]["uid"]
        token = h["Authorization"].split()[1]

        # recruit, slot limit
        r = c.post("/agents", json={"name": "Blaze", "personality": 0, "avatar": "volt"}, headers=h)
        assert r.json()["avatar"] == "volt"
        assert r.status_code == 200 and r.json()["active"]
        assert c.post("/agents", json={"name": "Two", "personality": 1}, headers=h).status_code == 400

        # daily + train
        assert c.post("/me/daily", headers=h).json()["reward"] == 60
        assert c.post("/me/daily", headers=h).status_code == 400
        aid = r.json()["id"]
        r = c.post(f"/agents/{aid}/train", json={"stat": "speed", "times": 2}, headers=h)
        assert r.status_code == 200 and r.json()["agent"]["speed"] == 37

        # buy gear with a mocked Pi payment
        pay = {
            "identifier": "pay1", "user_uid": uid, "amount": 1.0, "direction": "user_to_app",
            "metadata": {"item": "volt_gauntlets"}, "status": {"developer_completed": False},
        }
        calls = []

        async def get_payment(pid):
            return pay

        async def approve(pid):
            calls.append(("approve", pid))
            return {}

        async def complete(pid, txid):
            calls.append(("complete", pid, txid))
            return {}

        monkeypatch.setattr(pi_client, "get_payment", get_payment)
        monkeypatch.setattr(pi_client, "approve", approve)
        monkeypatch.setattr(pi_client, "complete", complete)

        assert c.post("/payments/approve", json={"payment_id": "pay1"}, headers=h).status_code == 200
        assert c.post("/payments/complete", json={"payment_id": "pay1", "txid": "tx1"}, headers=h).status_code == 200
        # completing twice never grants twice
        assert c.post("/payments/complete", json={"payment_id": "pay1", "txid": "tx1"}, headers=h).json()["already"]
        assert [x[0] for x in calls] == ["approve", "complete"]

        # wrong price is rejected
        pay2 = dict(pay, identifier="pay2", amount=0.01, metadata={"item": "reflex_chip"})

        async def get_payment2(pid):
            return pay2

        monkeypatch.setattr(pi_client, "get_payment", get_payment2)
        assert c.post("/payments/approve", json={"payment_id": "pay2"}, headers=h).status_code == 400

        assert c.post(f"/agents/{aid}/avatar", json={"avatar": "nova"}, headers=h).json()["avatar"] == "nova"
        assert c.post(f"/agents/{aid}/equip", json={"gear_key": "volt_gauntlets"}, headers=h).json()["gear_key"] == "volt_gauntlets"

        # a real (fast-forwarded) bot fight over the websocket, ended by forfeit
        with c.websocket_connect(f"/ws/fight?token={token}&mode=bot") as ws:
            assert ws.receive_json()["type"] == "start"
            ws.send_json({"a": "light"})
            msg = ws.receive_json()
            while msg["type"] != "state":
                msg = ws.receive_json()
            ws.send_json({"a": "forfeit"})
            while msg["type"] != "result":
                msg = ws.receive_json()
            assert msg["winner"] == 1 and msg["rewards"]["points"] == 0

        hist = c.get("/matches", headers=h).json()
        assert hist and hist[0]["reason"] == "forfeit"
        assert c.get("/ranks").json()[0]["username"] == "alice"
