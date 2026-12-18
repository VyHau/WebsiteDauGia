from datetime import datetime, timedelta, timezone
import logging
import os

import redis
from celery import shared_task

from app.core.config import settings
from app.core.database import get_mongo_db
from app.schemas.moderation import GeminiModerationResult, validate_safe_decision
from app.services.moderation.gemini_service import moderate_item, normalize_image
from app.services.moderation.moderation_service import fallback_to_review, notify_seller, runtime_settings

logger = logging.getLogger(__name__)


def _rate_limit(db):
    client = redis.Redis.from_url(os.getenv("REDIS_URL", "redis://redis:6379/0"), decode_responses=True)
    now = datetime.now(timezone.utc)
    day_key = f"gemini:moderation:day:{now.strftime('%Y-%m-%d')}"
    minute_key = f"gemini:moderation:minute:{now.strftime('%Y-%m-%d:%H:%M')}"
    limits = runtime_settings()
    day_count = client.incr(day_key)
    if day_count == 1:
        client.expire(day_key, 172800)
    if day_count > int(limits["daily_limit"]):
        raise RuntimeError("Ứng dụng đã chạm giới hạn request Gemini trong ngày")
    minute_count = client.incr(minute_key)
    if minute_count == 1:
        client.expire(minute_key, 120)
    if minute_count > int(limits["minute_limit"]):
        raise RuntimeError("Ứng dụng đã chạm giới hạn request Gemini trong phút")


def _notify_admins(auction_id, title, message):
    from app.services.moderation.moderation_service import notify_admins
    notify_admins(auction_id, title, message)


@shared_task(bind=True, name="app.worker.moderation_tasks.moderate_auction", max_retries=5)
def moderate_auction(self, moderation_id: str):
    db = get_mongo_db()
    lock_client = redis.Redis.from_url(os.getenv("REDIS_URL", "redis://redis:6379/0"), decode_responses=True)
    lock = f"gemini:moderation:lock:{moderation_id}"
    if not lock_client.set(lock, "1", nx=True, ex=900):
        return {"status": "duplicate"}
    record = db.auction_moderations.find_one({"moderation_id": moderation_id, "provider": "gemini"})
    if not record:
        lock_client.delete(lock)
        return {"status": "missing"}
    auction = db.auctions.find_one({"_id": record["auction_id"]})
    if not auction or auction.get("moderation_id") != moderation_id or auction.get("moderation_version") != record.get("auction_version"):
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {"status": "STALE"}})
        lock_client.delete(lock)
        return {"status": "stale"}
    if auction.get("moderation_status") in {"APPROVED", "REJECTED", "NEEDS_REVISION", "AUTO_APPROVED"}:
        lock_client.delete(lock)
        return {"status": "admin_decided"}
    if record.get("status") == "COMPLETED":
        lock_client.delete(lock)
        return {"status": "already_completed"}

    try:
        limits = runtime_settings()
        if not limits["ai_moderation_enabled"] or not settings.GEMINI_API_KEY or not limits["free_tier_data_consent"]:
            raise RuntimeError("Gemini moderation is disabled or API key is missing")
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {"status": "PROCESSING", "started_at": datetime.now(timezone.utc)}})
        db.auctions.update_one({"_id": record["auction_id"], "moderation_id": moderation_id,
                                "moderation_status": {"$in": ["PENDING", "PROCESSING"]}},
                               {"$set": {"moderation_status": "PROCESSING"}})
        images = list(db.auction_moderation_images.find({"moderation_id": moderation_id}).sort("index", 1))
        if not images or len(images) > settings.AI_MAX_IMAGES:
            raise ValueError("Không đủ ảnh hoặc vượt số lượng ảnh được kiểm duyệt")
        product = db.products.find_one({"_id": auction.get("product_id")}) or {}
        category = db.categories.find_one({"_id": product.get("category_id")}) or {}
        clean_images = [normalize_image(bytes(image["data"]))[0] for image in images]
        if sum(len(image) for image in clean_images) > settings.AI_MAX_TOTAL_IMAGE_BYTES:
            raise ValueError("Tổng dung lượng ảnh vượt giới hạn request moderation")
        _rate_limit(db)
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$inc": {"request_count": 1}})
        result: GeminiModerationResult = moderate_item(product.get("name", ""), product.get("description", ""), category.get("name", ""), clean_images, int(limits["timeout"]))
        decision = validate_safe_decision(result)
        if decision == "APPROVE":
            status = "AUTO_APPROVED" if limits["auto_approval_enabled"] else "PENDING_REVIEW"
        elif decision == "NEEDS_REVISION":
            status = "NEEDS_REVISION"
        else:
            status = "PENDING_REVIEW"
        completed = datetime.now(timezone.utc)
        changed = db.auctions.update_one({"_id": record["auction_id"], "moderation_id": moderation_id,
            "moderation_version": record["auction_version"], "moderation_status": "PROCESSING"},
            {"$set": {"moderation_status": status, "moderated_at": completed,
                      "moderation_reason": " ".join(result.reasons)[:1500],
                      "moderation_recommendations": result.recommendations[:20]}})
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {
            "status": "COMPLETED", "decision": decision, "result": result.model_dump(), "completed_at": completed,
            "duration_ms": int((completed - record["requested_at"].replace(tzinfo=timezone.utc)).total_seconds() * 1000)
            if record.get("requested_at") and record["requested_at"].tzinfo is None else None}})
        if not changed.modified_count:
            return {"status": "stale"}
        if status == "NEEDS_REVISION":
            notify_seller(record["auction_id"], "Vui lòng chỉnh sửa phiên đấu giá", "Hệ thống tự động xét duyệt đề xuất cập nhật nội dung hoặc hình ảnh trước khi gửi duyệt lại.")
        elif status == "AUTO_APPROVED":
            notify_seller(record["auction_id"], "Phiên đấu giá đã được tự động duyệt", "Phiên của bạn đã đạt yêu cầu xét duyệt và sẵn sàng theo lịch đã chọn.")
        else:
            _notify_admins(record["auction_id"], "Phiên đấu giá chờ Admin duyệt", "Hệ thống tự động xét duyệt đã hoàn tất đánh giá; vui lòng xem kết quả.")
            notify_seller(record["auction_id"], "Phiên đang chờ Admin kiểm duyệt", "Phiên chưa được công khai. Admin sẽ xem xét trước khi quyết định.")
        return {"status": status, "decision": decision}
    except Exception as exc:
        text = str(exc).lower()
        code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        transient = isinstance(exc, (TimeoutError, ConnectionError, OSError)) or code in (429, 500, 502, 503, 504) or any(mark in text for mark in ("timeout", "timed out", "resource_exhausted", "temporarily unavailable", "connection reset"))
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$inc": {"error_count": 1}})
        limits = runtime_settings()
        if transient and self.request.retries < min(settings.AI_MODERATION_MAX_RETRIES, int(limits["max_retries"])):
            raise self.retry(exc=exc, countdown=min(60, 2 ** self.request.retries * 5))
        logger.warning("Moderation failed for job %s (%s)", moderation_id, type(exc).__name__)
        db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {"status": "PENDING_REVIEW", "error": str(exc)[:300], "completed_at": datetime.now(timezone.utc)}})
        fallback_to_review(moderation_id, str(exc))
        return {"status": "PENDING_REVIEW"}
    finally:
        lock_client.delete(lock)
