from fastapi import APIRouter, Depends, HTTPException, status
from app.core.database import Session
from app.api.dependencies import get_db, get_current_user, get_current_admin
from app.models.user import User
from app.models.enums import RecordStatus, OrderStatus, TransactionType
from app.models.order import AuctionRecord, Order, Dispute, DisputeStatus
from app.models.auction import Auction
from app.models.financial import Wallet, WalletTransaction
from app.services.wallet_service import release_deposit, execute_full_payment
from app.services.notification_service import send_notification
from app.services.ekyc_service import EkycService
from pydantic import BaseModel
from datetime import date, datetime
import asyncio
from fastapi import UploadFile, File, Form
from typing import List, Optional

router = APIRouter(tags=["orders"])

class CheckoutRequest(BaseModel):
    dia_chi_giao_hang: str
    ghi_chu: str = ""
    pin_code: str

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
    platform_fee_pct = float(auction.platform_fee) if auction.platform_fee else 0.0
    winning_price = float(auction.current_price)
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
        "status": record.status.value,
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
        # Bước 1: Khóa (Lock) biên bản hiện tại tránh Double-spending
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
            
        if record.status != RecordStatus.PENDING:
            raise HTTPException(status_code=400, detail="Biên bản không ở trạng thái CHO_THANH_TOAN")
            
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        if not auction:
            raise HTTPException(status_code=500, detail="Có lỗi khi truy xuất thông tin phiên đối chiếu")
            
        # Bước 2: Xử lý tiền tệ và bảo mật PIN
        wallet = db.query(Wallet).filter(Wallet.user_id == current_user.id).first()
        if not wallet or not wallet.pin_code:
            raise HTTPException(status_code=400, detail="Bạn chưa thiết lập mã PIN bảo mật cho ví. Vui lòng thiết lập tại Hồ sơ trước khi thanh toán.")
            
        from app.core.security import verify_password
        if not verify_password(payload.pin_code, wallet.pin_code):
            raise HTTPException(status_code=400, detail="Mã PIN không chính xác!")

        tong_tien_hang = auction.current_price
        tien_coc_da_giu = auction.deposit_amount
        so_tien_con_lai = tong_tien_hang - tien_coc_da_giu
        
        # 2a. Gỡ cọc: Tự động chuyển TienCoc từ Đóng Băng về lại Số Dư Khả Dụng
        release_deposit(db, user_id=str(current_user.id), amount=tien_coc_da_giu, reference_id=f"refund_dep_{invoice_id}")
        
        # 2b. Thanh toán Escrow: Rút toàn bộ tiền hàng từ user -> Đưa vào ví hệ thống
        execute_full_payment(db, user_id=str(current_user.id), amount=tong_tien_hang, reference_id=f"pay_escrow_{invoice_id}")
        
        # Bước 3: Cập nhật Trạng thái Biên Bản
        record.status = RecordStatus.SUCCESS
        
        # Bước 4: Hoàn cọc cho những người tham gia khác (Hạng 2, Hạng 3)
        # Vì khi chốt phiên, chúng ta giam cọc Top 3. Giờ Top 1 đã trả tiền thì phải nhả cọc cho Top 2, 3.
        from app.models.auction import Bid
        top_bids = db.query(Bid).filter(Bid.auction_id == auction.id).order_by(Bid.bid_amount.desc()).all()
        unique_bidders = []
        seen_users = set()
        for b in top_bids:
            if b.user_id not in seen_users:
                unique_bidders.append(b.user_id)
                seen_users.add(b.user_id)
        
        # Nhả cọc cho Rank 2 và Rank 3 (nếu có)
        other_winners = unique_bidders[1:3] # Lấy Hạng 2 và 3
        for other_uid in other_winners:
            try:
                # Kiểm tra xem họ có đang bị giam cọc không để tránh lỗi
                release_deposit(db, user_id=str(other_uid), amount=auction.deposit_amount, reference_id=f"refund_others_{auction.id}")
            except:
                pass # Nếu họ đã được hoàn trước đó hoặc có lỗi thì bỏ qua
        
        # Bước 5: Chuyển hoá Biên bản thành Đơn Hàng Vận Chuyển (Order Table)
        new_order = Order(
            auction_record_id=record.id,
            total_amount=tong_tien_hang,
            created_at=date.today(),
            status=OrderStatus.PENDING_SHIP,
            shipping_address=payload.dia_chi_giao_hang,
            note=payload.ghi_chu
        )
        db.add(new_order)
        
        # Commit Database cứng
        db.commit()

        # Bước 6: Thông báo cho Người bán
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
        # Load kèm relation AuctionRecord->Auction để ktra quền
        order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
        if not order:
            raise HTTPException(status_code=404, detail="Không tìm thấy Đơn hàng vận chuyển")
            
        record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        
        if str(auction.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ có Người bán sản phẩm mới được cấp nhật vận đơn")
            
        if order.status != OrderStatus.PENDING_SHIP:
            raise HTTPException(status_code=400, detail="Đơn hàng này không ở trạng thái Cho Giao Hàng")
            
        # Cập nhật thông tin
        order.status = OrderStatus.SHIPPING
        order.shipping_provider = payload.carrier_name
        order.shipping_code = payload.tracking_number
        order.shipped_at = datetime.now()
        order.estimated_delivery_date = payload.estimated_delivery
        
        db.commit()
        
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
        
        return {"message": "Đã cập nhật vận đơn thành công. Trạng thái dơn hàng đã chuyển sang SHIPPING."}
        
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống máy chủ vận đơn: {str(e)}")

@router.post("/orders/{order_id}/confirm-receipt")
async def confirm_receipt(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
        if not order:
            raise HTTPException(status_code=404, detail="Order không tồn tại")
            
        record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
        
        if str(record.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ người mua mới có quyền xác nhận nhận hàng")
            
        if order.status != OrderStatus.SHIPPING:
            raise HTTPException(status_code=400, detail="Đơn hàng phải ở trạng thái Đang giao mới có thể xác nhận")
            
        order.status = OrderStatus.RECEIVED
        order.received_at = datetime.now()
        db.commit()
        
        return {"message": "Xác nhận đã nhận hàng thành công. Bây giờ bạn có thể để lại đánh giá."}
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi xác nhận nhận hàng: {str(e)}")

class CompleteOrderRequest(BaseModel):
    rating: int
    comment: str

@router.post("/orders/{order_id}/complete")
async def complete_order(
    order_id: str,
    payload: CompleteOrderRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        # 1. Ktra
        order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
        if not order:
            raise HTTPException(status_code=404, detail="Order không tồn tại")
            
        record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        
        # Chỉ người Mua (Chủ biên bản) mới được xác nhận Hoàn tất
        if str(record.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ Người mua mới có quyền hoàn tất đơn hàng")
            
        if order.status != OrderStatus.RECEIVED:
            raise HTTPException(status_code=400, detail="Bạn phải xác nhận đã nhận hàng trước khi đánh giá!")
            
        # 2. Xử lý Rating & Uy tín
        order.rating_score = payload.rating
        order.review_content = payload.comment
        order.review_date = datetime.now().date()
        order.status = OrderStatus.COMPLETED
        
        # Uy tín (Seller)
        from app.models.user import ReputationHistory
        seller = db.query(User).filter(User.id == auction.user_id).first()
        if seller:
            score_diff = (payload.rating - 3) * 2 # VD 5 sao = 4, 1 sao = -4
            new_reputation = seller.reputation_score + score_diff
            new_reputation = max(0, min(100, new_reputation)) # Kẹp mốc 0-100
            
            # Tính toán lượng thay đổi thực thế
            actual_diff = new_reputation - seller.reputation_score
            seller.reputation_score = new_reputation
            
            db.add(ReputationHistory(
                user_id=seller.id,
                score_change=actual_diff,
                reason=f"Nhận đánh giá {payload.rating} Sao từ Đơn hàng {order.id}",
                created_at=datetime.now().date()
            ))
            
        # 3. Chia tiền hệ thống
        from decimal import Decimal
        tong_tien = order.total_amount
        
        # Bắt linh động phí sàn từ cột platform_fee lưu tại thời điểm mở phiên (VD: 10 nghĩa là 10%)
        phi_phan_tram = (auction.platform_fee / Decimal('100.0')) if auction.platform_fee is not None else Decimal('0.05')
        
        phi_san = tong_tien * phi_phan_tram
        tien_nguoi_ban = tong_tien - phi_san
        
        from app.services.wallet_service import disburse_escrow
        disburse_escrow(db, seller_id=str(auction.user_id), platform_fee=phi_san, seller_receive=tien_nguoi_ban, reference_id=str(order.id))
        
        db.commit()
        
        # 4. Gửi báo hỷ cho Seller
        send_notification(
            db,
            user_id=str(auction.user_id),
            title="Giải ngân thành công",
            message=f"Đơn hàng {order_id[:8]} đã hoàn tất! Bạn đã nhận được {tien_nguoi_ban} VNĐ vào ví.",
            notification_type="order_completed",
            reference_id=str(order.id)
        )
        
        return {"message": "Xác nhận nhận hàng thành công!", "payout": tien_nguoi_ban}
        
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống giải ngân: {str(e)}")

@router.post("/orders/{order_id}/dispute")
async def create_dispute(
    order_id: str,
    reason: str = Form(...),
    description: str = Form(...),
    evidence_images: List[UploadFile] = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        # 1. Ktra
        order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
        if not order:
            raise HTTPException(status_code=404, detail="Order không tồn tại")
            
        record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        
        # Quyền hạn Mua
        if str(record.user_id) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Chỉ Người mua mới có quyền tạo Khiếu nại")
            
        if order.status != OrderStatus.SHIPPING:
            raise HTTPException(status_code=400, detail="Không thể khiếu nại lúc này vì sản phẩm chưa bắt đầu đi giao!")
            
        # 2. Xử lý ảnh ImgBB
        upload_tasks = []
        for idx, img in enumerate(evidence_images):
            img_bytes = await img.read()
            filename = f"dispute_{order_id[:5]}_{int(datetime.now().timestamp())}_{idx}.jpg"
            upload_tasks.append(EkycService.upload_image(img_bytes, filename))
            
        uploaded_urls = await asyncio.gather(*upload_tasks)
        if None in uploaded_urls:
            raise HTTPException(status_code=500, detail="Lỗi phía thứ 3 (ImgBB): Không thể đính kèm bằng chứng!")
            
        evidence_chain = ",".join(uploaded_urls)
        
        # 3. Kích hoạt báo động Khẩn (Cập nhật DB)
        order.status = OrderStatus.DISPUTED
        
        from app.models.order import Dispute, DisputeStatus
        new_dispute = Dispute(
            order_id=order.id,
            user_id=current_user.id,
            reason=reason,
            description=description,
            evidence_url=evidence_chain,
            status=DisputeStatus.PENDING,
            created_at=datetime.now().date()
        )
        db.add(new_dispute)
        
        db.commit()
        
        # 4. Phát Noti
        send_notification(
            db, user_id=str(auction.user_id),
            title="Sự cố đơn hàng!",
            message=f"CẢNH BÁO: Đơn hàng {order_id[:8]} đã bị người mua khiếu nại. Vui lòng vào trang Quản lý khiếu nại để giải trình.",
            notification_type="order_disputed",
            reference_id=str(new_dispute.id)
        )
        
        from app.core.config import settings
        send_notification(
            db, user_id=settings.ADMIN_SYSTEM_ID,
            title="Đơn hàng dính khiếu nại",
            message=f"Có khiếu nại mới cho Đơn hàng {order_id[:8]}.",
            notification_type="admin_dispute_alert",
            reference_id=str(new_dispute.id)
        )
        
        return {"message": "Gửi hồ sơ khiếu nại thành công. Tiền sẽ được đóng băng tịt tại ví Escrow chờ Admin phán xử!"}
        
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi lập khiếu nại: {str(e)}")

class ResolveDisputeRequest(BaseModel):
    decision: str # 'RESOLVED' hoặc 'REJECTED'
    reason: Optional[str] = None

@router.patch("/admin/disputes/{dispute_id}/resolve")
async def resolve_dispute(
    dispute_id: str,
    payload: ResolveDisputeRequest,
    admin_user: User = Depends(get_current_admin), # Bức tường bảo mật Admin
    db: Session = Depends(get_db)
):
    try:
        if payload.decision not in ("RESOLVED", "REJECTED"):
            raise HTTPException(status_code=400, detail="Quyết định tòa án chỉ được gửi 'RESOLVED' (Mua Thắng) hoặc 'REJECTED' (Bán Thắng)")
            
        dispute = db.query(Dispute).filter(Dispute.id == dispute_id).with_for_update().first()
        if not dispute:
            raise HTTPException(status_code=404, detail="Hồ sơ khiếu nại không tồn tại")
            
        if dispute.status != DisputeStatus.PENDING:
            raise HTTPException(status_code=400, detail="Tranh chấp này đã được phân xử qua Tòa trước đó, cấm sửa đổi bổ sung!")
            
        order = db.query(Order).filter(Order.id == dispute.order_id).with_for_update().first()
        if order.status != OrderStatus.DISPUTED:
            raise HTTPException(status_code=400, detail="Sync lỗi: Order không nằm ở chế độ tranh chấp")
            
        record = db.query(AuctionRecord).filter(AuctionRecord.id == order.auction_record_id).first()
        auction = db.query(Auction).filter(Auction.id == record.auction_id).first()
        
        buyer_id = str(record.user_id)
        seller_id = str(auction.user_id)
        from app.core.config import settings
        
        if payload.decision == "RESOLVED":
            # KỊCH BẢN 1: MUA THẮNG
            escrow_wallet = db.query(Wallet).filter(Wallet.user_id == settings.ESCROW_SYSTEM_ID).with_for_update().first()
            buyer_wallet = db.query(Wallet).filter(Wallet.user_id == buyer_id).with_for_update().first()
            
            if escrow_wallet.available_balance < order.total_amount:
                 raise HTTPException(status_code=500, detail="Qũy Escrow thiếu âm tiền để Refun Mua Thắng")
                 
            # 1. Hoàn 100% tiền lại cho Mua
            escrow_wallet.available_balance -= order.total_amount
            buyer_wallet.available_balance += order.total_amount
            db.add(WalletTransaction(
                destination_wallet_id=buyer_wallet.id,
                source_wallet_id=escrow_wallet.id,
                transaction_type=TransactionType.REFUND,
                amount=order.total_amount,
                reference_id=f"dp_resolv_{dispute.id}",
                transaction_time=datetime.now()
            ))
            
            # 2. Chuyển trạng thái
            order.status = OrderStatus.REFUNDED
            dispute.status = DisputeStatus.RESOLVED
            
            # 3. Phạt Người Bán Uy Tín
            from app.models.user import ReputationHistory
            db.add(ReputationHistory(
                user_id=seller_id,
                score_change=-30,
                reason=f"Tòa phán Quyết Thua Tranh chấp Lô hàng {order.id[:5]}: Sản phẩm móp méo, gian lận",
                created_at=datetime.now().date()
            ))
            seller = db.query(User).filter(User.id == seller_id).first()
            if seller:
                 seller.reputation_score = max(0, seller.reputation_score - 30)
                 
            db.commit()
            
            # 4. Bắn Socket
            send_notification(
                db, user_id=buyer_id, title="Khiếu nại Thành Công",
                message="Tòa Án phán quyết bạn Thắng Kiện! Người bán có dấu hiệu sai phạm, tiền đã hoàn tất vào Ví của bạn.",
                notification_type="court_decision"
            )
            send_notification(
                db, user_id=seller_id, title="Khiếu nại Thất Bại",
                message=f"Tòa Án phán quyết Bạn Thua Kiện. Bằng chứng vi phạm rõ ràng, điểm Uy tín bị trừ nặng (-30).",
                notification_type="court_decision"
            )
            db.commit()
            from app.api.admin import _audit
            _audit(admin_user, "dispute.resolve", "dispute", str(dispute.id), before={"status": "PENDING"}, after={"status": "RESOLVED"}, reason=payload.reason or payload.decision)
            return {"message": "Admin xử Tòa Án thành công - NGƯỜI MUA THẮNG KIỆN!"}
            
        elif payload.decision == "REJECTED":
            # KỊCH BẢN 2: BÁN THẮNG - NGƯỜI MUA VU KHỐNG HOẶC ĐÒI HỎI QUÁ ĐÁNG
            # 1. Giải ngân tiền giống y UC 8
            from decimal import Decimal
            tong_tien = order.total_amount
            phi_phan_tram = (auction.platform_fee / Decimal('100.0')) if auction.platform_fee is not None else Decimal('0.05')
            phi_san = tong_tien * phi_phan_tram
            tien_nguoi_ban = tong_tien - phi_san
            
            from app.services.wallet_service import disburse_escrow
            disburse_escrow(db, seller_id=seller_id, platform_fee=phi_san, seller_receive=tien_nguoi_ban, reference_id=str(order.id))
            
            # 2. Rẻ nhánh Trạng thái
            order.status = OrderStatus.COMPLETED
            dispute.status = DisputeStatus.REJECTED
            
            # 3. Kỷ luật nặng kẻ tố cáo láo (Người Mua)
            from app.models.user import ReputationHistory
            db.add(ReputationHistory(
                user_id=buyer_id,
                score_change=-10,
                reason=f"Tòa phán Quyết Thua Tranh chấp Lô hàng {order.id[:5]}: Khiếu nại sai sự thật, hạch sách",
                created_at=datetime.now().date()
            ))
            buyer = db.query(User).filter(User.id == buyer_id).first()
            if buyer:
                 buyer.reputation_score = max(0, buyer.reputation_score - 10)
                 
            db.commit()
            
            # 4. Bắn mỏ
            send_notification(
                db, user_id=seller_id, title="Đòi lại công bằng!",
                message=f"Tòa chối bỏ vô lý của Người Mua. Đơn hàng {order.id[:5]} hoàn tất, tiền đã tuồn về Ví bạn an toàn.",
                notification_type="court_decision"
            )
            send_notification(
                db, user_id=buyer_id, title="Khiếu nại Bị Bác Bỏ",
                message=f"Phán quyết: Bạn vu khống vô lý. Kỷ luật (-10 Điểm). Tiền Escrow đã được rót về nhà Bán. Cảnh cáo!",
                notification_type="court_decision"
            )
            db.commit()
            from app.api.admin import _audit
            _audit(admin_user, "dispute.resolve", "dispute", str(dispute.id), before={"status": "PENDING"}, after={"status": "REJECTED"}, reason=payload.reason or payload.decision)
            return {"message": "Admin xử Tòa Án thành công - NGƯỜI BÁN ĐƯỢC GIẢI OAN!"}
            
    except HTTPException as e:
        db.rollback()
        raise e
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi tòa án Admin tối cao: {str(e)}")

@router.get("/orders/me/purchases")
def get_my_purchases(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    records = db.query(AuctionRecord).filter(AuctionRecord.user_id == current_user.id).all()
    results = []
    for r in records:
        order = db.query(Order).filter(Order.auction_record_id == r.id).first()
        auction = db.query(Auction).filter(Auction.id == r.auction_id).first()
        if auction:
            results.append({
                "invoice_id": str(r.id),
                "order_id": str(order.id) if order else None,
                "auction_name": auction.product.name if auction.product else "Thất lạc danh tính",
                "total_amount": float(order.total_amount) if order else float(auction.current_price - auction.deposit_amount),
                "status": order.status.value if order else r.status.value,
                "created_at": str(order.created_at) if order else str(r.created_at),
                "is_invoice": not bool(order)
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
                results.append({
                    "order_id": str(order.id),
                    "auction_name": a.product.name if a.product else "",
                    "total_amount": float(order.total_amount),
                    "status": order.status.value,
                    "created_at": str(order.created_at)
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
            "created_at": str(d.created_at)
        })
    return results
