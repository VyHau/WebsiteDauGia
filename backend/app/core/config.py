from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql://root:abc123@localhost:5432/AuctionDB"
    
    JWT_SECRET_KEY: str = "GKOTQTnwLcW14JHDNZ2TBromFOHw1OAwD4HPxLu4KuwZ09xNkZqCtqofN3p1tOlD"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 10080

    FPTAI_API_KEY: Optional[str] = None
    IMGBB_API_KEY: Optional[str] = None
    
    ESCROW_SYSTEM_ID: str = ""
    ADMIN_SYSTEM_ID: str = ""
    
    
    FRONTEND_URL: str
    
    # VNPay
    VNPAY_TMN_CODE: str
    VNPAY_HASH_SECRET: str
    VNPAY_URL: str
    VNPAY_RETURN_URL: str

    # MoMo
    MOMO_PARTNER_CODE: str
    MOMO_ACCESS_KEY: str
    MOMO_SECRET_KEY: str
    MOMO_ENDPOINT: str
    MOMO_RETURN_URL: str
    MOMO_IPN_URL: str

    class Config:
        env_file = ".env"
        extra = "ignore" # Cho phép lờ đi các biến rác trong môi trường

settings = Settings()
