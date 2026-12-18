import html
import logging
import httpx
from fastapi import HTTPException
from app.core.config import settings

logger = logging.getLogger(__name__)

MAILTRAP_LIVE_URL = "https://send.api.mailtrap.io/api/send"
MAILTRAP_SANDBOX_URL_TEMPLATE = "https://sandbox.api.mailtrap.io/api/send/{inbox_id}"


def send_password_reset_otp_email(
    to_email: str,
    full_name: str,
    otp_code: str,
    expires_minutes: int = 10,
) -> None:
    """Send a 6-digit password reset OTP email via Mailtrap HTTP API."""
    api_key = (settings.MAILTRAP_API_KEY or "").strip()
    if not api_key or api_key == "your_mailtrap_api_key_here":
        raise HTTPException(
            status_code=503,
            detail="Chức năng gửi email chưa sẵn sàng: Vui lòng điền MAILTRAP_API_KEY vào file .env.",
        )

    inbox_id = (settings.MAILTRAP_INBOX_ID or "").strip()
    url = (
        MAILTRAP_SANDBOX_URL_TEMPLATE.format(inbox_id=inbox_id)
        if inbox_id
        else MAILTRAP_LIVE_URL
    )

    safe_name = html.escape(full_name or "Quý khách")
    from_email = (settings.MAILTRAP_FROM_EMAIL or "hello@demomailtrap.co").strip()
    from_name = (settings.MAILTRAP_FROM_NAME or "The Curator Auction House").strip()

    subject = f"[{otp_code}] Mã xác thực đặt lại mật khẩu - The Curator"
    text_body = (
        f"Xin chào {full_name or 'Quý khách'},\n\n"
        f"Mã xác thực (OTP) để đặt lại mật khẩu tài khoản của bạn là: {otp_code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút và chỉ được nhập sai tối đa 3 lần.\n\n"
        "Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.\n"
        f"Trân trọng,\n{from_name}"
    )
    html_body = f"""
    <div style="font-family: Georgia, 'Times New Roman', serif; background-color: #FAF7F2; padding: 32px 16px; color: #2B2118;">
      <div style="max-width: 520px; margin: 0 auto; background: #FFFFFF; border: 1px solid #D9D2C7; padding: 32px;">
        <div style="border-top: 3px solid #C5A059; padding-top: 20px; text-align: center;">
          <p style="font-family: Arial, sans-serif; font-size: 11px; letter-spacing: 3px; text-transform: uppercase; color: #8C6D32; margin: 0 0 8px;">
            The Curator Auction House
          </p>
          <h2 style="margin: 0 0 16px; font-size: 24px; color: #2B2118;">Xác Thực Đặt Lại Mật Khẩu</h2>
        </div>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #4A3E35;">
          Xin chào <strong>{safe_name}</strong>,
        </p>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #4A3E35;">
          Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản liên kết với email này. Vui lòng nhập mã OTP bên dưới để tiếp tục:
        </p>
        <div style="margin: 24px 0; padding: 18px; background: #FAF7F2; border: 1px dashed #C5A059; text-align: center;">
          <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #4A1E1B;">
            {otp_code}
          </span>
        </div>
        <p style="font-family: Arial, sans-serif; font-size: 13px; line-height: 1.6; color: #6E6259;">
          • Mã có hiệu lực trong <strong>{expires_minutes} phút</strong>.<br/>
          • Bạn được phép nhập sai tối đa <strong>3 lần</strong> trước khi mã bị vô hiệu hóa.<br/>
          • Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.
        </p>
        <hr style="border: none; border-top: 1px solid #EAE3D7; margin: 24px 0;" />
        <p style="font-family: Arial, sans-serif; font-size: 11px; color: #8C8278; text-align: center; margin: 0;">
          {html.escape(from_name)}
        </p>
      </div>
    </div>
    """

    payload = {
        "from": {"email": from_email, "name": from_name},
        "to": [{"email": to_email, "name": full_name or to_email}],
        "subject": subject,
        "text": text_body,
        "html": html_body,
        "category": "Password Reset OTP",
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    try:
        response = httpx.post(url, headers=headers, json=payload, timeout=15.0)
    except httpx.HTTPError as exc:
        logger.exception("Mailtrap request failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Không thể kết nối tới dịch vụ gửi email Mailtrap. Vui lòng thử lại sau.",
        )

    if response.status_code in (401, 403):
        logger.error("Mailtrap auth error %s: %s", response.status_code, response.text)
        raise HTTPException(
            status_code=502,
            detail="MAILTRAP_API_KEY không hợp lệ hoặc không có quyền gửi email.",
        )

    if response.status_code == 429:
        logger.warning("Mailtrap rate limit 429: %s", response.text)
        raise HTTPException(
            status_code=429,
            detail="Mailtrap đang giới hạn tốc độ gửi email. Vui lòng đợi vài giây rồi thử lại.",
        )

    if response.status_code >= 400:
        logger.error("Mailtrap API error %s: %s", response.status_code, response.text)
        raise HTTPException(
            status_code=502,
            detail="Mailtrap từ chối gửi email. Vui lòng kiểm tra cấu hình MAILTRAP_FROM_EMAIL hoặc MAILTRAP_INBOX_ID.",
        )
