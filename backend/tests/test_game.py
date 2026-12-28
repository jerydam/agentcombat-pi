"""Run: DEV_LOGIN=true python -m pytest -q   (from the backend folder)"""

import os
import time

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./test.db"
os.environ["DEV_LOGIN"] = "true"
os.environ["PI_API_KEY"] = "test-key"
os.environ["PI_API_KEY_MAINNET"] = "main-key"
if os.path.exists("test.db"):
    os.remove("test.db")

from fastapi.testclient import TestClient  # noqa: E402

from app import pi_client  # noqa: E402
from app.combat import rooms  # noqa: E402
from app.combat.bot_ai import BotController  # noqa: E402
from app.combat.engine import TUNING, CombatMatch  # noqa: E402
from app.combat.fighter import FighterStats, Personality  # noqa: E402
from app.main import app  # noqa: E402

rooms.COUNTDOWN = 0
MOVES = ("light", "defend", "skill", "heavy", "jump", "super")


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


def _until(ws, kind: str, play: bool = False) -> dict:
    """Read until this message, tapping away on the way if asked."""
    n = 0
    while True:
        msg = ws.receive_json()
        assert msg["kind"] != "error" or kind == "error", msg
        if msg["kind"] == kind:
            return msg
        if play and msg["kind"] == "state":
            ws.send_json({"a": MOVES[n % len(MOVES)]})
            n += 1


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
        r = c.post("/agents", json={"name": "Blaze", "personality": 0, "avatar": "av_titan"}, headers=h)
        assert r.json()["avatar"] == "av_titan"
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

        async def get_payment(pid, account):
            return pay

        async def approve(pid, account):
            calls.append(("approve", pid))
            return {}

        async def complete(pid, txid, account):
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

        async def get_payment2(pid, account):
            return pay2

        monkeypatch.setattr(pi_client, "get_payment", get_payment2)
        assert c.post("/payments/approve", json={"payment_id": "pay2"}, headers=h).status_code == 400

        assert c.post(f"/agents/{aid}/avatar", json={"avatar": "av_kensei"}, headers=h).json()["avatar"] == "av_kensei"
        assert c.post(f"/agents/{aid}/avatar", json={"avatar": "av_seraph"}, headers=h).status_code == 400
        assert c.post(f"/agents/{aid}/equip", json={"gear_key": "volt_gauntlets"}, headers=h).json()["gear_key"] == "volt_gauntlets"

        # a real (fast-forwarded) bot fight over the websocket, ended by forfeit
        with c.websocket_connect(f"/ws/fight?token={token}&mode=bot") as ws:
            assert _until(ws, "matched")["me"]["skin"] == "av_kensei"
            assert _until(ws, "state")["fighters"][0]["hp"] > 0
            ws.send_json({"a": "forfeit"})
            msg = _until(ws, "result")
            assert not msg["won"] and msg["reward"]["points"] == 0

        hist = c.get("/matches", headers=h).json()
        assert hist and hist[0]["reason"] == "forfeit"
        assert c.get("/ranks").json()[0]["username"] == "alice"


def _player(c: TestClient, name: str, fighter: str = "av_voltex") -> tuple[dict, str]:
    h, _ = _login(c, name)
    r = c.post("/agents", json={"name": name.title(), "personality": 2, "avatar": fighter}, headers=h)
    assert r.status_code == 200, r.text
    return h, h["Authorization"].split()[1]


def _mind(c: TestClient, h: dict) -> dict:
    return c.get("/agents", headers=h).json()["agents"][0]["mind"]


def test_fighters_are_unlocked():
    with TestClient(app) as c:
        h, _ = _login(c, "cara")
        paid = {"name": "Vix", "personality": 1, "avatar": "av_toxin"}
        assert c.post("/agents", json=paid, headers=h).status_code == 400
        assert c.post("/shop/redeem", json={"item": "av_toxin"}, headers=h).status_code == 400  # too few points
        assert c.post("/shop/redeem", json={"item": "points_2000"}, headers=h).status_code == 400

        async def give():
            from app.db import SessionLocal
            from app.models import User
            async with SessionLocal() as db:
                (await db.get(User, "dev-cara")).points = 1300
                await db.commit()

        c.portal.call(give)
        assert c.post("/shop/redeem", json={"item": "av_toxin"}, headers=h).json()["user"]["points"] == 100
        assert c.post("/shop/redeem", json={"item": "av_toxin"}, headers=h).status_code == 400  # already owned
        assert c.post("/agents", json=paid, headers=h).json()["avatar"] == "av_toxin"
        shop = {i["key"]: i for i in c.get("/shop", headers=h).json()["items"]}
        assert shop["av_toxin"]["owned"] and not shop["av_seraph"]["owned"] and "av_voltex" not in shop


def test_agent_learns_and_can_be_challenged(monkeypatch):
    monkeypatch.setitem(TUNING, "match_duration_ms", 6_000)
    with TestClient(app) as c:
        h, token = _player(c, "dana")
        h2, token2 = _player(c, "eli", "av_titan")

        # nothing learned yet: no sparring, and nobody can challenge it
        with c.websocket_connect(f"/ws/fight?token={token}&mode=spar") as ws:
            assert "learned" in _until(ws, "error")["message"]
        with c.websocket_connect(f"/ws/fight?token={token2}&mode=rival") as ws:
            _until(ws, "error")

        with c.websocket_connect(f"/ws/fight?token={token}&mode=bot&opponent=av_orion") as ws:
            assert _until(ws, "matched")["opponent"]["skin"] == "av_orion"
            msg = _until(ws, "result", play=True)
        assert msg["lesson"]["fights"] == 1 and msg["reward"]["points"] > 0
        for _ in range(100):  # trains in the background
            if (mind := _mind(c, h))["trained"]:
                break
            time.sleep(0.1)
        assert mind["trained"] and mind["style"]["attacks_per_10s"] > 0

        # its owner can watch it: taps do nothing, and nothing is recorded
        wins = c.get("/me", headers=h).json()
        with c.websocket_connect(f"/ws/fight?token={token}&mode=watch") as ws:
            assert "reward" not in _until(ws, "result", play=True)
        assert c.get("/me", headers=h).json() == wins and _mind(c, h)["fights"] == 1

        # someone else can challenge it while its owner is away
        rival = c.get("/rivals", headers=h2).json()
        assert [r["owner"] for r in rival] == ["dana"] and not c.get("/rivals", headers=h).json()
        with c.websocket_connect(f"/ws/fight?token={token2}&mode=rival&rival={rival[0]['id']}") as ws:
            assert _until(ws, "matched")["opponent"]["username"] == "dana"
            assert _until(ws, "result", play=True)["reward"]["points"] > 0
        mind = _mind(c, h)
        assert mind["held"] + mind["fell"] == 1 and mind["fights"] == 1


def test_pvp_shows_both_players_themselves(monkeypatch):
    monkeypatch.setitem(TUNING, "match_duration_ms", 1_500)
    with TestClient(app) as c:
        _, t1 = _player(c, "finn", "av_titan")
        _, t2 = _player(c, "gail", "av_kensei")
        with c.websocket_connect(f"/ws/fight?token={t1}&mode=pvp") as a:
            _until(a, "queue")
            with c.websocket_connect(f"/ws/fight?token={t2}&mode=pvp") as b:
                ma, mb = _until(a, "matched"), _until(b, "matched")
                assert ma["me"]["username"] == mb["opponent"]["username"] == "finn"
                a.send_json({"a": "light"})
                sa, sb = _until(a, "state"), _until(b, "state")
                assert sa["fighters"][0]["max_hp"] == sb["fighters"][1]["max_hp"]
                assert sa["fighters"][0]["x"] < 500 and sb["fighters"][0]["x"] < 500
                ra, rb = _until(a, "result", play=True), _until(b, "result")
        assert ra["won"] != rb["won"] and ra["scores"] == rb["scores"][::-1]
        assert ra["reward"]["rating_change"] == -rb["reward"]["rating_change"] != 0


def test_leaving_pvp_hands_over_to_the_ai(monkeypatch):
    monkeypatch.setitem(TUNING, "match_duration_ms", 1_500)
    with TestClient(app) as c:
        _, t1 = _player(c, "hugo")
        _, t2 = _player(c, "iris")
        with c.websocket_connect(f"/ws/fight?token={t1}&mode=pvp") as a:
            _until(a, "queue")
            with c.websocket_connect(f"/ws/fight?token={t2}&mode=pvp") as b:
                _until(b, "state")
            _until(a, "opponent_left")
            assert _until(a, "result")["reason"] != "forfeit"


def test_training_needs_no_account():
    with TestClient(app) as c, c.websocket_connect("/ws/fight?mode=train") as ws:
        assert _until(ws, "coach")["id"] == "jump"
        ws.send_json({"a": "jump"})
        assert _until(ws, "coach")["id"] == "light"
        ws.send_json({"a": "forfeit"})
        assert "reward" not in _until(ws, "result")


def test_each_network_uses_its_own_key(monkeypatch):
    """The same Pi user is two accounts, and Test-Pi never pays on Mainnet."""
    payments = {"Key test-key": "t1", "Key main-key": "m1"}  # each app only sees its own
    calls = []

    async def fake_pi(method, path, headers, json=None):
        auth = headers["Authorization"]
        if path == "/v2/me":
            return {"uid": "u1", "username": "jo"}
        pid = path.split("/")[3]
        if payments[auth] != pid:
            raise pi_client.PiError("not found")
        calls.append((auth, path))
        return {"user_uid": "u1", "amount": 1.0, "direction": "user_to_app", "metadata": {"item": "volt_gauntlets"}}

    monkeypatch.setattr(pi_client, "_call", fake_pi)
    with TestClient(app) as c:
        def sign_in(origin):
            r = c.post("/auth/pi", json={"access_token": "x"}, headers={"Origin": origin})
            return {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["user"]["uid"]

        def owned(h):
            return next(i["owned"] for i in c.get("/shop", headers=h).json()["items"] if i["key"] == "volt_gauntlets")

        test, test_id = sign_in("https://agentcombat-pi.vercel.app")
        main, main_id = sign_in("https://agentcombat-arena.vercel.app")
        assert (test_id, main_id) == ("u1", "main:u1")

        # a Test-Pi payment is refused on the Mainnet account, whatever address the request claims
        for origin in ("https://agentcombat-pi.vercel.app", "https://agentcombat-arena.vercel.app"):
            h = main | {"Origin": origin}
            assert c.post("/payments/approve", json={"payment_id": "t1"}, headers=h).status_code == 502
            assert c.post("/payments/complete", json={"payment_id": "t1", "txid": "x"}, headers=h).status_code == 502
        assert not calls and not owned(main)

        for h, pid, key in ((test, "t1", "Key test-key"), (main, "m1", "Key main-key")):
            calls.clear()
            assert c.post("/payments/approve", json={"payment_id": pid}, headers=h).status_code == 200
            assert c.post("/payments/complete", json={"payment_id": pid, "txid": "x"}, headers=h).status_code == 200
            assert {k for k, _ in calls} == {key} and any(p.endswith("/complete") for _, p in calls)
            assert owned(h)
            assert owned(main) == (h is main)

        # without its key, Mainnet fails instead of falling back to the Testnet one
        monkeypatch.setattr(pi_client.settings, "pi_api_key_mainnet", "")
        r = c.post("/payments/approve", json={"payment_id": "m1"}, headers=main)
        assert r.status_code == 502 and "PI_API_KEY_MAINNET" in r.text
