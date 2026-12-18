import uuid
from .base import Base, Column, String, ForeignKey, Numeric, DateTime, Enum, Date, Integer, relationship, UUID
from .enums import RecordStatus, OrderStatus, DisputeStatus

class AuctionRecord(Base):
    __tablename__ = 'auction_record'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    auction_id = Column(UUID(as_uuid=True), ForeignKey('auction.id'), index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    name = Column(String(100))
    content = Column(String(500))
    created_at = Column(Date, nullable=False)
    status = Column(Enum(RecordStatus), default=RecordStatus.PENDING)
    expiry_time = Column(DateTime, nullable=False) # Changed from INT to DateTime for optimal schedule checking
    winning_price = Column(Numeric(15, 2))
    winning_rank = Column(Integer) # 1 for Top 1, 2 for Top 2, etc.
    
    order = relationship("Order", back_populates="auction_record", uselist=False)

class Order(Base):
    __tablename__ = 'order'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    auction_record_id = Column(UUID(as_uuid=True), ForeignKey('auction_record.id'), unique=True, index=True)
    total_amount = Column(Numeric(15, 2))
    created_at = Column(Date, nullable=False)
    status = Column(Enum(OrderStatus), default=OrderStatus.PENDING_SHIP)
    shipping_code = Column(String(50))
    shipping_provider = Column(String(50))
    shipping_address = Column(String(500), nullable=True)
    shipped_at = Column(DateTime, nullable=True)
    estimated_delivery_date = Column(Date, nullable=True)
    received_at = Column(DateTime, nullable=True)
    note = Column(String(500), nullable=True)
    rating_score = Column(Integer)
    review_content = Column(String(500))
    review_date = Column(Date)
    
    auction_record = relationship("AuctionRecord", back_populates="order")
    disputes = relationship("Dispute", back_populates="order")

class Dispute(Base):
    __tablename__ = 'dispute'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_id = Column(UUID(as_uuid=True), ForeignKey('order.id'), index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    reason = Column(String(1000))
    description = Column(String(2000), nullable=True) # Mô tả chi tiết
    evidence_url = Column(String(2000)) # Lưu dạng array urls JSON/cách nhau bằng thẻ gạch
    status = Column(Enum(DisputeStatus), default=DisputeStatus.PENDING)
    resolution_reason = Column(String(2000), nullable=True)
    resolved_by = Column(UUID(as_uuid=True), ForeignKey('user.id'), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    created_at = Column(Date, nullable=False)
    
    order = relationship("Order", back_populates="disputes")
