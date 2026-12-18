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

    class Config:
        env_file = (".env", "../.env")
        extra = "ignore" # Cho phép lờ đi các biến rác trong môi trường

settings = Settings()
