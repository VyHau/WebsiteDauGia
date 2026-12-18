from app.core.database import Session
from app.models.auction import Auction, Bid
from app.models.user import User
from app.models.enums import AuctionStatus
from app.services.wallet_service import hold_deposit
from app.core.redis import get_redis_client
from app.core.websocket import manager
from fastapi import HTTPException
from decimal import Decimal
from datetime import datetime, timedelta

redis_client = get_redis_client()

def hide_user_name(full_name: str) -> str:
    """Che tên người dùng để bảo vệ danh tính theo chuẩn sàn TMĐT (Shopee/Lazada)"""
    if not full_name:
        return "Ẩn danh"
    name = str(full_name).strip()
    if not name:
        return "Ẩn danh"
    parts = name.split()
    if len(parts) == 1:
        single = parts[0]
        if len(single) <= 2:
            return single[0] + "***"
        return single[:2] + "***" + single[-1]

    # Nhiều từ (VD: Trần Thị Đấu Giá -> Tr***á)
    first_part = parts[0][:2] if len(parts[0]) >= 2 else parts[0]
    last_char = parts[-1][-1]
    return f"{first_part}***{last_char}"

class BiddingService:
    @staticmethod
    def _get_redis_key(auction_id: str) -> str:
        return f"auction:{auction_id}:depositors"

    @staticmethod
    def ensure_redis_cache(db: Session, auction_id: str):
        """Khôi phục Set Redis nếu Cache Server vừa bị khởi động lại"""
        key = BiddingService._get_redis_key(auction_id)
        if not redis_client.exists(key):
            # Truy vấn danh sách người đã chốt bid an toàn trước đó
            bidders = db.query(Bid.user_id).filter(Bid.auction_id == auction_id).distinct().all()
            if bidders:
                ids = [str(b[0]) for b in bidders]
                redis_client.sadd(key, *ids)

    @staticmethod
    async def process_bid(db: Session, current_user: User, auction_id: str, bid_amount: Decimal):
        key_redis = BiddingService._get_redis_key(auction_id)
        
        # 1. Pessimistic Lock Database Record để chống Race Condition ngay lập tức
        auction = db.query(Auction).filter(Auction.id == auction_id).with_for_update().first()
        if not auction:
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên đấu giá")

        moderation_status = getattr(auction, "moderation_status", None)
        if moderation_status not in (None, "AUTO_APPROVED", "APPROVED"):
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên đấu giá")
            
        if auction.status != AuctionStatus.ACTIVE:
            raise HTTPException(status_code=400, detail="Phiên đấu giá đang không hoạt động")
            
        if str(auction.user_id) == str(current_user.id):
            raise HTTPException(status_code=403, detail="Chủ sở hữu không được phép tự đặt giá cho sản phẩm của mình")
            
        if auction.end_time <= datetime.now():
            raise HTTPException(status_code=400, detail="Thời gian đấu giá đã kết thúc")
            
        if bid_amount < auction.current_price + auction.step_price:
            raise HTTPException(status_code=400, detail="Giá đã thay đổi hoặc bước giá không hợp lệ, vui lòng ra giá cao hơn!")

        # Restore cache nếu rớt
        BiddingService.ensure_redis_cache(db, auction_id)

        # 2. Xử lý đặt cọc qua Redis
        user_id_str = str(current_user.id)
        is_depositor = redis_client.sismember(key_redis, user_id_str)
        
        if not is_depositor:
            # Chưa từng xuống cọc phòng này -> Trừ Ví
            try:
                hold_deposit(db, user_id=user_id_str, amount=auction.deposit_amount, reference_id=str(auction.id))
            except HTTPException as e:
                raise HTTPException(status_code=400, detail=f"Hold cọc thất bại: {e.detail}")
            # Cache thẻ lên Redis
            redis_client.sadd(key_redis, user_id_str)

        # 3. Ghi giá mới xuống SQL & Update Giá
        now = datetime.now()
        
        # Anti-sniping: Nếu có lượt trả giá trong 60 giây cuối cùng, tự động gia hạn thêm 60 giây
        remaining_seconds = (auction.end_time - now).total_seconds()
        extended = False
        if 0 < remaining_seconds <= 60:
            auction.end_time = auction.end_time + timedelta(seconds=60)
            extended = True

        new_bid = Bid(
            user_id=current_user.id,
            auction_id=auction.id,
            bid_amount=bid_amount,
            bid_time=now
        )
        db.add(new_bid)
        
        auction.current_price = bid_amount
        db.commit()

        # 4. Bắn pháo sự kiện (Realtime)
        bid_packet = {
            "type": "new_bid",
            "bidder_id": str(current_user.id),
            "bid_amount": float(bid_amount),
            "bidder_name": hide_user_name(current_user.full_name),
            "bid_time": new_bid.bid_time.isoformat(),
            "time_extended": extended,
            "new_end_time": auction.end_time.isoformat() if extended else None
        }
        await manager.broadcast_bid(auction_id, bid_packet)
        return bid_packet
