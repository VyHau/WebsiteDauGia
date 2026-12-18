"""Guard competing auction writes and settle cancellation and default charges in MongoDB."""
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException

from app.core.database import get_mongo_db
from app.models.enums import TransactionStatus, TransactionType
from app.models.financial import WalletTransaction
from app.services.wallet_service import _get_admin_wallet, _get_user_wallet


@contextmanager
def claim_auction(auction):
    """Serialize bids, cancellation and closing against the same auction snapshot."""
    collection = get_mongo_db().auctions
    token = uuid4().hex
    if auction.processing_token or not collection.update_one(
        {"_id": auction.id, "status": auction.status.value, "processing_token": None,
         "current_price": float(auction.current_price), "end_time": auction.end_time},
        {"$set": {"processing_token": token}},
    ).modified_count:
        raise HTTPException(409, "Phiên đã thay đổi hoặc đang được xử lý. Vui lòng tải lại.")
    try:
        yield
    except HTTPException:
        # Validation failed before settlement, or the balance changes were reversed.
        collection.update_one({"_id": auction.id, "processing_token": token},
                              {"$unset": {"processing_token": ""}})
        raise
    # The caller commits the new auction snapshot (without processing_token).
    # On an unexpected write failure keep the claim for reconciliation.


def _apply_changes(changes):
    """Each wallet is updated once. Reverse prior changes on a failed balance check."""
    wallets = get_mongo_db().wallets
    applied = []
    for wallet, available, frozen in changes:
        query = {"_id": wallet.id}
        if available < 0:
            query["available_balance"] = {"$gte": float(-available)}
        if frozen < 0:
            query["frozen_balance"] = {"$gte": float(-frozen)}
        delta = {"available_balance": float(available), "frozen_balance": float(frozen)}
        if not wallets.update_one(query, {"$inc": delta}).matched_count:
            for wallet_id, previous in reversed(applied):
                if not wallets.update_one({"_id": wallet_id}, {"$inc": {
                    key: -value for key, value in previous.items()
                }}).matched_count:
                    raise RuntimeError("Cần đối soát ví khi hoàn tác thay đổi số dư.")
            raise HTTPException(409, "Số dư hoặc tiền cọc đã thay đổi. Chưa thể xử lý phiên.")
        applied.append((wallet.id, delta))


def _entry(db, kind, amount, reference, *, source=None, destination=None):
    db.add(WalletTransaction(
        source_wallet_id=source, destination_wallet_id=destination,
        transaction_type=kind, status=TransactionStatus.SUCCESS, amount=amount,
        reference_id=reference, transaction_time=datetime.now(),
    ))


def _require_hold(auction, wallet):
    # A frozen balance alone may belong to a different auction.
    if not get_mongo_db().wallet_transactions.find_one({
        "reference_id": auction.id, "source_wallet_id": wallet.id, "amount": float(auction.deposit_amount),
        "transaction_type": "HOLD", "status": {"$in": ["SUCCESS", None]},
    }):
        raise HTTPException(409, "Không tìm thấy giao dịch đặt cọc cho phiên.")


def settle_cancellation(db, auction, bidder_ids):
    """Distribute the penalty to the platform and each distinct bidder, returning deposits."""
    seller = _get_user_wallet(db, auction.user_id)
    admin = _get_admin_wallet(db)
    rate = auction.cancellation_fee if auction.cancellation_fee is not None else Decimal(10)
    fee_rate = auction.platform_fee if auction.platform_fee is not None else Decimal(5)
    if not (0 <= rate <= 100 and 0 <= fee_rate <= 100):
        raise HTTPException(409, "Tỷ lệ phí hủy hoặc phí sàn không hợp lệ.")
    penalty = (auction.start_price * rate / 100).quantize(Decimal("0.01"))
    if not seller or seller.available_balance < penalty:
        raise HTTPException(400, f"Ví người bán cần tối thiểu {penalty} VNĐ để hủy phiên.")
    if not admin or admin.id == seller.id:
        raise HTTPException(409, "Không xác định được ví thu phí sàn.")
    bidders = [_get_user_wallet(db, uid) for uid in sorted(set(bidder_ids))]
    deposit = auction.deposit_amount
    if any(not w or w.id in (seller.id, admin.id) or w.frozen_balance < deposit for w in bidders):
        raise HTTPException(409, "Không đủ thông tin ví hoặc tiền cọc để hoàn cho người đặt giá.")
    for bidder in bidders:
        _require_hold(auction, bidder)
    fee = (penalty * fee_rate / 100).quantize(Decimal("0.01")) if bidders else penalty
    # Allocate the last cents deterministically, never round every share upward.
    units, remainder = divmod(int((penalty - fee) * 100), len(bidders) or 1)
    shares = [Decimal(units + (i < remainder)) / 100 for i in range(len(bidders))]
    changes = [(seller, -penalty, 0)]
    changes.extend((w, deposit + share, -deposit) for w, share in zip(bidders, shares))
    changes.append((admin, fee, 0))
    _apply_changes(changes)

    _entry(db, TransactionType.PENALTY, penalty, f"cancel_{auction.id}", source=seller.id)
    if fee:
        _entry(db, TransactionType.FEE, fee, f"cancel_fee_{auction.id}", destination=admin.id)
    for wallet, share in zip(bidders, shares):
        _entry(db, TransactionType.RELEASE, deposit, f"r_canc_{auction.id}", source=wallet.id)
        if share:
            _entry(db, TransactionType.TRANSFER, share, f"cancel_comp_{auction.id}", destination=wallet.id)
    return penalty


def forfeit_deposit(db, auction, record):
    amount = auction.deposit_amount
    buyer = _get_user_wallet(db, record.user_id)
    seller = _get_user_wallet(db, auction.user_id)
    if not buyer or not seller or buyer.id == seller.id or amount <= 0 or buyer.frozen_balance < amount:
        raise HTTPException(409, "Không thể đối chiếu cọc của biên bản quá hạn.")
    _require_hold(auction, buyer)
    _apply_changes([(buyer, 0, -amount), (seller, amount, 0)])
    _entry(db, TransactionType.RELEASE, amount, f"timeout_rl_{record.id}", source=buyer.id)
    _entry(db, TransactionType.PENALTY, amount, f"timeout_pl_{record.id}", source=buyer.id)
    _entry(db, TransactionType.TRANSFER, amount, f"timeout_cmp_{record.id}", destination=seller.id)
