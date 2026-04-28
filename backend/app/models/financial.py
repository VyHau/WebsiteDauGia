import uuid
from sqlalchemy import Column, String, ForeignKey, Numeric, DateTime, Enum, Date
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .base import Base
from .enums import WalletType, WalletStatus, TransactionType, TransactionStatus

class Wallet(Base):
    __tablename__ = 'wallet'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True, nullable=True) # Admin/Escrow might not have a user
    available_balance = Column(Numeric(15, 2), default=0.00)
    frozen_balance = Column(Numeric(15, 2), default=0.00)
    pin_code = Column(String(64))
    status = Column(Enum(WalletStatus), default=WalletStatus.ACTIVE)
    created_at = Column(Date, nullable=False)
    notes = Column(String(255))
    wallet_type = Column(Enum(WalletType), nullable=False)
    
    transactions_as_source = relationship("WalletTransaction", foreign_keys='WalletTransaction.source_wallet_id', back_populates="source_wallet")
    transactions_as_destination = relationship("WalletTransaction", foreign_keys='WalletTransaction.destination_wallet_id', back_populates="destination_wallet")


class WalletTransaction(Base):
    __tablename__ = 'wallet_transaction'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_wallet_id = Column(UUID(as_uuid=True), ForeignKey('wallet.id'), index=True, nullable=True)
    destination_wallet_id = Column(UUID(as_uuid=True), ForeignKey('wallet.id'), index=True, nullable=True)
    reference_id = Column(String(255), index=True)  # Mã tham chiếu dạng text tùy ý (vd: 'pay_escrow_xxx', UUID đơn thuần, v.v.)
    transaction_type = Column(Enum(TransactionType), nullable=False)
    amount = Column(Numeric(15, 2), nullable=False)
    transaction_time = Column(DateTime, nullable=False)
    status = Column(Enum(TransactionStatus), default=TransactionStatus.SUCCESS)
    
    source_wallet = relationship("Wallet", foreign_keys=[source_wallet_id], back_populates="transactions_as_source")
    destination_wallet = relationship("Wallet", foreign_keys=[destination_wallet_id], back_populates="transactions_as_destination")
