from app.core.database import Session, get_mongo_db
from app.models.auction import Auction, Bid
from app.models.user import User
from app.models.enums import AuctionStatus
from app.services.wallet_service import hold_deposit
from app.services.auction_settlement import claim_auction
from app.core.websocket import manager
from fastapi import HTTPException
from decimal import Decimal
from datetime import datetime, timedelta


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
    async def process_bid(db: Session, current_user: User, auction_id: str, bid_amount: Decimal):
        auction = db.query(Auction).filter(Auction.id == auction_id).first()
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

        with claim_auction(auction):
            # Check persisted bids under the auction claim. An evicted cache must
            # never cause a second debit or let a bidder skip the deposit.
            prior = get_mongo_db().bids.find_one(
                {"auction_id": auction.id, "user_id": current_user.id}, {"_id": 1}
            )
            if not prior:
                hold_deposit(db, user_id=current_user.id, amount=auction.deposit_amount, reference_id=auction.id)

            now = datetime.now()
            extended = 0 < (auction.end_time - now).total_seconds() <= 60
            if extended:
                auction.end_time += timedelta(seconds=60)
            new_bid = Bid(user_id=current_user.id, auction_id=auction.id,
                          bid_amount=bid_amount, bid_time=now)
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
        if extended:
            manager.catalog_changed()
        return bid_packet
