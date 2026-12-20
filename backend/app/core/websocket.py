import asyncio

from fastapi import WebSocket

CATALOG_ROOM = "auctions:catalog"


class ConnectionManager:
    def __init__(self):
        self.active_connections: dict[str, list[WebSocket]] = {}
        self.loop = None

    async def connect(self, websocket: WebSocket, room: str, *, accepted=False):
        if not accepted:
            await websocket.accept()
        self.loop = asyncio.get_running_loop()
        self.active_connections.setdefault(room, []).append(websocket)

    def disconnect(self, websocket: WebSocket, room: str):
        connections = self.active_connections.get(room)
        if connections and websocket in connections:
            connections.remove(websocket)
            if not connections:
                del self.active_connections[room]

    async def broadcast_bid(self, room: str, data: dict):
        for connection in list(self.active_connections.get(room, [])):
            try:
                await connection.send_json(data)
            except Exception:
                self.disconnect(connection, room)

    def publish(self, room: str, data: dict):
        """Schedule on the socket's loop, including from APScheduler and worker threads."""
        loop = self.loop
        if loop and loop.is_running():
            try:
                loop.call_soon_threadsafe(lambda: loop.create_task(self.broadcast_bid(room, data)))
            except RuntimeError:
                # The server may shut down between the check and scheduling.
                return

    def catalog_changed(self):
        # Public subscribers refetch through the normal category and moderation filters.
        self.publish(CATALOG_ROOM, {"type": "catalog_changed"})


manager = ConnectionManager()
