from datetime import datetime, timedelta, timezone
from uuid import uuid4
import logging

from app.core.config import settings
from app.core.database import get_mongo_db, SessionLocal
from app.models.auction import Auction
from app.models.user import User
from app.services.notification_service import send_notification

logger = logging.getLogger(__name__)


def runtime_settings():
    values = {"ai_moderation_enabled": settings.AI_MODERATION_ENABLED,
              "auto_approval_enabled": settings.AUTO_APPROVAL_ENABLED,
              "model": settings.GEMINI_MODEL,
              "daily_limit": settings.AI_DAILY_REQUEST_LIMIT,
              "minute_limit": settings.AI_PER_MINUTE_REQUEST_LIMIT,
              "timeout": settings.AI_MODERATION_TIMEOUT,
              "max_retries": settings.AI_MODERATION_MAX_RETRIES,
              "api_key_configured": bool(settings.GEMINI_API_KEY),
              "free_tier_data_consent": settings.GEMINI_FREE_TIER_DATA_CONSENT,
              "connection_status": "NOT_CHECKED", "connection_checked_at": None,
              "connection_model": None}
    stored = get_mongo_db().moderation_settings.find_one({"_id": "runtime"})
    if stored:
        values.update({key: stored[key] for key in values if key in stored and key != "api_key_configured"})
    return values


def queue_moderation(auction, product, image_bytes):
    db = get_mongo_db()
    moderation_id = str(uuid4())
    version = int(getattr(auction, "moderation_version", 0) or 0) + 1
    now = datetime.now(timezone.utc)
    auction.moderation_id = moderation_id
    auction.moderation_version = version
    auction.moderation_status = "PENDING"
    auction.moderated_at = None
    auction.moderated_by = None
    record = {
        "_id": str(uuid4()), "moderation_id": moderation_id, "auction_id": str(auction.id),
        "auction_version": version, "provider": "gemini", "model": settings.GEMINI_MODEL,
        "status": "PENDING", "requested_at": now, "created_at": now,
        "request_count": 0, "result": None, "error": None,
    }
    expiry = now + timedelta(days=2)
    try:
        db.auction_moderations.insert_one(record)
        for idx, data in enumerate(image_bytes):
            db.auction_moderation_images.insert_one({"moderation_id": moderation_id, "index": idx,
                                                     "data": data, "expires_at": expiry})
        db.auctions.replace_one({"_id": str(auction.id)}, auction.to_dict(), upsert=True)
    except Exception as exc:
        # Auction rows stay non-public even if moderation storage is unavailable.
        db.auctions.update_one({"_id": str(auction.id)}, {"$set": {
            "moderation_id": moderation_id, "moderation_version": version,
            "moderation_status": "PENDING_REVIEW", "moderation_reason": "Kiểm duyệt cần Admin do lỗi lưu hàng đợi."}})
        try:
            db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {
                "status": "PENDING_REVIEW", "error": type(exc).__name__, "completed_at": now},
                "$setOnInsert": record}, upsert=True)
        except Exception:
            pass
        notify_seller(str(auction.id), "Phiên đang chờ Admin kiểm duyệt", "Không thể tạo hàng đợi AI; phiên chưa được công khai và sẽ được Admin kiểm tra.")
        try:
            notify_admins(str(auction.id), "Không thể lưu hàng đợi Gemini", "Phiên được giữ kín và cần kiểm tra lưu trữ moderation.")
        except Exception:
            logger.exception("Unable to notify admins about moderation storage failure")
        return moderation_id
    notify_seller(str(auction.id), "Đã nhận yêu cầu đấu giá", "Phiên đấu giá của bạn đã được gửi và đang chờ kiểm duyệt.")
    try:
        from app.worker.celery_app import celery_app
        runtime = runtime_settings()
        if not runtime["ai_moderation_enabled"] or not settings.GEMINI_API_KEY or not runtime["free_tier_data_consent"]:
            raise RuntimeError("AI moderation is disabled or GEMINI_API_KEY is missing")
        celery_app.send_task("app.worker.moderation_tasks.moderate_auction", args=[moderation_id])
    except Exception as exc:
        fallback_to_review(moderation_id, str(exc))
    return moderation_id


def fallback_to_review(moderation_id: str, reason: str):
    db = get_mongo_db()
    record = db.auction_moderations.find_one({"moderation_id": moderation_id, "provider": "gemini"})
    if not record:
        return
    db.auction_moderations.update_one({"moderation_id": moderation_id, "provider": "gemini"}, {"$set": {
        "status": "PENDING_REVIEW", "error": reason[:300], "completed_at": datetime.now(timezone.utc)}})
    changed = db.auctions.update_one({"_id": record["auction_id"], "moderation_id": moderation_id,
        "moderation_version": record["auction_version"], "moderation_status": {"$in": ["PENDING", "PROCESSING"]}},
        {"$set": {"moderation_status": "PENDING_REVIEW", "moderation_reason": "Không thể tự động kiểm duyệt; cần Admin xem xét."}})
    if changed.modified_count:
        notify_admins(record["auction_id"], "Phiên đấu giá cần kiểm duyệt thủ công", "Hệ thống tự động xét duyệt chưa thể hoàn tất; cần Admin xem xét.")
        notify_seller(record["auction_id"], "Phiên đang chờ Admin kiểm duyệt", "Hệ thống chưa thể tự động xét duyệt. Phiên chưa được công khai; Admin sẽ xem xét.")


def notify_admins(auction_id: str, title: str, message: str):
    db = SessionLocal()
    try:
        for user in db.query(User).all():
            if user.account and any(role.name.upper() == "ADMIN" for role in user.account.roles):
                send_notification(db, str(user.id), title, message, "moderation_review", auction_id)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Unable to notify moderation admins")
    finally:
        db.close()


def notify_seller(auction_id: str, title: str, message: str):
    db = get_mongo_db()
    auction = db.auctions.find_one({"_id": auction_id}, {"user_id": 1})
    if not auction:
        return
    session = SessionLocal()
    try:
        send_notification(session, auction.get("user_id"), title, message, "auction_moderation", auction_id)
        session.commit()
    except Exception:
        session.rollback()
        logger.exception("Unable to notify seller about moderation result")
    finally:
        session.close()


def recover_stuck_moderation_jobs():
    """Re-enqueue old PENDING/PROCESSING jobs after a worker crash or lost broker delivery."""
    from app.worker.celery_app import celery_app
    db = get_mongo_db()
    now = datetime.now(timezone.utc)
    pending_before = now - timedelta(minutes=5)
    processing_before = now - timedelta(minutes=20)
    stuck = list(db.auction_moderations.find({"provider": "gemini", "$or": [
        {"status": "PENDING", "requested_at": {"$lte": pending_before.replace(tzinfo=None)}},
        {"status": "PROCESSING", "started_at": {"$lte": processing_before.replace(tzinfo=None)}},
    ]}).limit(25))
    for item in stuck:
        result = db.auction_moderations.update_one({"_id": item["_id"], "provider": "gemini", "status": item["status"]},
            {"$set": {"status": "PENDING", "recovered_at": now}})
        if result.modified_count:
            db.auctions.update_one({"_id": item["auction_id"], "moderation_id": item["moderation_id"],
                "moderation_version": item["auction_version"], "moderation_status": {"$in": ["PENDING", "PROCESSING"]}},
                {"$set": {"moderation_status": "PENDING"}})
            try:
                celery_app.send_task("app.worker.moderation_tasks.moderate_auction", args=[item["moderation_id"]])
            except Exception as exc:
                fallback_to_review(item["moderation_id"], str(exc))
