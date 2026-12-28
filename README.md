# Agent Combat on Pi

A real-time skill fighting game built for Pi Network (Pi Next hackathon).
You fight 90-second matches where timing matters more than tapping fast: block a strike, parry it at the last moment, and punish while they stagger. Every fight you play teaches your AI agent your habits, so it can take on other players while you are away.

- **Twelve fighters**, each with its own skill and super. Three are free; the rest unlock with Pi, or with points earned by fighting.
- **An agent that learns from you.** A small neural network copies when you attack, how you defend and when you use your super. After five fights it fights on its own.
- **Ways to fight:** the AI, ranked live 1v1, other players' trained agents, or your own agent. There is also a coached training fight that needs no account.

- **Login:** Pi Authentication only.
- **Payments:** Pi only, as user-to-app payments through the Pi SDK. Pi buys fighters, gear, extra agent slots and training points.
- **Fights are always free.** Nothing is staked, so only skill and rating are at risk.

```
backend/   FastAPI, SQLAlchemy (SQLite locally, Supabase Postgres in prod), WebSocket fight server
frontend/  Next.js 14 (App Router) with the Pi SDK
```

## How it works

| Piece | Where |
|---|---|
| Pi sign-in | `frontend/components/Auth.tsx` calls `Pi.authenticate`. The backend `/auth/pi` checks the token with Pi's `/v2/me`, then issues a game session. |
| Pi payments | `frontend/lib/pi.ts` calls `Pi.createPayment`. The backend `/payments/approve` and `/payments/complete` use your server API key. |
| Unfinished payments | `onIncompletePaymentFound` sends them to `/payments/incomplete`, which completes them (or cancels them if there's no txid). |
| Prices | `backend/app/catalog.py`. The server checks the amount, the item and the user before it approves a payment. |
| Combat | `backend/app/combat/engine.py` runs server-side at 20 ticks per second, so clients only send taps. |
| PvP | `backend/app/combat/rooms.py` pairs players. If nobody joins within 25 seconds, you fight an agent another player trained (or the AI). If a player drops mid-fight, their agent takes over their side. |
| Fighters | `backend/app/combat/abilities.py` holds the skills and supers. `frontend/components/fighter-stage.tsx` draws the fight on one canvas. |
| Learning | `backend/app/combat/mind.py` is the network and `backend/app/learning.py` stores and trains it. Only the signed-in owner's own fights teach an agent. |
| Visitors | The home page, rankings and training fight work without signing in, so PiNet visitors can look around. |

## Run locally

```bash
# backend
cd backend
pip install -r requirements.txt
cp .env.example .env            # set DEV_LOGIN=true for local testing
uvicorn app.main:app --reload --port 8000
python -m pytest -q tests       # engine, payments and websocket tests

# frontend
cd frontend
npm install
cp .env.example .env.local      # NEXT_PUBLIC_DEV_LOGIN=true to sign in without Pi
npm run dev                     # http://localhost:3000
```

Controls: tap ATK to punch, hold it to kick, tap DEF to block, swipe up to jump and down for the skill. ATK becomes SUPER when the meter is full.
Keyboard (desktop): **J** punch, **K** kick, **L** block, **W** jump, **U** skill, **I** super.

## Deploy

**Backend (Koyeb or Render)**
1. Deploy the `backend/` folder using its Dockerfile.
2. Set these env vars:
   - `DATABASE_URL`: your Supabase connection string
   - `PI_API_KEY`: the Testnet app's key
   - `PI_API_KEY_MAINNET`: the Mainnet app's key
   - `MAINNET_ORIGINS`: the Mainnet app's URL (default `https://agentcombat-arena.vercel.app`)
   - `SECRET_KEY`: a long random string
   - `FRONTEND_ORIGINS`: your frontend URLs, Testnet and Mainnet, comma separated
   - `DEV_LOGIN=false`
3. Check that `/health` shows `"pi_key_set": true` and `"pi_mainnet_key_set": true`.

**Frontend (Vercel)**
1. Set the root directory to `frontend/`.
2. Set these env vars:
   - `NEXT_PUBLIC_API_URL`: your backend URL
   - `NEXT_PUBLIC_PI_SANDBOX`: `true` while testing, `false` for the real app
   - `PI_VALIDATION_KEY`
3. The domain must **not** start with "pi" (Pi's branding rule).

## Pi Developer Portal (in the Pi Browser, at develop.pi)

1. Complete developer KYC. It's required before you can list on Mainnet.
2. Create the app.
   - App URL: your Vercel domain.
   - Development URL: `http://localhost:3000` for the Sandbox.
3. **Domain verification:** copy the validation key into `PI_VALIDATION_KEY` and redeploy. The portal checks `https://<domain>/validation-key.txt`.
4. Copy the **API Key** into the backend's `PI_API_KEY` (Testnet app) or `PI_API_KEY_MAINNET` (Mainnet app).
5. Set up a wallet for the app; payments go to this wallet.
6. **Testing:** open the Sandbox URL from the portal on desktop with `NEXT_PUBLIC_PI_SANDBOX=true`. Payments in the Sandbox and Testnet use Test-Pi.
7. **Mainnet:** create the Mainnet version of the app, linked to the Testnet one. Set the sandbox flag to `false`.

## Pi Next submission checklist (deadline 5 January 2027, 11:59 PM PT)

- [ ] Every team member registers for Pi Next in the Developer Web Console, under the **Hackathon** tab.
- [ ] Pi Authentication and Pi payments work end to end (buy one item in the Sandbox or Testnet).
- [ ] English app name and description.
- [ ] Logo with original art, no Pi logo or colours. Preview images (screenshots of the Fight, Agents and Shop screens).
- [ ] Privacy policy at `/privacy`. The contact email is in `frontend/app/privacy/page.tsx`.
- [ ] PiNet integration, set up in the portal.
- [ ] Public demo video of 3 minutes or less: what it is, who it's for, a feature walkthrough, and how Pi is used.
- [ ] Only one team member submits, and the submission lists everyone.
- [ ] Optional: Midpoint submission for early feedback.

## Tuning

- Combat balance: `TUNING` in `backend/app/combat/engine.py`
- Rewards, XP and training costs: `backend/app/progress.py`
- Prices: `backend/app/catalog.py`
# agentcombat-pi
