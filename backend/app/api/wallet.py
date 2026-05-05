# app/api/endpoints/wallet_router.py
from app.models.user import User
from fastapi import APIRouter, Depends, Request, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session
from decimal import Decimal
import firebase_admin
from firebase_admin import credentials, auth as firebase_auth
from pydantic import BaseModel
from passlib.context import CryptContext
from app.models.financial import Wallet

try:
    firebase_admin.get_app()
except ValueError:
    try:
        # Placeholder cho Service Account
        cred = credentials.Certificate("firebase-admin.json")
        firebase_admin.initialize_app(cred)
    except Exception as e:
        print("Cảnh báo: Không thể khởi tạo Firebase Admin SDK. Chi tiết:", e)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

class PinSetupRequest(BaseModel):
    firebase_id_token: str
    new_pin: str

# Đảm bảo đường dẫn import phù hợp với cấu trúc dự án của bạn
from app.api.dependencies import get_db, get_current_user
from app.services import wallet_service, payment_service
from app.services.payment_service import verify_vnpay_signature, verify_momo_signature
from app.core.config import settings

router = APIRouter(prefix="/wallets", tags=["Wallet"])

@router.post("/pin/setup")
def setup_wallet_pin(
    payload: PinSetupRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        decoded_token = firebase_auth.verify_id_token(payload.firebase_id_token)
        # Có thể lấy phone_number = decoded_token.get('phone_number') để kiểm tra thêm
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Xác thực OTP thất bại (Cần cấu hình Firebase Admin Backend): {str(e)}")

    if len(payload.new_pin) != 6 or not payload.new_pin.isdigit():
        raise HTTPException(status_code=400, detail="Mã PIN phải là 6 chữ số")

    wallet = db.query(Wallet).filter(Wallet.user_id == current_user.id).first()
    if not wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví của người dùng")

    wallet.pin_code = pwd_context.hash(payload.new_pin)
    db.commit()

    return {"message": "Thiết lập mã PIN thành công"}

@router.post("/deposit/request")
def request_deposit(
    request: Request,
    amount: Decimal, 
    provider: str, # "vnpay" hoặc "momo"
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """API để Frontend gọi lấy URL thanh toán"""
    if provider not in ["vnpay", "momo"]:
        raise HTTPException(status_code=400, detail="Phương thức thanh toán không hợp lệ")

    # 1. Khởi tạo giao dịch Pending trong DB
    transaction = wallet_service.create_pending_deposit(db, str(current_user.id), amount, provider)
    db.commit() # Lưu pending transaction

    # 2. Sinh URL cổng thanh toán
    try:
        payment_url = ""
        if provider == "vnpay":
            ip_address = request.client.host
            payment_url = payment_service.generate_vnpay_url(amount, transaction.reference_id, ip_address)
        elif provider == "momo":
            payment_url = payment_service.generate_momo_url(amount, transaction.reference_id)
            
        return {"payment_url": payment_url, "reference_id": transaction.reference_id}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/deposit/vnpay-return")
def vnpay_return_callback(request: Request, db: Session = Depends(get_db)):
    """Callback nhận Request từ trình duyệt khi thanh toán VNPay xong"""
    vnpay_params = dict(request.query_params)
    frontend_url = settings.FRONTEND_URL 
    
    # 1. Validate chữ ký bảo mật
    if not verify_vnpay_signature(vnpay_params):
        # Chữ ký sai -> Nguy cơ giả mạo dữ liệu
        return RedirectResponse(url=f"{frontend_url}/payment/error?msg=invalid_signature")
    
    # 2. Xử lý logic nếu chữ ký hợp lệ
    reference_id = vnpay_params.get("vnp_TxnRef")
    vnp_ResponseCode = vnpay_params.get("vnp_ResponseCode")
    is_success = (vnp_ResponseCode == "00")
    
    try:
        wallet_service.complete_deposit(db, reference_id, is_success)
        db.commit()
        
        # Redirect về Frontend
        if is_success:
            return RedirectResponse(url=f"{frontend_url}/profile?payment_success=true")
        else:
            return RedirectResponse(url=f"{frontend_url}/payment/failed?ref={reference_id}")
    except Exception as e:
        db.rollback()
        return RedirectResponse(url=f"{frontend_url}/payment/error?msg=system_error")

@router.get("/deposit/momo-return")
def momo_return_callback(request: Request, db: Session = Depends(get_db)):
    """Callback nhận Request từ trình duyệt khi thanh toán MoMo xong"""
    momo_params = dict(request.query_params)
    frontend_url = settings.FRONTEND_URL 
    
    # 1. Validate chữ ký bảo mật MoMo
    if not verify_momo_signature(momo_params):
        # Chữ ký sai -> Nguy cơ giả mạo dữ liệu
        return RedirectResponse(url=f"{frontend_url}/payment/error?msg=invalid_signature")
    
    # 2. Xử lý logic nếu chữ ký hợp lệ
    reference_id = momo_params.get("orderId")
    resultCode = momo_params.get("resultCode")
    is_success = (str(resultCode) == "0") # MoMo quy định resultCode = 0 là thành công
    
    try:
        wallet_service.complete_deposit(db, reference_id, is_success)
        db.commit()
        
        # Redirect về Frontend
        if is_success:
            return RedirectResponse(url=f"{frontend_url}/profile?payment_success=true")
        else:
            return RedirectResponse(url=f"{frontend_url}/payment/failed?ref={reference_id}")
    except Exception as e:
        db.rollback()
        return RedirectResponse(url=f"{frontend_url}/payment/error?msg=system_error")