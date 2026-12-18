import asyncio

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from app.core.websocket import manager
from app.core.database import Session
from app.api.dependencies import get_db, get_current_user
from app.schemas.user import (
    UserCreate,
    Token,
    ForgotPasswordEmailRequest,
    VerifyResetOtpRequest,
    ResetPasswordRequest,
)
from app.services.password_reset_service import (
    issue_password_reset_otp,
    verify_password_reset_otp,
    complete_password_reset,
)
from app.models.user import Account, User
from app.models.financial import Wallet
from app.models.enums import UserVerificationStatus, WalletType
from app.core.security import get_password_hash, verify_password, create_access_token
from fastapi.security import OAuth2PasswordRequestForm
from datetime import date, datetime

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    existing_acc = db.query(Account).filter(Account.username == user_data.username).first()
    if existing_acc:
        raise HTTPException(status_code=400, detail="Username already registered")
        
    existing_user = db.query(User).filter(User.email == user_data.email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")

    # Bọc trong Transaction an toàn
    try:
        new_account = Account(
            username=user_data.username,
            password=get_password_hash(user_data.password),
            created_at=date.today()
        )
        db.add(new_account)
        db.flush() # Lấy account.id
        
        new_user = User(
            account_id=new_account.id,
            full_name=user_data.full_name,
            phone_number=user_data.phone_number,
            email=user_data.email,
            reputation_score=100,
            verification_status=UserVerificationStatus.UNVERIFIED,
            created_at=datetime.utcnow()
        )
        db.add(new_user)
        db.flush() # Lấy user.id
        
        new_wallet = Wallet(
            user_id=new_user.id,
            available_balance=0.0,
            frozen_balance=0.0,
            created_at=date.today(),
            wallet_type=WalletType.USER_WALLET
        )
        db.add(new_wallet)
        
        db.commit()
        return {"message": "Tài khoản và Ví cá nhân đã được tạo thành công!"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")


@router.post("/login", response_model=Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.username == form_data.username).first()
    if not account or not verify_password(form_data.password, account.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    user = db.query(User).filter(User.account_id == account.id).first()
    if not account.is_active:
        raise HTTPException(403, "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.")
    if not user:
        raise HTTPException(401, "Không tìm thấy hồ sơ tài khoản.")
    user_id = str(user.id)
    
    access_token = create_access_token(
        data={"sub": account.username, "user_id": user_id}
    )
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/forgot-password/request-otp")
def forgot_password_request_otp(payload: ForgotPasswordEmailRequest, db: Session = Depends(get_db)):
    return issue_password_reset_otp(db, payload.email, is_resend=False)


@router.post("/forgot-password/resend-otp")
def forgot_password_resend_otp(payload: ForgotPasswordEmailRequest, db: Session = Depends(get_db)):
    return issue_password_reset_otp(db, payload.email, is_resend=True)


@router.post("/forgot-password/verify-otp")
def forgot_password_verify_otp(payload: VerifyResetOtpRequest):
    return verify_password_reset_otp(payload.email, payload.otp)


@router.post("/forgot-password/reset")
def forgot_password_reset(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    return complete_password_reset(db, payload.email, payload.reset_token, payload.new_password)

@router.get("/me")
def get_my_profile(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    wallet = db.query(Wallet).filter(Wallet.user_id == current_user.id, Wallet.wallet_type == WalletType.USER_WALLET).first()
    
    # Kiểm tra quyền Admin dựa trên logic Account_Role
    is_admin = False
    if current_user.account and current_user.account.roles:
        for role in current_user.account.roles:
            if role.name.upper() == 'ADMIN':
                is_admin = True
                break
                
    return {
        "id": str(current_user.id),
        "username": current_user.account.username,
        "full_name": current_user.full_name,
        "email": current_user.email,
        "phone_number": current_user.phone_number,
        "identity_card": current_user.identity_card,
        "reputation_score": current_user.reputation_score,
        "verification_status": current_user.verification_status.value,
        "is_admin": is_admin,
        "wallet": {
            "available_balance": float(wallet.available_balance) if wallet else 0.0,
            "frozen_balance": float(wallet.frozen_balance) if wallet else 0.0,
            "has_pin": bool(wallet.pin_code) if wallet else False
        }
    }

from app.models.notification import Notification, user_notification

@router.websocket("/me/notifications/ws")
async def live_notifications(websocket: WebSocket):
    # Authenticate the initial frame so the access token never enters the URL.
    await websocket.accept()
    room = None
    try:
        token = await asyncio.wait_for(websocket.receive_text(), timeout=10)
        db = Session()
        try:
            user = get_current_user(token, db)
        finally:
            db.close()
        room = f"user:{user.id}"
        await manager.connect(websocket, room, accepted=True)
        await websocket.send_json({"type": "ready"})
        while True:
            await websocket.receive_text()
    except (HTTPException, asyncio.TimeoutError):
        await websocket.close(code=4401)
    except WebSocketDisconnect:
        pass
    finally:
        if room:
            manager.disconnect(websocket, room)


@router.get("/me/notifications")
def get_my_notifications(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Lấy thông báo kèm trạng thái is_read từ bảng trung gian
    # Sắp xếp: Chưa đọc lên đầu, sau đó mới đến thời gian mới nhất
    query = db.query(Notification, user_notification.c.is_read).\
        join(user_notification, Notification.id == user_notification.c.notification_id).\
        filter(user_notification.c.user_id == current_user.id).\
        order_by(user_notification.c.is_read.asc(), Notification.created_at.desc()).\
        limit(20)
    
    notifs = query.all()
    results = []
    for n, is_read in notifs:
        results.append({
            "id": str(n.id),
            "title": n.title,
            "message": n.content,
            "type": n.notification_type,
            "reference_id": str(n.reference_id) if n.reference_id else None,
            "is_read": is_read,
            "created_at": str(n.created_at)
        })
    return results

@router.post("/notifications/{notif_id}/read")
def mark_notification_as_read(notif_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Cập nhật trạng thái đã đọc trong bảng trung gian
    stmt = user_notification.update().\
        where(user_notification.c.notification_id == notif_id).\
        where(user_notification.c.user_id == current_user.id).\
        values(is_read=True)
    if not db.execute(stmt).matched_count:
        raise HTTPException(404, "Không tìm thấy thông báo.")
    return {"message": "Đã đánh dấu đã đọc"}

from app.api.dependencies import get_current_admin

@router.get("/admin/users")
def get_all_users(
    admin_user: User = Depends(get_current_admin), 
    db: Session = Depends(get_db)
):
    users = db.query(User).all()
    results = []
    for u in users:
        results.append({
            "id": str(u.id),
            "username": u.account.username if u.account else "",
            "full_name": u.full_name,
            "email": u.email,
            "reputation_score": u.reputation_score,
            "verification_status": u.verification_status.value
        })
    return results
