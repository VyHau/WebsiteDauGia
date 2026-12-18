import uuid

from app.core.database import Session, get_mongo_db
from app.models.financial import Wallet, WalletTransaction
from app.models.enums import TransactionStatus, TransactionType, WalletType
from decimal import Decimal
from datetime import datetime
from fastapi import HTTPException
from app.core.config import settings

def _move_deposit(db, user_id, amount, reference_id, kind):
    wallet = _get_user_wallet(db, user_id)
    if not wallet:
        raise HTTPException(404, "Không tìm thấy ví người dùng.")
    if amount <= 0:
        raise HTTPException(400, "Tiền cọc phải lớn hơn 0.")
    hold = kind == TransactionType.HOLD
    source = "available_balance" if hold else "frozen_balance"
    delta = float(amount) if hold else -float(amount)
    updated = get_mongo_db().wallets.update_one(
        {"_id": wallet.id, source: {"$gte": float(amount)}},
        {"$inc": {"available_balance": -delta, "frozen_balance": delta}},
    )
    if not updated.modified_count:
        raise HTTPException(400, "Số dư khả dụng không đủ để cọc." if hold else "Tiền cọc không đủ để hoàn lại.")
    db.add(WalletTransaction(
        source_wallet_id=wallet.id, transaction_type=kind, status=TransactionStatus.SUCCESS,
        amount=amount, reference_id=reference_id, transaction_time=datetime.now(),
    ))
    db.flush()
    return True


def hold_deposit(db: Session, user_id: str, amount: Decimal, reference_id=None):
    return _move_deposit(db, user_id, amount, reference_id, TransactionType.HOLD)


def release_deposit(db: Session, user_id: str, amount: Decimal, reference_id=None):
    return _move_deposit(db, user_id, amount, reference_id, TransactionType.RELEASE)


def _get_user_wallet(db: Session, user_id: str):
    return db.query(Wallet).filter(
        Wallet.user_id == str(user_id),
        Wallet.wallet_type == WalletType.USER_WALLET
    ).with_for_update().first()


def _get_escrow_wallet(db: Session):
    wallet = db.query(Wallet).filter(Wallet.wallet_type == WalletType.ESCROW_WALLET).with_for_update().first()
    if not wallet and settings.ESCROW_SYSTEM_ID:
        wallet = db.query(Wallet).filter(Wallet.user_id == settings.ESCROW_SYSTEM_ID).with_for_update().first()
    return wallet


def _get_admin_wallet(db: Session):
    wallet = db.query(Wallet).filter(Wallet.wallet_type == WalletType.ADMIN_WALLET).with_for_update().first()
    return wallet


def execute_payment(db: Session, user_id: str, amount: Decimal, reference_id=None):
    """Trừ đóng băng và chuyển thẳng sang Ví Trung Gian (Escrow)"""
    user_wallet = _get_user_wallet(db, user_id)
    escrow_wallet = _get_escrow_wallet(db)
    
    if not user_wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví người dùng")
    if not escrow_wallet:
        # Trong thực tế, Escrow Wallet sẽ được seed tự động.
        raise HTTPException(status_code=500, detail="Lỗi hệ thống: Không tìm thấy Ví Escrow Trung Gian")
        
    if user_wallet.frozen_balance < amount:
        raise HTTPException(status_code=400, detail="Không đủ tiền đóng băng để thanh toán đơn hàng")
        
    try:
        user_wallet.frozen_balance -= amount
        escrow_wallet.available_balance += amount
        
        transaction = WalletTransaction(
            source_wallet_id=user_wallet.id,
            destination_wallet_id=escrow_wallet.id,
            transaction_type=TransactionType.PAYMENT,
            status=TransactionStatus.SUCCESS,
            amount=amount,
            reference_id=reference_id,
            transaction_time=datetime.now()
        )
        db.add(transaction)
        db.flush()
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi thanh toán Escrow: {str(e)}")

def execute_full_payment(db: Session, record, amount: Decimal, deposit: Decimal):
    """Dùng cọc và số dư khả dụng để ký quỹ đúng một lần cho mỗi biên bản."""
    buyer = _get_user_wallet(db, record.user_id)
    escrow = _get_escrow_wallet(db)
    if not buyer or not escrow or buyer.id == escrow.id:
        raise HTTPException(409, "Không xác định được ví ký quỹ hoặc ví người mua.")
    if amount <= 0 or deposit < 0:
        raise HTTPException(409, "Giá trị thanh toán hoặc tiền cọc không hợp lệ.")

    mongo = get_mongo_db()
    # Một số biên bản cũ chỉ có giá trị mặc định PENDING trên model.
    token = uuid.uuid4().hex
    claim = mongo.auction_records.update_one(
        {"_id": record.id, "status": {"$in": ["PENDING", None]}, "processing_token": None,
         "$or": [{"expiry_time": {"$gt": datetime.now()}}, {"expiry_time": None}]},
        {"$set": {"processing_token": token}},
    )
    if not claim.modified_count:
        raise HTTPException(409, "Biên bản đã hết hạn, đã thanh toán hoặc đang được xử lý.")

    remaining = amount - deposit
    debit = mongo.wallets.update_one(
        {"_id": buyer.id, "frozen_balance": {"$gte": float(deposit)},
         "available_balance": {"$gte": float(remaining)}},
        {"$inc": {"frozen_balance": -float(deposit), "available_balance": -float(remaining)}},
    )
    if not debit.modified_count:
        mongo.auction_records.update_one({"_id": record.id, "processing_token": token},
                                         {"$unset": {"processing_token": ""}})
        raise HTTPException(400, "Không đủ tiền cọc hoặc số dư khả dụng để thanh toán.")
    credit = mongo.wallets.update_one({"_id": escrow.id}, {"$inc": {"available_balance": float(amount)}})
    if not credit.matched_count:
        raise RuntimeError("Không thể chuyển tiền vào ví ký quỹ")

    now = datetime.now()
    db.add(WalletTransaction(
        source_wallet_id=buyer.id, transaction_type=TransactionType.RELEASE,
        status=TransactionStatus.SUCCESS, amount=deposit,
        reference_id=f"refund_dep_{record.id}", transaction_time=now,
    ))
    db.add(WalletTransaction(
        source_wallet_id=buyer.id, destination_wallet_id=escrow.id,
        transaction_type=TransactionType.PAYMENT, status=TransactionStatus.SUCCESS,
        amount=amount, reference_id=f"pay_escrow_{record.id}", transaction_time=now,
    ))


def is_order_disbursed(db: Session, reference_id: str) -> bool:
    # Trước đây mặc định SUCCESS chỉ có khi đọc model, không được ghi vào MongoDB.
    return db.query(WalletTransaction).filter(
        WalletTransaction.reference_id == str(reference_id),
        WalletTransaction.transaction_type == TransactionType.TRANSFER,
        WalletTransaction.status.in_([TransactionStatus.SUCCESS, None]),
    ).first() is not None


def settle_escrow(db: Session, order, record, *, seller_id=None, platform_fee=None, dispute_id=None):
    """Tất toán một khoản ký quỹ đã thu. Lệnh gọi phải giữ quyền xử lý đơn."""
    escrow = _get_escrow_wallet(db)
    buyer = _get_user_wallet(db, record.user_id)
    amount = order.total_amount
    if not escrow or not buyer or amount is None or amount <= 0:
        raise HTTPException(409, "Không xác định được tiền ký quỹ của đơn hàng.")

    # Hóa đơn cũ có thể dùng mã phiên thay cho mã biên bản khi thanh toán.
    payment = db.query(WalletTransaction).filter(
        WalletTransaction.reference_id.in_([f"pay_escrow_{record.id}", f"pay_escrow_{record.auction_id}"]),
        WalletTransaction.transaction_type == TransactionType.PAYMENT,
        WalletTransaction.status.in_([TransactionStatus.SUCCESS, None]),
        WalletTransaction.source_wallet_id == buyer.id,
        WalletTransaction.destination_wallet_id == escrow.id,
        WalletTransaction.amount == amount,
    ).first()
    if not payment:
        raise HTTPException(409, "Không tìm thấy giao dịch ký quỹ khớp với đơn hàng.")

    references = [order.id]
    if dispute_id:
        references.append(f"dp_resolv_{dispute_id}")
    previous = db.query(WalletTransaction).filter(
        WalletTransaction.reference_id.in_(references),
        WalletTransaction.transaction_type.in_([TransactionType.REFUND, TransactionType.TRANSFER, TransactionType.FEE]),
        WalletTransaction.status.in_([TransactionStatus.SUCCESS, None]),
    ).first()
    if previous:
        raise HTTPException(409, "Đơn hàng đã có giao dịch giải ngân hoặc hoàn tiền.")

    if seller_id is None:
        if not dispute_id or platform_fee is not None:
            raise ValueError("Hoàn tiền cần có mã khiếu nại")
        credits = [(buyer, amount, TransactionType.REFUND)]
    else:
        if platform_fee is None or not 0 <= platform_fee <= amount:
            raise HTTPException(409, "Phí sàn không hợp lệ.")
        credits = [(_get_user_wallet(db, seller_id), amount - platform_fee, TransactionType.TRANSFER)]
        if platform_fee > 0:
            credits.append((_get_admin_wallet(db), platform_fee, TransactionType.FEE))
    if any(not wallet or wallet.id == escrow.id for wallet, _, _ in credits):
        raise HTTPException(409, "Không xác định được ví nhận tiền.")

    wallets = get_mongo_db().wallets
    debit = wallets.update_one(
        {"_id": escrow.id, "available_balance": {"$gte": float(amount)}},
        {"$inc": {"available_balance": -float(amount)}},
    )
    if not debit.modified_count:
        raise HTTPException(409, "Số dư ví ký quỹ không đủ để xử lý đơn hàng.")

    for wallet, value, kind in credits:
        result = wallets.update_one({"_id": wallet.id}, {"$inc": {"available_balance": float(value)}})
        if not result.matched_count:
            raise RuntimeError("Không thể ghi có vào ví nhận tiền")
        db.add(WalletTransaction(
            source_wallet_id=escrow.id,
            destination_wallet_id=wallet.id,
            transaction_type=kind,
            amount=value,
            reference_id=order.id,
            status=TransactionStatus.SUCCESS,
            transaction_time=datetime.now(),
        ))


def create_pending_deposit(db: Session, user_id: str, amount: Decimal, provider: str) -> WalletTransaction:
    """Tạo giao dịch nạp tiền ở trạng thái PENDING trước khi gọi cổng thanh toán"""
    wallet = db.query(Wallet).filter(
        Wallet.user_id == user_id, 
        Wallet.wallet_type == WalletType.USER_WALLET
    ).first()
    
    if not wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví người dùng")
        
    # Tạo mã tham chiếu duy nhất (Ví dụ: DEP_VNPAY_abc123)
    ref_id = f"DEP_{provider.upper()}_{uuid.uuid4().hex[:8]}"
    
    transaction = WalletTransaction(
        destination_wallet_id=wallet.id, # Nạp vào ví nên source_wallet_id = None
        transaction_type=TransactionType.DEPOSIT,
        amount=amount,
        reference_id=ref_id,
        status=TransactionStatus.PENDING,
        transaction_time=datetime.utcnow()
    )
    db.add(transaction)
    db.flush()
    return transaction

def complete_deposit(db: Session, reference_id: str, is_success: bool):
    """Hàm xử lý Webhook/IPN để cộng tiền vào ví khi có phản hồi từ VNPay/MoMo"""
    # Khóa dòng giao dịch để tránh xử lý trùng lặp (Double-spending)
    transaction = db.query(WalletTransaction).filter(
        WalletTransaction.reference_id == reference_id
    ).with_for_update().first()
    
    if not transaction:
        raise HTTPException(status_code=404, detail="Không tìm thấy giao dịch nạp tiền")
        
    if transaction.status != TransactionStatus.PENDING:
        # Nếu đã xử lý rồi thì bỏ qua (Idempotency)
        return transaction
        
    wallet = db.query(Wallet).filter(
        Wallet.id == transaction.destination_wallet_id
    ).with_for_update().first()
    
    try:
        if is_success:
            transaction.status = TransactionStatus.SUCCESS
            wallet.available_balance += transaction.amount
        else:
            transaction.status = TransactionStatus.FAILED
            
        db.flush()
        return transaction
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi cộng tiền nạp: {str(e)}")