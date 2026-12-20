from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File
from app.core.database import Session
from app.api.dependencies import get_db, get_current_user
from app.models.user import User
from app.models.enums import UserVerificationStatus
from app.services.ekyc_service import EkycService, MAX_IMAGE_BYTES

router = APIRouter(prefix="/ekyc", tags=["ekyc"])


async def _read_image(upload: UploadFile, side: str) -> bytes:
    data = await upload.read(MAX_IMAGE_BYTES + 1)
    if not data:
        raise HTTPException(400, f"Ảnh {side} CCCD trống. Vui lòng chọn lại ảnh.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, f"Ảnh {side} CCCD vượt quá 10 MB.")
    return data


@router.post("/verify")
async def verify_kyc(
    front_image: UploadFile = File(...),
    back_image: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.verification_status == UserVerificationStatus.VERIFIED:
        raise HTTPException(status_code=400, detail="Người dùng đã được xác thực trước đó")

    front_bytes = await _read_image(front_image, "mặt trước")
    back_bytes = await _read_image(back_image, "mặt sau")
    id_card, error = await EkycService.extract_id_card(front_bytes, back_bytes)
    if not id_card:
        raise HTTPException(400, error or "Không đọc được số CCCD. Vui lòng chụp lại ảnh.")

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
            "auto_detected": True
        }
    except Exception:
        db.rollback()
        raise HTTPException(500, "Không lưu được hồ sơ xác thực. Vui lòng thử lại sau.") from None
