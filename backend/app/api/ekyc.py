from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File
from sqlalchemy.orm import Session
from app.api.dependencies import get_db, get_current_user
from app.models.user import User
from app.models.enums import UserVerificationStatus
from app.services.ekyc_service import EkycService

router = APIRouter(prefix="/ekyc", tags=["ekyc"])

@router.post("/verify")
async def verify_kyc(
    front_image: UploadFile = File(...),
    back_image: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.verification_status == UserVerificationStatus.VERIFIED:
        raise HTTPException(status_code=400, detail="Người dùng đã được xác thực trước đó")

    try:
        front_bytes = await front_image.read()
        back_bytes = await back_image.read()
    except Exception:
        raise HTTPException(status_code=400, detail="Không thể đọc file ảnh phân tích")

    # 1. Bóc tách số CCCD từ FPT AI
    id_card = await EkycService.extract_id_card(front_bytes)

    # 2. Kiểm tra DB xem ID Card này đã tồn tại hay chưa
    existing_user = db.query(User).filter(User.identity_card == id_card).first()
    if existing_user and existing_user.id != current_user.id:
        raise HTTPException(status_code=400, detail="Số CCCD này đã được sử dụng ở tài khoản khác")

    # 3. Tải ảnh lên ImgBB để lưu trữ mây
    front_url = await EkycService.upload_image(front_bytes, f"front_{current_user.id}.jpg")
    back_url = await EkycService.upload_image(back_bytes, f"back_{current_user.id}.jpg")

    # 4. Lưu CSDL
    try:
        user_db = db.query(User).filter(User.id == current_user.id).with_for_update().first()
        user_db.identity_card = id_card
        user_db.identity_front_image = front_url
        user_db.identity_back_image = back_url
        user_db.verification_status = UserVerificationStatus.VERIFIED
     
        
        db.commit()
        return {"message": "Xác thực danh tính eKYC thành công!", "id_card": id_card}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
