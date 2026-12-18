from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
from app.models.base import desc
from app.core.database import SessionLocal
from app.models.auction import Auction, Bid
from app.models.enums import AuctionStatus, RecordStatus, ProductStatus, TransactionType, WalletType
from app.models.order import AuctionRecord
from app.models.financial import Wallet, WalletTransaction
from app.models.user import ReputationHistory
from app.services.wallet_service import release_deposit
from app.core.redis import get_redis_client
from app.core.websocket import manager
from datetime import datetime, timedelta, date
import logging
import asyncio

logger = logging.getLogger(__name__)
redis_client = get_redis_client()

def process_ended_auctions():
    """Hàm lõi quét và chốt tất cả phiên đấu giá đã quá hạn thời gian"""
    db = SessionLocal()
    try:
        now = datetime.now()
        # Tìm tất cả phiên đến hạn chót nhưng chưa được đóng
        ended_auctions = db.query(Auction).filter(
            Auction.status == AuctionStatus.ACTIVE,
            Auction.end_time <= now
        ).all()

        for auction in ended_auctions:
            try:
                # Tìm tất cả Bids của phiên này, sắp xếp từ Cao Nhất xuống Thấp nhất
                top_bids = db.query(Bid).filter(Bid.auction_id == auction.id)\
                    .order_by(desc(Bid.bid_amount), Bid.bid_time).all()
                
                if not top_bids:
                    # Rớt thầu (Không có ai trả giá)
                    auction.status = AuctionStatus.FAILED
                    # Trả lại trạng thái sản phẩm để có thể đăng lại
                    if auction.product:
                        auction.product.status = ProductStatus.AVAILABLE

                    from app.services.notification_service import send_notification
                    send_notification(
                        db,
                        user_id=str(auction.user_id),
                        title="Phiên đấu giá thất bại",
                        message=f"Phiên đấu giá '{auction.product.name}' đã kết thúc mà không có người tham gia trả giá. Bạn có thể đăng lại để tìm kiếm người mua mới.",
                        notification_type="auction_failed",
                        reference_id=str(auction.id)
                    )
                    logger.info(f"Đóng kết thúc Phiên {auction.id}: RỚT THẦU (Không có Bids)")
                else:
                    auction.status = AuctionStatus.ENDED
                    
                    top_users_seen = set()
                    unique_top_bids = []
                    # Lọc ra danh sách User Unique (Mỗi người lấy giá cao nhất của họ đưa ra)
                    for b in top_bids:
                        if b.user_id not in top_users_seen:
                            unique_top_bids.append(b)
                            top_users_seen.add(b.user_id)
                            
                    logger.info(f"Đóng Phiên {auction.id}: CÓ NGƯỜI TRÚNG THẦU. Top: {len(unique_top_bids)} người")
                            
                    # Sinh BIÊN BẢN TRÚNG THẦU (Dành cho duy nhất Top 1)
                    if len(unique_top_bids) > 0:
                        top_1 = unique_top_bids[0]
                        record = AuctionRecord(
                            auction_id=auction.id,
                            user_id=top_1.user_id,
                            name=f"Biên bản trúng thầu cho phiên",
                            content="Đây là văn bản xác nhận quyền trúng thầu điện tử.",
                            created_at=date.today(),
                            expiry_time=now + timedelta(hours=24), # Họ có 24h để thanh toán
                            winning_rank=1
                        )
                        db.add(record)
                        db.flush() # Bắt ID vĩnh viễn
                        
                    # HOÀN CỌC CHO NGƯỜI THUA (Từ hạng 4 trở xuống) 
                    # Những người Top 1, 2, 3 tiếp tục bị giam cọc chờ trường hợp Top 1 bùng kèo
                    top_3_user_ids = {str(b.user_id) for b in unique_top_bids[:3]}
                    
                    depositors_key = f"auction:{auction.id}:depositors"
                    if redis_client.exists(depositors_key):
                        all_depositors = redis_client.smembers(depositors_key)
                        
                        for depositor_id in all_depositors:
                            if depositor_id not in top_3_user_ids:
                                try:
                                    release_deposit(db, user_id=depositor_id, amount=auction.deposit_amount, reference_id=str(auction.id))
                                    logger.info(f"Tự động HOÀN CỌC cho User thua hạng thấp {depositor_id} của Phiên {auction.id}")
                                except Exception as e:
                                    logger.error(f"Failed to release deposit for {depositor_id}: {e}")
                        
                        # Xoá Set Redis của phiên này
                        redis_client.delete(depositors_key)
                    
                    # Chốt đơn và Bắn Thông Báo
                    if len(unique_top_bids) > 0:
                        top_1_winner_id = str(unique_top_bids[0].user_id)
                        
                        # Ghi vào Database để đọc lại sau
                        from app.services.notification_service import send_notification
                        send_notification(
                            db,
                            user_id=top_1_winner_id,
                            title="Bạn đã trúng thầu!",
                            message=f"Chúc mừng bạn là người trả giá cao nhất cho phiên {auction.id}. Vui lòng thanh toán biên bản ngay bây giờ.",
                            notification_type="auction_won",
                            reference_id=str(record.id)
                        )
                        
                        try:
                            # Tương tác với async func từ trong sync func
                            loop = asyncio.get_event_loop()
                            if loop.is_running():
                                loop.create_task(manager.broadcast_bid(str(auction.id), {
                                    "type": "auction_ended",
                                    "winner_id": top_1_winner_id,
                                    "message": f"KẾT THÚC! Chúc mừng tân chủ nhân đã trúng thầu."
                                }))
                        except Exception:
                            pass

                # Commit cục bộ cho riêng phiên này
                db.commit()
                
            except Exception as e:
                db.rollback()
                logger.error(f"Lỗi hệ thống khi cố gắng đóng Phiên {auction.id}: {str(e)}")
            
    finally:
        # Bắt buộc đóng SQL Connection khi Thread dừng
        db.close()

def process_expired_invoices():
    """Hàm quét các biên bản trúng thầu đã quá hạn thanh toán để xử lý bùng hàng"""
    db = SessionLocal()
    try:
        now = datetime.now()
        # Tìm các Biên bản (Invoice) đã quá thời hạn cho phép và chưa thanh toán
        expired_records = db.query(AuctionRecord).filter(
            AuctionRecord.status == RecordStatus.PENDING,
            AuctionRecord.expiry_time <= now
        ).all()
        
        for record in expired_records:
            try:
                auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
                if not auction:
                    continue
                
                # Cập nhật huỷ biên bản
                record.status = RecordStatus.FAILED
                
                # Khởi động bồi thường
                penalty_amount = auction.deposit_amount
                buyer_id = str(record.user_id)
                seller_id = str(auction.user_id)
                
                buyer_wallet = db.query(Wallet).filter(Wallet.user_id == buyer_id, Wallet.wallet_type == WalletType.USER_WALLET).with_for_update().first()
                seller_wallet = db.query(Wallet).filter(Wallet.user_id == seller_id, Wallet.wallet_type == WalletType.USER_WALLET).with_for_update().first()
                
                if buyer_wallet and buyer_wallet.frozen_balance >= penalty_amount:
                     # 1. Giải phỏng tiền đóng băng quay về tài khoản
                     buyer_wallet.frozen_balance -= penalty_amount
                     buyer_wallet.available_balance += penalty_amount
                     db.add(WalletTransaction(
                         source_wallet_id=buyer_wallet.id, transaction_type=TransactionType.RELEASE,
                         amount=penalty_amount, reference_id=f"timeout_rl_{record.id}", transaction_time=datetime.now()
                     ))
                     
                     # 2. Phạt: Tịch thu tiền thẳng từ khả dụng
                     buyer_wallet.available_balance -= penalty_amount
                     db.add(WalletTransaction(
                         source_wallet_id=buyer_wallet.id, transaction_type=TransactionType.PENALTY,
                         amount=penalty_amount, reference_id=f"timeout_pl_{record.id}", transaction_time=datetime.now()
                     ))
                     
                if seller_wallet:
                     # Thưởng cho người bán
                     seller_wallet.available_balance += penalty_amount
                     db.add(WalletTransaction(
                         destination_wallet_id=seller_wallet.id, transaction_type=TransactionType.TRANSFER,
                         amount=penalty_amount, reference_id=f"timeout_cmp_{record.id}", transaction_time=datetime.now()
                     ))
                     
                # Ghi sổ đen lịch sử VÀ cập nhật điểm trực tiếp trên bảng user
                from app.models.user import User as UserModel
                buyer_user = db.query(UserModel).filter(UserModel.id == buyer_id).first()
                if buyer_user:
                    buyer_user.reputation_score = max(0, (buyer_user.reputation_score or 100) - 20)
                db.add(ReputationHistory(
                    user_id=buyer_id, score_change=-20,
                    reason="Vi phạm quy định: Không thanh toán biên bản trúng thầu đúng hạn",
                    created_at=datetime.now().date()
                ))
                
                # Thuật toán tìm người trúng Vớt hạng tiếp theo
                top_bids = db.query(Bid).filter(Bid.auction_id == auction.id)\
                    .order_by(desc(Bid.bid_amount), Bid.bid_time).all()
                    
                top_users_seen = set()
                unique_top_bids = []
                for b in top_bids:
                    if b.user_id not in top_users_seen:
                        unique_top_bids.append(b)
                        top_users_seen.add(b.user_id)
                
                current_rank = record.winning_rank
                next_rank = current_rank + 1
                
                # Check nếu chưa vượt quá Top 3
                if next_rank <= 3 and len(unique_top_bids) >= next_rank:
                    next_winner = unique_top_bids[next_rank - 1]
                    new_record = AuctionRecord(
                        auction_id=auction.id,
                        user_id=next_winner.user_id,
                        name=f"Biên bản trúng thầu (Hạng {next_rank})",
                        content="Quyền mua được nhượng lại do người xếp trên không thanh toán hoặc bỏ cọc.",
                        created_at=datetime.now().date(),
                        expiry_time=now + timedelta(hours=24), # Họ cũng có 24h
                        status=RecordStatus.PENDING,
                        winning_rank=next_rank
                    )
                    db.add(new_record)
                    logger.info(f"Đã sang tên Biên bản nhượng cho Hạng {next_rank}: {next_winner.user_id}")
                    try:
                        loop = asyncio.get_event_loop()
                        if loop.is_running():
                            loop.create_task(manager.broadcast_bid(str(next_winner.user_id), {
                                "type": "new_invoice_fallback",
                                "message": "Tin vui! Người trúng thầu phiên trước đã bỏ cọc, bạn vừa được đẩy lên trúng thầu!",
                                "auction_id": str(auction.id)
                            }))
                    except Exception:
                        pass
                else:
                    # Gãy thầu hoàn toàn (Hết danh sách dự phòng)
                    auction.status = AuctionStatus.FAILED
                    # Giải phóng sản phẩm
                    if auction.product:
                        auction.product.status = ProductStatus.AVAILABLE
                    
                    from app.services.notification_service import send_notification
                    send_notification(
                        db,
                        user_id=str(auction.user_id),
                        title="Phiên đấu giá thất bại",
                        message=f"Phiên đấu giá '{auction.product.name}' đã kết thúc thất bại do người trúng thầu và các người dự phòng đều không hoàn tất thanh toán. Sản phẩm đã được trả về kho để bạn có thể đăng lại.",
                        notification_type="auction_failed",
                        reference_id=str(auction.id)
                    )
                    logger.info(f"Đã thất bại Phiên {auction.id} hoàn toàn, trả Product vào Kho.")
                    
                db.commit()
            except Exception as e:
                db.rollback()
                logger.error(f"Lỗi rò quét bùng hàng Record {record.id}: {e}")
                
    finally:
        db.close()

def process_pending_auctions():
    """Hàm quét các phiên đấu giá đã đến thời gian bắt đầu (PENDING -> ACTIVE)"""
    db = SessionLocal()
    try:
        now = datetime.now()
        # Tìm các Phiên có thời gian bắt đầu lố qua hiện tại nhưng vẫn ở PENDING
        pending_auctions = db.query(Auction).filter(
            Auction.status == AuctionStatus.PENDING,
            Auction.start_time <= now
        ).all()
        
        for auction in pending_auctions:
            moderation_status = getattr(auction, "moderation_status", None)
            if getattr(auction, "moderation_schedule_confirmation", False):
                continue
            if moderation_status not in (None, "AUTO_APPROVED", "APPROVED"):
                # Leave lifecycle untouched until an explicit moderation decision.
                if not getattr(auction, "moderation_overdue_notified", False):
                    from app.services.notification_service import send_notification
                    from app.services.moderation.moderation_service import notify_admins
                    send_notification(db, str(auction.user_id), "Phiên chưa được mở", "Phiên chưa được duyệt và đã đến giờ bắt đầu. Vui lòng liên hệ Admin để xác nhận lịch mới.", "auction_moderation", str(auction.id))
                    notify_admins(str(auction.id), "Phiên chưa duyệt đã đến giờ bắt đầu", "Phiên vẫn bị giữ ở trạng thái chờ duyệt; liên hệ người bán để xác nhận lịch mới.")
                    auction.moderation_overdue_notified = True
                continue
            if getattr(auction, "moderation_overdue_notified", False):
                auction.moderation_schedule_confirmation = True
                from app.services.notification_service import send_notification
                send_notification(db, str(auction.user_id), "Xác nhận lịch đấu giá mới", "Phiên đã được duyệt nhưng giờ bắt đầu dự kiến đã qua. Hãy xác nhận lịch mới trong trang phiên đấu giá của bạn.", "auction_moderation", str(auction.id))
                logger.info("Auction %s awaits seller schedule confirmation", auction.id)
                continue
            moderated_at = getattr(auction, "moderated_at", None)
            start_time = auction.start_time
            if moderated_at and start_time and moderated_at.replace(tzinfo=None) > start_time.replace(tzinfo=None):
                auction.moderation_schedule_confirmation = True
                auction.moderation_overdue_notified = True
                from app.services.notification_service import send_notification
                send_notification(db, str(auction.user_id), "Xác nhận lịch đấu giá mới", "Phiên được duyệt sau giờ bắt đầu dự kiến. Hãy chọn lịch mới trong trang phiên đấu giá.", "auction_moderation", str(auction.id))
                continue
            auction.status = AuctionStatus.ACTIVE
            logger.info(f"Tự động MỞ PHIÊN {auction.id}: Đã đến giờ diễn ra (ACTIVE)!")
            
        if pending_auctions:
            db.commit()
    except Exception as e:
        db.rollback()
        logger.error(f"Lỗi khi rò quét mở phiên Pending: {e}")
    finally:
        db.close()

def start_scheduler():
    scheduler = BackgroundScheduler()
    # Chạy vòng lặp định kỳ mỗi 60 giây
    scheduler.add_job(
        process_ended_auctions,
        trigger=IntervalTrigger(minutes=1),
        id='auction_closer_job',
        name='Scan and finish ended auctions every minute',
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
        trigger=IntervalTrigger(minutes=1),
        id='auction_starter_job',
        name='Scan and start pending auctions every minute',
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
    logger.info("Chạy thành công APScheduler chạy ngầm 1-phút/lần.")
