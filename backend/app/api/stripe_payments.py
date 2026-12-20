import uuid
from datetime import datetime, timezone
from decimal import Decimal

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING

from app.api.dependencies import get_current_user, get_current_admin
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.user import User

router = APIRouter(tags=["Stripe payments"])

class DepositInput(BaseModel):
    amount: int = Field(gt=0)


def _enabled():
    if not settings.STRIPE_ENABLED or not settings.STRIPE_SECRET_KEY or not settings.STRIPE_WEBHOOK_SECRET:
        raise HTTPException(503, "Nạp tiền Stripe Sandbox chưa được cấu hình.")
    if not settings.STRIPE_SECRET_KEY.startswith("sk_test_"):
        raise HTTPException(503, "Chỉ chấp nhận Stripe test secret key.")
    stripe.api_key = settings.STRIPE_SECRET_KEY


def _view(row):
    return {k: row.get(k) for k in ("_id", "user_id", "amount", "currency", "status", "stripe_session_id", "stripe_payment_intent_id", "created_at", "paid_at", "failure_reason")}


@router.post("/wallets/deposit/stripe")
def create_checkout(payload: DepositInput, user: User = Depends(get_current_user)):
    _enabled()
    amount = payload.amount
    if amount < settings.STRIPE_MIN_AMOUNT or amount > settings.STRIPE_MAX_AMOUNT:
        raise HTTPException(400, f"Số tiền phải từ {settings.STRIPE_MIN_AMOUNT:,} đến {settings.STRIPE_MAX_AMOUNT:,} VND.")
    if amount % 1:
        raise HTTPException(400, "Số tiền không hợp lệ.")
    db = get_mongo_db()
    uid = str(user.id)
    wallet = db.wallets.find_one({"user_id": uid, "wallet_type": "USER_WALLET"})
    if not wallet or wallet.get("status", "ACTIVE") != "ACTIVE":
        raise HTTPException(403, "Ví không tồn tại hoặc đang khóa.")
    txid = f"DEP_STRIPE_{uuid.uuid4().hex}"
    now = datetime.now(timezone.utc)
    db.wallet_transactions.insert_one({"_id": txid, "user_id": uid, "destination_wallet_id": wallet["_id"], "transaction_type": "DEPOSIT", "amount": amount, "currency": settings.STRIPE_CURRENCY.lower(), "reference_id": txid, "status": "PENDING", "provider": "stripe", "created_at": now, "transaction_time": now})
    try:
        session = stripe.checkout.Session.create(
            mode="payment", payment_method_types=["card"],
            line_items=[{"price_data": {"currency": settings.STRIPE_CURRENCY.lower(), "unit_amount": amount, "product_data": {"name": "Nạp tiền ví The Curator", "description": f"Giao dịch {txid}"}}, "quantity": 1}],
            success_url=settings.STRIPE_SUCCESS_URL, cancel_url=settings.STRIPE_CANCEL_URL,
            client_reference_id=txid, metadata={"transaction_id": txid, "user_id": uid},
            idempotency_key=txid,
        )
        if getattr(session, "livemode", False):
            raise RuntimeError("Stripe returned a live session")
        db.wallet_transactions.update_one({"_id": txid, "status": "PENDING"}, {"$set": {"stripe_session_id": session.id}})
        return {"transaction_id": txid, "checkout_url": session.url}
    except Exception as exc:
        db.wallet_transactions.update_one({"_id": txid, "status": "PENDING"}, {"$set": {"status": "FAILED", "failure_reason": "checkout_create_failed"}})
        if isinstance(exc, HTTPException): raise
        raise HTTPException(502, "Không tạo được phiên Stripe Checkout.")


def _apply_paid(db, tx, session):
    if session.get("livemode") is not False or session.get("payment_status") != "paid":
        return False
    if session.get("metadata", {}).get("user_id") != tx.get("user_id"):
        return False
    if session.get("currency", "").lower() != tx.get("currency", "vnd") or session.get("amount_total") != int(tx["amount"]): return False
    if session.get("id") != tx.get("stripe_session_id") or (session.get("client_reference_id") or session.get("metadata", {}).get("transaction_id")) != tx["_id"]: return False
    wallet_id = tx["destination_wallet_id"]
    # Atomic wallet update doubles as the durable idempotency marker; retry repairs transaction status after crashes.
    db.wallets.update_one({"_id": wallet_id, "applied_deposits": {"$ne": tx["_id"]}}, {"$inc": {"available_balance": int(tx["amount"])}, "$addToSet": {"applied_deposits": tx["_id"]}})
    db.wallet_transactions.update_one({"_id": tx["_id"], "status": {"$ne": "SUCCESS"}}, {"$set": {"status": "SUCCESS", "stripe_payment_intent_id": session.get("payment_intent"), "paid_at": datetime.now(timezone.utc)}})
    return True


@router.post("/payments/stripe/webhook")
async def stripe_webhook(request: Request):
    _enabled()
    body = await request.body()
    try:
        event = stripe.Webhook.construct_event(body, request.headers.get("stripe-signature", ""), settings.STRIPE_WEBHOOK_SECRET)
    except Exception:
        raise HTTPException(400, "Webhook signature không hợp lệ.")
    db = get_mongo_db()
    if db.stripe_webhook_events.find_one({"_id": event["id"]}): return {"received": True}
    obj = event["data"]["object"]
    if event["type"] in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        txid = obj.get("client_reference_id") or obj.get("metadata", {}).get("transaction_id")
        tx = db.wallet_transactions.find_one({"_id": txid, "provider": "stripe"}) if txid else None
        if tx: _apply_paid(db, tx, obj)
    elif event["type"] in ("checkout.session.expired", "checkout.session.async_payment_failed"):
        db.wallet_transactions.update_one({"stripe_session_id": obj.get("id"), "status": "PENDING"}, {"$set": {"status": "FAILED", "failure_reason": event["type"]}})
    db.stripe_webhook_events.update_one({"_id": event["id"]}, {"$setOnInsert": {"type": event["type"], "received_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"received": True}


@router.get("/payments/stripe/status/{transaction_id}")
def stripe_status(transaction_id: str, user: User = Depends(get_current_user)):
    row = get_mongo_db().wallet_transactions.find_one({"$or": [{"_id": transaction_id}, {"stripe_session_id": transaction_id}], "user_id": str(user.id), "provider": "stripe"})
    if not row: raise HTTPException(404, "Không tìm thấy giao dịch.")
    return _view(row)


@router.get("/wallets/transactions")
def wallet_history(user: User = Depends(get_current_user), page: int = 1, page_size: int = 20):
    db = get_mongo_db(); query = {"$or": [{"user_id": str(user.id)}, {"destination_wallet_id": {"$in": [w["_id"] for w in db.wallets.find({"user_id": str(user.id)}, {"_id": 1})]}}]}
    rows = db.wallet_transactions.find(query).sort("created_at", DESCENDING).skip((page-1)*min(page_size,100)).limit(min(page_size,100))
    return [_view(x) for x in rows]


@router.get("/admin/stripe/reconciliation")
def stripe_reconciliation(admin: User = Depends(get_current_admin), status: str = "", q: str = "", page: int = 1, page_size: int = 20):
    db = get_mongo_db(); filt = {"provider": "stripe"}
    if status: filt["status"] = status.upper()
    if q: filt["$or"] = [{"_id": {"$regex": q, "$options": "i"}}, {"stripe_session_id": {"$regex": q, "$options": "i"}}, {"user_id": {"$regex": q, "$options": "i"}}]
    rows = list(db.wallet_transactions.find(filt).sort("created_at", DESCENDING).skip((page-1)*min(page_size,100)).limit(min(page_size,100)))
    return {"total": db.wallet_transactions.count_documents(filt), "items": [_view(x) for x in rows], "successful_amount": sum(x.get("amount",0) for x in db.wallet_transactions.find({**filt,"status":"SUCCESS"})), "successful_count": db.wallet_transactions.count_documents({**filt,"status":"SUCCESS"})}
