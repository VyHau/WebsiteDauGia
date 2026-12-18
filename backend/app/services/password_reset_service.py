import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta
from fastapi import HTTPException
from fastapi.responses import JSONResponse
from pymongo import ReturnDocument

from app.core.config import settings
from app.core.database import Session, mongo_db
from app.core.security import get_password_hash
from app.models.user import Account
from app.services.email_service import send_password_reset_otp_email

OTP_COLLECTION = "password_reset_otps"
OTP_EXPIRE_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 30
OTP_MAX_ATTEMPTS = 3
RESET_TOKEN_EXPIRE_MINUTES = 10

_indexes_initialized = False


def _ensure_indexes() -> None:
    global _indexes_initialized
    if _indexes_initialized:
        return
    try:
        coll = mongo_db[OTP_COLLECTION]
        coll.create_index("email", unique=True)
        _indexes_initialized = True
    except Exception:
        pass


def _normalize_email(email: str) -> str:
    return email.strip().lower()


def _hash_secret(scope: str, value: str) -> str:
    key = settings.JWT_SECRET_KEY.encode("utf-8")
    msg = f"{scope}:{value}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def _find_user_and_account_by_email(db: Session, email: str):
    email_clean = email.strip()
    user_doc = mongo_db["users"].find_one(
        {"email": {"$regex": f"^{re.escape(email_clean)}$", "$options": "i"}}
    )
    if not user_doc:
        raise HTTPException(
            status_code=404,
            detail="Email này chưa được đăng ký tài khoản trong hệ thống.",
        )

    account = db.query(Account).filter(Account.id == user_doc["account_id"]).first()
    if not account or account.is_active is False:
        raise HTTPException(
            status_code=400,
            detail="Tài khoản liên kết với email này không tồn tại hoặc đã bị khóa.",
        )
    return user_doc, account


def _error_response(
    status_code: int,
    detail: str,
    *,
    remaining_attempts: int | None = None,
    locked: bool | None = None,
    retry_after: int | None = None,
) -> JSONResponse:
    content: dict = {"detail": detail}
    if remaining_attempts is not None:
        content["remaining_attempts"] = remaining_attempts
    if locked is not None:
        content["locked"] = locked
    if retry_after is not None:
        content["retry_after"] = retry_after
    return JSONResponse(status_code=status_code, content=content)


def issue_password_reset_otp(db: Session, email: str, is_resend: bool = False):
    """Generate and send a 6-digit OTP to the user's registered email via Mailtrap."""
    _ensure_indexes()
    user_doc, _ = _find_user_and_account_by_email(db, email)
    canonical_email = user_doc["email"]
    email_key = _normalize_email(canonical_email)

    now = datetime.utcnow()
    coll = mongo_db[OTP_COLLECTION]
    existing = coll.find_one({"email": email_key})

    if existing and existing.get("last_sent_at"):
        elapsed = (now - existing["last_sent_at"]).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            wait_seconds = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed + 0.999))
            return _error_response(
                429,
                f"Vui lòng đợi {wait_seconds} giây trước khi gửi lại mã OTP.",
                retry_after=wait_seconds,
            )

    otp_code = f"{secrets.randbelow(1000000):06d}"

    # Send email before persisting cooldown so failed Mailtrap config doesn't lock user out
    send_password_reset_otp_email(
        to_email=canonical_email,
        full_name=user_doc.get("full_name", ""),
        otp_code=otp_code,
        expires_minutes=OTP_EXPIRE_MINUTES,
    )

    coll.update_one(
        {"email": email_key},
        {
            "$set": {
                "email": email_key,
                "otp_hash": _hash_secret(email_key, otp_code),
                "attempts": 0,
                "max_attempts": OTP_MAX_ATTEMPTS,
                "locked": False,
                "last_sent_at": now,
                "expires_at": now + timedelta(minutes=OTP_EXPIRE_MINUTES),
                "reset_token_hash": None,
                "reset_expires_at": None,
            }
        },
        upsert=True,
    )

    msg = (
        "Mã OTP mới đã được gửi lại tới email của bạn."
        if is_resend
        else "Mã xác thực OTP đã được gửi tới email của bạn."
    )
    return {
        "message": msg,
        "email": canonical_email,
        "expires_in_seconds": OTP_EXPIRE_MINUTES * 60,
        "cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
        "max_attempts": OTP_MAX_ATTEMPTS,
    }


def verify_password_reset_otp(email: str, otp: str):
    """Verify the 6-digit OTP; invalidates OTP after 3 failed attempts."""
    _ensure_indexes()
    email_key = _normalize_email(email)
    otp_clean = otp.strip()

    if not otp_clean.isdigit() or len(otp_clean) != 6:
        return _error_response(400, "Mã OTP phải gồm đúng 6 chữ số.")

    coll = mongo_db[OTP_COLLECTION]
    record = coll.find_one({"email": email_key})
    if not record:
        return _error_response(
            400,
            "Chưa có yêu cầu đặt lại mật khẩu cho email này. Vui lòng gửi mã OTP.",
            remaining_attempts=0,
            locked=True,
        )

    if record.get("locked") or record.get("attempts", 0) >= OTP_MAX_ATTEMPTS:
        return _error_response(
            400,
            "Bạn đã nhập sai mã OTP quá 3 lần. Vui lòng bấm 'Gửi lại mã OTP' để nhận mã mới.",
            remaining_attempts=0,
            locked=True,
        )

    now = datetime.utcnow()
    expires_at = record.get("expires_at")
    if not record.get("otp_hash") or not expires_at or now > expires_at:
        return _error_response(
            400,
            "Mã OTP đã hết hạn. Vui lòng bấm 'Gửi lại mã OTP' để nhận mã mới.",
            remaining_attempts=0,
            locked=True,
        )

    expected_hash = record["otp_hash"]
    actual_hash = _hash_secret(email_key, otp_clean)

    if not hmac.compare_digest(actual_hash, expected_hash):
        updated = coll.find_one_and_update(
            {"email": email_key, "locked": False},
            {"$inc": {"attempts": 1}},
            return_document=ReturnDocument.AFTER,
        )
        attempts = updated["attempts"] if updated else OTP_MAX_ATTEMPTS
        remaining = max(0, OTP_MAX_ATTEMPTS - attempts)

        if attempts >= OTP_MAX_ATTEMPTS:
            coll.update_one(
                {"email": email_key},
                {"$set": {"locked": True, "otp_hash": None}},
            )
            return _error_response(
                400,
                "Mã OTP không chính xác. Bạn đã nhập sai tối đa 3 lần, mã hiện tại đã bị vô hiệu hóa. Vui lòng bấm 'Gửi lại mã OTP'.",
                remaining_attempts=0,
                locked=True,
            )

        return _error_response(
            400,
            f"Mã OTP không chính xác. Bạn còn {remaining} lần nhập lại.",
            remaining_attempts=remaining,
            locked=False,
        )

    reset_token = secrets.token_urlsafe(32)
    coll.update_one(
        {"email": email_key},
        {
            "$set": {
                "otp_hash": None,
                "locked": False,
                "reset_token_hash": _hash_secret(email_key, reset_token),
                "reset_expires_at": now + timedelta(minutes=RESET_TOKEN_EXPIRE_MINUTES),
            }
        },
    )

    return {
        "message": "Xác thực OTP thành công! Vui lòng đặt lại mật khẩu mới.",
        "reset_token": reset_token,
    }


def complete_password_reset(db: Session, email: str, reset_token: str, new_password: str):
    """Verify the reset token and update the account password."""
    _ensure_indexes()
    email_key = _normalize_email(email)
    coll = mongo_db[OTP_COLLECTION]
    record = coll.find_one({"email": email_key})

    now = datetime.utcnow()
    stored_token_hash = record.get("reset_token_hash") if record else None
    reset_expires_at = record.get("reset_expires_at") if record else None

    if (
        not record
        or not stored_token_hash
        or not reset_expires_at
        or now > reset_expires_at
        or not hmac.compare_digest(_hash_secret(email_key, reset_token.strip()), stored_token_hash)
    ):
        raise HTTPException(
            status_code=400,
            detail="Phiên đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng xác thực lại OTP.",
        )

    _, account = _find_user_and_account_by_email(db, email)
    account.password = get_password_hash(new_password)
    db.commit()

    coll.delete_one({"email": email_key})
    return {"message": "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."}
