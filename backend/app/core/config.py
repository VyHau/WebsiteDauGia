from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql://auction_admin:auction_secret_pass@localhost:5432/auction_db"
    
    JWT_SECRET_KEY: str = "your-super-secret-key-just-for-dev"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 10080

    FPTAI_API_KEY: Optional[str] = None
    IMGBB_API_KEY: Optional[str] = None
    
    ESCROW_SYSTEM_ID: str = ""
    ADMIN_SYSTEM_ID: str = ""

    class Config:
        env_file = ".env"
        extra = "ignore" # Cho phép lờ đi các biến rác trong môi trường

settings = Settings()
