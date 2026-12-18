"""
MongoDB Helper Utilities & Academic Reference Examples
Thư viện tiện ích và các ví dụ Aggregation Pipeline mẫu phục vụ học tập môn MongoDB
"""

from typing import Dict, Any, List
from app.core.database import get_mongo_db


def get_auction_statistics() -> List[Dict[str, Any]]:
    """
    Ví dụ Aggregation Pipeline: Thống kê số lượng phiên đấu giá theo trạng thái
    MongoDB Pipeline: $group -> $project -> $sort
    """
    db = get_mongo_db()
    pipeline = [
        {
            "$group": {
                "_id": "$status",
                "total_auctions": {"$sum": 1},
                "avg_current_price": {"$avg": "$current_price"},
                "max_current_price": {"$max": "$current_price"},
                "min_current_price": {"$min": "$current_price"},
            }
        },
        {
            "$project": {
                "_id": 0,
                "status": "$_id",
                "total_auctions": 1,
                "avg_current_price": {"$round": ["$avg_current_price", 2]},
                "max_current_price": 1,
                "min_current_price": 1,
            }
        },
        {"$sort": {"total_auctions": -1}},
    ]
    return list(db["auctions"].aggregate(pipeline))


def get_top_bidders(limit: int = 10) -> List[Dict[str, Any]]:
    """
    Ví dụ Aggregation Pipeline: Tìm top người dùng đặt giá nhiều nhất và $lookup kết hợp thông tin User
    MongoDB Pipeline: $group -> $lookup -> $unwind -> $project -> $sort -> $limit
    """
    db = get_mongo_db()
    pipeline = [
        {
            "$group": {
                "_id": "$user_id",
                "total_bids": {"$sum": 1},
                "highest_bid": {"$max": "$bid_amount"},
                "last_bid_time": {"$max": "$bid_time"},
            }
        },
        {
            "$lookup": {
                "from": "users",
                "localField": "_id",
                "foreignField": "_id",
                "as": "user_info",
            }
        },
        {
            "$unwind": {
                "path": "$user_info",
                "preserveNullAndEmptyArrays": True,
            }
        },
        {
            "$project": {
                "_id": 0,
                "user_id": "$_id",
                "full_name": "$user_info.full_name",
                "email": "$user_info.email",
                "total_bids": 1,
                "highest_bid": 1,
                "last_bid_time": 1,
            }
        },
        {"$sort": {"total_bids": -1}},
        {"$limit": limit},
    ]
    return list(db["bids"].aggregate(pipeline))


def get_user_transaction_summary(user_id: str) -> List[Dict[str, Any]]:
    """
    Ví dụ Aggregation Pipeline: Tổng hợp số lượng và tổng tiền giao dịch ví theo từng loại giao dịch
    MongoDB Pipeline: $match -> $group -> $sort
    """
    db = get_mongo_db()
    # Tìm wallet_id của user
    user_wallet = db["wallets"].find_one({"user_id": str(user_id)})
    if not user_wallet:
        return []

    wallet_id = user_wallet["_id"]

    pipeline = [
        {
            "$match": {
                "$or": [
                    {"source_wallet_id": wallet_id},
                    {"destination_wallet_id": wallet_id},
                ]
            }
        },
        {
            "$group": {
                "_id": "$transaction_type",
                "count": {"$sum": 1},
                "total_amount": {"$sum": "$amount"},
            }
        },
        {
            "$project": {
                "_id": 0,
                "transaction_type": "$_id",
                "count": 1,
                "total_amount": 1,
            }
        },
        {"$sort": {"count": -1}},
    ]
    return list(db["wallet_transactions"].aggregate(pipeline))
