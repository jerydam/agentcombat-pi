"""Pi Platform API.

Two kinds of auth:
- a user's accessToken (from Pi.authenticate in the browser) -> /v2/me
- the app's server API key -> payments approve / complete / cancel
"""

import httpx

from .config import settings


class PiError(Exception):
    pass


def _key_headers() -> dict:
    if not settings.pi_api_key:
        raise PiError("PI_API_KEY is not set on the server")
    return {"Authorization": f"Key {settings.pi_api_key}"}


async def _call(method: str, path: str, headers: dict, json: dict | None = None) -> dict:
    async with httpx.AsyncClient(base_url=settings.pi_api_base, timeout=20) as c:
        r = await c.request(method, path, headers=headers, json=json)
    if r.status_code >= 400:
        raise PiError(f"Pi API {path} -> {r.status_code}: {r.text[:300]}")
    return r.json()


async def me(access_token: str) -> dict:
    """Verifies the user's token with Pi. Returns {uid, username, ...}."""
    return await _call("GET", "/v2/me", {"Authorization": f"Bearer {access_token}"})


async def get_payment(payment_id: str) -> dict:
    return await _call("GET", f"/v2/payments/{payment_id}", _key_headers())


async def approve(payment_id: str) -> dict:
    return await _call("POST", f"/v2/payments/{payment_id}/approve", _key_headers())


async def complete(payment_id: str, txid: str) -> dict:
    return await _call(
        "POST", f"/v2/payments/{payment_id}/complete", _key_headers(), {"txid": txid}
    )


async def cancel(payment_id: str) -> dict:
    return await _call("POST", f"/v2/payments/{payment_id}/cancel", _key_headers())
