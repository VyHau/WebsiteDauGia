import uuid
from sqlalchemy import Column, String, Boolean, Date, Integer, ForeignKey, Enum, Table
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .base import Base
from .enums import UserVerificationStatus

# Association table for Account and Role
account_role = Table(
    'account_role', Base.metadata,
    Column('account_id', UUID(as_uuid=True), ForeignKey('account.id'), primary_key=True),
    Column('role_id', UUID(as_uuid=True), ForeignKey('role.id'), primary_key=True)
)

# Association table for Role and Permission
role_permission = Table(
    'role_permission', Base.metadata,
    Column('role_id', UUID(as_uuid=True), ForeignKey('role.id'), primary_key=True),
    Column('permission_id', UUID(as_uuid=True), ForeignKey('permission.id'), primary_key=True),
    Column('effective_date', Date)
)

class Role(Base):
    __tablename__ = 'role'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(50), nullable=False)
    
    accounts = relationship("Account", secondary=account_role, back_populates="roles")
    permissions = relationship("Permission", secondary=role_permission, back_populates="roles")

class Permission(Base):
    __tablename__ = 'permission'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(50), nullable=False)
    description = Column(String(255))
    
    roles = relationship("Role", secondary=role_permission, back_populates="permissions")

class Account(Base):
    __tablename__ = 'account'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    username = Column(String(50), unique=True, nullable=False, index=True)
    password = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(Date, nullable=False)
    
    roles = relationship("Role", secondary=account_role, back_populates="accounts")
    user = relationship("User", back_populates="account", uselist=False)

class User(Base):
    __tablename__ = 'user'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey('account.id'), unique=True, index=True)
    full_name = Column(String(100), nullable=False)
    phone_number = Column(String(15), nullable=False)
    email = Column(String(100), nullable=False, unique=True, index=True)
    identity_card = Column(String(12), unique=True, nullable=True, index=True)
    gender = Column(Boolean, nullable=True)
    reputation_score = Column(Integer, default=100)
    verification_status = Column(Enum(UserVerificationStatus), default=UserVerificationStatus.UNVERIFIED)
    identity_front_image = Column(String(255), nullable=True)
    identity_back_image = Column(String(255), nullable=True)
    
    account = relationship("Account", back_populates="user")
    addresses = relationship("Address", back_populates="user")
    reputation_history = relationship("ReputationHistory", back_populates="user")
    # Wallets, Auctions, Notifications relationships will be added back_populates in other files

class Address(Base):
    __tablename__ = 'address'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    ward = Column(String(50))
    district = Column(String(50))
    city = Column(String(50))
    address_line = Column(String(100))
    
    user = relationship("User", back_populates="addresses")

class ReputationHistory(Base):
    __tablename__ = 'reputation_history'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey('user.id'), index=True)
    score_change = Column(Integer, nullable=False)
    reason = Column(String(500))
    created_at = Column(Date, nullable=False)
    
    user = relationship("User", back_populates="reputation_history")
