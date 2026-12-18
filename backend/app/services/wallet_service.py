import uuid

from app.core.database import Session
from app.models.financial import Wallet, WalletTransaction
from app.models.enums import TransactionStatus, TransactionType, WalletType
from decimal import Decimal
from datetime import datetime
from fastapi import HTTPException
from app.core.config import settings

# Task 3: Wallet Service
# Các hàm thao tác ví được thiết kế để inject Session (db) từ API để bọc trong db.begin() ở cấp trên nếu cần.

def hold_deposit(db: Session, user_id: str, amount: Decimal, reference_id=None):
    """Trừ tiền khả dụng, đưa vào trạng thái đóng băng để khoá cọc"""
    # with_for_update() khóa row database để tránh Race Condition (Nhiều request bid đồng thời)
    wallet = db.query(Wallet).filter(Wallet.user_id == user_id, Wallet.wallet_type == WalletType.USER_WALLET).with_for_update().first()
    if not wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví người dùng")
        
    if wallet.available_balance < amount:
        raise HTTPException(status_code=400, detail="Số dư khả dụng không đủ để cọc")
        
    try:
        wallet.available_balance -= amount
        wallet.frozen_balance += amount
        
        transaction = WalletTransaction(
            source_wallet_id=wallet.id,
            transaction_type=TransactionType.HOLD,
            amount=amount,
            reference_id=reference_id,
            transaction_time=datetime.utcnow()
        )
        db.add(transaction)
        db.flush() # Lưu thay đổi tạm để có ID
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi khoá cọc: {str(e)}")

def release_deposit(db: Session, user_id: str, amount: Decimal, reference_id=None):
    """Trả cọc từ đóng băng về khả dụng"""
    wallet = db.query(Wallet).filter(Wallet.user_id == user_id, Wallet.wallet_type == WalletType.USER_WALLET).with_for_update().first()
    if not wallet:
        raise HTTPException(status_code=404, detail="Không tìm thấy ví người dùng")
        
    if wallet.frozen_balance < amount:
        raise HTTPException(status_code=400, detail="Tiền cọc đóng băng không đủ để hoàn lại")
        
    try:
        wallet.frozen_balance -= amount
        wallet.available_balance += amount
        
        transaction = WalletTransaction(
            source_wallet_id=wallet.id,
            transaction_type=TransactionType.RELEASE,
            amount=amount,
            reference_id=reference_id,
            transaction_time=datetime.utcnow()
        )
        db.add(transaction)
        db.flush()
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi xử lý hoàn cọc: {str(e)}")

def execute_payment(db: Session, user_id: str, amount: Decimal, reference_id=None):
    """Trừ đóng băng và chuyển thẳng sang Ví Trung Gian (Escrow)"""
    user_wallet = db.query(Wallet).filter(Wallet.user_id == user_id, Wallet.wallet_type == WalletType.USER_WALLET).with_for_update().first()
    escrow_wallet = db.query(Wallet).filter(Wallet.wallet_type == WalletType.ESCROW_WALLET).with_for_update().first()
    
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
            amount=amount,
            reference_id=reference_id,
            transaction_time=datetime.now()
        )
        db.add(transaction)
        db.flush()
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi thanh toán Escrow: {str(e)}")

def execute_full_payment(db: Session, user_id: str, amount: Decimal, reference_id=None):
    """Trừ trực tiếp ví khả dụng tống toàn bộ số tiền thanh toán vào ví Trung Gian (Lấy ID tĩnh)"""
    user_wallet = db.query(Wallet).filter(Wallet.user_id == user_id).with_for_update().first()
    escrow_wallet = db.query(Wallet).filter(Wallet.user_id == settings.ESCROW_SYSTEM_ID).with_for_update().first()
    
    if not user_wallet or not escrow_wallet:
        raise HTTPException(status_code=500, detail="Lỗi hệ thống: Không xác định được ví Escrow hoặc chủ nhân")
        
    if user_wallet.available_balance < amount:
        raise HTTPException(status_code=400, detail="Không đủ tiền khả dụng sau khi trừ cọc để trả nốt.")
        
    try:
        user_wallet.available_balance -= amount
        escrow_wallet.available_balance += amount
        
        transaction = WalletTransaction(
            source_wallet_id=user_wallet.id,
            destination_wallet_id=escrow_wallet.id,
            transaction_type=TransactionType.PAYMENT,
            amount=amount,
            reference_id=reference_id,
            transaction_time=datetime.now()
        )
        db.add(transaction)
        db.flush()
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi thanh toán chuyển khoản Escrow hụt: {str(e)}")

def disburse_escrow(db: Session, seller_id: str, platform_fee: Decimal, seller_receive: Decimal, reference_id: str):
    """Giải ngân từ ví Escrow -> Cắt phí cho Ví Admin -> Cấp tiền cho Ví Seller"""
    escrow_wallet = db.query(Wallet).filter(Wallet.user_id == settings.ESCROW_SYSTEM_ID).with_for_update().first()
    admin_wallet = db.query(Wallet).filter(Wallet.user_id == settings.ADMIN_SYSTEM_ID).with_for_update().first()
    seller_wallet = db.query(Wallet).filter(Wallet.user_id == seller_id).with_for_update().first()
    
    if not escrow_wallet or not admin_wallet or not seller_wallet:
        raise HTTPException(status_code=500, detail="Không truy xuất được một trong các Ví hệ thống khi giải ngân")
        
    total_deduct = platform_fee + seller_receive
    if escrow_wallet.available_balance < total_deduct:
        raise HTTPException(status_code=500, detail="Tiền trong Ví Escrow không khớp để giải ngân đơn hàng này")
        
    try:
        escrow_wallet.available_balance -= total_deduct
        
        # 1. Trả phí sàn
        admin_wallet.available_balance += platform_fee
        db.add(WalletTransaction(
            source_wallet_id=escrow_wallet.id,
            destination_wallet_id=admin_wallet.id,
            transaction_type=TransactionType.FEE, # Phí sàn
            amount=platform_fee,
            reference_id=reference_id,
            transaction_time=datetime.now()
        ))
        
        # 2. Chi lại cho người bán
        seller_wallet.available_balance += seller_receive
        db.add(WalletTransaction(
            source_wallet_id=escrow_wallet.id,
            destination_wallet_id=seller_wallet.id,
            transaction_type=TransactionType.TRANSFER, # Quá trình tất toán
            amount=seller_receive,
            reference_id=reference_id,
            transaction_time=datetime.now()
        ))
        
        db.flush()
        return True
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi vận hành hợp đồng giải ngân Escrow: {str(e)}")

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