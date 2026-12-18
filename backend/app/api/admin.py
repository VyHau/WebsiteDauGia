"""Read-focused administration API and narrowly scoped audited operations."""

import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.api.dependencies import get_current_admin
from app.core.database import get_mongo_db
from app.models.enums import DisputeStatus
from app.models.user import User

router = APIRouter(prefix="/admin", tags=["admin"])

RESOURCE_COLLECTIONS = {
    "users": "users",
    "categories": "categories",
    "products": "products",
    "auctions": "auctions",
    "bids": "bids",
    "invoices": "auction_records",
    "orders": "orders",
    "wallets": "wallets",
    "transactions": "wallet_transactions",
    "disputes": "disputes",
    "ekyc": "users",
    "notifications": "notifications",
    "fees": "fee_configs",
    "roles": "roles",
    "permissions": "permissions",
    "audit-logs": "admin_audit_logs",
}

SENSITIVE_FIELDS = {"password", "pin_code", "token", "access_token", "firebase_id_token"}


def _json(value: Any) -> Any:
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {str(k): _json(v) for k, v in value.items() if str(k).lower() not in SENSITIVE_FIELDS}
    if isinstance(value, (list, tuple)):
        return [_json(v) for v in value]
    return value


def _mask_identity(number: Optional[str]) -> Optional[str]:
    if not number:
        return number
    text = str(number)
    return f"{'•' * max(0, len(text) - 4)}{text[-4:]}"


def _safe_user(user: dict) -> dict:
    db = get_mongo_db()
    result = _json(user)
    result.pop("password", None)
    result.pop("identity_front_image", None)
    result.pop("identity_back_image", None)
    result["identity_card"] = _mask_identity(user.get("identity_card"))
    account = db.accounts.find_one({"_id": user.get("account_id")}, {"username": 1, "is_active": 1, "roles": 1}) or {}
    result["username"] = account.get("username", "")
    result["is_active"] = account.get("is_active", True)
    result["role_names"] = [r.get("name") for r in db.roles.find({"_id": {"$in": [x.get("role_id") for x in db.account_roles.find({"account_id": user.get("account_id")})]}})]
    return result


def _audit(admin: User, action: str, target_type: str, target_id: str, *, before=None, after=None, reason=None):
    get_mongo_db().admin_audit_logs.insert_one({
        "_id": str(uuid.uuid4()),
        "admin_user_id": str(admin.id),
        "admin_username": admin.account.username if admin.account else "",
        "action": action,
        "target_type": target_type,
        "target_id": str(target_id),
        "before": _json(before) if before else None,
        "after": _json(after) if after else None,
        "reason": reason,
        "created_at": datetime.now(timezone.utc),
    })


def _admin_account_count(db) -> int:
    admin_role = db.roles.find_one({"name": "ADMIN"})
    if not admin_role:
        return 0
    account_ids = [x["account_id"] for x in db.account_roles.find({"role_id": admin_role["_id"]})]
    return db.accounts.count_documents({"_id": {"$in": account_ids}, "is_active": {"$ne": False}})


class CategoryInput(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str = Field(default="", max_length=255)


class AccountStatusInput(BaseModel):
    is_active: bool
    reason: str = Field(min_length=3, max_length=500)


class DisputeResolutionInput(BaseModel):
    decision: DisputeStatus
    resolution: str = Field(min_length=3, max_length=2000)


class NotificationInput(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    content: str = Field(min_length=2, max_length=1000)
    user_ids: list[str] = Field(default_factory=list, max_length=1000)
    send_to_all: bool = False


@router.get("/overview")
def overview(days: int = Query(30, ge=7, le=365), admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=days - 1)
    users = db.users.count_documents({})
    verified = db.users.count_documents({"verification_status": "VERIFIED"})
    products = db.products.count_documents({})
    auctions = db.auctions.count_documents({})
    active = db.auctions.count_documents({"status": "ACTIVE"})
    upcoming = db.auctions.count_documents({"status": {"$in": ["PENDING", "SCHEDULED"]}})
    ended = db.auctions.count_documents({"status": {"$in": ["ENDED", "FAILED", "CANCELLED", "REJECTED"]}})
    orders = db.orders.count_documents({})
    disputes_pending = db.disputes.count_documents({"status": "PENDING"})
    completed_gmv = list(db.orders.aggregate([
        {"$match": {"status": "COMPLETED", "created_at": {"$gte": start}}},
        {"$group": {"_id": None, "total": {"$sum": {"$ifNull": ["$total_amount", 0]}}}},
    ]))
    fee_revenue = list(db.wallet_transactions.aggregate([
        {"$match": {"transaction_type": "FEE", "status": "SUCCESS", "transaction_time": {"$gte": start}}},
        {"$group": {"_id": None, "total": {"$sum": {"$ifNull": ["$amount", 0]}}}},
    ]))
    revenue = list(db.wallet_transactions.aggregate([
        {"$match": {"transaction_type": "FEE", "status": "SUCCESS", "transaction_time": {"$gte": start}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$transaction_time"}}, "total": {"$sum": "$amount"}}},
        {"$sort": {"_id": 1}},
    ]))
    registrations = list(db.users.aggregate([
        {"$match": {"created_at": {"$gte": start}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}}, "total": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ]))
    by_category = list(db.products.aggregate([
        {"$group": {"_id": "$category_id", "total": {"$sum": 1}}},
        {"$sort": {"total": -1}}, {"$limit": 8},
    ]))
    category_ids = [r["_id"] for r in by_category if r.get("_id")]
    names = {c["_id"]: c.get("name", "Chưa phân loại") for c in db.categories.find({"_id": {"$in": category_ids}})}
    recent_bids = list(db.bids.find().sort("bid_time", -1).limit(8))
    recent_activity = []
    for bid in recent_bids:
        auction = db.auctions.find_one({"_id": bid.get("auction_id")}, {"product_id": 1}) or {}
        product = db.products.find_one({"_id": auction.get("product_id")}, {"name": 1}) or {}
        bidder = db.users.find_one({"_id": bid.get("user_id")}, {"full_name": 1}) or {}
        recent_activity.append({"id": str(bid.get("_id")), "type": "BID", "label": f"{bidder.get('full_name', 'Người dùng')} trả giá cho {product.get('name', 'vật phẩm')}", "amount": bid.get("bid_amount"), "created_at": bid.get("bid_time")})
    return _json({
        "period_days": days,
        "stats": {"users": users, "verified_users": verified, "products": products, "auctions": auctions, "active_auctions": active, "upcoming_auctions": upcoming, "ended_auctions": ended, "completed_gmv": (completed_gmv[0].get("total", 0) if completed_gmv else 0), "platform_revenue": (fee_revenue[0].get("total", 0) if fee_revenue else 0), "orders": orders, "pending_disputes": disputes_pending},
        "revenue_series": revenue,
        "registration_series": registrations,
        "auction_status": [{"status": name, "count": db.auctions.count_documents({"status": name})} for name in ["PENDING", "SCHEDULED", "ACTIVE", "ENDED", "FAILED", "CANCELLED", "REJECTED"]],
        "category_series": [{"category": names.get(x["_id"], "Chưa phân loại"), "count": x["total"]} for x in by_category],
        "recent_activity": recent_activity,
    })


@router.get("/resources/{resource}")
def list_resource(
    resource: str,
    q: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    category_id: Optional[str] = None,
    account_status: Optional[str] = None,
    role: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sort_by: str = "created_at",
    sort_order: str = "desc",
    admin: User = Depends(get_current_admin),
):
    if resource not in RESOURCE_COLLECTIONS:
        raise HTTPException(status_code=404, detail="Không tìm thấy module quản trị")
    db = get_mongo_db()
    collection = db[RESOURCE_COLLECTIONS[resource]]
    query: Dict[str, Any] = {}
    if status_filter:
        if resource in {"users", "ekyc"}:
            query["verification_status"] = status_filter.upper()
        else:
            query["status"] = status_filter.upper()
    if resource == "products" and category_id:
        query["category_id"] = category_id
    if resource in {"users", "ekyc"}:
        account_id_filter = None
        if resource == "users" and account_status in {"active", "locked"}:
            inactive_ids = [x["_id"] for x in db.accounts.find({"is_active": False}, {"_id": 1})]
            if account_status == "locked":
                account_id_filter = {"$in": inactive_ids}
            else:
                account_id_filter = {"$nin": inactive_ids}
        if resource == "users" and role:
            role_doc = db.roles.find_one({"name": role.upper()}, {"_id": 1})
            role_account_ids = [x["account_id"] for x in db.account_roles.find({"role_id": role_doc["_id"]})] if role_doc else []
            if account_id_filter and "$in" in account_id_filter:
                account_id_filter["$in"] = [x for x in account_id_filter["$in"] if x in role_account_ids]
            elif account_id_filter and "$nin" in account_id_filter:
                account_id_filter["$in"] = [x for x in role_account_ids if x not in account_id_filter["$nin"]]
                account_id_filter.pop("$nin", None)
            else:
                account_id_filter = {"$in": role_account_ids}
        if account_id_filter:
            query["account_id"] = account_id_filter
        if q:
            rx = {"$regex": re.escape(q), "$options": "i"}
            matching_accounts = [a["_id"] for a in db.accounts.find({"username": rx}, {"_id": 1})]
            search_clause = {"$or": [{"full_name": rx}, {"email": rx}, {"phone_number": rx}, {"identity_card": rx}, {"account_id": {"$in": matching_accounts}}]}
            if "account_id" in query:
                query["$and"] = [search_clause, {"account_id": query.pop("account_id")}]
            else:
                query.update(search_clause)
    elif q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        if resource == "products":
            categories = [x["_id"] for x in db.categories.find({"name": rx}, {"_id": 1})]
            sellers = [x["_id"] for x in db.users.find({"full_name": rx}, {"_id": 1})]
            seller_products = [x["product_id"] for x in db.auctions.find({"user_id": {"$in": sellers}}, {"product_id": 1})]
            search_clause = {"$or": [{"name": rx}, {"description": rx}, {"origin": rx}, {"category_id": {"$in": categories}}, {"_id": {"$in": seller_products}}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        elif resource == "auctions":
            products = [x["_id"] for x in db.products.find({"name": rx}, {"_id": 1})]
            sellers = [x["_id"] for x in db.users.find({"full_name": rx}, {"_id": 1})]
            search_clause = {"$or": [{"status": rx}, {"product_id": {"$in": products}}, {"user_id": {"$in": sellers}}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        elif resource == "bids":
            bidders = [x["_id"] for x in db.users.find({"full_name": rx}, {"_id": 1})]
            products = [x["_id"] for x in db.products.find({"name": rx}, {"_id": 1})]
            auctions = [x["_id"] for x in db.auctions.find({"product_id": {"$in": products}}, {"_id": 1})]
            search_clause = {"$or": [{"user_id": {"$in": bidders}}, {"auction_id": {"$in": auctions}}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        elif resource == "wallets":
            users = [x["_id"] for x in db.users.find({"$or": [{"full_name": rx}, {"email": rx}]}, {"_id": 1})]
            search_clause = {"$or": [{"user_id": {"$in": users}}, {"wallet_type": rx}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        elif resource == "disputes":
            users = [x["_id"] for x in db.users.find({"$or": [{"full_name": rx}, {"email": rx}]}, {"_id": 1})]
            search_clause = {"$or": [{"reason": rx}, {"description": rx}, {"resolution_reason": rx}, {"status": rx}, {"user_id": {"$in": users}}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        elif resource == "orders":
            users = [x["_id"] for x in db.users.find({"$or": [{"full_name": rx}, {"email": rx}]}, {"_id": 1})]
            seller_auctions = [x["_id"] for x in db.auctions.find({"user_id": {"$in": users}}, {"_id": 1})]
            records = [x["_id"] for x in db.auction_records.find({"$or": [{"user_id": {"$in": users}}, {"auction_id": {"$in": seller_auctions}}]}, {"_id": 1})]
            search_clause = {"$or": [{"shipping_code": rx}, {"status": rx}, {"auction_record_id": {"$in": records}}]}
            query = {"$and": [query, search_clause]} if query else search_clause
            searchable = []
        else:
            searchable = {
                "categories": ["name", "description"], "invoices": ["name", "content", "status"],
                "transactions": ["reference_id", "transaction_type"], "notifications": ["title", "content"],
                "fees": ["name", "description"], "roles": ["name"], "permissions": ["name", "description"],
                "audit-logs": ["admin_username", "action", "target_type", "target_id"],
            }.get(resource, [])
        if searchable:
            search_clause = {"$or": [{field: rx} for field in searchable]}
            query = {"$and": [query, search_clause]} if query else search_clause
    total = collection.count_documents(query)
    allowed_sort_fields = {"created_at", "name", "status", "start_time", "end_time", "bid_time", "transaction_time", "amount", "total_amount", "percentage", "full_name", "email"}
    if sort_by not in allowed_sort_fields:
        sort_by = "created_at"
    rows = list(collection.find(query).sort(sort_by, -1 if sort_order.lower() == "desc" else 1).skip((page - 1) * page_size).limit(page_size))
    items = []
    for row in rows:
        if resource in {"users", "ekyc"}:
            item = _safe_user(row)
            if resource == "ekyc":
                item["identity_card"] = _mask_identity(row.get("identity_card"))
        else:
            item = _json(row)
        if resource == "products":
            category = db.categories.find_one({"_id": row.get("category_id")}, {"name": 1}) or {}
            item["category_name"] = category.get("name", "")
            item["image_count"] = db.images.count_documents({"product_id": row.get("_id")})
            item["product_count"] = db.products.count_documents({"category_id": row.get("category_id")})
            cover = db.images.find_one({"product_id": row.get("_id"), "is_cover": True}) or db.images.find_one({"product_id": row.get("_id")}) or {}
            item["cover_image"] = cover.get("file_url")
        elif resource == "categories":
            item["product_count"] = db.products.count_documents({"category_id": row.get("_id")})
        elif resource == "roles":
            role_permission_ids = [x.get("permission_id") for x in db.role_permissions.find({"role_id": row.get("_id")})]
            item["permissions"] = [x.get("name") for x in db.permissions.find({"_id": {"$in": role_permission_ids}})]
        elif resource == "auctions":
            product = db.products.find_one({"_id": row.get("product_id")}, {"name": 1}) or {}
            seller = db.users.find_one({"_id": row.get("user_id")}, {"full_name": 1}) or {}
            item["product_name"] = product.get("name", "")
            item["seller_name"] = seller.get("full_name", "")
            item["bid_count"] = db.bids.count_documents({"auction_id": row.get("_id")})
        elif resource == "bids":
            user = db.users.find_one({"_id": row.get("user_id")}, {"full_name": 1}) or {}
            auction = db.auctions.find_one({"_id": row.get("auction_id")}, {"product_id": 1}) or {}
            product = db.products.find_one({"_id": auction.get("product_id")}, {"name": 1}) or {}
            item["bidder_name"] = user.get("full_name", "")
            item["product_name"] = product.get("name", "")
        elif resource in {"orders", "invoices", "disputes"}:
            if row.get("user_id"):
                user = db.users.find_one({"_id": row.get("user_id")}, {"full_name": 1}) or {}
                item["user_name"] = user.get("full_name", "")
            if resource == "orders":
                record = db.auction_records.find_one({"_id": row.get("auction_record_id")}) or {}
                buyer = db.users.find_one({"_id": record.get("user_id")}, {"full_name": 1}) or {}
                auction = db.auctions.find_one({"_id": record.get("auction_id")}, {"user_id": 1, "product_id": 1}) or {}
                seller = db.users.find_one({"_id": auction.get("user_id")}, {"full_name": 1}) or {}
                product = db.products.find_one({"_id": auction.get("product_id")}, {"name": 1}) or {}
                item["buyer_name"] = buyer.get("full_name", "")
                item["seller_name"] = seller.get("full_name", "")
                item["product_name"] = product.get("name", "")
            if resource == "disputes":
                order = db.orders.find_one({"_id": row.get("order_id")}) or {}
                item["order_status"] = order.get("status", "")
                item["order_total_amount"] = order.get("total_amount")
                item["evidence_urls"] = [x for x in str(row.get("evidence_url") or "").split(",") if x]
        elif resource == "wallets":
            item.pop("pin_code", None)
            if row.get("user_id"):
                user = db.users.find_one({"_id": row.get("user_id")}, {"full_name": 1, "email": 1}) or {}
                item["user_name"] = user.get("full_name", "")
                item["user_email"] = user.get("email", "")
        items.append(item)
    return {"items": items, "total": total, "page": page, "page_size": page_size, "pages": (total + page_size - 1) // page_size}


@router.get("/resources/{resource}/{item_id}")
def get_resource(resource: str, item_id: str, admin: User = Depends(get_current_admin)):
    if resource not in RESOURCE_COLLECTIONS:
        raise HTTPException(status_code=404, detail="Không tìm thấy module quản trị")
    row = get_mongo_db()[RESOURCE_COLLECTIONS[resource]].find_one({"_id": item_id})
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy dữ liệu")
    if resource in {"users", "ekyc"}:
        result = _safe_user(row)
        if resource == "ekyc":
            result["identity_front_image"] = row.get("identity_front_image")
            result["identity_back_image"] = row.get("identity_back_image")
        return result
    result = _json(row)
    if resource == "products":
        result["images"] = _json(list(get_mongo_db().images.find({"product_id": item_id})))
    elif resource == "roles":
        db = get_mongo_db()
        role_permission_ids = [x.get("permission_id") for x in db.role_permissions.find({"role_id": item_id})]
        result["permissions"] = [x.get("name") for x in db.permissions.find({"_id": {"$in": role_permission_ids}})]
    elif resource == "orders":
        db = get_mongo_db()
        record = db.auction_records.find_one({"_id": row.get("auction_record_id")}) or {}
        auction = db.auctions.find_one({"_id": record.get("auction_id")}) or {}
        result["buyer"] = _safe_user(db.users.find_one({"_id": record.get("user_id")}) or {}) if record.get("user_id") else None
        result["seller"] = _safe_user(db.users.find_one({"_id": auction.get("user_id")}) or {}) if auction.get("user_id") else None
        result["auction"] = _json(auction) if auction else None
    elif resource == "disputes":
        result["evidence_urls"] = [x for x in str(row.get("evidence_url") or "").split(",") if x]
    return result


@router.post("/categories", status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryInput, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Tên danh mục phải có ít nhất 2 ký tự")
    if db.categories.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}):
        raise HTTPException(status_code=409, detail="Danh mục đã tồn tại")
    document = {"_id": str(uuid.uuid4()), "name": name, "description": payload.description.strip()}
    db.categories.insert_one(document)
    _audit(admin, "category.create", "category", document["_id"], after=document)
    return _json(document)


@router.post("/notifications", status_code=status.HTTP_201_CREATED)
async def create_notification(payload: NotificationInput, admin: User = Depends(get_current_admin)):
    from app.core.database import SessionLocal
    from app.services.notification_service import send_notification

    db = get_mongo_db()
    if not payload.title.strip() or not payload.content.strip():
        raise HTTPException(status_code=422, detail="Tiêu đề và nội dung không được để trống")
    if payload.send_to_all and payload.user_ids:
        raise HTTPException(status_code=400, detail="Chọn gửi toàn bộ hoặc danh sách người nhận, không chọn đồng thời")
    user_ids = list(dict.fromkeys(payload.user_ids))
    if payload.send_to_all:
        user_ids = [str(x["_id"]) for x in db.users.find({}, {"_id": 1}).limit(1001)]
        if len(user_ids) > 1000:
            raise HTTPException(status_code=413, detail="Hiện chỉ hỗ trợ gửi tối đa 1.000 người nhận mỗi lần")
    if not user_ids:
        raise HTTPException(status_code=400, detail="Cần chọn ít nhất một người nhận hoặc bật gửi toàn bộ")
    existing_ids = {str(x["_id"]) for x in db.users.find({"_id": {"$in": user_ids}}, {"_id": 1})}
    missing = set(user_ids) - existing_ids
    if missing:
        raise HTTPException(status_code=404, detail="Một hoặc nhiều người nhận không tồn tại")
    session = SessionLocal()
    sent = 0
    try:
        for user_id in user_ids:
            if send_notification(session, user_id, payload.title.strip(), payload.content.strip(), "ADMIN"):
                sent += 1
        session.commit()
        audit_id = str(uuid.uuid4())
        db.admin_audit_logs.insert_one({
            "_id": audit_id, "admin_user_id": str(admin.id),
            "admin_username": admin.account.username if admin.account else "",
            "action": "notification.send", "target_type": "notification_batch",
            "target_id": audit_id, "after": {"recipient_count": sent, "title": payload.title.strip()},
            "created_at": datetime.now(timezone.utc),
        })
        return {"message": "Đã gửi thông báo", "recipient_count": sent}
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@router.patch("/categories/{category_id}")
def update_category(category_id: str, payload: CategoryInput, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    previous = db.categories.find_one({"_id": category_id})
    if not previous:
        raise HTTPException(status_code=404, detail="Không tìm thấy danh mục")
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Tên danh mục phải có ít nhất 2 ký tự")
    duplicate = db.categories.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "_id": {"$ne": category_id}})
    if duplicate:
        raise HTTPException(status_code=409, detail="Danh mục đã tồn tại")
    after = {"name": name, "description": payload.description.strip()}
    db.categories.update_one({"_id": category_id}, {"$set": after})
    _audit(admin, "category.update", "category", category_id, before=previous, after=after)
    return _json(db.categories.find_one({"_id": category_id}))


@router.delete("/categories/{category_id}")
def delete_category(category_id: str, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    previous = db.categories.find_one({"_id": category_id})
    if not previous:
        raise HTTPException(status_code=404, detail="Không tìm thấy danh mục")
    if db.products.count_documents({"category_id": category_id}):
        raise HTTPException(status_code=409, detail="Không thể xóa danh mục đang được vật phẩm sử dụng")
    db.categories.delete_one({"_id": category_id})
    _audit(admin, "category.delete", "category", category_id, before=previous)
    return {"message": "Đã xóa danh mục"}


@router.patch("/users/{user_id}/account-status")
def set_account_status(user_id: str, payload: AccountStatusInput, admin: User = Depends(get_current_admin)):
    db = get_mongo_db()
    user = db.users.find_one({"_id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng")
    if not payload.reason.strip():
        raise HTTPException(status_code=422, detail="Cần nhập lý do thay đổi trạng thái")
    if str(admin.id) == user_id and not payload.is_active:
        raise HTTPException(status_code=400, detail="Không thể tự khóa tài khoản đang sử dụng")
    account = db.accounts.find_one({"_id": user.get("account_id")})
    if not account:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản đăng nhập")
    role_ids = [x.get("role_id") for x in db.account_roles.find({"account_id": account["_id"]})]
    has_admin_role = db.roles.count_documents({"_id": {"$in": role_ids}, "name": "ADMIN"}) > 0
    if has_admin_role and not payload.is_active and _admin_account_count(db) <= 1:
        raise HTTPException(status_code=409, detail="Không thể khóa quản trị viên cuối cùng")
    before = {"is_active": account.get("is_active", True)}
    db.accounts.update_one({"_id": account["_id"]}, {"$set": {"is_active": payload.is_active}})
    after = {"is_active": payload.is_active}
    _audit(admin, "user.account_status", "user", user_id, before=before, after=after, reason=payload.reason.strip())
    return {"user_id": user_id, **after}


@router.post("/disputes/{dispute_id}/resolve")
async def resolve_dispute(dispute_id: str, payload: DisputeResolutionInput, admin: User = Depends(get_current_admin)):
    """Resolve through the existing domain route/service to preserve its wallet/order rules."""
    from app.api.orders import ResolveDisputeRequest, resolve_dispute as resolve_domain_dispute
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        reason = payload.resolution.strip()
        if len(reason) < 3:
            raise HTTPException(422, "Lý do quyết định phải có ít nhất 3 ký tự.")
        request = ResolveDisputeRequest(decision=payload.decision.value, reason=reason)
        return await resolve_domain_dispute(dispute_id, request, admin, db)
    finally:
        db.close()

