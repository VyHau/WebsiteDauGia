import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Any, List, Optional, Type, Union
from pymongo import MongoClient, ASCENDING, DESCENDING
from app.core.config import settings

# Khởi tạo kết nối MongoDB Client và Database
mongo_client = MongoClient(settings.MONGODB_URL)
# Trích xuất database name từ URL hoặc mặc định 'auction_db'
db_name = settings.MONGODB_URL.rsplit('/', 1)[-1].split('?')[0] or "auction_db"
mongo_db = mongo_client[db_name]
db = mongo_db # Alias trực tiếp để người dùng có thể gọi db.users.find(...) trong bài học

def get_mongo_db():
    return mongo_db

def get_mongo_client():
    return mongo_client

class MongoQuery:
    def __init__(self, entities, session=None):
        self.entities = entities if isinstance(entities, (list, tuple)) else [entities]
        self.session = session
        self.model_cls = self.entities[0] if hasattr(self.entities[0], "get_collection_name") else getattr(self.entities[0], "model_cls", None)
        self.filters = {}
        self.sort_criteria = []
        self.limit_val = None
        self.skip_val = None
        self.is_distinct = False
        self.distinct_field = None
        self.joined_models = []

    def filter(self, *criterion):
        from app.models.base import BinaryExpression, CompoundExpression
        for c in criterion:
            if isinstance(c, (BinaryExpression, CompoundExpression)):
                mongo_f = c.to_mongo()
                
                # Xử lý join Product cho Auction (ví dụ filter Category)
                if hasattr(c, "model_cls") and c.model_cls and self.model_cls:
                    if c.model_cls.__name__ == "Product" and self.model_cls.__name__ == "Auction":
                        p_coll = c.model_cls.get_collection_name()
                        product_ids = [str(p["_id"]) for p in mongo_db[p_coll].find(mongo_f, {"_id": 1})]
                        self.filters["product_id"] = {"$in": product_ids}
                        continue

                for k, v in mongo_f.items():
                    if k in self.filters and isinstance(self.filters[k], dict) and isinstance(v, dict):
                        self.filters[k].update(v)
                    else:
                        self.filters[k] = v
            elif isinstance(c, dict):
                self.filters.update(c)
        return self

    def order_by(self, *criteria):
        for crit in criteria:
            if isinstance(crit, tuple) and len(crit) == 2:
                self.sort_criteria.append(crit)
            elif hasattr(crit, "desc"):
                self.sort_criteria.append(crit.desc())
            elif hasattr(crit, "asc"):
                self.sort_criteria.append(crit.asc())
            elif isinstance(crit, str):
                self.sort_criteria.append((crit, ASCENDING))
        return self

    def limit(self, n: int):
        self.limit_val = n
        return self

    def offset(self, n: int):
        self.skip_val = n
        return self

    def distinct(self):
        self.is_distinct = True
        return self

    def with_for_update(self):
        # Trong MongoDB, document-level lock tự động xử lý bởi WiredTiger
        return self

    def join(self, target, *on_clause):
        self.joined_models.append(target)
        return self

    def _get_collection(self):
        if self.model_cls and hasattr(self.model_cls, "get_collection_name"):
            coll_name = self.model_cls.get_collection_name()
            return mongo_db[coll_name]
        return None

    def first(self):
        # Trường hợp query join đặc biệt: Notification + user_notification
        if len(self.entities) > 1 and getattr(self.entities[0], "__name__", "") == "Notification":
            results = self.all()
            return results[0] if results else None

        coll = self._get_collection()
        if coll is None:
            return None

        cursor = coll.find(self.filters)
        if self.sort_criteria:
            cursor = cursor.sort(self.sort_criteria)
        docs = list(cursor.limit(1))
        if not docs:
            return None
        obj = self.model_cls(docs[0])
        if self.session:
            self.session.track(obj)
        return obj

    def all(self):
        # Xử lý trường hợp đặc biệt: query(Notification, user_notification.c.is_read)
        if len(self.entities) > 1 and getattr(self.entities[0], "__name__", "") == "Notification":
            user_id = self.filters.get("user_id")
            un_query = {}
            if user_id:
                un_query["user_id"] = str(user_id)
            # Join before sorting/limiting. Old links have no is_read field.
            pipeline = [
                {"$match": un_query},
                {"$lookup": {"from": "notifications", "localField": "notification_id",
                             "foreignField": "_id", "as": "notification"}},
                {"$unwind": "$notification"},
                {"$set": {"is_read": {"$ifNull": ["$is_read", False]}}},
            ]
            if self.sort_criteria:
                sort = {field if field == "is_read" else f"notification.{field}": direction
                        for field, direction in self.sort_criteria}
                sort["_id"] = DESCENDING
                pipeline.append({"$sort": sort})
            if self.limit_val:
                pipeline.append({"$limit": self.limit_val})
            return [(self.entities[0](row["notification"]), row["is_read"])
                    for row in mongo_db.user_notifications.aggregate(pipeline)]

        # Xử lý trường hợp query distinct column, vd: query(Bid.user_id)...distinct().all()
        if len(self.entities) == 1 and hasattr(self.entities[0], "name") and not hasattr(self.entities[0], "get_collection_name"):
            col = self.entities[0]
            model_cls = col.model_cls
            coll_name = model_cls.get_collection_name()
            if self.is_distinct:
                values = mongo_db[coll_name].distinct(col.name, self.filters)
                return [(v,) for v in values]
            else:
                cursor = mongo_db[coll_name].find(self.filters, {col.name: 1})
                return [(d.get(col.name),) for d in cursor]

        coll = self._get_collection()
        if coll is None:
            return []

        cursor = coll.find(self.filters)
        if self.sort_criteria:
            cursor = cursor.sort(self.sort_criteria)
        if self.skip_val:
            cursor = cursor.skip(self.skip_val)
        if self.limit_val:
            cursor = cursor.limit(self.limit_val)

        results = [self.model_cls(d) for d in cursor]
        if self.session:
            for obj in results:
                self.session.track(obj)
        return results

    def count(self) -> int:
        coll = self._get_collection()
        if coll is None:
            return 0
        return coll.count_documents(self.filters)

class MongoSession:
    def __init__(self):
        self._new_objects = []
        self._dirty_objects = []
        self._deleted_objects = []
        self._tracked_objects = []

    def track(self, instance):
        if instance and instance not in self._tracked_objects:
            self._tracked_objects.append(instance)

    def query(self, *entities):
        return MongoQuery(entities, session=self)

    def add(self, instance):
        if instance not in self._new_objects and instance not in self._dirty_objects:
            self._new_objects.append(instance)
        self.track(instance)

    def flush(self):
        for obj in list(self._new_objects):
            coll_name = obj.get_collection_name()
            doc = obj.to_dict()
            mongo_db[coll_name].replace_one({"_id": obj.id}, doc, upsert=True)
            obj._is_dirty = False
            self.track(obj)
        self._new_objects.clear()

        for obj in list(self._tracked_objects):
            if getattr(obj, "_is_dirty", False):
                coll_name = obj.get_collection_name()
                doc = obj.to_dict()
                mongo_db[coll_name].replace_one({"_id": obj.id}, doc, upsert=True)
                obj._is_dirty = False

        for obj in list(self._dirty_objects):
            coll_name = obj.get_collection_name()
            doc = obj.to_dict()
            mongo_db[coll_name].replace_one({"_id": obj.id}, doc, upsert=True)
            obj._is_dirty = False
        self._dirty_objects.clear()

        for obj in list(self._deleted_objects):
            coll_name = obj.get_collection_name()
            mongo_db[coll_name].delete_one({"_id": obj.id})
            if obj in self._tracked_objects:
                self._tracked_objects.remove(obj)
        self._deleted_objects.clear()

    def commit(self):
        self.flush()

    def rollback(self):
        self._new_objects.clear()
        self._dirty_objects.clear()
        self._deleted_objects.clear()

    def refresh(self, instance):
        coll_name = instance.get_collection_name()
        doc = mongo_db[coll_name].find_one({"_id": instance.id})
        if doc:
            instance._doc = doc
            instance._is_dirty = False
            self.track(instance)

    def delete(self, instance):
        if instance in self._new_objects:
            self._new_objects.remove(instance)
        else:
            self._deleted_objects.append(instance)

    def execute(self, stmt):
        if hasattr(stmt, "table") and hasattr(stmt, "filters"):
            table_name = getattr(stmt.table, "name", str(stmt.table))
            query = {}
            for f in stmt.filters:
                if hasattr(f, "to_mongo"):
                    query.update(f.to_mongo())
            from app.models.base import MongoModel
            collection = MongoModel.resolve_collection_name(table_name)
            return mongo_db[collection].update_many(query, {"$set": stmt.values_dict})

    def close(self):
        pass

Session = MongoSession

def SessionLocal():
    return MongoSession()

def get_db():
    session = MongoSession()
    try:
        yield session
    finally:
        session.close()

def init_db():
    """Tự động thiết lập cấu trúc Collections, Indexes và Dữ liệu hạt giống cho MongoDB"""
    # 1. Tạo các Unique Index
    try:
        mongo_db["users"].create_index("email", unique=True)
        mongo_db["users"].create_index("account_id", unique=True, sparse=True)
        mongo_db["users"].create_index("identity_card", unique=True, sparse=True)
        mongo_db["users"].create_index([("verification_status", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["accounts"].create_index("username", unique=True)
        mongo_db["categories"].create_index("name")
        mongo_db["products"].create_index([("category_id", ASCENDING), ("status", ASCENDING)])
        mongo_db["images"].create_index([("product_id", ASCENDING), ("is_cover", DESCENDING)])
        mongo_db["auctions"].create_index([("status", ASCENDING), ("start_time", ASCENDING), ("end_time", ASCENDING)])
        mongo_db["auctions"].create_index([("status", ASCENDING), ("end_time", ASCENDING)])
        mongo_db["auctions"].create_index([("moderation_status", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["auction_moderations"].create_index([("auction_id", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["auction_moderations"].create_index([("moderation_id", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["auction_moderation_images"].create_index("expires_at", expireAfterSeconds=0)
        mongo_db["bids"].create_index([("auction_id", ASCENDING), ("bid_amount", DESCENDING)])
        mongo_db["bids"].create_index([("bid_time", DESCENDING)])
        mongo_db["bids"].create_index([("auction_id", ASCENDING), ("user_id", ASCENDING)])
        mongo_db["user_notifications"].create_index([("user_id", ASCENDING), ("notification_id", ASCENDING)])
        mongo_db["auction_records"].create_index([("status", ASCENDING), ("expiry_time", ASCENDING)])
        mongo_db["orders"].create_index("auction_record_id", unique=True)
        mongo_db["orders"].create_index([("status", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["disputes"].create_index([("status", ASCENDING), ("created_at", DESCENDING)])
        mongo_db["wallets"].create_index("user_id")
        mongo_db["wallet_transactions"].create_index("reference_id")
        mongo_db["wallet_transactions"].create_index([("transaction_type", ASCENDING), ("status", ASCENDING), ("transaction_time", DESCENDING)])
    except Exception as e:
        print("Thông báo cấu hình Index:", e)

    # 2. Seed Danh mục sản phẩm (Categories) nếu chưa có
    if mongo_db["categories"].count_documents({}) == 0:
        default_categories = [
            {"_id": str(uuid.uuid4()), "name": "Đồng hồ cao cấp", "description": "Đồng hồ Thụy Sĩ, cổ điển và giới hạn"},
            {"_id": str(uuid.uuid4()), "name": "Tranh nghệ thuật", "description": "Tác phẩm hội họa, sơn dầu, tranh đấu giá"},
            {"_id": str(uuid.uuid4()), "name": "Trang sức & Đá quý", "description": "Kim cương, vàng bạc, đá quý tự nhiên"},
            {"_id": str(uuid.uuid4()), "name": "Đồ cổ & Sưu tầm", "description": "Gốm sứ, cổ vật, tiền cổ và tem quý"},
            {"_id": str(uuid.uuid4()), "name": "Bất động sản & Xe", "description": "Xe cổ, siêu xe và bất động sản đặc biệt"}
        ]
        mongo_db["categories"].insert_many(default_categories)

    # 3. Seed Vai trò (Roles)
    admin_role = mongo_db["roles"].find_one({"name": "ADMIN"})
    if not admin_role:
        admin_role_id = str(uuid.uuid4())
        mongo_db["roles"].insert_one({"_id": admin_role_id, "name": "ADMIN"})
    else:
        admin_role_id = admin_role["_id"]

    user_role = mongo_db["roles"].find_one({"name": "USER"})
    if not user_role:
        mongo_db["roles"].insert_one({"_id": str(uuid.uuid4()), "name": "USER"})

    # 4. Seed Cấu hình phí (FeeConfig)
    if mongo_db["fee_configs"].count_documents({"name": "PLATFORM_FEE"}) == 0:
        mongo_db["fee_configs"].insert_one({
            "_id": str(uuid.uuid4()),
            "name": "PLATFORM_FEE",
            "percentage": 5.0,
            "minimum_fee": 50000.0,
            "valid_from": datetime.now(),
            "description": "Phí sàn đấu giá 5%"
        })

    if mongo_db["fee_configs"].count_documents({"name": "CANCELLATION_FEE"}) == 0:
        mongo_db["fee_configs"].insert_one({
            "_id": str(uuid.uuid4()),
            "name": "CANCELLATION_FEE",
            "percentage": 10.0,
            "minimum_fee": 100000.0,
            "valid_from": datetime.now(),
            "description": "Phí hủy thầu 10%"
        })

    # 5. Seed Ví hệ thống (Escrow Wallet & Admin Wallet)
    if mongo_db["wallets"].count_documents({"wallet_type": "ESCROW_WALLET"}) == 0:
        mongo_db["wallets"].insert_one({
            "_id": str(uuid.uuid4()),
            "user_id": None,
            "available_balance": 0.0,
            "frozen_balance": 0.0,
            "status": "ACTIVE",
            "created_at": datetime.now(),
            "wallet_type": "ESCROW_WALLET",
            "notes": "Ví trung gian ký quỹ hệ thống"
        })

    if mongo_db["wallets"].count_documents({"wallet_type": "ADMIN_WALLET"}) == 0:
        mongo_db["wallets"].insert_one({
            "_id": str(uuid.uuid4()),
            "user_id": None,
            "available_balance": 0.0,
            "frozen_balance": 0.0,
            "status": "ACTIVE",
            "created_at": datetime.now(),
            "wallet_type": "ADMIN_WALLET",
            "notes": "Ví thu phí quản trị sàn"
        })

    # 6. Tùy chọn bootstrap quản trị viên lần đầu, không tạo credential mặc định.
    bootstrap_username = (settings.ADMIN_BOOTSTRAP_USERNAME or "").strip()
    bootstrap_password = settings.ADMIN_BOOTSTRAP_PASSWORD or ""
    bootstrap_email = (settings.ADMIN_BOOTSTRAP_EMAIL or "").strip()
    bootstrap_phone = (settings.ADMIN_BOOTSTRAP_PHONE or "").strip()
    bootstrap_values = [bootstrap_username, bootstrap_password, bootstrap_email, bootstrap_phone]
    if any(bootstrap_values) and not all(bootstrap_values):
        raise ValueError("Cần cấu hình đầy đủ ADMIN_BOOTSTRAP_USERNAME/PASSWORD/EMAIL/PHONE để tạo quản trị viên đầu tiên.")
    if all(bootstrap_values) and not mongo_db["accounts"].find_one({"username": bootstrap_username}):
        if len(bootstrap_password) < 12:
            raise ValueError("ADMIN_BOOTSTRAP_PASSWORD phải có ít nhất 12 ký tự.")
        if mongo_db["users"].find_one({"email": bootstrap_email}):
            raise ValueError("ADMIN_BOOTSTRAP_EMAIL đã được tài khoản khác sử dụng.")
        from app.core.security import get_password_hash
        admin_acc_id = str(uuid.uuid4())
        admin_user_id = str(uuid.uuid4())
        mongo_db["accounts"].insert_one({
            "_id": admin_acc_id,
            "username": bootstrap_username,
            "password": get_password_hash(bootstrap_password),
            "is_active": True,
            "created_at": datetime.now()
        })
        mongo_db["account_roles"].insert_one({"account_id": admin_acc_id, "role_id": admin_role_id})
        mongo_db["users"].insert_one({
            "_id": admin_user_id,
            "account_id": admin_acc_id,
            "full_name": "Quản trị viên",
            "phone_number": bootstrap_phone,
            "email": bootstrap_email,
            "reputation_score": 100,
            "verification_status": "UNVERIFIED",
            "created_at": datetime.now()
        })
        mongo_db["wallets"].insert_one({
            "_id": str(uuid.uuid4()), "user_id": admin_user_id,
            "available_balance": 0.0, "frozen_balance": 0.0,
            "status": "ACTIVE", "created_at": datetime.now(), "wallet_type": "USER_WALLET"
        })

    mongo_db["admin_audit_logs"].create_index([("created_at", DESCENDING)])
    mongo_db["admin_audit_logs"].create_index([("target_type", ASCENDING), ("target_id", ASCENDING)])

    print("Khởi tạo MongoDB auction_db thành công với đầy đủ Collections, Indexes và Seed data.")
