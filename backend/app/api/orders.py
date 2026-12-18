import uuid
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.core.database import Session, get_mongo_db
from app.api.dependencies import get_db, get_current_user, get_current_admin
from app.models.user import User, ReputationHistory
from app.models.enums import RecordStatus, OrderStatus, WalletType
from app.models.order import AuctionRecord, Order, Dispute, DisputeStatus
from app.models.auction import Auction, Bid
from app.models.financial import Wallet
from app.services.wallet_service import (
    release_deposit,
    execute_full_payment,
    settle_escrow,
    is_order_disbursed,
)
from app.services.notification_service import send_notification
from app.services.auction_closer import ranked_bids
from app.services.ekyc_service import EkycService

router = APIRouter(tags=["orders"])

class CheckoutRequest(BaseModel):
    dia_chi_giao_hang: str
    ghi_chu: str = ""
    pin_code: str

def _invoice_status(record):
    if record.status == RecordStatus.PENDING and record.expiry_time and record.expiry_time <= datetime.now():
        return "EXPIRED"
    return record.status.value


def _winning_price(db, record, auction):
    if record.winning_price is not None:
        return record.winning_price
    if (record.winning_rank or 1) > 1:
        # Before the snapshot was added, only the bids recorded the runner-up's price.
        bid = db.query(Bid).filter(Bid.auction_id == auction.id, Bid.user_id == record.user_id).order_by(
            Bid.bid_amount.desc()
        ).first()
        if not bid:
            raise HTTPException(409, "Không tìm thấy giá đã đặt của người được chuyển quyền mua.")
        return bid.bid_amount
    return auction.current_price


@router.get("/invoices/{invoice_id}")
def get_invoice_detail(
    invoice_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Lấy chi tiết Biên bản trúng thầu kèm thông tin tính toán thực tế từ DB.
    Hỗ trợ cả 2 dạng ID: auction_record.id HOẶC auction.id (fallback cho thông báo cũ)
    """
    # Thử tìm theo auction_record.id trước
    record = db.query(AuctionRecord).filter(AuctionRecord.id == invoice_id).first()
    
    # Fallback: thử tìm theo auction_id (cho thông báo cũ lưu auction_id)
    if not record:
        record = db.query(AuctionRecord).filter(
            AuctionRecord.auction_id == invoice_id,
            AuctionRecord.user_id == current_user.id
        ).order_by(AuctionRecord.created_at.desc()).first()
    
    if not record:
        raise HTTPException(status_code=404, detail="Biên bản không tồn tại")
    
    if str(record.user_id) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Bạn không có quyền xem biên bản này")
    
    auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
    if not auction:
        raise HTTPException(status_code=404, detail="Không tìm thấy phiên đấu giá liên kết")
    
    # Lấy thông tin sản phẩm
    product = auction.product
    
    # Lấy thông tin người mua (trước dùng trong Shipping)
    from app.models.user import Address
    buyer_addresses = db.query(Address).filter(Address.user_id == current_user.id).all()
    primary_address = None
    if buyer_addresses:
        a = buyer_addresses[0]
        primary_address = f"{a.address_line}, {a.ward}, {a.district}, {a.city}"
    
    # Lấy platform_fee từ phiên (đơn vị %)
    platform_fee_pct = float(auction.platform_fee) if auction.platform_fee is not None else 5.0
    winning_price = float(_winning_price(db, record, auction))
    deposit = float(auction.deposit_amount)
    platform_fee_amount = winning_price * (platform_fee_pct / 100)
    # Số tiền cần trả thêm (sau khi trừ cọc)
    remaining_to_pay = winning_price - deposit
    
    # Hình ảnh sản phẩm — lấy từ bảng image qua relationship
    cover_image = None
    if product and product.images:
        # Ưu tiên ảnh có is_cover=True, nếu không lấy ảnh đầu tiên
        cover_img = next((img for img in product.images if img.is_cover), None)
        if not cover_img:
            cover_img = product.images[0]
        cover_image = cover_img.file_url if cover_img else None

    return {
        "id": str(record.id),
        "status": _invoice_status(record),
        "expiry_time": record.expiry_time.isoformat() if record.expiry_time else None,
        "winning_rank": record.winning_rank,
        # Thông tin sản phẩm
        "product_name": product.name if product else "Không rõ",
        "product_description": product.description if product else "",
        "cover_image": cover_image,
        # Thông tin giá
        "winning_price": winning_price,
        "deposit_already_paid": deposit,
        "platform_fee_pct": platform_fee_pct,
        "platform_fee_amount": platform_fee_amount,
        "remaining_to_pay": remaining_to_pay,
        # Thông tin người mua
        "buyer_name": current_user.full_name,
        "buyer_phone": current_user.phone_number,
        "buyer_address": primary_address or "",
        # Thông tin ví
        "wallet_balance": float(db.query(Wallet).filter(Wallet.user_id == current_user.id).first().available_balance) if db.query(Wallet).filter(Wallet.user_id == current_user.id).first() else 0.0
    }

@router.post("/invoices/{invoice_id}/checkout")
async def checkout_invoice(
    invoice_id: str,
    payload: CheckoutRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        # Thử tìm theo auction_record.id trước
        record = db.query(AuctionRecord).filter(
            AuctionRecord.id == invoice_id
        ).with_for_update().first()
        
        # Fallback: tìm theo auction_id (cho thông báo cũ lưu auction_id)
        if not record:
            record = db.query(AuctionRecord).filter(
                AuctionRecord.auction_id == invoice_id,
                AuctionRecord.user_id == current_user.id
            ).order_by(AuctionRecord.created_at.desc()).with_for_update().first()
        
        if not record:
            raise HTTPException(status_code=404, detail="Biên bản không tồn tại")
        
        if str(record.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ người trúng thầu (Winner) mới được phép thanh toán biên bản này")
            
        if _invoice_status(record) == "EXPIRED":
            raise HTTPException(409, "Biên bản đã hết hạn thanh toán.")
        if record.status != RecordStatus.PENDING or record.processing_token:
            raise HTTPException(status_code=400, detail="Biên bản không ở trạng thái CHO_THANH_TOAN")
            
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        if not auction:
            raise HTTPException(status_code=500, detail="Có lỗi khi truy xuất thông tin phiên đối chiếu")
            
        # Bước 2: Xử lý tiền tệ và bảo mật PIN
        wallet = db.query(Wallet).filter(Wallet.user_id == current_user.id,
                                         Wallet.wallet_type == WalletType.USER_WALLET).first()
        if not wallet or not wallet.pin_code:
            raise HTTPException(status_code=400, detail="Bạn chưa thiết lập mã PIN bảo mật cho ví. Vui lòng thiết lập tại Hồ sơ trước khi thanh toán.")
            
        from app.core.security import verify_password
        if not verify_password(payload.pin_code, wallet.pin_code):
            raise HTTPException(status_code=400, detail="Mã PIN không chính xác!")

        tong_tien_hang = _winning_price(db, record, auction)
        tien_coc_da_giu = auction.deposit_amount
        execute_full_payment(db, record, tong_tien_hang, tien_coc_da_giu)

        # Bước 3: Cập nhật Trạng thái Biên Bản
        record.status = RecordStatus.SUCCESS
        
        # Ghi đơn cùng giao dịch thanh toán trước khi xử lý các cọc dự phòng.
        new_order = Order(
            auction_record_id=record.id,
            total_amount=tong_tien_hang,
            created_at=date.today(),
            status=OrderStatus.PENDING_SHIP,
            shipping_address=payload.dia_chi_giao_hang,
            note=payload.ghi_chu,
        )
        db.add(new_order)
        db.commit()

        # Bước 4: Hoàn cọc cho những người tham gia khác (Hạng 2, Hạng 3)
        rank = record.winning_rank or 1
        for bid in ranked_bids(db, auction.id)[rank:3]:
            other_uid = bid.user_id
            try:
                # Kiểm tra xem họ có đang bị giam cọc không để tránh lỗi
                release_deposit(db, user_id=str(other_uid), amount=auction.deposit_amount, reference_id=f"refund_others_{auction.id}")
            except HTTPException as exc:
                if exc.status_code not in (400, 404):
                    raise
        
        # Thông báo cho người bán
        seller_id = str(auction.user_id)
        send_notification(
            db, 
            user_id=seller_id,
            title="Đơn hàng mới - Chờ giao",
            message=f"Vật phẩm '{auction.product.name}' đã được thanh toán! Vui lòng chuẩn bị hàng và cập nhật thông tin vận chuyển để người mua theo dõi.",
            notification_type="order_paid_notification",
            reference_id=str(new_order.id)
        )
        
        return {"message": "Thanh toán thành công. Tiền đang được Sàn Mua Bán bảo vệ (Escrow)!"}

    except HTTPException as h_e:
        db.rollback()
        raise h_e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống khi thanh toán: {str(e)}")

class ShippingRequest(BaseModel):
    carrier_name: str
    tracking_number: str
    estimated_delivery: date

@router.post("/orders/{order_id}/shipping")
async def update_shipping(
    order_id: str,
    payload: ShippingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        order, record, auction = _order_details(db, order_id)
        if str(auction.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ có Người bán sản phẩm mới được cập nhật vận đơn")
            
        if order.status != OrderStatus.PENDING_SHIP:
            raise HTTPException(status_code=400, detail="Đơn hàng này không ở trạng thái Cho Giao Hàng")
            
        with _process_order(db, order):
            order.status = OrderStatus.SHIPPING
            order.shipping_provider = payload.carrier_name
            order.shipping_code = payload.tracking_number
            order.shipped_at = datetime.now()
            order.estimated_delivery_date = payload.estimated_delivery

        # Bắn Notification cho Người Mua
        buyer_id = str(record.user_id)
        send_notification(
            db,
            user_id=buyer_id,
            title="Đơn hàng đã xuất kho",
            message=f"Đơn hàng '{auction.product.name}' đã được giao cho đơn vị {payload.carrier_name}. Dự kiến giao hàng: {payload.estimated_delivery}. Mã vận đơn: {payload.tracking_number}.",
            notification_type="order_shipped",
            reference_id=str(order.id)
        )
        
        return {"message": "Đã cập nhật vận đơn thành công. Trạng thái đơn hàng đã chuyển sang SHIPPING."}
        
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống máy chủ vận đơn: {str(e)}")

def _calculate_payout(order: Order, auction: Auction):
    if order.total_amount is None or order.total_amount <= 0:
        raise HTTPException(409, "Giá trị đơn hàng không hợp lệ.")
    percentage = auction.platform_fee if auction.platform_fee is not None else Decimal("5")
    fee = (order.total_amount * percentage / 100).quantize(Decimal("0.01"))
    return fee, order.total_amount - fee


def _order_details(db, order_id, buyer=None):
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(404, "Đơn hàng không tồn tại.")
    record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
    if not record:
        raise HTTPException(409, "Không tìm thấy biên bản trúng đấu giá.")
    if buyer and record.user_id != buyer.id:
        raise HTTPException(403, "Chỉ người mua mới có quyền thực hiện thao tác này.")
    auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
    if not auction or not auction.user_id:
        raise HTTPException(409, "Không xác định được phiên đấu giá và người bán.")
    return order, record, auction


def _check_shipping(db, order):
    if order.status != OrderStatus.SHIPPING:
        raise HTTPException(409, "Chỉ có thể xác nhận hoặc khiếu nại đơn đang giao.")
    if db.query(Dispute).filter(Dispute.order_id == order.id).first():
        raise HTTPException(409, "Đơn hàng đã có khiếu nại.")


@contextmanager
def _process_order(db, order):
    """Chỉ một yêu cầu được xử lý trạng thái vừa đọc, kể cả sau khi tải ảnh."""
    if order.processing_token:
        raise HTTPException(409, "Đơn đang được xử lý. Vui lòng tải lại.")
    orders = get_mongo_db().orders
    token = uuid.uuid4().hex
    claim = orders.update_one(
        {"_id": order.id, "status": order.status.value, "rating_score": order.rating_score,
         "processing_token": None},
        {"$set": {"processing_token": token}},
    )
    if not claim.modified_count:
        raise HTTPException(409, "Đơn đang được xử lý hoặc đã thay đổi. Vui lòng tải lại.")
    try:
        yield
    except HTTPException:
        # Chỉ bỏ khóa khi kiểm tra nghiệp vụ thất bại trước khi chuyển tiền.
        orders.update_one({"_id": order.id, "processing_token": token}, {"$unset": {"processing_token": ""}})
        raise
    # MongoSession thay thế đơn bằng bản đã cập nhật, đồng thời xóa token.
    # Nếu lỗi ghi giữa chừng, giữ khóa để tránh chi tiền lần nữa.
    db.commit()


def _notify_all_admins(db, dispute):
    mongo = get_mongo_db()
    admin_roles = mongo.roles.distinct("_id", {"name": "ADMIN"})
    accounts = mongo.account_roles.distinct("account_id", {"role_id": {"$in": admin_roles}})
    for user in mongo.users.find({"account_id": {"$in": accounts}}, {"_id": 1}):
        send_notification(
            db, str(user["_id"]), "Đơn hàng có khiếu nại mới",
            f"Đơn {dispute.order_id[:8]} cần xem xét. Lý do: {dispute.reason}",
            "admin_dispute_alert", str(dispute.id),
        )


def _change_reputation(db, user_id, delta, reason):
    user = db.query(User).filter(User.id == user_id).first()
    if user:
        old_score = user.reputation_score
        user.reputation_score = max(0, min(100, old_score + delta))
        db.add(ReputationHistory(
            user_id=user.id, score_change=user.reputation_score - old_score,
            reason=reason, created_at=date.today(),
        ))


@router.post("/orders/{order_id}/confirm-receipt")
async def confirm_receipt(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, record, auction = _order_details(db, order_id, current_user)
    _check_shipping(db, order)
    fee, payout = _calculate_payout(order, auction)
    with _process_order(db, order):
        settle_escrow(db, order, record, seller_id=auction.user_id, platform_fee=fee)
        order.status = OrderStatus.COMPLETED
        order.received_at = datetime.now()

    send_notification(
        db, auction.user_id, "Giải ngân thành công",
        f"Người mua đã nhận đơn {order_id[:8]}. Bạn nhận {payout:,} VNĐ sau khi trừ phí sàn {fee:,} VNĐ.",
        "order_completed", order.id,
    )
    return {
        "message": "Đã xác nhận nhận hàng và giải ngân cho người bán.",
        "payout": float(payout), "platform_fee": float(fee),
    }


class CompleteOrderRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str


@router.post("/orders/{order_id}/complete")
async def complete_order(
    order_id: str,
    payload: CompleteOrderRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, record, auction = _order_details(db, order_id, current_user)
    if order.status not in (OrderStatus.RECEIVED, OrderStatus.COMPLETED):
        raise HTTPException(409, "Bạn phải xác nhận nhận hàng trước khi đánh giá.")
    if order.rating_score is not None:
        raise HTTPException(409, "Đơn hàng này đã được đánh giá.")
    if db.query(Dispute).filter(Dispute.order_id == order.id, Dispute.status == DisputeStatus.PENDING).first():
        raise HTTPException(409, "Đơn hàng đang có khiếu nại chờ xử lý.")

    fee, payout = _calculate_payout(order, auction)
    with _process_order(db, order):
        # Chỉ đơn RECEIVED của phiên bản cũ mới còn chờ giải ngân lúc đánh giá.
        legacy_payout = order.status == OrderStatus.RECEIVED and not is_order_disbursed(db, order.id)
        if legacy_payout:
            settle_escrow(db, order, record, seller_id=auction.user_id, platform_fee=fee)
        order.rating_score = payload.rating
        order.review_content = payload.comment
        order.review_date = date.today()
        order.status = OrderStatus.COMPLETED
        _change_reputation(db, auction.user_id, (payload.rating - 3) * 2,
                           f"Nhận đánh giá {payload.rating} sao từ đơn hàng {order.id}")
    if legacy_payout:
        send_notification(db, auction.user_id, "Giải ngân thành công",
                          f"Bạn nhận {payout:,} VNĐ từ đơn {order.id[:8]}.", "order_completed", order.id)
    return {"message": "Đã gửi đánh giá.", "payout": float(payout)}


@router.post("/orders/{order_id}/dispute")
async def create_dispute(
    order_id: str,
    reason: str = Form(..., max_length=1000),
    description: str = Form(..., max_length=2000),
    evidence_images: Optional[List[UploadFile]] = File(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order, _, auction = _order_details(db, order_id, current_user)
    _check_shipping(db, order)
    if not reason.strip() or not description.strip():
        raise HTTPException(422, "Vui lòng nhập lý do và mô tả chi tiết khiếu nại.")

    uploaded_urls = []
    for img in evidence_images or []:
        if not img.filename:
            continue
        extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get(img.content_type)
        if not extension:
            raise HTTPException(422, "Bằng chứng phải là ảnh JPEG, PNG hoặc WebP.")
        filename = f"dispute_{uuid.uuid4().hex}.{extension}"
        url = await EkycService.upload_image(await img.read(), filename)
        if not url:
            raise HTTPException(502, "Không thể tải ảnh bằng chứng khiếu nại.")
        uploaded_urls.append(url)

    dispute = Dispute(
        order_id=order.id, user_id=current_user.id,
        reason=reason.strip(), description=description.strip(),
        evidence_url=",".join(uploaded_urls), status=DisputeStatus.PENDING,
        created_at=datetime.now(),
    )
    with _process_order(db, order):
        order.status = OrderStatus.DISPUTED
        db.add(dispute)

    send_notification(
        db, auction.user_id, "Đơn hàng có khiếu nại",
        f"Người mua khiếu nại đơn {order_id[:8]} ({dispute.reason}). Sàn giữ tiền chờ Admin xử lý.",
        "order_disputed", dispute.id,
    )
    _notify_all_admins(db, dispute)
    return {"message": "Đã gửi khiếu nại. Sàn giữ tiền chờ Admin xử lý.", "dispute_id": dispute.id}


class ResolveDisputeRequest(BaseModel):
    decision: str
    reason: Optional[str] = Field(default=None, max_length=2000)


@router.patch("/admin/disputes/{dispute_id}/resolve")
async def resolve_dispute(
    dispute_id: str,
    payload: ResolveDisputeRequest,
    admin_user: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    from app.api.admin import _audit

    if payload.decision not in ("RESOLVED", "REJECTED"):
        raise HTTPException(422, "Vui lòng chọn chấp nhận hoặc từ chối khiếu nại.")
    accepted = payload.decision == "RESOLVED"
    reason = (payload.reason or "").strip()
    if not accepted and len(reason) < 3:
        raise HTTPException(422, "Lý do từ chối phải có ít nhất 3 ký tự.")
    reason = reason or "Admin chấp nhận khiếu nại của người mua."
    dispute = db.query(Dispute).filter(Dispute.id == dispute_id).first()
    if not dispute:
        raise HTTPException(404, "Hồ sơ khiếu nại không tồn tại.")
    if dispute.status != DisputeStatus.PENDING:
        raise HTTPException(409, "Khiếu nại này đã được xử lý.")
    order, record, auction = _order_details(db, dispute.order_id)
    buyer_id, seller_id = record.user_id, auction.user_id
    if order.status != OrderStatus.DISPUTED or buyer_id != dispute.user_id:
        raise HTTPException(409, "Đơn hàng không khớp với hồ sơ khiếu nại.")

    with _process_order(db, order):
        if accepted:
            settle_escrow(db, order, record, dispute_id=dispute.id)
            order.status = OrderStatus.REFUNDED
            _change_reputation(db, seller_id, -30, f"Khiếu nại đơn {order.id[:8]} được chấp nhận: {reason}")
            title = "Khiếu nại được chấp nhận"
            outcome = f"Đã hoàn 100% tiền đơn {order.id[:8]} ({order.total_amount:,} VNĐ) vào ví người mua."
        else:
            fee, payout = _calculate_payout(order, auction)
            settle_escrow(db, order, record, seller_id=seller_id, platform_fee=fee, dispute_id=dispute.id)
            order.status = OrderStatus.COMPLETED
            title = "Khiếu nại bị từ chối"
            outcome = f"Đã giải ngân {payout:,} VNĐ cho người bán đơn {order.id[:8]} sau khi trừ phí sàn {fee:,} VNĐ."

        dispute.status = DisputeStatus(payload.decision)
        dispute.resolution_reason = reason
        dispute.resolved_by = admin_user.id
        dispute.resolved_at = datetime.now()

    _audit(admin_user, "dispute.resolve", "dispute", dispute.id, before={"status": "PENDING"},
           after={"status": payload.decision, "order_status": order.status.value}, reason=reason)
    for user_id in (buyer_id, seller_id):
        send_notification(db, user_id, title, f"{outcome} Lý do: {reason}", "court_decision", order.id)
    return {"message": outcome}


@router.get("/orders/me/purchases")
def get_my_purchases(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    records = db.query(AuctionRecord).filter(AuctionRecord.user_id == current_user.id).all()
    results = []
    for r in records:
        order = db.query(Order).filter(Order.auction_record_id == r.id).first()
        auction = db.query(Auction).filter(Auction.id == r.auction_id).first()
        latest_dispute = None
        if order:
            latest_dispute = db.query(Dispute).filter(Dispute.order_id == order.id).order_by(Dispute.created_at.desc()).first()
        if auction:
            results.append({
                "invoice_id": str(r.id),
                "order_id": str(order.id) if order else None,
                "auction_name": auction.product.name if auction.product else "Thất lạc danh tính",
                "total_amount": float(order.total_amount) if order else float(_winning_price(db, r, auction)),
                "status": order.status.value if order else _invoice_status(r),
                "created_at": str(order.created_at) if order else str(r.created_at),
                "is_invoice": not bool(order),
                "has_review": bool(order and order.rating_score is not None),
                "dispute_status": latest_dispute.status.value if latest_dispute else None,
                "dispute_reason": latest_dispute.reason if latest_dispute else None,
                "resolution_reason": getattr(latest_dispute, "resolution_reason", None) if latest_dispute else None,
            })
    return results

@router.get("/orders/me/sales")
def get_my_sales(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    auctions = db.query(Auction).filter(Auction.user_id == current_user.id).all()
    results = []
    for a in auctions:
        records = db.query(AuctionRecord).filter(AuctionRecord.auction_id == a.id).all()
        for r in records:
            order = db.query(Order).filter(Order.auction_record_id == r.id).first()
            if order:
                latest_dispute = db.query(Dispute).filter(Dispute.order_id == order.id).order_by(Dispute.created_at.desc()).first()
                results.append({
                    "order_id": str(order.id),
                    "auction_name": a.product.name if a.product else "",
                    "total_amount": float(order.total_amount),
                    "status": order.status.value,
                    "created_at": str(order.created_at),
                    "dispute_status": latest_dispute.status.value if latest_dispute else None,
                    "dispute_reason": latest_dispute.reason if latest_dispute else None,
                    "resolution_reason": getattr(latest_dispute, "resolution_reason", None) if latest_dispute else None,
                })
    return results

@router.get("/admin/disputes")
def get_all_disputes(admin_user: User = Depends(get_current_admin), db: Session = Depends(get_db)):
    disputes = db.query(Dispute).order_by(Dispute.created_at.desc()).all()
    results = []
    for d in disputes:
        results.append({
            "id": str(d.id),
            "order_id": str(d.order_id),
            "user_id": str(d.user_id),
            "reason": d.reason,
            "description": d.description,
            "evidence_url": d.evidence_url,
            "status": d.status.value,
            "resolution_reason": d.resolution_reason,
            "resolved_by": d.resolved_by,
            "resolved_at": d.resolved_at,
            "created_at": str(d.created_at)
        })
    return results
