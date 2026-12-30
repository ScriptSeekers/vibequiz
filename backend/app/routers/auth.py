from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.deps import extract_bearer_token, get_current_user
from app.schemas import SendPasswordResetRequest, SendVerificationRequest, VerifyCodeRequest
from app.services import auth_db_service, data_db_service, email_service

router = APIRouter(prefix="/api", tags=["Auth & Users"])


class SignUpRequest(BaseModel):
    fullName: str = Field(..., min_length=2)
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=6)


class SignInRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=1)


class UpdateProfileRequest(BaseModel):
    fullName: Optional[str] = None
    educationLevel: Optional[str] = None
    preferredLanguage: Optional[str] = None
    bio: Optional[str] = None


class ResetPasswordConfirmRequest(BaseModel):
    email: Optional[str] = None
    code: Optional[str] = None
    newPassword: str = Field(..., min_length=8)


class ChangePasswordRequest(BaseModel):
    currentPassword: str = Field(..., min_length=1)
    newPassword: str = Field(..., min_length=8)


@router.post("/auth/signup")
def signup(payload: SignUpRequest):
    try:
        user, token = auth_db_service.register_user(
            full_name=payload.fullName,
            email=payload.email,
            password=payload.password,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))

    # Attempt to send live verification email via Gmail SMTP in background-friendly way
    email_sent, email_msg = email_service.send_verification_email(payload.email, payload.fullName)
    return {
        "user": user,
        "token": token,
        "requiresVerification": email_sent,
        "verificationMessage": email_msg if email_sent else None,
    }


@router.post("/auth/signin")
def signin(payload: SignInRequest):
    try:
        user, token = auth_db_service.authenticate_user(payload.email, payload.password)
        return {"user": user, "token": token}
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))


@router.post("/auth/signout")
def signout(authorization: Optional[str] = Header(default=None)):
    token = extract_bearer_token(authorization)
    auth_db_service.revoke_session(token)
    return {"success": True}


@router.get("/auth/me")
def get_me(user=Depends(get_current_user)):
    return {"user": user}


@router.patch("/auth/profile")
def update_profile(payload: UpdateProfileRequest, user=Depends(get_current_user)):
    try:
        updated = auth_db_service.update_user_profile(
            user_id=user["id"],
            full_name=payload.fullName,
            education_level=payload.educationLevel,
            preferred_language=payload.preferredLanguage,
            bio=payload.bio,
        )
        return {"user": updated}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/auth/change-password")
def change_password(payload: ChangePasswordRequest, user=Depends(get_current_user)):
    try:
        auth_db_service.change_password_for_user(
            user_id=user["id"],
            current_password=payload.currentPassword,
            new_password=payload.newPassword,
        )
        return {"success": True, "message": "Password updated successfully."}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/auth/send-verification")
def send_verification(payload: SendVerificationRequest):
    success, message = email_service.send_verification_email(payload.email, payload.fullName)
    if not success:
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}


@router.post("/auth/verify-code")
def verify_code(payload: VerifyCodeRequest):
    if email_service.verify_code(payload.email, payload.code, purpose="verify_email"):
        auth_db_service.mark_email_verified(payload.email)
        return {"success": True, "message": "Email successfully verified"}
    raise HTTPException(status_code=400, detail="Invalid or expired verification code")


@router.post("/auth/send-password-reset")
def send_password_reset(payload: SendPasswordResetRequest):
    success, message = email_service.send_password_reset_email(payload.email)
    if not success:
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordConfirmRequest):
    if not payload.email or not payload.code:
        raise HTTPException(status_code=400, detail="Email and verification code are required.")
    if not email_service.verify_code(payload.email, payload.code, purpose="reset_password"):
        raise HTTPException(status_code=400, detail="Invalid or expired password reset code.")
    try:
        auth_db_service.change_password_for_email(payload.email, payload.newPassword)
        return {"success": True, "message": "Your password has been updated. You may now sign in."}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/user/data")
def clear_my_data(user=Depends(get_current_user)):
    deleted = data_db_service.clear_user_data(user["id"])
    return {"success": True, **deleted}
