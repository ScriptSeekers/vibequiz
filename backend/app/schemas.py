from typing import Any, Dict, List, Optional, Union
from pydantic import BaseModel, Field


class QuestionOptionModel(BaseModel):
    id: str
    text: str


class QuestionModel(BaseModel):
    id: str
    order: int
    type: str = "single-choice"
    difficulty: str = "medium"
    questionText: str
    scenarioContext: Optional[str] = None
    options: Optional[List[QuestionOptionModel]] = None
    topicTag: str
    points: int = 1
    correctAnswer: Union[str, List[str]]
    explanation: str


class UploadedDocumentMeta(BaseModel):
    id: Optional[str] = None
    fileName: Optional[str] = None
    fileSize: Optional[int] = None
    uploadedAt: Optional[str] = None
    status: Optional[str] = None
    pageCount: Optional[int] = None
    extractedText: Optional[str] = None


class QuizGenerationRequest(BaseModel):
    subject: str = Field(..., min_length=1)
    topic: str = Field(..., min_length=1)
    educationLevel: str = "undergraduate"
    difficulty: str = "medium"
    questionCount: int = Field(default=10, ge=1, le=50)
    questionTypes: List[str] = Field(default_factory=lambda: ["single-choice"])
    language: str = "english"
    timeLimitMinutes: int = 15
    customInstructions: Optional[str] = None
    uploadedDocument: Optional[UploadedDocumentMeta] = None
    documentContext: Optional[str] = None


class QuizGenerationResponse(BaseModel):
    questions: List[QuestionModel]
    source: str = "gemini"  # "gemini" | "fallback"
    model: Optional[str] = None


class SendVerificationRequest(BaseModel):
    email: str = Field(..., min_length=3)
    fullName: Optional[str] = None


class VerifyCodeRequest(BaseModel):
    email: str = Field(..., min_length=3)
    code: str = Field(..., min_length=4, max_length=10)


class SendPasswordResetRequest(BaseModel):
    email: str = Field(..., min_length=3)


class SendScorecardRequest(BaseModel):
    email: str = Field(..., min_length=3)
    quizTitle: str
    scorePercent: float
    grade: str


class PdfParseResponse(BaseModel):
    fileName: str
    fileSize: int
    pageCount: int
    status: str = "ready"
    extractedTopics: List[str]
    extractedText: str
    message: str


class EvaluateQuizRequest(BaseModel):
    quizId: str = Field(..., min_length=1)
    userAnswers: Dict[str, Any] = Field(default_factory=dict)
    timeSpentSeconds: int = Field(default=30, ge=0)
    attemptId: Optional[str] = None
    quizSnapshot: Optional[Dict[str, Any]] = None
