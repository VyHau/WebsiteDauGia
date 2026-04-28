import uuid
from sqlalchemy import Column, String, Boolean, ForeignKey, Enum
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from .base import Base
from .enums import ProductCondition, ProductStatus

class Category(Base):
    __tablename__ = 'category'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    description = Column(String(255))
    
    products = relationship("Product", back_populates="category")

class Product(Base):
    __tablename__ = 'product'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category_id = Column(UUID(as_uuid=True), ForeignKey('category.id'), index=True)
    name = Column(String(255), nullable=False)
    condition = Column(Enum(ProductCondition), nullable=False)
    description = Column(String(1000))
    origin = Column(String(255))
    provenance_file_url = Column(String(255))
    status = Column(Enum(ProductStatus), default=ProductStatus.AVAILABLE, index=True)
    manufacture_year = Column(String(50))
    has_certificate = Column(Boolean, default=False)
    
    category = relationship("Category", back_populates="products")
    images = relationship("Image", back_populates="product")
    # auctions back_populates will be handled in auction.py

class Image(Base):
    __tablename__ = 'image'
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id = Column(UUID(as_uuid=True), ForeignKey('product.id'), index=True)
    name = Column(String(100))
    file_url = Column(String(255), nullable=False)
    is_cover = Column(Boolean, default=False)
    
    product = relationship("Product", back_populates="images")
