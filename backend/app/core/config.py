from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    MONGODB_URL: str = "mongodb://db:27017/auction_db"
    DATABASE_URL: str = "mongodb://db:27017/auction_db"
    
    JWT_SECRET_KEY: str = "GKOTQTnwLcW14JHDNZ2TBromFOHw1OAwD4HPxLu4KuwZ09xNkZqCtqofN3p1tOlD"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 10080

    FPTAI_API_KEY: Optional[str] = None
    IMGBB_API_KEY: Optional[str] = None

    # Mailtrap (Gửi email OTP quên mật khẩu)
    MAILTRAP_API_KEY: Optional[str] = None
    MAILTRAP_INBOX_ID: Optional[str] = None  # Điền nếu dùng Mailtrap Email Sandbox; để trống nếu dùng Live Sending API
    MAILTRAP_FROM_EMAIL: str = "hello@demomailtrap.co"
    MAILTRAP_FROM_NAME: str = "The Curator Auction House"
    
    ESCROW_SYSTEM_ID: str = ""
    ADMIN_SYSTEM_ID: str = ""
    ADMIN_BOOTSTRAP_USERNAME: Optional[str] = None
    ADMIN_BOOTSTRAP_PASSWORD: Optional[str] = None
    ADMIN_BOOTSTRAP_EMAIL: Optional[str] = None
    ADMIN_BOOTSTRAP_PHONE: Optional[str] = None
    
    
    FRONTEND_URL: str = "http://localhost:5173"

    STRIPE_ENABLED: bool = False
    STRIPE_SECRET_KEY: Optional[str] = None
    STRIPE_PUBLISHABLE_KEY: Optional[str] = None
    STRIPE_WEBHOOK_SECRET: Optional[str] = None
    STRIPE_CURRENCY: str = "vnd"
    STRIPE_SUCCESS_URL: str = "http://localhost:5173/payment/stripe/success?session_id={CHECKOUT_SESSION_ID}"
    STRIPE_CANCEL_URL: str = "http://localhost:5173/profile"
    STRIPE_MIN_AMOUNT: int = 20000
    STRIPE_MAX_AMOUNT: int = 10000000

    # Gemini moderation is backend-only. Auto approval stays off until explicitly enabled.
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_FREE_TIER_DATA_CONSENT: bool = False
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    AI_MODERATION_ENABLED: bool = True
    AUTO_APPROVAL_ENABLED: bool = True
    AI_MODERATION_TIMEOUT: int = 60
    AI_MODERATION_MAX_RETRIES: int = 3
    AI_DAILY_REQUEST_LIMIT: int = 30
    AI_PER_MINUTE_REQUEST_LIMIT: int = 5
    AI_MAX_IMAGE_BYTES: int = 5242880
    AI_MAX_IMAGES: int = 10
    AI_MAX_TOTAL_IMAGE_BYTES: int = 15728640

    class Config:
        env_file = (".env", "../.env")
        extra = "ignore" # Cho phép lờ đi các biến rác trong môi trường

settings = Settings()
