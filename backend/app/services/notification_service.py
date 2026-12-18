from app.core.database import Session
from app.models.notification import Notification
from app.models.user import User
from app.core.websocket import manager
from fastapi import HTTPException
import asyncio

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
            reference_id=reference_id
        )
        
        # Gắn quan hệ n-n
        notif.users.append(user)
        db.add(notif)
        db.flush() # Để code cấp trên quyết định commit
        
        # Gửi websocket
        loop = asyncio.get_event_loop()
        if loop.is_running():
            msg = {
                "type": notification_type,
                "title": title,
                "message": message,
                "reference_id": str(reference_id) if reference_id else None
            }
            loop.create_task(manager.broadcast_bid(str(user.id), msg))
            
        return True
    except Exception as e:
        # Không bóp chết main loop nếu Notification thất bại
        import logging
        logger = logging.getLogger(__name__)
        logger.error(f"Gửi Notification cho rớt ({user_id}): {e}")
        return False
