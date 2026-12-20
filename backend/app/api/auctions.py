from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form
from app.core.database import Session
from app.api.dependencies import get_db, get_current_user
from app.models.user import User
from app.models.enums import UserVerificationStatus, ProductCondition, AuctionStatus
from app.models.product import Product, Image, Category
from app.models.auction import Auction, Bid, FeeConfig
from app.services.ekyc_service import EkycService
from typing import List, Optional
from datetime import datetime
import os
import uuid
from urllib.parse import urlparse
import httpx
from decimal import Decimal
from pydantic import BaseModel
from fastapi import WebSocket, WebSocketDisconnect
from app.services.bidding_service import BiddingService
from app.core.websocket import CATALOG_ROOM, manager

from app.models.enums import ProductStatus
from app.models.user import ReputationHistory
from app.core.config import settings
from app.services.auction_settlement import claim_auction, settle_cancellation
from app.services.moderation.moderation_service import queue_moderation
from app.services.moderation.gemini_service import normalize_image
from app.core.database import get_mongo_db
from PIL import Image as PILImage
from io import BytesIO

router = APIRouter(prefix="/auctions", tags=["auctions"])


@router.get("/my")
def get_my_auctions(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    auctions = db.query(Auction).filter(Auction.user_id == str(current_user.id)).order_by(Auction.start_time.desc()).limit(100).all()
    results = []
    for item in auctions:
        product = item.product
        images = []
        if product:
            raw_images = db.query(Image).filter(Image.product_id == str(product.id)).order_by(Image.is_cover.desc()).all()
            images = [{"id": str(img.id), "url": img.file_url, "is_cover": bool(img.is_cover)} for img in raw_images]
        results.append({
            "id": str(item.id),
            "product_name": product.name if product else "",
            "description": product.description if product else "",
            "category_id": str(product.category_id) if product and product.category_id else "",
            "images": images,
            "moderation_status": getattr(item, "moderation_status", "APPROVED"),
            "moderation_reason": getattr(item, "moderation_reason", ""),
            "moderation_recommendations": getattr(item, "moderation_recommendations", []),
            "moderation_schedule_confirmation": getattr(item, "moderation_schedule_confirmation", False),
            "status": item.status.value if item.status else "",
            "start_time": str(item.start_time),
            "end_time": str(item.end_time),
        })
    return results


async def _load_existing_image_bytes(file_url: str) -> bytes:
    parsed = urlparse(file_url or "")
    if parsed.path.startswith("/uploads/"):
        local_path = os.path.join("uploads", os.path.basename(parsed.path))
        if os.path.isfile(local_path):
            with open(local_path, "rb") as f:
                return f.read(settings.AI_MAX_IMAGE_BYTES + 1)
    # Only the image host used by our uploader can supply remote moderation bytes.
    if parsed.scheme == "https" and parsed.hostname == "i.ibb.co":
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as http_client:
            async with http_client.stream("GET", file_url) as response:
                response.raise_for_status()
                data = bytearray()
                async for chunk in response.aiter_bytes():
                    data.extend(chunk)
                    if len(data) > settings.AI_MAX_IMAGE_BYTES:
                        raise ValueError("Ảnh quá lớn")
                return bytes(data)
    raise ValueError("Không thể đọc ảnh hiện tại")


@router.post("/my/{auction_id}/resubmit")
async def resubmit_auction(
    auction_id: str,
    name: str = Form(...),
    description: str = Form(""),
    category_id: str = Form(...),
    keep_image_ids: List[str] = Form(default=[]),
    files: List[UploadFile] = File(default=[]),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    auction = db.query(Auction).filter(Auction.id == auction_id).first()
    if not auction or str(auction.user_id) != str(current_user.id):
        raise HTTPException(404, "Không tìm thấy phiên đấu giá")
    if auction.status != AuctionStatus.PENDING or getattr(auction, "moderation_status", None) not in ("NEEDS_REVISION", "PENDING_REVIEW"):
        raise HTTPException(409, "Chỉ phiên đang chờ xử lý hoặc cần chỉnh sửa mới được gửi lại")
    if not name.strip():
        raise HTTPException(400, "Tên vật phẩm không được để trống")

    category = db.query(Category).filter(Category.id == category_id.strip()).first()
    if not category:
        raise HTTPException(400, "Danh mục không hợp lệ")

    product = db.query(Product).filter(Product.id == auction.product_id).first()
    if not product:
        raise HTTPException(404, "Không tìm thấy vật phẩm")

    existing_images = db.query(Image).filter(Image.product_id == str(product.id)).order_by(Image.is_cover.desc()).all()
    keep_id_set = {kid.strip() for item in keep_image_ids for kid in item.split(",") if kid.strip()}
    kept_images = [img for img in existing_images if str(img.id) in keep_id_set]
    removed_images = [img for img in existing_images if str(img.id) not in keep_id_set]
    valid_uploads = [f for f in (files or []) if getattr(f, "filename", None)]

    total_count = len(kept_images) + len(valid_uploads)
    if total_count < 1 or total_count > settings.AI_MAX_IMAGES:
        raise HTTPException(400, f"Cần giữ lại hoặc tải lên từ 1 đến {settings.AI_MAX_IMAGES} ảnh")

    image_payloads = []
    total_image_bytes = 0
    new_urls = []
    try:
        for img in kept_images:
            raw = await _load_existing_image_bytes(img.file_url)
            if len(raw) > settings.AI_MAX_IMAGE_BYTES:
                raise HTTPException(400, "Ảnh hiện tại vượt quá 5 MB")
            clean, _ = normalize_image(raw)
            total_image_bytes += len(clean)
            if total_image_bytes > settings.AI_MAX_TOTAL_IMAGE_BYTES:
                raise HTTPException(400, "Tổng dung lượng ảnh sau xử lý không được vượt quá 15 MB")
            image_payloads.append(clean)

        for idx, upload in enumerate(valid_uploads):
            raw = await upload.read(settings.AI_MAX_IMAGE_BYTES + 1)
            if len(raw) > settings.AI_MAX_IMAGE_BYTES or upload.content_type not in ("image/jpeg", "image/png", "image/webp"):
                raise HTTPException(400, "Ảnh phải là JPEG, PNG hoặc WebP và không vượt quá 5 MB")
            with PILImage.open(BytesIO(raw)) as parsed:
                parsed.verify()
            clean, _ = normalize_image(raw)
            total_image_bytes += len(clean)
            if total_image_bytes > settings.AI_MAX_TOTAL_IMAGE_BYTES:
                raise HTTPException(400, "Tổng dung lượng ảnh sau xử lý không được vượt quá 15 MB")
            image_payloads.append(clean)
            unique_name = f"prod_{uuid.uuid4().hex[:12]}_{idx}.jpg"
            new_urls.append(await EkycService.upload_image(clean, unique_name))
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "Một trong các ảnh không hợp lệ hoặc không thể đọc lại ảnh cũ")

    product.name = name.strip()
    product.description = description.strip()
    product.category_id = category_id.strip()

    for old in removed_images:
        db.delete(old)
    for idx, img in enumerate(kept_images):
        img.is_cover = (idx == 0)
    for idx, url in enumerate(new_urls):
        db.add(Image(product_id=product.id, file_url=url, is_cover=(len(kept_images) == 0 and idx == 0)))

    db.commit()
    queue_moderation(auction, product, image_payloads)
    return {"auction_id": auction_id, "moderation_status": "PENDING", "message": "Đã gửi lại để kiểm duyệt"}


@router.post("/my/{auction_id}/confirm-schedule")
def confirm_new_schedule(
    auction_id: str,
    start_time: datetime = Form(...),
    end_time: datetime = Form(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    auction = db.query(Auction).filter(Auction.id == auction_id).first()
    if not auction or str(auction.user_id) != str(current_user.id):
        raise HTTPException(404, "Không tìm thấy phiên đấu giá")
    if auction.status != AuctionStatus.PENDING or getattr(auction, "moderation_status", None) not in ("APPROVED", "AUTO_APPROVED"):
        raise HTTPException(409, "Chỉ phiên đã được duyệt và chưa bắt đầu mới có thể đổi lịch")
    now = datetime.now(start_time.tzinfo) if start_time.tzinfo else datetime.now()
    if start_time <= now or end_time <= start_time:
        raise HTTPException(400, "Lịch mới phải bắt đầu trong tương lai và kết thúc sau giờ bắt đầu")
    updated = get_mongo_db().auctions.update_one(
        {"_id": auction.id, "status": "PENDING", "processing_token": None,
         "moderation_status": auction.moderation_status, "start_time": auction.start_time},
        {"$set": {"start_time": start_time, "end_time": end_time,
                  "moderation_schedule_confirmation": False, "moderation_overdue_notified": False}},
    )
    if not updated.matched_count:
        raise HTTPException(409, "Phiên đã thay đổi. Vui lòng tải lại.")
    manager.catalog_changed()
    return {"auction_id": auction_id, "start_time": str(start_time), "end_time": str(end_time), "status": "PENDING"}

@router.get("/categories")
def get_categories(db: Session = Depends(get_db)):
    """Lấy danh sách các danh mục hỗ trợ đăng sản phẩm"""
    categories = db.query(Category).all()
    return [{"id": str(cat.id), "name": cat.name} for cat in categories]

@router.get("")
def get_auctions(
    status: Optional[str] = None,
    category_id: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Auction).filter({
        "moderation_schedule_confirmation": {"$ne": True},
        "$or": [
            {"moderation_status": {"$in": ["AUTO_APPROVED", "APPROVED"]}},
            {"moderation_status": {"$exists": False}},
        ],
    })
    if status:
        # Chuyển đổi String thành kiểu Enum
        from app.models.enums import AuctionStatus
        status_val = status.upper()
        if status_val == "CLOSED":
            # Nếu là lọc 'CLOSED', ta lấy tất cả các trạng thái đã kết thúc
            query = query.filter(Auction.status.in_([
                AuctionStatus.ENDED, 
                AuctionStatus.FAILED, 
                AuctionStatus.CANCELLED,
                AuctionStatus.REJECTED
            ]))
        else:
            try:
                status_enum = AuctionStatus(status_val)
                query = query.filter(Auction.status == status_enum)
            except ValueError:
                pass # Nếu truyền linh tinh thì bỏ qua
            
    if category_id:
        # Join product table
        from app.models.product import Product
        query = query.join(Product).filter(Product.category_id == category_id)
        
    auctions = query.order_by(Auction.end_time.asc()).limit(50).all()
    results = []
    
    # Eager load related product & cover image usually happens here natively using options
    # Ta xử lý nhẹ thông qua query loop
    for auc in auctions:
        if not auc.product: continue
        
        cover_image = next((img.file_url for img in auc.product.images if img.is_cover), None)
        if not cover_image and auc.product.images:
             cover_image = auc.product.images[0].file_url
             
        results.append({
            "id": str(auc.id),
            "product_name": auc.product.name,
            "cover_image": cover_image,
            "start_time": auc.start_time.astimezone().isoformat(),
            "end_time": auc.end_time.astimezone().isoformat(),
            "current_price": float(auc.current_price) if auc.current_price else 0.0,
            "status": auc.status.value if auc.status else ""
        })
    return results

@router.get("/{auction_id}")
def get_auction_detail(auction_id: str, db: Session = Depends(get_db)):
    auction = db.query(Auction).filter(Auction.id == auction_id).first()
    if not auction:
        raise HTTPException(status_code=404, detail="Phiên đấu giá không tồn tại")
    if getattr(auction, "moderation_status", None) not in (None, "AUTO_APPROVED", "APPROVED"):
        raise HTTPException(status_code=404, detail="Phiên đấu giá không tồn tại")
        
    images = [{"url": img.file_url, "is_cover": img.is_cover} for img in auction.product.images]
    
    # Lấy thêm profile Seller
    seller = db.query(User).filter(User.id == auction.user_id).first()
    
    return {
        "id": str(auction.id),
        "product_name": auction.product.name,
        "category_id": str(auction.product.category_id),
        "description": auction.product.description,
        "origin": auction.product.origin,
        "condition": auction.product.condition.value if auction.product.condition else None,
        "images": images,
        "start_price": float(auction.start_price),
        "current_price": float(auction.current_price),
        "step_price": float(auction.step_price),
        "deposit_amount": float(auction.deposit_amount),
        "start_time": auction.start_time.astimezone().isoformat(),
        "end_time": auction.end_time.astimezone().isoformat(),
        "status": auction.status.value,
        "seller": {
            "id": str(seller.id),
            "name": seller.full_name,
            "reputation_score": seller.reputation_score
        }
    }

from app.services.bidding_service import hide_user_name

@router.get("/{auction_id}/bids")
def get_bid_history(auction_id: str, db: Session = Depends(get_db)):
    auction = db.query(Auction).filter(Auction.id == auction_id).first()
    if not auction or getattr(auction, "moderation_status", None) not in (None, "AUTO_APPROVED", "APPROVED"):
        raise HTTPException(status_code=404, detail="Phiên đấu giá không tồn tại")
    bids = db.query(Bid).filter(Bid.auction_id == str(auction_id)).order_by(Bid.bid_time.desc()).all()
    # Để nặc danh một phần, ta che bớt tên User theo chuẩn TMĐT
    results = []
    for bid in bids:
        bidder = db.query(User).filter(User.id == str(bid.user_id)).first()
        masked_name = hide_user_name(bidder.full_name if bidder else "")
        bid_time_str = bid.bid_time.isoformat() if hasattr(bid.bid_time, "isoformat") else str(bid.bid_time)
        results.append({
            "id": str(bid.id),
            "user_id": str(bid.user_id),
            "bidder_name": masked_name,
            "bid_amount": float(bid.bid_amount),
            "bid_time": bid_time_str
        })
    return results

from app.services.auction_closer import process_ended_auctions
@router.get("/test-cronjob")
def trigger_cronjob():
    """Trigger thủ công để kiểm tra thuật toán"""
    process_ended_auctions()
    return {"message": "Đã chạy chốt phiên thủ công!"}


@router.post("/create-auction")
async def create_auction(
    # Product fields
    name: str = Form(...),
    description: str = Form(""),
    origin: str = Form(""),
    category_id: str = Form(...),
    condition: ProductCondition = Form(ProductCondition.NEW),
    # Auction fields
    start_price: Decimal = Form(...),
    step_price: Decimal = Form(...),
    deposit_amount: Decimal = Form(...),
    start_time: datetime = Form(...),
    end_time: datetime = Form(...),
    # Images
    files: List[UploadFile] = File(None),
    # Optional relist source
    relist_id: Optional[str] = Form(None),
    reuse_cover: bool = Form(False),
    reuse_details: bool = Form(False),
    # Dependencies
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # 1. Kiểm tra xác thực CCCD
    if current_user.verification_status != UserVerificationStatus.VERIFIED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, 
            detail="Bạn cần xác thực CCCD để đăng bán"
        )
        
    # 2. Kiểm tra tính hợp lệ dữ liệu
    if end_time <= start_time:
        raise HTTPException(status_code=400, detail="Thời gian kết thúc phải lớn hơn thời gian bắt đầu")
    if start_price <= 0 or deposit_amount <= 0 or step_price <= 0:
        raise HTTPException(status_code=400, detail="Các khoản tiền liên quan phải lớn hơn 0")
    
    # Nếu không có file mới, bắt buộc phải có relist_id để lấy lại ảnh cũ
    if (not files or len(files) == 0) and not relist_id:
        raise HTTPException(status_code=400, detail="Phải có ít nhất một hình ảnh sản phẩm")

    # Kiểm tra tồn tại của Danh mục
    cat_id_clean = str(category_id).strip()
    category_exists = db.query(Category).filter(Category.id == cat_id_clean).first()
    if not category_exists:
        raise HTTPException(status_code=400, detail="Danh mục sản phẩm không hợp lệ hoặc chưa chọn")

    # Reuse only images belonging to the seller's failed auction, never client URLs.
    previous = []
    if relist_id:
        source = db.query(Auction).filter(Auction.id == relist_id, Auction.user_id == current_user.id).first()
        if not source or source.status != AuctionStatus.FAILED:
            raise HTTPException(409, "Chỉ có thể đăng lại phiên thất bại của chính bạn.")
        originals = db.query(Image).filter(Image.product_id == source.product_id).order_by(Image.is_cover.desc()).all()
        previous = [img for img in originals if not files or (reuse_cover if img.is_cover else reuse_details)]

    if len(previous) + len(files or []) > settings.AI_MAX_IMAGES:
        raise HTTPException(400, f"Tối đa {settings.AI_MAX_IMAGES} ảnh cho mỗi phiên")
    # Keep the same order in the product gallery and moderation payload.
    gallery = []
    for img in previous:
        try:
            raw = await _load_existing_image_bytes(img.file_url)
            if len(raw) > settings.AI_MAX_IMAGE_BYTES:
                raise ValueError("Ảnh quá lớn")
            cleaned, _ = normalize_image(raw)
        except Exception:
            raise HTTPException(400, "Không đọc được ảnh cũ. Vui lòng tải lại ảnh cho phiên mới.")
        gallery.append((img.file_url, cleaned))

    fresh = []
    for img in files or []:
        raw = await img.read(settings.AI_MAX_IMAGE_BYTES + 1)
        if len(raw) > settings.AI_MAX_IMAGE_BYTES:
            raise HTTPException(400, "Mỗi ảnh không được vượt quá 5 MB")
        if img.content_type not in ("image/jpeg", "image/png", "image/webp"):
            raise HTTPException(400, "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP")
        try:
            with PILImage.open(BytesIO(raw)) as parsed:
                parsed.verify()
            cleaned, _ = normalize_image(raw)
        except Exception:
            raise HTTPException(400, "Tệp tải lên không phải ảnh hợp lệ")
        fresh.append((None, cleaned))
    gallery = gallery + fresh if reuse_cover else fresh + gallery
    moderation_images = [data for _, data in gallery]
    if not gallery:
        raise HTTPException(400, "Cần ít nhất một ảnh sản phẩm hợp lệ.")
    if sum(map(len, moderation_images)) > settings.AI_MAX_TOTAL_IMAGE_BYTES:
        raise HTTPException(400, "Tổng dung lượng ảnh sau xử lý không được vượt quá 15 MB")
    uploaded_urls = []
    for url, data in gallery:
        if not url:
            url = await EkycService.upload_image(data, f"prod_{uuid.uuid4().hex}.jpg")
        if not url:
            raise HTTPException(502, "Không tải được ảnh sản phẩm.")
        uploaded_urls.append(url)

    # Truy vấn cấu hình phí mặc định
    platform_fee_config = db.query(FeeConfig).filter(FeeConfig.name == 'PLATFORM_FEE').first()
    cancel_fee_config = db.query(FeeConfig).filter(FeeConfig.name == 'CANCELLATION_FEE').first()
    
    # Sử dụng mức phí % mặc định nếu chưa cấu hình
    platform_fee_pct = platform_fee_config.percentage if platform_fee_config else Decimal('5.00')
    cancel_fee_pct = cancel_fee_config.percentage if cancel_fee_config else Decimal('10.00')

    # Never activate an unmoderated listing. APScheduler will open it after approval.
    auction_status = AuctionStatus.PENDING

    # 4. Giao dịch Database (Database Transaction)
    try:
        # Bước 1: Lưu Sản Phẩm
        new_product = Product(
            category_id=cat_id_clean,
            name=name,
            condition=condition,
            description=description,
            origin=origin,
        )
        db.add(new_product)
        db.flush() # Để lấy product.id

        # Bước 2: Lưu Hình Ảnh (Ảnh đầu tiên làm Cover)
        for idx, url in enumerate(uploaded_urls):
            new_image = Image(
                product_id=new_product.id,
                file_url=url,
                is_cover=(idx == 0)
            )
            db.add(new_image)

        # Bước 3 & 4: Lưu Phiên Đấu Giá
        new_auction = Auction(
            user_id=current_user.id,
            product_id=new_product.id,
            start_price=start_price,
            current_price=start_price, # Giá hiện tại khởi điểm bằng giá bắt đầu
            step_price=step_price,
            deposit_amount=deposit_amount,
            platform_fee=platform_fee_pct,
            cancellation_fee=cancel_fee_pct,
            start_time=start_time,
            end_time=end_time,
            status=auction_status
        )
        db.add(new_auction)
        
        # Commit toàn bộ nếu thành công
        db.commit()
        queue_moderation(new_auction, new_product, moderation_images)
        return {
            "message": "Phiên đấu giá đã được gửi và đang chờ kiểm duyệt",
            "product_id": str(new_product.id),
            "auction_id": str(new_auction.id),
            "moderation_status": getattr(new_auction, "moderation_status", "PENDING"),
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi database: {str(e)}")
        
class BidRequest(BaseModel):
    bid_amount: Decimal

@router.post("/{auction_id}/bid")
async def place_bid(
    auction_id: str,
    payload: BidRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.verification_status != UserVerificationStatus.VERIFIED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, 
            detail="Bạn cần xác nhận Thẻ CCCD trước khi tham gia đấu giá"
        )
        
    try:
        result = await BiddingService.process_bid(db, current_user, auction_id, payload.bid_amount)
        return {"message": "Đạt giá thành công", "data": result}
    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống: {str(e)}")

@router.websocket("/ws")
async def catalog_websocket(websocket: WebSocket):
    await manager.connect(websocket, CATALOG_ROOM)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket, CATALOG_ROOM)


@router.websocket("/ws/{auction_id}")
async def auction_websocket(websocket: WebSocket, auction_id: str):
    auction = get_mongo_db().auctions.find_one({"_id": auction_id}, {"moderation_status": 1})
    if not auction or auction.get("moderation_status") not in (None, "AUTO_APPROVED", "APPROVED"):
        await websocket.close(code=4404)
        return
    await manager.connect(websocket, auction_id)
    try:
        while True:
            # Liên tục chờ tín hiệu heartbeat để giữ ngàm socket
            data = await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, auction_id)

@router.post("/{auction_id}/cancel")
async def cancel_auction(
    auction_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    auction = db.query(Auction).filter(Auction.id == auction_id).first()
    if not auction:
        raise HTTPException(404, "Phiên đấu giá không tồn tại.")
    if auction.user_id != current_user.id:
        raise HTTPException(403, "Chỉ chủ sở hữu mới có quyền hủy phiên đấu giá.")
    if auction.status not in (AuctionStatus.PENDING, AuctionStatus.ACTIVE):
        raise HTTPException(400, "Phiên đấu giá đã kết thúc hoặc đã hủy.")

    with claim_auction(auction):
        bidder_ids = get_mongo_db().bids.distinct("user_id", {"auction_id": auction.id})
        penalty = settle_cancellation(db, auction, bidder_ids)
        product = db.query(Product).filter(Product.id == auction.product_id).first()
        if product:
            product.status = ProductStatus.AVAILABLE
        deduction = min(50, current_user.reputation_score)
        current_user.reputation_score -= deduction
        db.add(ReputationHistory(
            user_id=current_user.id, score_change=-deduction,
            reason=f"Hủy phiên đấu giá {auction.id}.", created_at=datetime.now().date(),
        ))
        auction.status = AuctionStatus.CANCELLED
        db.commit()
    manager.catalog_changed()
    return {"message": "Hủy phiên đấu giá thành công!", "penalty_applied": penalty}
