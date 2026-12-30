import logging
from typing import Any, Dict
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile

from app.config import settings
from app.deps import get_current_user
from app.rate_limit import enforce_rate_limit, get_client_ip
from app.schemas import PdfParseResponse, QuizGenerationRequest, QuizGenerationResponse
from app.services import data_db_service
from app.services.gemini_service import build_fallback_questions, generate_quiz_with_gemini
from app.services.pdf_service import extract_pdf_content

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Quiz & PDF"])


@router.post("/api/generate-quiz", response_model=QuizGenerationResponse)
@router.post("/api/v1/generate-quiz", response_model=QuizGenerationResponse)
async def generate_quiz(payload: QuizGenerationRequest, request: Request):
    enforce_rate_limit("generate_quiz", get_client_ip(request), max_requests=15, window_seconds=300)
    try:
        questions, model_name = await generate_quiz_with_gemini(payload)
        return QuizGenerationResponse(questions=questions, source="gemini", model=model_name)
    except Exception as exc:
        logger.warning("Gemini generation unavailable, using structured fallback: %s", exc)
        fallback_questions = build_fallback_questions(payload)
        return QuizGenerationResponse(questions=fallback_questions, source="fallback", model="curriculum-engine")


@router.post("/api/parse-pdf", response_model=PdfParseResponse)
@router.post("/api/v1/parse-pdf", response_model=PdfParseResponse)
async def parse_pdf(request: Request, file: UploadFile = File(...)):
    enforce_rate_limit("parse_pdf", get_client_ip(request), max_requests=20, window_seconds=300)
    filename = file.filename or "document.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Invalid format. Only .pdf files are supported.")

    contents = await file.read()
    if len(contents) == 0:
        raise HTTPException(status_code=400, detail="The uploaded PDF file is empty.")
    if len(contents) > settings.MAX_PDF_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds the 25MB size limit.")

    try:
        page_count, extracted_text, topics = extract_pdf_content(contents)
        return PdfParseResponse(
            fileName=filename,
            fileSize=len(contents),
            pageCount=max(1, page_count),
            status="ready",
            extractedTopics=topics,
            extractedText=extracted_text,
            message="Document parsed successfully and ready for AI quiz generation.",
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        logger.exception("PDF parsing failed for %s", filename)
        raise HTTPException(status_code=422, detail=f"Could not parse PDF document: {exc}")


@router.get("/api/quizzes")
def list_quizzes(user: Dict[str, Any] = Depends(get_current_user)):
    quizzes = data_db_service.list_quizzes(user_id=user["id"])
    return {"quizzes": quizzes}


@router.get("/api/quizzes/{quiz_id}")
def get_quiz(
    quiz_id: str,
    include_answers: bool = True,
    user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        quiz = data_db_service.get_quiz(quiz_id, user_id=user["id"])
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    if not quiz:
        raise HTTPException(status_code=404, detail="Quiz not found.")
    return {"quiz": quiz if include_answers else data_db_service.strip_quiz_answers(quiz)}


@router.post("/api/quizzes")
def save_quiz(payload: Dict[str, Any], user: Dict[str, Any] = Depends(get_current_user)):
    try:
        saved = data_db_service.save_quiz(payload, user_id=user["id"])
        return {"quiz": saved}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/api/quizzes/{quiz_id}")
def delete_quiz(quiz_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    try:
        deleted = data_db_service.delete_quiz(quiz_id, user_id=user["id"])
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    if not deleted:
        raise HTTPException(status_code=404, detail="Quiz not found.")
    return {"success": True}
