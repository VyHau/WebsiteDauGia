import uuid
from sqlalchemy import Column, String, ForeignKey, Numeric, DateTime, Enum, Date
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .base import Base
from .enums import AuctionStatus

class FeeConfig(Base):
    __tablename__ = 'fee_config'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    percentage = Column(Numeric(5, 2))
    minimum_fee = Column(Numeric(15, 2))
    valid_from = Column(Date, nullable=False)
    valid_to = Column(Date)
    description = Column(String(255))

class Auction(Base):
    __tablename__ = 'auction'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    product_id = Column(UUID(as_uuid=True), ForeignKey('product.id'), index=True)
    start_price = Column(Numeric(15, 2), nullable=False)
    current_price = Column(Numeric(15, 2), nullable=False)
    step_price = Column(Numeric(15, 2), nullable=False)
    deposit_amount = Column(Numeric(15, 2), nullable=False)
    platform_fee = Column(Numeric(15, 2))
    cancellation_fee = Column(Numeric(15, 2))
    start_time = Column(DateTime, nullable=False, index=True)
    end_time = Column(DateTime, nullable=False, index=True)
    status = Column(Enum(AuctionStatus), default=AuctionStatus.PENDING, index=True)
    description = Column(String(1000))
    
    product = relationship("Product")
    bids = relationship("Bid", back_populates="auction")

class Bid(Base):
    __tablename__ = 'bid'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    auction_id = Column(UUID(as_uuid=True), ForeignKey('auction.id'), index=True)
    bid_amount = Column(Numeric(15, 2), nullable=False)
    bid_time = Column(DateTime, nullable=False, index=True)
    
    auction = relationship("Auction", back_populates="bids")
