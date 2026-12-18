import uuid
from datetime import datetime, date
from decimal import Decimal
from enum import Enum as PyEnum
from typing import Any, List, Optional, Union

class BinaryExpression:
    def __init__(self, field_name: str, operator: str, value: Any, model_cls=None):
        self.field_name = field_name
        self.operator = operator
        self.value = value
        self.model_cls = model_cls

    def to_mongo(self) -> dict:
        key = "_id" if self.field_name == "id" else self.field_name
        val = self.value
        # Chuẩn hóa kiểu Enum, UUID, Decimal, Date
        if isinstance(val, PyEnum):
            val = val.value
        elif isinstance(val, uuid.UUID):
            val = str(val)
        elif isinstance(val, Decimal):
            val = float(val)
        elif isinstance(val, date) and not isinstance(val, datetime):
            val = datetime.combine(val, datetime.min.time())

        if self.operator == "==":
            return {key: val}
        elif self.operator == "!=":
            return {key: {"$ne": val}}
        elif self.operator == ">":
            return {key: {"$gt": val}}
        elif self.operator == ">=":
            return {key: {"$gte": val}}
        elif self.operator == "<":
            return {key: {"$lt": val}}
        elif self.operator == "<=":
            return {key: {"$lte": val}}
        elif self.operator == "in":
            clean_list = []
            for item in val:
                if isinstance(item, PyEnum):
                    clean_list.append(item.value)
                elif isinstance(item, uuid.UUID):
                    clean_list.append(str(item))
                elif isinstance(item, Decimal):
                    clean_list.append(float(item))
                else:
                    clean_list.append(item)
            return {key: {"$in": clean_list}}
        elif self.operator == "notin":
            return {key: {"$nin": list(val)}}
        elif self.operator == "like":
            return {key: {"$regex": val.replace("%", ".*"), "$options": "i"}}
        return {key: val}

    def __and__(self, other):
        return CompoundExpression("$and", [self, other])

    def __or__(self, other):
        return CompoundExpression("$or", [self, other])

class CompoundExpression:
    def __init__(self, op: str, expressions: list):
        self.op = op
        self.expressions = expressions

    def to_mongo(self) -> dict:
        return {self.op: [e.to_mongo() if hasattr(e, "to_mongo") else e for e in self.expressions]}

    def __and__(self, other):
        return CompoundExpression("$and", [self, other])

    def __or__(self, other):
        return CompoundExpression("$or", [self, other])

class StrWithVal(str):
    @property
    def value(self):
        return str(self)

class Column:
    def __init__(self, *args, **kwargs):
        name = kwargs.get("name", None)
        if not name and args and isinstance(args[0], str):
            name = args[0]
        self.name = name
        self.primary_key = kwargs.get("primary_key", False)
        self.nullable = kwargs.get("nullable", True)
        self.default = kwargs.get("default", None)
        self.unique = kwargs.get("unique", False)
        self.index = kwargs.get("index", False)
        self.model_cls = None
        self.type_cls = None
        for a in args:
            if isinstance(a, type):
                self.type_cls = a

    def __set_name__(self, owner, name):
        if not self.name:
            self.name = name
        self.model_cls = owner

    def __get__(self, instance, owner):
        if instance is None:
            return self
        val = instance._doc.get(self.name)
        if val is None and callable(self.default):
            val = self.default()
            instance._doc[self.name] = val
        elif val is None and self.default is not None and not callable(self.default):
            val = self.default

        if self.type_cls and isinstance(self.type_cls, type) and issubclass(self.type_cls, PyEnum):
            if val is not None and not isinstance(val, self.type_cls):
                try:
                    return self.type_cls(val)
                except Exception:
                    pass
        elif self.type_cls is Decimal or (isinstance(self.type_cls, type) and issubclass(self.type_cls, Decimal)):
            if val is not None and not isinstance(val, Decimal):
                try:
                    return Decimal(str(val))
                except Exception:
                    pass
        if isinstance(val, str) and not hasattr(val, "value"):
            return StrWithVal(val)
        return val

    def __set__(self, instance, value):
        if isinstance(value, uuid.UUID):
            value = str(value)
        elif isinstance(value, PyEnum):
            value = value.value
        elif isinstance(value, Decimal):
            value = float(value)
        elif isinstance(value, date) and not isinstance(value, datetime):
            value = datetime.combine(value, datetime.min.time())
        instance._doc[self.name] = value
        if self.name == "id":
            instance._doc["_id"] = str(value)
        instance._is_dirty = True

    def __eq__(self, other):
        return BinaryExpression(self.name, "==", other, self.model_cls)

    def __ne__(self, other):
        return BinaryExpression(self.name, "!=", other, self.model_cls)

    def __gt__(self, other):
        return BinaryExpression(self.name, ">", other, self.model_cls)

    def __ge__(self, other):
        return BinaryExpression(self.name, ">=", other, self.model_cls)

    def __lt__(self, other):
        return BinaryExpression(self.name, "<", other, self.model_cls)

    def __le__(self, other):
        return BinaryExpression(self.name, "<=", other, self.model_cls)

    def in_(self, values):
        return BinaryExpression(self.name, "in", values, self.model_cls)

    def not_in(self, values):
        return BinaryExpression(self.name, "notin", values, self.model_cls)

    def like(self, pattern):
        return BinaryExpression(self.name, "like", pattern, self.model_cls)

    def desc(self):
        return ("_id" if self.name == "id" else self.name, -1)

    def asc(self):
        return ("_id" if self.name == "id" else self.name, 1)

def desc(column):
    if hasattr(column, "desc"):
        return column.desc()
    col_name = getattr(column, "name", str(column))
    return ("_id" if col_name == "id" else col_name, -1)

def asc(column):
    if hasattr(column, "asc"):
        return column.asc()
    col_name = getattr(column, "name", str(column))
    return ("_id" if col_name == "id" else col_name, 1)

class ForeignKey:
    def __init__(self, target, **kwargs):
        self.target = target

class RelationshipProperty:
    def __init__(self, target_model, secondary=None, back_populates=None, uselist=None, foreign_keys=None, **kwargs):
        self.target_model = target_model
        self.secondary = secondary
        self.back_populates = back_populates
        self.uselist = uselist
        self.foreign_keys = foreign_keys
        self.name = None
        self.owner = None

    def __set_name__(self, owner, name):
        self.name = name
        self.owner = owner

    def __get__(self, instance, owner):
        if instance is None:
            return self
        from app.core.database import get_mongo_db
        db = get_mongo_db()
        target_cls = self._resolve_target()

        if self.name in instance._rel_cache:
            return instance._rel_cache[self.name]

        res = self._load(db, instance, target_cls)
        instance._rel_cache[self.name] = res
        return res

    def __set__(self, instance, value):
        instance._rel_cache[self.name] = value

    def _resolve_target(self):
        if isinstance(self.target_model, str):
            import app.models as models
            for mod_name in dir(models):
                mod = getattr(models, mod_name)
                if hasattr(mod, self.target_model):
                    return getattr(mod, self.target_model)
            raise ValueError(f"Could not resolve model {self.target_model}")
        return self.target_model

    def _load(self, db, instance, target_cls):
        target_coll = target_cls.get_collection_name()

        # Many-to-Many via Secondary Table
        if self.secondary is not None:
            sec_table = self.secondary
            raw_sec_name = getattr(sec_table, "name", str(sec_table))
            sec_name = MongoModel.resolve_collection_name(raw_sec_name)
            owner_col = f"{self.owner.__tablename__}_id"
            target_col = f"{target_cls.__tablename__}_id"
            
            links = list(db[sec_name].find({owner_col: str(instance.id)}))
            target_ids = [l[target_col] for l in links if target_col in l]
            if not target_ids:
                return RelationshipList(instance, self, [])
            docs = list(db[target_coll].find({"_id": {"$in": target_ids}}))
            models_list = [target_cls(d) for d in docs]
            return RelationshipList(instance, self, models_list)

        # 1-to-1 or 1-to-N
        fk_field = f"{target_cls.__tablename__}_id"
        if fk_field in instance._doc and instance._doc[fk_field]:
            target_id = instance._doc[fk_field]
            doc = db[target_coll].find_one({"_id": str(target_id)})
            return target_cls(doc) if doc else None

        owner_fk = f"{self.owner.__tablename__}_id"
        docs = list(db[target_coll].find({owner_fk: str(instance.id)}))
        if self.uselist is False or (self.uselist is None and self.name in ["account", "order", "wallet", "product", "auction"]):
            return target_cls(docs[0]) if docs else None
        return [target_cls(d) for d in docs]

class RelationshipList(list):
    def __init__(self, instance, rel_prop, items):
        super().__init__(items)
        self.instance = instance
        self.rel_prop = rel_prop

    def append(self, item):
        super().append(item)
        from app.core.database import get_mongo_db
        db = get_mongo_db()
        if self.rel_prop.secondary is not None:
            raw_sec_name = getattr(self.rel_prop.secondary, "name", str(self.rel_prop.secondary))
            sec_name = MongoModel.resolve_collection_name(raw_sec_name)
            owner_col = f"{self.rel_prop.owner.__tablename__}_id"
            target_cls = self.rel_prop._resolve_target()
            target_col = f"{target_cls.__tablename__}_id"
            link = {
                owner_col: str(self.instance.id),
                target_col: str(item.id)
            }
            db[sec_name].update_one(link, {"$set": link}, upsert=True)

def relationship(target_model, **kwargs):
    return RelationshipProperty(target_model, **kwargs)

class TableColumnCollection:
    def __init__(self, table_name, columns):
        self.table_name = table_name
        self._columns = {}
        for col in columns:
            if hasattr(col, "name") and col.name:
                self._columns[col.name] = col
                setattr(self, col.name, col)

    def __getattr__(self, name):
        if name in self._columns:
            return self._columns[name]
        col = Column(name=name)
        self._columns[name] = col
        return col

class Table:
    def __init__(self, name, metadata, *args, **kwargs):
        self.name = name
        self.metadata = metadata
        self.columns = []
        for a in args:
            if isinstance(a, Column):
                self.columns.append(a)
        self.c = TableColumnCollection(name, self.columns)

    def update(self):
        class TableUpdateClause:
            def __init__(self, table):
                self.table = table
                self.filters = []
                self.values_dict = {}

            def where(self, *criterion):
                self.filters.extend(criterion)
                return self

            def values(self, **kwargs):
                self.values_dict = kwargs
                return self
        return TableUpdateClause(self)

class MetaData:
    def __init__(self):
        self.tables = {}

    def create_all(self, bind=None):
        from app.core.database import init_db
        init_db()

class MongoModelMeta(type):
    def __new__(cls, name, bases, attrs):
        if "__tablename__" not in attrs and name != "MongoModel":
            attrs["__tablename__"] = name.lower()
        
        if "id" not in attrs and name != "MongoModel":
            attrs["id"] = Column(name="id", primary_key=True)
            
        new_cls = super().__new__(cls, name, bases, attrs)
        
        for key, val in attrs.items():
            if isinstance(val, Column):
                val.__set_name__(new_cls, key)
            elif isinstance(val, RelationshipProperty):
                val.__set_name__(new_cls, key)
                
        return new_cls

class MongoModel(metaclass=MongoModelMeta):
    metadata = MetaData()
    __tablename__ = "mongo_model"

    def __init__(self, _doc=None, **kwargs):
        object.__setattr__(self, "_doc", {})
        object.__setattr__(self, "_is_dirty", False)
        object.__setattr__(self, "_rel_cache", {})
        
        if _doc:
            if isinstance(_doc, dict):
                self._doc = dict(_doc)
                if "_id" in self._doc:
                    self._doc["id"] = str(self._doc["_id"])
                    self._doc["_id"] = str(self._doc["_id"])
            elif isinstance(_doc, MongoModel):
                self._doc = dict(_doc._doc)
        else:
            doc_id = kwargs.pop("id", kwargs.pop("_id", None))
            if doc_id is None:
                doc_id = str(uuid.uuid4())
            self._doc["_id"] = str(doc_id)
            self._doc["id"] = str(doc_id)
            
        for k, v in kwargs.items():
            setattr(self, k, v)

    _COLLECTION_MAPPING = {
        "account": "accounts",
        "account_role": "account_roles",
        "address": "addresses",
        "auction": "auctions",
        "auction_record": "auction_records",
        "bid": "bids",
        "category": "categories",
        "dispute": "disputes",
        "fee_config": "fee_configs",
        "image": "images",
        "notification": "notifications",
        "order": "orders",
        "permission": "permissions",
        "product": "products",
        "reputation_history": "reputation_histories",
        "role": "roles",
        "role_permission": "role_permissions",
        "user": "users",
        "user_notification": "user_notifications",
        "wallet": "wallets",
        "wallet_transaction": "wallet_transactions",
    }

    @classmethod
    def resolve_collection_name(cls, name: str) -> str:
        return cls._COLLECTION_MAPPING.get(name, f"{name}s")

    @classmethod
    def get_collection_name(cls) -> str:
        name = getattr(cls, "__tablename__", cls.__name__.lower())
        return cls.resolve_collection_name(name)

    @property
    def id(self):
        val = self._doc.get("_id", self._doc.get("id"))
        return str(val) if val is not None else None

    @id.setter
    def id(self, value):
        val_str = str(value) if value is not None else None
        self._doc["_id"] = val_str
        self._doc["id"] = val_str
        self._is_dirty = True

    def __getattr__(self, name):
        if name in self._doc:
            val = self._doc[name]
            if isinstance(val, str) and not hasattr(val, "value"):
                return StrWithVal(val)
            return val
        return None

    def __setattr__(self, name, value):
        if name.startswith("_"):
            object.__setattr__(self, name, value)
            return
            
        cls = self.__class__
        descriptor = getattr(cls, name, None)
        if isinstance(descriptor, Column):
            descriptor.__set__(self, value)
        elif isinstance(descriptor, RelationshipProperty):
            descriptor.__set__(self, value)
        else:
            if isinstance(value, uuid.UUID):
                value = str(value)
            elif isinstance(value, PyEnum):
                value = value.value
            elif isinstance(value, Decimal):
                value = float(value)
            elif isinstance(value, date) and not isinstance(value, datetime):
                value = datetime.combine(value, datetime.min.time())
            self._doc[name] = value
            self._is_dirty = True

    def __getitem__(self, key):
        return self._doc[key]

    def __setitem__(self, key, value):
        setattr(self, key, value)

    def get(self, key, default=None):
        return self._doc.get(key, default)

    def to_dict(self):
        d = dict(self._doc)
        if "_id" in d:
            d["id"] = str(d["_id"])
        clean_d = {}
        for k, v in d.items():
            if isinstance(v, uuid.UUID):
                clean_d[k] = str(v)
            elif isinstance(v, PyEnum):
                clean_d[k] = v.value
            elif isinstance(v, Decimal):
                clean_d[k] = float(v)
            elif isinstance(v, date) and not isinstance(v, datetime):
                clean_d[k] = datetime.combine(v, datetime.min.time())
            else:
                clean_d[k] = v
        return clean_d

    def __repr__(self):
        return f"<{self.__class__.__name__} id={self.id}>"

Base = MongoModel

def String(*args, **kwargs): return str
def Integer(*args, **kwargs): return int
def Boolean(*args, **kwargs): return bool
def Numeric(*args, **kwargs): return Decimal
def DateTime(*args, **kwargs): return datetime
def Date(*args, **kwargs): return date
def Enum(*args, **kwargs):
    if args and isinstance(args[0], type):
        return args[0]
    return str
def UUID(*args, **kwargs): return str
