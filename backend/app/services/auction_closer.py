import logging
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
from fastapi import HTTPException

from app.core.database import SessionLocal, get_mongo_db
from app.core.websocket import manager
from app.models.auction import Auction, Bid
from app.models.enums import AuctionStatus, RecordStatus, ProductStatus
from app.models.order import AuctionRecord
from app.models.product import Product
from app.models.user import ReputationHistory, User
from app.services.auction_settlement import claim_auction, forfeit_deposit
from app.services.notification_service import send_notification
from app.services.wallet_service import release_deposit

logger = logging.getLogger(__name__)


def ranked_bids(db, auction_id):
    bids = db.query(Bid).filter(Bid.auction_id == auction_id).order_by(
        Bid.bid_amount.desc(), Bid.bid_time.asc(), Bid.id.asc()
    ).all()
    best = {}
    for bid in bids:
        best.setdefault(bid.user_id, bid)
    return list(best.values())


def _new_invoice(auction, bid, rank, now):
    return AuctionRecord(
        auction_id=auction.id, user_id=bid.user_id, winning_price=bid.bid_amount,
        name=f"Biên bản trúng thầu (hạng {rank})",
        content="Xác nhận quyền mua theo giá đã đặt của người trúng thầu.",
        created_at=now.date(), expiry_time=now + timedelta(hours=24),
        status=RecordStatus.PENDING, winning_rank=rank,
    )


def _notify_winner(db, record):
    send_notification(
        db, record.user_id, "Bạn đã trúng thầu!" if record.winning_rank == 1 else "Bạn được chuyển quyền mua",
        f"Vui lòng thanh toán {record.winning_price:,} VNĐ trong 24 giờ.",
        "auction_won", record.id,
    )


def _mark_failed(db, auction):
    auction.status = AuctionStatus.FAILED
    product = db.query(Product).filter(Product.id == auction.product_id).first()
    if product:
        product.status = ProductStatus.AVAILABLE


def _notify_failure(db, auction):
    send_notification(db, auction.user_id, "Phiên đấu giá thất bại",
                      "Phiên kết thúc mà không có người mua. Bạn có thể đăng lại vật phẩm.",
                      "auction_failed", auction.id)


def process_ended_auctions():
    now = datetime.now()
    for doc in get_mongo_db().auctions.find({"status": "ACTIVE", "end_time": {"$lte": now},
                                            "processing_token": None}):
        db = SessionLocal()
        auction = Auction(doc)
        db.track(auction)
        try:
            with claim_auction(auction):
                bids = ranked_bids(db, auction.id)
                if bids:
                    auction.status = AuctionStatus.ENDED
                    record = _new_invoice(auction, bids[0], 1, now)
                    db.add(record)
                else:
                    _mark_failed(db, auction)
                db.commit()
            manager.catalog_changed()
            if bids:
                # The bid list remains authoritative even after a Redis restart.
                for bid in bids[3:]:
                    try:
                        release_deposit(db, bid.user_id, auction.deposit_amount, auction.id)
                    except HTTPException as exc:
                        logger.error("Không thể hoàn cọc phiên %s: %s", auction.id, exc.detail)
                _notify_winner(db, record)
            else:
                _notify_failure(db, auction)
            manager.publish(auction.id, {"type": "auction_ended", "winner_id": bids[0].user_id if bids else None})
        except HTTPException as exc:
            logger.warning("Không thể chốt phiên %s: %s", auction.id, exc.detail)
        except Exception:
            logger.exception("Lỗi khi chốt phiên %s", auction.id)
        finally:
            db.close()


def _expire_invoice(db, record, now):
    mongo = get_mongo_db()
    auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
    if not auction or auction.status != AuctionStatus.ENDED:
        return
    bids = ranked_bids(db, auction.id)
    rank = record.winning_rank
    if not rank or not 1 <= rank <= min(3, len(bids)) or bids[rank - 1].user_id != record.user_id:
        logger.error("Cần đối soát thứ hạng biên bản %s", record.id)
        return
    if mongo.orders.find_one({"auction_record_id": record.id}, {"_id": 1}):
        return
    token = uuid4().hex
    claim = mongo.auction_records.update_one(
        {"_id": record.id, "status": "PENDING", "expiry_time": {"$lte": now}, "processing_token": None},
        {"$set": {"processing_token": token}},
    )
    if not claim.modified_count:
        return
    try:
        forfeit_deposit(db, auction, record)
    except HTTPException as exc:
        mongo.auction_records.update_one({"_id": record.id, "processing_token": token},
                                        {"$unset": {"processing_token": ""}})
        logger.error("Cần đối soát biên bản %s: %s", record.id, exc.detail)
        return

    record.status = RecordStatus.FAILED
    buyer = db.query(User).filter(User.id == record.user_id).first()
    if buyer:
        deduction = min(20, buyer.reputation_score)
        buyer.reputation_score -= deduction
        db.add(ReputationHistory(user_id=buyer.id, score_change=-deduction,
                                 reason=f"Quá hạn thanh toán biên bản {record.id}", created_at=now.date()))
    next_record = None
    if rank < min(3, len(bids)):
        next_record = _new_invoice(auction, bids[rank], rank + 1, now)
        db.add(next_record)
    else:
        _mark_failed(db, auction)
    db.commit()
    if next_record:
        _notify_winner(db, next_record)
    else:
        _notify_failure(db, auction)


def process_expired_invoices():
    now = datetime.now()
    # Do not infer consent to penalize historical invoices missing an explicit status.
    for doc in get_mongo_db().auction_records.find({
        "status": "PENDING", "expiry_time": {"$lte": now}, "processing_token": None,
    }):
        db = SessionLocal()
        record = AuctionRecord(doc)
        db.track(record)
        try:
            _expire_invoice(db, record, now)
        except Exception:
            logger.exception("Lỗi xử lý biên bản %s", record.id)
        finally:
            db.close()


def process_pending_auctions():
    """Open approved auctions without overwriting a concurrent cancellation or schedule change."""
    from app.services.moderation.moderation_service import notify_admins

    auctions = get_mongo_db().auctions
    pending = {"status": "PENDING", "processing_token": None,
               "moderation_schedule_confirmation": {"$ne": True}}
    for doc in auctions.find({**pending, "start_time": {"$lte": datetime.now()}}):
        db = SessionLocal()
        try:
            status = doc.get("moderation_status")
            query = {**pending, "_id": doc["_id"], "start_time": doc["start_time"],
                     "moderation_status": status, "moderated_at": doc.get("moderated_at")}
            if status not in (None, "AUTO_APPROVED", "APPROVED"):
                if doc.get("moderation_overdue_notified"):
                    continue
                query["moderation_overdue_notified"] = {"$ne": True}
                if auctions.update_one(query, {"$set": {"moderation_overdue_notified": True}}).modified_count:
                    send_notification(db, doc["user_id"], "Phiên chưa được mở",
                                      "Đã đến giờ bắt đầu nhưng phiên chưa được duyệt. Hãy liên hệ Admin để xác nhận lịch mới.",
                                      "auction_moderation", doc["_id"])
                    notify_admins(doc["_id"], "Phiên chưa duyệt đã đến giờ bắt đầu",
                                  "Phiên đang chờ duyệt. Hãy liên hệ người bán để xác nhận lịch mới.")
                continue

            # Mongo returns UTC moderation timestamps, but auction times are local wall times.
            approved = doc.get("moderated_at")
            if approved:
                approved = approved.replace(tzinfo=timezone.utc).astimezone().replace(tzinfo=None)
            if doc.get("moderation_overdue_notified") or (approved and approved > doc["start_time"]):
                flags = {"moderation_schedule_confirmation": True, "moderation_overdue_notified": True}
                if auctions.update_one(query, {"$set": flags}).modified_count:
                    manager.catalog_changed()
                    send_notification(db, doc["user_id"], "Xác nhận lịch đấu giá mới",
                                      "Phiên được duyệt sau giờ bắt đầu dự kiến. Hãy chọn lịch mới trong trang phiên đấu giá.",
                                      "auction_moderation", doc["_id"])
            elif auctions.update_one(query, {"$set": {"status": "ACTIVE"}}).modified_count:
                manager.publish(doc["_id"], {"type": "auction_started"})
                manager.catalog_changed()
        except Exception:
            logger.exception("Lỗi khi mở phiên %s", doc["_id"])
        finally:
            db.close()


def start_scheduler():
    scheduler = BackgroundScheduler()
    # Đồng bộ các mốc trên đồng hồ đếm ngược với trạng thái thực trong MongoDB.
    scheduler.add_job(
        process_ended_auctions,
        trigger=IntervalTrigger(seconds=1),
        id='auction_closer_job',
        name='Finish ended auctions',
        replace_existing=True
    )
    # Cronjob bóc bùng hàng
    scheduler.add_job(
        process_expired_invoices,
        trigger=IntervalTrigger(minutes=1),
        id='invoice_cleaner_job',
        name='Scan expired un-paid invoices every minute',
        replace_existing=True
    )
    # Cronjob Mở Phiên
    scheduler.add_job(
        process_pending_auctions,
        trigger=IntervalTrigger(seconds=1),
        id='auction_starter_job',
        name='Start pending auctions',
        replace_existing=True
    )
    def recover_moderation():
        try:
            from app.services.moderation.moderation_service import recover_stuck_moderation_jobs
            recover_stuck_moderation_jobs()
        except Exception as exc:
            logger.warning("Moderation recovery scan failed (%s)", type(exc).__name__)
    scheduler.add_job(recover_moderation, trigger=IntervalTrigger(minutes=2),
                      id="moderation_recovery_job", name="Recover stuck moderation jobs", replace_existing=True)
    scheduler.start()
    logger.info("Đã khởi động lịch kiểm tra mở và đóng phiên mỗi giây.")
