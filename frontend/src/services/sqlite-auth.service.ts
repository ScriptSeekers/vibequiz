import { IAuthService, AuthSession } from "./auth.service";
import { UserProfile } from "@/types/user";
import { getApiUrl, getAuthHeaders } from "@/lib/api";
import {
  LoginInput,
  SignupInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from "@/lib/validations/auth";

const STORAGE_KEY = "vibe_quiz_auth_session";

function saveStoredSession(session: AuthSession) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch (e) {
    console.warn("Failed to persist auth session", e);
  }
}

function readStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearStoredSession() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * SqliteAuthService
 * Authenticates users directly against the FastAPI + SQLite backend on Render.
 */
export class SqliteAuthService implements IAuthService {
  async signIn(credentials: LoginInput): Promise<{ user: UserProfile; token: string }> {
    const res = await fetch(getApiUrl("/api/auth/signin"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: credentials.email,
        password: credentials.password,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.user || !data.token) {
      throw new Error(data.detail || data.error || "Invalid email or password.");
    }

    const session: AuthSession = {
      user: data.user,
      token: data.token,
      isAuthenticated: true,
      isMock: false,
    };
    saveStoredSession(session);
    return { user: data.user, token: data.token };
  }

  async signUp(
    payload: SignupInput
  ): Promise<{ user: UserProfile; token: string | null; requiresVerification: boolean }> {
    const res = await fetch(getApiUrl("/api/auth/signup"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: payload.fullName,
        email: payload.email,
        password: payload.password,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.user) {
      throw new Error(data.detail || data.error || "Could not create account. Please try again.");
    }

    const requiresVerification = Boolean(data.requiresVerification);
    if (data.token && !requiresVerification) {
      const session: AuthSession = {
        user: data.user,
        token: data.token,
        isAuthenticated: true,
        isMock: false,
      };
      saveStoredSession(session);
    } else if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem("vibe_quiz_pending_verify_email", data.user.email);
      } catch {
        // ignore storage errors
      }
    }

    return {
      user: data.user,
      token: data.token ?? null,
      requiresVerification,
    };
  }

  async signOut(): Promise<void> {
    try {
      await fetch(getApiUrl("/api/auth/signout"), {
        method: "POST",
        headers: getAuthHeaders(),
      });
    } catch {
      // Ignore network errors during logout
    } finally {
      clearStoredSession();
    }
  }

  async forgotPassword(data: ForgotPasswordInput): Promise<{ message: string }> {
    const res = await fetch(getApiUrl("/api/auth/send-password-reset"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: data.email }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.detail || body.error || "Could not dispatch password reset code.");
    }
    return {
      message: body.message || `Password reset code sent to ${data.email}.`,
    };
  }

  async resetPassword(data: ResetPasswordInput): Promise<{ message: string }> {
    const res = await fetch(getApiUrl("/api/auth/reset-password"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: data.email,
        code: data.code,
        newPassword: data.password,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.detail || body.error || "Could not reset password.");
    }
    return {
      message: body.message || "Your password has been updated. You may now sign in.",
    };
  }

  async verifyEmail(data: VerifyEmailInput & { email?: string }): Promise<{ success: boolean; message: string }> {
    const session = readStoredSession();
    const pendingEmail =
      typeof window !== "undefined" ? sessionStorage.getItem("vibe_quiz_pending_verify_email") : null;
    const targetEmail = data.email || session?.user?.email || pendingEmail || "";

    const res = await fetch(getApiUrl("/api/auth/verify-code"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: targetEmail,
        code: data.code,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.detail || body.error || "Invalid or expired verification code.");
    }
    if (body.user && body.token) {
      saveStoredSession({
        user: body.user,
        token: body.token,
        isAuthenticated: true,
        isMock: false,
      });
    }
    if (typeof window !== "undefined") {
      try {
        sessionStorage.removeItem("vibe_quiz_pending_verify_email");
      } catch {
        // ignore
      }
    }
    return { success: true, message: body.message || "Email verified successfully." };
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    const session = await this.getSession();
    return session.user;
  }

  async getSession(): Promise<AuthSession> {
    const stored = readStoredSession();
    if (!stored?.token) {
      return { user: null, token: null, isAuthenticated: false, isMock: false };
    }

    try {
      const res = await fetch(getApiUrl("/api/auth/me"), {
        headers: { Authorization: `Bearer ${stored.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          const refreshed: AuthSession = {
            user: data.user,
            token: stored.token,
            isAuthenticated: true,
            isMock: false,
          };
          saveStoredSession(refreshed);
          return refreshed;
        }
      } else if (res.status === 401) {
        clearStoredSession();
        return { user: null, token: null, isAuthenticated: false, isMock: false };
      }
    } catch {
      // Backend temporarily waking up on Render — keep cached session
    }

    return stored;
  }
}
