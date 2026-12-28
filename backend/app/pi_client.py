"""Pi Platform API.

Two kinds of auth:
- a user's accessToken (from Pi.authenticate in the browser) -> /v2/me
- the app's server API key -> payments approve / complete / cancel

The Testnet and Mainnet apps each have their own key. A player belongs to
one network, fixed at sign-in and kept in their account id, so Test-Pi can
never pay for something on a Mainnet account.
"""

import httpx

from .config import settings


class PiError(Exception):
    pass


MAINNET = "main:"


def account_id(pi_uid: str, mainnet: bool) -> str:
    """Our account id for a Pi user. Testnet ids are the plain Pi uid."""
    return MAINNET + pi_uid if mainnet else pi_uid


def pi_uid(account: str) -> str:
    return account.removeprefix(MAINNET)


def _key_headers(account: str) -> dict:
    mainnet = account.startswith(MAINNET)
    key = settings.pi_api_key_mainnet if mainnet else settings.pi_api_key
    if not key:
        raise PiError(f"PI_API_KEY{'_MAINNET' if mainnet else ''} is not set on the server")
    return {"Authorization": f"Key {key}"}


async def _call(method: str, path: str, headers: dict, json: dict | None = None) -> dict:
    async with httpx.AsyncClient(base_url=settings.pi_api_base, timeout=20) as c:
        r = await c.request(method, path, headers=headers, json=json)
    if r.status_code >= 400:
        raise PiError(f"Pi API {path} -> {r.status_code}: {r.text[:300]}")
    return r.json()


async def me(access_token: str) -> dict:
    """Verifies the user's token with Pi. Returns {uid, username, ...}."""
    return await _call("GET", "/v2/me", {"Authorization": f"Bearer {access_token}"})


async def get_payment(payment_id: str, account: str) -> dict:
    return await _call("GET", f"/v2/payments/{payment_id}", _key_headers(account))


async def approve(payment_id: str, account: str) -> dict:
    return await _call("POST", f"/v2/payments/{payment_id}/approve", _key_headers(account))


async def complete(payment_id: str, txid: str, account: str) -> dict:
    return await _call(
        "POST", f"/v2/payments/{payment_id}/complete", _key_headers(account), {"txid": txid}
    )


async def cancel(payment_id: str, account: str) -> dict:
    return await _call("POST", f"/v2/payments/{payment_id}/cancel", _key_headers(account))
