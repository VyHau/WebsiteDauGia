import uuid
from sqlalchemy import Column, String, ForeignKey, Boolean, Table, DateTime
from datetime import datetime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .base import Base

user_notification = Table(
    'user_notification', Base.metadata,
    Column('user_id', UUID(as_uuid=True), ForeignKey('user.id'), primary_key=True),
    Column('notification_id', UUID(as_uuid=True), ForeignKey('notification.id'), primary_key=True),
    Column('is_read', Boolean, default=False)
)

class Notification(Base):
    __tablename__ = 'notification'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    notification_type = Column(String(50))
    title = Column(String(255), nullable=False)
    content = Column(String(1000))
    link_type = Column(String(50))
    reference_id = Column(UUID(as_uuid=True)) # Can be ID of Auction/Order
    created_at = Column(DateTime, default=datetime.now)
    
    users = relationship("User", secondary=user_notification, backref="notifications")
