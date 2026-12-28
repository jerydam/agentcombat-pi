"""Shop + Pi user-to-app payments.

Flow (matches the Pi SDK callbacks in the browser):
1. Pi.createPayment(...) -> onReadyForServerApproval(paymentId)
   -> POST /payments/approve   we check the payment with Pi, then approve it
2. user signs in the Pi wallet -> onReadyForServerCompletion(paymentId, txid)
   -> POST /payments/complete  we complete it with Pi and grant the item
3. Pi.authenticate finds an unfinished payment -> POST /payments/incomplete

The payment id is the primary key of the Payment row, so an item can
never be granted twice for the same payment.
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import pi_client
from ..auth import current_user
from ..catalog import MAX_AGENT_SLOTS, all_items, get_item
from ..db import get_db
from ..models import Inventory, Payment, User
from ..progress import user_out

router = APIRouter()


class PaymentId(BaseModel):
    payment_id: str


class PaymentDone(BaseModel):
    payment_id: str
    txid: str


class Redeem(BaseModel):
    item: str


class Incomplete(BaseModel):
    payment: dict


@router.get("/shop")
async def shop(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    owned = set((await db.scalars(select(Inventory.item_key).where(Inventory.uid == user.uid))).all())
    items = []
    for it in all_items():
        it = dict(it)
        it["owned"] = it["key"] in owned
        if it["key"] == "agent_slot":
            it["owned"] = user.agent_slots >= MAX_AGENT_SLOTS
        items.append(it)
    return {"items": items, "user": user_out(user)}


async def _can_buy(db: AsyncSession, user: User, key: str) -> dict:
    item = get_item(key)
    if not item:
        raise HTTPException(400, "Unknown item")
    if item["kind"] in ("gear", "fighter"):
        has = await db.scalar(select(Inventory).where(Inventory.uid == user.uid, Inventory.item_key == key))
        if has:
            raise HTTPException(400, "You already own this")
    if key == "agent_slot" and user.agent_slots >= MAX_AGENT_SLOTS:
        raise HTTPException(400, f"Maximum of {MAX_AGENT_SLOTS} agents")
    return item


@router.post("/shop/redeem")
async def redeem(body: Redeem, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Unlock a fighter with points instead of Pi."""
    item = await _can_buy(db, user, body.item)
    if item["kind"] != "fighter":
        raise HTTPException(400, "Only fighters can be unlocked with points")
    if user.points < item["points_price"]:
        raise HTTPException(400, f"You need {item['points_price'] - user.points} more points")
    user.points -= item["points_price"]
    _grant(user, body.item, db)
    await db.commit()
    return {"ok": True, "user": user_out(user)}


def _check_payment(p: dict, user: User) -> str:
    """Returns the item key after checking the payment really is this
    user's purchase at the server's price."""
    if p.get("user_uid") != pi_client.pi_uid(user.uid):
        raise HTTPException(403, "This payment belongs to another user")
    if p.get("direction") not in (None, "user_to_app"):
        raise HTTPException(400, "Wrong payment direction")
    key = (p.get("metadata") or {}).get("item")
    item = get_item(key or "")
    if not item:
        raise HTTPException(400, "Payment is not for a known item")
    if abs(float(p.get("amount", 0)) - item["price"]) > 1e-7:
        raise HTTPException(400, "Payment amount does not match the price")
    return key


def _grant(user: User, key: str, db: AsyncSession) -> None:
    item = get_item(key)
    if item["kind"] in ("gear", "fighter"):
        db.add(Inventory(uid=user.uid, item_key=key))
    elif key == "agent_slot":
        user.agent_slots = min(MAX_AGENT_SLOTS, user.agent_slots + 1)
    elif "points" in item:
        user.points += item["points"]


async def _finish(db: AsyncSession, user: User, payment_id: str, txid: str) -> dict:
    p = await pi_client.get_payment(payment_id, user.uid)
    key = _check_payment(p, user)
    row = await db.get(Payment, payment_id)
    if row and row.status == "completed":
        return {"ok": True, "item": key, "user": user_out(user), "already": True}
    if not (p.get("status") or {}).get("developer_completed"):
        await pi_client.complete(payment_id, txid, user.uid)
    if row is None:
        row = Payment(id=payment_id, uid=user.uid, item_key=key, amount=float(p["amount"]))
        db.add(row)
    row.status = "completed"
    row.txid = txid
    _grant(user, key, db)
    await db.commit()
    return {"ok": True, "item": key, "user": user_out(user)}


@router.post("/payments/approve")
async def approve(body: PaymentId, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        p = await pi_client.get_payment(body.payment_id, user.uid)
        key = _check_payment(p, user)
        await _can_buy(db, user, key)
        if await db.get(Payment, body.payment_id) is None:
            db.add(Payment(id=body.payment_id, uid=user.uid, item_key=key, amount=float(p["amount"])))
            await db.commit()
        await pi_client.approve(body.payment_id, user.uid)
    except pi_client.PiError as e:
        raise HTTPException(502, str(e))
    return {"ok": True}


@router.post("/payments/complete")
async def complete(body: PaymentDone, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        return await _finish(db, user, body.payment_id, body.txid)
    except pi_client.PiError as e:
        raise HTTPException(502, str(e))


@router.post("/payments/incomplete")
async def incomplete(body: Incomplete, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Pi found a payment the user started but we never completed."""
    pid = body.payment.get("identifier")
    if not pid:
        raise HTTPException(400, "Missing payment identifier")
    txid = (body.payment.get("transaction") or {}).get("txid")
    try:
        if txid:
            return await _finish(db, user, pid, txid)
        await pi_client.cancel(pid, user.uid)
    except pi_client.PiError as e:
        raise HTTPException(502, str(e))
    row = await db.get(Payment, pid)
    if row:
        row.status = "cancelled"
        await db.commit()
    return {"ok": True, "cancelled": True}


@router.post("/payments/cancel")
async def cancelled(body: PaymentId, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The user closed the wallet. Nothing to undo; just mark it."""
    row = await db.get(Payment, body.payment_id)
    if row and row.uid == user.uid and row.status != "completed":
        row.status = "cancelled"
        await db.commit()
    return {"ok": True}
