from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException

from app.deps import get_optional_user
from app.schemas import SendScorecardRequest
from app.services import data_db_service, email_service

router = APIRouter(prefix="/api/results", tags=["Results"])


@router.get("")
def list_results(user: Optional[Dict[str, Any]] = Depends(get_optional_user)):
    results = data_db_service.list_results(user_id=user["id"] if user else None)
    return {"results": results}


@router.get("/{result_id}")
def get_result(result_id: str):
    result = data_db_service.get_result(result_id)
    if not result:
        raise HTTPException(status_code=404, detail="Result not found.")
    return {"result": result}


@router.post("")
def save_result(payload: Dict[str, Any], user: Optional[Dict[str, Any]] = Depends(get_optional_user)):
    saved = data_db_service.save_result(payload, user_id=user["id"] if user else None)
    return {"result": saved}


@router.post("/send-scorecard")
def send_scorecard(payload: SendScorecardRequest):
    success, message = email_service.send_quiz_scorecard_email(
        to_email=payload.email,
        quiz_title=payload.quizTitle,
        score_percent=payload.scorePercent,
        grade=payload.grade,
    )
    if not success:
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}
