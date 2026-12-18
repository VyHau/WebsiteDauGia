from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form
from app.core.database import Session
from app.api.dependencies import get_db, get_current_user
from app.models.user import User
from app.models.enums import UserVerificationStatus
from app.services.ekyc_service import EkycService

router = APIRouter(prefix="/ekyc", tags=["ekyc"])

@router.post("/verify")
async def verify_kyc(
    front_image: UploadFile = File(...),
    back_image: UploadFile = File(...),
    id_card_number: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.verification_status == UserVerificationStatus.VERIFIED:
        raise HTTPException(status_code=400, detail="Người dùng đã được xác thực trước đó")

    try:
        front_bytes = await front_image.read()
        back_bytes = await back_image.read()
    except Exception:
        raise HTTPException(status_code=400, detail="Không thể đọc file ảnh")

    # 1. Tự động bóc tách số CCCD bằng PaddleOCR + ZXing
    auto_card, auto_err = await EkycService.extract_id_card(front_bytes, back_bytes)

    if auto_card:
        id_card = auto_card
    elif id_card_number and len(id_card_number.strip()) >= 9:
        # Fallback: người dùng nhập tay
        id_card = id_card_number.strip()
    else:
        err_detail = auto_err or "Không thể bóc tách số CCCD từ ảnh. Vui lòng chụp rõ hơn hoặc nhập số CCCD."
        raise HTTPException(status_code=400, detail=err_detail)

    # 2. Kiểm tra CCCD đã tồn tại ở tài khoản khác chưa
    existing_user = db.query(User).filter(User.identity_card == id_card).first()
    if existing_user and existing_user.id != current_user.id:
        raise HTTPException(status_code=400, detail="Số CCCD này đã được sử dụng ở tài khoản khác")

    # 3. Tải ảnh lên lưu trữ
    front_url = await EkycService.upload_image(front_bytes, f"front_{current_user.id}.jpg")
    back_url = await EkycService.upload_image(back_bytes, f"back_{current_user.id}.jpg")

    # 4. Lưu vào CSDL
    try:
        user_db = db.query(User).filter(User.id == current_user.id).with_for_update().first()
        user_db.identity_card = id_card
        user_db.identity_front_image = front_url
        user_db.identity_back_image = back_url
        user_db.verification_status = UserVerificationStatus.VERIFIED

        db.commit()
        return {
            "message": "Xác thực danh tính eKYC thành công!",
            "id_card": id_card,
            "auto_detected": auto_card is not None
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi lưu dữ liệu: {str(e)}")
