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
    
    ESCROW_SYSTEM_ID: str = ""
    ADMIN_SYSTEM_ID: str = ""
    ADMIN_BOOTSTRAP_USERNAME: Optional[str] = None
    ADMIN_BOOTSTRAP_PASSWORD: Optional[str] = None
    ADMIN_BOOTSTRAP_EMAIL: Optional[str] = None
    ADMIN_BOOTSTRAP_PHONE: Optional[str] = None
    
    
    FRONTEND_URL: str = "http://localhost:5173"

    # Gemini moderation is backend-only. Auto approval stays off until explicitly enabled.
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_FREE_TIER_DATA_CONSENT: bool = False
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    AI_MODERATION_ENABLED: bool = True
    AUTO_APPROVAL_ENABLED: bool = False
    AI_MODERATION_TIMEOUT: int = 60
    AI_MODERATION_MAX_RETRIES: int = 3
    AI_DAILY_REQUEST_LIMIT: int = 30
    AI_PER_MINUTE_REQUEST_LIMIT: int = 5
    AI_MAX_IMAGE_BYTES: int = 5242880
    AI_MAX_IMAGES: int = 10
    AI_MAX_TOTAL_IMAGE_BYTES: int = 15728640

    class Config:
        env_file = ".env"
        extra = "ignore" # Cho phép lờ đi các biến rác trong môi trường

settings = Settings()
