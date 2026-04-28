import enum

class UserVerificationStatus(str, enum.Enum):
    UNVERIFIED = "UNVERIFIED"
    VERIFIED = "VERIFIED"
    REJECTED = "REJECTED"

class WalletType(str, enum.Enum):
    USER_WALLET = "USER_WALLET"
    ESCROW_WALLET = "ESCROW_WALLET"
    ADMIN_WALLET = "ADMIN_WALLET"

class WalletStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    LOCKED = "LOCKED"

class TransactionType(str, enum.Enum):
    DEPOSIT = "DEPOSIT"
    WITHDRAW = "WITHDRAW"
    HOLD = "HOLD"
    RELEASE = "RELEASE"
    PAYMENT = "PAYMENT"
    PENALTY = "PENALTY"
    REFUND = "REFUND"
    FEE = "FEE"
    TRANSFER = "TRANSFER"

class TransactionStatus(str, enum.Enum):
    PENDING = "PENDING"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"

class ProductCondition(str, enum.Enum):
    NEW = "NEW"
    USED = "USED"

class ProductStatus(str, enum.Enum):
    AVAILABLE = "AVAILABLE"
    IN_AUCTION = "IN_AUCTION"
    SOLD = "SOLD"

class AuctionStatus(str, enum.Enum):
    PENDING = "PENDING"
    SCHEDULED = "SCHEDULED"
    ACTIVE = "ACTIVE"
    ENDED = "ENDED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"

class RecordStatus(str, enum.Enum):
    PENDING = "PENDING"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"

class OrderStatus(str, enum.Enum):
    PENDING_SHIP = "PENDING_SHIP"
    SHIPPING = "SHIPPING"
    RECEIVED = "RECEIVED"
    COMPLETED = "COMPLETED"
    DISPUTED = "DISPUTED"
    REFUNDED = "REFUNDED"

class DisputeStatus(str, enum.Enum):
    PENDING = "PENDING"
    RESOLVED = "RESOLVED"
    REJECTED = "REJECTED"
