from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException, Request

from app.deps import get_current_user
from app.rate_limit import enforce_rate_limit, get_client_ip
from app.schemas import EvaluateQuizRequest, SendScorecardRequest
from app.services import data_db_service, email_service

router = APIRouter(prefix="/api/results", tags=["Results"])


@router.get("")
def list_results(user: Dict[str, Any] = Depends(get_current_user)):
    results = data_db_service.list_results(user_id=user["id"])
    return {"results": results}


@router.get("/{result_id}")
def get_result(result_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    try:
        result = data_db_service.get_result(result_id, user_id=user["id"])
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    if not result:
        raise HTTPException(status_code=404, detail="Result not found.")
    return {"result": result}


@router.post("")
def save_result(payload: Dict[str, Any], user: Dict[str, Any] = Depends(get_current_user)):
    try:
        saved = data_db_service.save_result(payload, user_id=user["id"])
        return {"result": saved}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/evaluate")
def evaluate_quiz(payload: EvaluateQuizRequest, user: Dict[str, Any] = Depends(get_current_user)):
    try:
        evaluated = data_db_service.evaluate_quiz_submission(
            quiz_id=payload.quizId,
            user_id=user["id"],
            user_answers=payload.userAnswers,
            time_spent_seconds=payload.timeSpentSeconds,
            attempt_id=payload.attemptId,
            quiz_snapshot=payload.quizSnapshot,
        )
        return {"result": evaluated}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/send-scorecard")
def send_scorecard(
    payload: SendScorecardRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
):
    enforce_rate_limit("send_scorecard", get_client_ip(request), max_requests=5, window_seconds=300)
    target_email = user["email"]
    success, message = email_service.send_quiz_scorecard_email(
        to_email=target_email,
        quiz_title=payload.quizTitle,
        score_percent=payload.scorePercent,
        grade=payload.grade,
    )
    if not success:
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}
