from app.core.database import Session
from app.models.notification import Notification
from app.models.user import User
from app.core.websocket import manager
from datetime import datetime, timezone
import logging

def send_notification(
    db: Session, 
    user_id: str, 
    title: str, 
    message: str, 
    notification_type: str = "SYSTEM", 
    reference_id: str = None
):
    """
    Hàm chuẩn hoá tập trung sinh DB Record và Socket Web Notification.
    """
    try:
        # Lấy User
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            return False
            
        # Tạo Notification DB Object
        notif = Notification(
            notification_type=notification_type,
            title=title,
            content=message,
            created_at=datetime.now(timezone.utc),
            reference_id=reference_id
        )
        
        # Gắn quan hệ n-n
        notif.users.append(user)
        db.add(notif)
        db.flush() # Để code cấp trên quyết định commit
        
    except Exception:
        logging.getLogger(__name__).exception("Lỗi lưu thông báo cho người dùng %s", user_id)
        return False

    # Only signal a refresh. Reading the content still requires a valid account.
    manager.publish(f"user:{user_id}", {"type": "notifications_changed"})
    return True
