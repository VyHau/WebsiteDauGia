from datetime import datetime, timezone
from typing import Optional, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_admin
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.user import User
from app.services.moderation.moderation_service import runtime_settings, notify_seller, queue_moderation
from google import genai
from google.genai import types

router = APIRouter(prefix="/admin/moderation", tags=["admin-moderation"])


class DecisionInput(BaseModel):
    action: Literal["approve", "reject", "request_edit"]
    reason: str = Field(default="", max_length=1500)


class SettingsInput(BaseModel):
    ai_moderation_enabled: Optional[bool] = None
    auto_approval_enabled: Optional[bool] = None
    daily_limit: Optional[int] = Field(default=None, ge=1, le=1000)
    minute_limit: Optional[int] = Field(default=None, ge=1, le=60)
    timeout: Optional[int] = Field(default=None, ge=5, le=180)
    max_retries: Optional[int] = Field(default=None, ge=0, le=5)
    free_tier_data_consent: Optional[bool] = None


def _enrich(db, auction):
    product = db.products.find_one({"_id": auction.get("product_id")}) or {}
    category = db.categories.find_one({"_id": product.get("category_id")}) or {}
    seller = db.users.find_one({"_id": auction.get("user_id")}, {"full_name": 1}) or {}
    images = list(db.images.find({"product_id": auction.get("product_id")}).sort("is_cover", -1))
    latest = db.auction_moderations.find_one({"moderation_id": auction.get("moderation_id"), "provider": "gemini"}, {"_id": 0})
    return {"auction_id": auction.get("_id"), "product_id": product.get("_id"),
            "product_name": product.get("name", ""), "description": product.get("description", ""),
            "category": category.get("name", ""), "seller_name": seller.get("full_name", ""),
            "images": [{"url": i.get("file_url"), "is_cover": i.get("is_cover", False)} for i in images],
            "auction_status": auction.get("status"), "moderation_status": auction.get("moderation_status", "PENDING"),
            "moderation_reason": auction.get("moderation_reason", ""),
            "moderation_recommendations": auction.get("moderation_recommendations", []),
            "moderation_id": auction.get("moderation_id"), "moderation_version": auction.get("moderation_version", 0),
            "created_at": auction.get("created_at") or (latest or {}).get("requested_at"), "start_time": auction.get("start_time"),
            "latest_moderation": latest,
            "history": list(db.auction_moderations.find({"auction_id": auction.get("_id")}, {"_id": 0}).sort("created_at", -1).limit(20))}


@router.get("")
def list_moderation(status: Optional[str] = None, q: str = "", sort: str = "newest",
                    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                    admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    query = {"moderation_status": {"$exists": True}}
    if status:
        query["moderation_status"] = status.upper()
    rows = list(db.auctions.find(query))
    enriched = [_enrich(db, row) for row in rows]
    if q.strip():
        term = q.strip().lower()
        enriched = [row for row in enriched if term in row["product_name"].lower() or term in row["auction_id"].lower() or term in row["category"].lower()]
    enriched.sort(key=lambda r: r.get("created_at") or datetime.min, reverse=sort != "oldest")
    total = len(enriched)
    start = (page - 1) * page_size
    return {"items": enriched[start:start + page_size], "total": total, "page": page, "page_size": page_size}


@router.get("/stats")
def moderation_stats(admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    counts = {name: db.auctions.count_documents({"moderation_status": name}) for name in
              ("PENDING", "PROCESSING", "AUTO_APPROVED", "PENDING_REVIEW", "APPROVED", "NEEDS_REVISION", "REJECTED")}
    records = list(db.auction_moderations.find({"status": "COMPLETED", "duration_ms": {"$ne": None}}, {"duration_ms": 1}))
    calls = sum(item.get("request_count", 0) for item in db.auction_moderations.find({}, {"request_count": 1}))
    errors = sum(item.get("error_count", 0) for item in db.auction_moderations.find({}, {"error_count": 1}))
    return {"total": sum(counts.values()), "counts": counts, "gemini_calls": calls, "gemini_errors": errors,
            "average_duration_ms": round(sum(x["duration_ms"] for x in records) / len(records)) if records else None}


@router.get("/settings")
def get_settings(admin: User = Depends(get_current_admin)):
    values = runtime_settings()
    return {**values, "api_key_configured": values["api_key_configured"], "provider": "Gemini"}


@router.patch("/settings")
def update_settings(payload: SettingsInput, admin: User = Depends(get_current_admin)):
    changes = payload.model_dump(exclude_none=True)
    if changes.get("auto_approval_enabled") is True:
        current = runtime_settings()
        consent = changes.get("free_tier_data_consent", current["free_tier_data_consent"])
        if (not current["api_key_configured"] or current["connection_status"] != "CONNECTED"
                or current["connection_model"] != current["model"] or not consent):
            raise HTTPException(409, "Trước khi bật Auto Approval, hãy cấu hình key, kiểm tra kết nối Gemini và xác nhận điều khoản dữ liệu.")
    db = get_mongo_db()
    db.moderation_settings.update_one({"_id": "runtime"}, {"$set": {**changes, "updated_at": datetime.now(timezone.utc), "updated_by": str(admin.id)}}, upsert=True)
    db.admin_audit_logs.insert_one({"_id": str(uuid4()), "actor_id": str(admin.id), "action": "MODERATION_SETTINGS_UPDATED", "changes": changes, "created_at": datetime.now(timezone.utc)})
    return get_settings(admin)


@router.post("/test-connection")
def test_gemini_connection(admin: User = Depends(get_current_admin)):
    if not settings.GEMINI_API_KEY:
        raise HTTPException(409, "GEMINI_API_KEY chưa được cấu hình ở backend")
    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=settings.AI_MODERATION_TIMEOUT * 1000))
        model = client.models.get(model=runtime_settings()["model"])
        db = get_mongo_db()
        db.moderation_settings.update_one({"_id": "runtime"}, {"$set": {
            "connection_status": "CONNECTED", "connection_model": runtime_settings()["model"],
            "connection_checked_at": datetime.now(timezone.utc)}}, upsert=True)
        return {"status": "CONNECTED", "model": getattr(model, "name", runtime_settings()["model"]),
                "checked_at": datetime.now(timezone.utc)}
    except Exception as exc:
        get_mongo_db().moderation_settings.update_one({"_id": "runtime"}, {"$set": {
            "connection_status": "ERROR", "connection_model": runtime_settings()["model"],
            "connection_checked_at": datetime.now(timezone.utc)}}, upsert=True)
        raise HTTPException(502, f"Không kết nối được Gemini ({type(exc).__name__}); kiểm tra model, key và quyền API")


@router.get("/{auction_id}")
def moderation_detail(auction_id: str, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    auction = db.auctions.find_one({"_id": auction_id, "moderation_status": {"$exists": True}})
    if not auction:
        raise HTTPException(404, "Không tìm thấy yêu cầu kiểm duyệt")
    return _enrich(db, auction)


@router.post("/{auction_id}/decision")
def decide(auction_id: str, payload: DecisionInput, admin: User = Depends(get_current_admin)):
    if payload.action in {"reject", "request_edit"} and not payload.reason.strip():
        raise HTTPException(400, "Cần nhập lý do khi từ chối hoặc yêu cầu chỉnh sửa")
    db = get_mongo_db()
    auction = db.auctions.find_one({"_id": auction_id})
    if not auction or not auction.get("moderation_id"):
        raise HTTPException(404, "Không tìm thấy yêu cầu kiểm duyệt")
    if auction.get("status") == "ACTIVE":
        raise HTTPException(409, "Không thể thay đổi moderation của phiên đang diễn ra")
    mapping = {"approve": "APPROVED", "reject": "REJECTED", "request_edit": "NEEDS_REVISION"}
    state = mapping[payload.action]
    before = auction.get("moderation_status")
    set_values = {
        "moderation_status": state, "moderated_at": datetime.now(timezone.utc), "moderated_by": str(admin.id),
        "moderation_reason": payload.reason.strip()}
    if state == "APPROVED" and auction.get("start_time") and auction["start_time"] <= datetime.now(timezone.utc).replace(tzinfo=None):
        set_values["moderation_schedule_confirmation"] = True
    updated = db.auctions.update_one({"_id": auction_id, "moderation_version": auction.get("moderation_version", 0)}, {"$set": set_values})
    if not updated.modified_count:
        raise HTTPException(409, "Phiên đã thay đổi; hãy tải lại trước khi quyết định")
    db.auction_moderations.insert_one({"_id": str(uuid4()), "auction_id": auction_id,
        "moderation_id": auction.get("moderation_id"), "auction_version": auction.get("moderation_version", 0),
        "provider": "admin", "model": None, "status": "ADMIN_DECISION", "decision": state,
        "reason": payload.reason.strip(), "admin_id": str(admin.id), "created_at": datetime.now(timezone.utc)})
    db.admin_audit_logs.insert_one({"_id": str(uuid4()), "actor_id": str(admin.id), "action": f"AUCTION_MODERATION_{state}",
        "target_id": auction_id, "before": before, "after": state, "reason": payload.reason.strip(), "created_at": datetime.now(timezone.utc)})
    title = {"APPROVED": "Phiên đấu giá đã được duyệt", "REJECTED": "Phiên đấu giá không được duyệt", "NEEDS_REVISION": "Phiên đấu giá cần chỉnh sửa"}[state]
    notify_seller(auction_id, title, payload.reason.strip() or "Admin đã phê duyệt phiên đấu giá.")
    return {"auction_id": auction_id, "moderation_status": state}


@router.post("/{auction_id}/rerun")
def rerun(auction_id: str, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    auction = db.auctions.find_one({"_id": auction_id})
    if not auction:
        raise HTTPException(404, "Không tìm thấy phiên đấu giá")
    if auction.get("status") == "ACTIVE" or auction.get("moderation_status") in {"APPROVED", "REJECTED", "AUTO_APPROVED"}:
        raise HTTPException(409, "Không thể chạy lại kiểm duyệt cho phiên đã bắt đầu hoặc có quyết định cuối")
    images = list(db.auction_moderation_images.find({"moderation_id": auction.get("moderation_id")}).sort("index", 1))
    if not images:
        raise HTTPException(409, "Ảnh tạm đã hết hạn; người đăng cần gửi lại nội dung để kiểm duyệt")
    from app.models.auction import Auction as AuctionModel
    product = db.products.find_one({"_id": auction.get("product_id")})
    if not product:
        raise HTTPException(404, "Không tìm thấy vật phẩm")
    class ProductPayload:
        pass
    product_obj = ProductPayload()
    product_obj.name = product.get("name", "")
    product_obj.description = product.get("description", "")
    fresh = AuctionModel(auction)
    fresh.moderation_status = "PENDING"
    fresh.moderation_version = int(auction.get("moderation_version", 0)) + 1
    queue_moderation(fresh, product_obj, [bytes(image["data"]) for image in images])
    db.admin_audit_logs.insert_one({"_id": str(uuid4()), "actor_id": str(admin.id), "action": "AUCTION_MODERATION_RERUN", "target_id": auction_id, "created_at": datetime.now(timezone.utc)})
    return {"auction_id": auction_id, "moderation_status": "PENDING"}
