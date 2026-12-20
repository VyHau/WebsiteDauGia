from fastapi import FastAPI
from app.models import base, user, product, auction, financial, order, notification
from app.core.database import init_db
from app.api.auth import router as auth_router
from app.api.ekyc import router as ekyc_router
from app.api.auctions import router as auctions_router
from app.api.orders import router as orders_router
from app.api.wallet import router as wallet_router
from app.api.admin import router as admin_router
from app.api.admin_moderation import router as admin_moderation_router
from app.api.stripe_payments import router as stripe_payments_router
from app.services.auction_closer import start_scheduler
from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Lifecycle Khởi động
    init_db()
    from app.core.database import get_mongo_db
    get_mongo_db().wallet_transactions.create_index("stripe_session_id", unique=True, sparse=True)
    get_mongo_db().stripe_webhook_events.create_index("_id", unique=True)
    start_scheduler()
    yield
    # Lifecycle Tắt máy
    pass

import os
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Auction API", version="1.0.0", lifespan=lifespan)

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(ekyc_router)
app.include_router(auctions_router)
app.include_router(orders_router)
app.include_router(wallet_router)
app.include_router(admin_router)
app.include_router(admin_moderation_router)
app.include_router(stripe_payments_router)

@app.get("/")
def read_root():
    return {"message": "Welcome to Auction Platform API"}
