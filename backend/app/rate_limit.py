import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict
from fastapi import HTTPException, Request

_lock = threading.Lock()
_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(scope: str, key: str, max_requests: int, window_seconds: int) -> None:
    now = time.time()
    bucket_key = f"{scope}:{key}"
    with _lock:
        q = _buckets[bucket_key]
        cutoff = now - window_seconds
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= max_requests:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a moment and try again.",
            )
        q.append(now)
