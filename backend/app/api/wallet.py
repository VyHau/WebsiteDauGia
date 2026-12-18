import uuid
from datetime import datetime
from app.models.user import User
from app.models.financial import Wallet, WalletTransaction
from app.models.enums import WalletType, TransactionType, TransactionStatus
from fastapi import APIRouter, Depends, HTTPException
from app.core.database import Session
from decimal import Decimal
import firebase_admin
from firebase_admin import credentials, auth as firebase_auth
from pydantic import BaseModel
from passlib.context import CryptContext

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

class DepositRequest(BaseModel):
    amount: Decimal

from app.api.dependencies import get_db, get_current_user

router = APIRouter(prefix="/wallets", tags=["Wallet"])

@router.post("/pin/setup")
def setup_wallet_pin(
    payload: PinSetupRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        decoded_token = firebase_auth.verify_id_token(payload.firebase_id_token)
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

@router.post("/deposit")
def direct_deposit(
    payload: DepositRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Nạp tiền trực tiếp vào ví người dùng"""
    if payload.amount < 10000:
        raise HTTPException(status_code=400, detail="Số tiền nạp tối thiểu là 10.000 VNĐ")

    wallet = db.query(Wallet).filter(
        Wallet.user_id == str(current_user.id),
        Wallet.wallet_type == WalletType.USER_WALLET
    ).first()

    if not wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví của người dùng")

    ref_id = f"DEP_{uuid.uuid4().hex[:8]}"
    transaction = WalletTransaction(
        destination_wallet_id=wallet.id,
        transaction_type=TransactionType.DEPOSIT,
        amount=payload.amount,
        reference_id=ref_id,
        status=TransactionStatus.SUCCESS,
        transaction_time=datetime.utcnow()
    )
    wallet.available_balance += payload.amount
    db.add(transaction)
    db.commit()
    db.refresh(wallet)

    return {
        "message": f"Nạp thành công {int(payload.amount):,} VNĐ vào ví!",
        "available_balance": float(wallet.available_balance),
        "reference_id": ref_id
    }

@router.post("/deposit/request")
def request_deposit(
    amount: Decimal,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Tương thích ngược: Nạp tiền trực tiếp vào ví"""
    return direct_deposit(DepositRequest(amount=amount), db=db, current_user=current_user)