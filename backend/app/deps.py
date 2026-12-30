from typing import Any, Dict, Optional
from fastapi import Header, HTTPException

from app.services import auth_db_service


def extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
        return parts[1].strip()
    return None


def get_optional_user(authorization: Optional[str] = Header(default=None)) -> Optional[Dict[str, Any]]:
    token = extract_bearer_token(authorization)
    if not token:
        return None
    return auth_db_service.get_user_by_token(token)


def get_current_user(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    token = extract_bearer_token(authorization)
    user = auth_db_service.get_user_by_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return user
