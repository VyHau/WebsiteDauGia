from fastapi import WebSocket
from typing import Dict, List
import json

class ConnectionManager:
    def __init__(self):
        # Lưu các kết nối Socket đang mở. Format: { "auction_id": [ws1, ws2, ...] }
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, auction_id: str):
        await websocket.accept()
        if auction_id not in self.active_connections:
            self.active_connections[auction_id] = []
        self.active_connections[auction_id].append(websocket)

    def disconnect(self, websocket: WebSocket, auction_id: str):
        if auction_id in self.active_connections:
            if websocket in self.active_connections[auction_id]:
                self.active_connections[auction_id].remove(websocket)
            # Dọn RAM nếu phòng không còn ai
            if not self.active_connections[auction_id]:
                del self.active_connections[auction_id]

    async def broadcast_bid(self, auction_id: str, bid_data: dict):
        if auction_id in self.active_connections:
            for connection in self.active_connections[auction_id]:
                try:
                    await connection.send_json(bid_data)
                except Exception:
                    pass

manager = ConnectionManager()
