"""Live updates for staff screens: each cafe has one channel, and every order change is pushed to it."""
import asyncio
import json
from collections import defaultdict

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self.channels: dict[int, set[WebSocket]] = defaultdict(set)
        self.loop: asyncio.AbstractEventLoop | None = None

    async def join(self, cafe_id: int, ws: WebSocket) -> None:
        self.loop = asyncio.get_running_loop()
        await ws.accept()
        self.channels[cafe_id].add(ws)

    def leave(self, cafe_id: int, ws: WebSocket) -> None:
        self.channels[cafe_id].discard(ws)

    async def _send(self, cafe_id: int, message: str) -> None:
        for ws in list(self.channels[cafe_id]):
            try:
                await ws.send_text(message)
            except Exception:
                self.leave(cafe_id, ws)

    def publish(self, cafe_id: int, event: str, data: dict) -> None:
        """Safe to call from the sync request handlers, which run in worker threads."""
        if not self.loop or not self.channels.get(cafe_id):
            return
        message = json.dumps({"event": event, "data": data})
        asyncio.run_coroutine_threadsafe(self._send(cafe_id, message), self.loop)


hub = Hub()
