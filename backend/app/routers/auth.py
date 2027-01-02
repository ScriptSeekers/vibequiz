from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import settings
from app.deps import extract_bearer_token, get_current_user
from app.rate_limit import enforce_rate_limit, get_client_ip
from app.schemas import SendPasswordResetRequest, SendVerificationRequest, VerifyCodeRequest
from app.services import auth_db_service, data_db_service, email_service

router = APIRouter(prefix="/api", tags=["Auth & Users"])


class SignUpRequest(BaseModel):
    fullName: str = Field(..., min_length=2)
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=8)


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
def signup(payload: SignUpRequest, request: Request):
    enforce_rate_limit("auth_signup", get_client_ip(request), max_requests=10, window_seconds=900)
    smtp_enabled = settings.is_smtp_configured
    try:
        user, token = auth_db_service.register_user(
            full_name=payload.fullName,
            email=payload.email,
            password=payload.password,
            auto_verify=not smtp_enabled,
        )
    except ValueError as exc:
        msg = str(exc)
        status_code = 409 if "already exists" in msg.lower() else 400
        raise HTTPException(status_code=status_code, detail=msg)

    if not smtp_enabled:
        return {
            "user": user,
            "token": token,
            "requiresVerification": False,
            "verificationMessage": None,
        }

    email_sent, email_msg = email_service.send_verification_email(
        payload.email, payload.fullName, enforce_cooldown=False
    )
    if not email_sent:
        # Cloud SMTP hosts may block outbound port 587; auto-verify so ID creation & login still succeed
        verified_user, issued_token = auth_db_service.issue_session_for_email(payload.email)
        return {
            "user": verified_user,
            "token": issued_token,
            "requiresVerification": False,
            "verificationMessage": f"Account created and ready (verification email skipped: {email_msg}).",
        }

    return {
        "user": user,
        "token": None,
        "requiresVerification": True,
        "verificationMessage": email_msg,
    }


@router.post("/auth/signin")
def signin(payload: SignInRequest, request: Request):
    enforce_rate_limit("auth_signin", get_client_ip(request), max_requests=15, window_seconds=300)
    try:
        user, token = auth_db_service.authenticate_user(payload.email, payload.password)
        return {"user": user, "token": token}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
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
def send_verification(payload: SendVerificationRequest, request: Request):
    enforce_rate_limit("auth_send_verification", get_client_ip(request), max_requests=5, window_seconds=300)
    user = auth_db_service.get_user_by_email(payload.email)
    if not user or user.get("emailVerified"):
        return {
            "success": True,
            "message": "If this account is pending verification, a verification code has been sent.",
        }

    success, message = email_service.send_verification_email(
        user["email"], user.get("fullName") or payload.fullName
    )
    if not success:
        if "Please wait" in message:
            raise HTTPException(status_code=429, detail=message)
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}


@router.post("/auth/verify-code")
def verify_code(payload: VerifyCodeRequest, request: Request):
    enforce_rate_limit("auth_verify_code", get_client_ip(request), max_requests=15, window_seconds=300)
    if email_service.verify_code(payload.email, payload.code, purpose="verify_email"):
        auth_db_service.mark_email_verified(payload.email)
        try:
            user, token = auth_db_service.issue_session_for_email(payload.email)
            return {
                "success": True,
                "message": "Email successfully verified",
                "user": user,
                "token": token,
            }
        except ValueError:
            return {"success": True, "message": "Email successfully verified"}
    raise HTTPException(status_code=400, detail="Invalid or expired verification code")


@router.post("/auth/send-password-reset")
def send_password_reset(payload: SendPasswordResetRequest, request: Request):
    enforce_rate_limit("auth_send_reset", get_client_ip(request), max_requests=5, window_seconds=300)
    user = auth_db_service.get_user_by_email(payload.email)
    if not user:
        return {
            "success": True,
            "message": "If an account exists for that email, a password reset code has been sent.",
        }

    success, message = email_service.send_password_reset_email(user["email"])
    if not success:
        if "Please wait" in message:
            raise HTTPException(status_code=429, detail=message)
        raise HTTPException(status_code=500, detail=message)
    return {"success": True, "message": message}


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordConfirmRequest, request: Request):
    enforce_rate_limit("auth_reset_pw", get_client_ip(request), max_requests=10, window_seconds=300)
    if not payload.email or not payload.code:
        raise HTTPException(status_code=400, detail="Email and verification code are required.")
    if not email_service.verify_code(payload.email, payload.code, purpose="reset_password"):
        raise HTTPException(status_code=400, detail="Invalid or expired password reset code.")
    try:
        auth_db_service.change_password_for_email(payload.email, payload.newPassword)
        return {"success": True, "message": "Your password has been updated. You may now sign in."}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/user/data")
def clear_my_data(user=Depends(get_current_user)):
    deleted = data_db_service.clear_user_data(user["id"])
    return {"success": True, **deleted}
