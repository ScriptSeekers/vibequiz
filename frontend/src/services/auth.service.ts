import { UserProfile } from "@/types/user";
import { MOCK_USER } from "@/mocks/users";
import { LoginInput, SignupInput, ForgotPasswordInput, ResetPasswordInput, VerifyEmailInput } from "@/lib/validations/auth";
import { isExternalBackendConfigured } from "@/lib/api";
import { SqliteAuthService } from "./sqlite-auth.service";

export interface AuthSession {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isMock: boolean;
}

export interface IAuthService {
  signIn(credentials: LoginInput): Promise<{ user: UserProfile; token: string }>;
  signUp(data: SignupInput): Promise<{ user: UserProfile; token: string | null; requiresVerification: boolean }>;
  signOut(): Promise<void>;
  forgotPassword(data: ForgotPasswordInput): Promise<{ message: string }>;
  resetPassword(data: ResetPasswordInput): Promise<{ message: string }>;
  verifyEmail(data: VerifyEmailInput): Promise<{ success: boolean; message: string }>;
  getCurrentUser(): Promise<UserProfile | null>;
  getSession(): Promise<AuthSession>;
}

const STORAGE_KEY = "vibe_quiz_auth_session";
const MOCK_USERS_KEY = "vibe_quiz_mock_users";

async function digestPassword(password: string, salt: string): Promise<string> {
  const raw = `${salt}:${password}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(raw);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return raw;
}

interface StoredMockAccount {
  user: UserProfile;
  salt: string;
  passwordDigest: string;
  verified?: boolean;
}

export function completeMockVerification(email: string): UserProfile | null {
  if (typeof window === "undefined") return null;
  const emailKey = email.trim().toLowerCase();
  if (!emailKey) return null;
  try {
    const raw = localStorage.getItem(MOCK_USERS_KEY);
    const accounts: Record<string, StoredMockAccount> = raw ? JSON.parse(raw) : {};
    const account = accounts[emailKey];
    if (!account) return null;
    account.verified = true;
    accounts[emailKey] = account;
    localStorage.setItem(MOCK_USERS_KEY, JSON.stringify(accounts));
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        user: account.user,
        token: `mock_jwt_token_${Date.now()}`,
        isAuthenticated: true,
        isMock: true,
      })
    );
    localStorage.removeItem("vibe_quiz_pending_verify_email");
    try {
      const tokenMapRaw = localStorage.getItem("vibe_quiz_verify_tokens");
      if (tokenMapRaw) {
        const tokenMap = JSON.parse(tokenMapRaw) as Record<string, string>;
        delete tokenMap[emailKey];
        localStorage.setItem("vibe_quiz_verify_tokens", JSON.stringify(tokenMap));
      }
    } catch {
      // ignore
    }
    sessionStorage.removeItem("vibe_quiz_pending_verify_email");
    sessionStorage.removeItem("vibe_quiz_verify_token");
    return account.user;
  } catch {
    return null;
  }
}

/**
 * MockAuthService
 * Local-only offline fallback when no external backend URL is configured.
 * Enforces real registered credentials stored per account in localStorage.
 */
class MockAuthService implements IAuthService {
  private getMockAccounts(): Record<string, StoredMockAccount> {
    if (typeof window === "undefined") return {};
    try {
      const data = localStorage.getItem(MOCK_USERS_KEY);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  }

  private saveMockAccounts(accounts: Record<string, StoredMockAccount>) {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(MOCK_USERS_KEY, JSON.stringify(accounts));
    } catch (e) {
      console.warn("Failed to save mock account directory", e);
    }
  }

  private getStoredSession(): AuthSession | null {
    if (typeof window === "undefined") return null;
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  private saveSession(session: AuthSession) {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch (e) {
      console.warn("Failed to save auth session to localStorage", e);
    }
  }

  private clearSession() {
    if (typeof window === "undefined") return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.warn("Failed to clear auth session", e);
    }
  }

  async signIn(credentials: LoginInput): Promise<{ user: UserProfile; token: string }> {
    await new Promise((resolve) => setTimeout(resolve, 400));

    const emailKey = credentials.email.trim().toLowerCase();
    const accounts = this.getMockAccounts();
    const account = accounts[emailKey];

    if (!account) {
      throw new Error("Invalid email or password. Please create an account first.");
    }

    const expectedDigest = await digestPassword(credentials.password, account.salt);
    if (expectedDigest !== account.passwordDigest) {
      throw new Error("Invalid email or password. Please try again.");
    }

    if (account.verified === false) {
      throw new Error("Email not verified. Please check your inbox and verify your account before signing in.");
    }

    const session: AuthSession = {
      user: account.user,
      token: `mock_jwt_token_${Date.now()}`,
      isAuthenticated: true,
      isMock: true,
    };

    this.saveSession(session);
    return { user: account.user, token: session.token! };
  }

  async signUp(data: SignupInput): Promise<{ user: UserProfile; token: string | null; requiresVerification: boolean }> {
    const emailKey = data.email.trim().toLowerCase();
    const accounts = this.getMockAccounts();
    if (accounts[emailKey] && accounts[emailKey].verified !== false) {
      throw new Error("An account with this email already exists.");
    }

    const mailRes = await fetch("/api/auth/send-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailKey, fullName: data.fullName.trim() }),
    });
    const mailPayload = await mailRes.json().catch(() => ({}));
    if (!mailRes.ok || !mailPayload.verificationToken) {
      throw new Error(
        mailPayload.error || "Could not send verification OTP email. Please verify your email address and try again."
      );
    }

    const user: UserProfile = {
      ...MOCK_USER,
      id: accounts[emailKey]?.user.id || `usr_${Date.now()}`,
      fullName: data.fullName.trim(),
      email: emailKey,
      createdAt: accounts[emailKey]?.user.createdAt || new Date().toISOString(),
    };

    const salt = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const passwordDigest = await digestPassword(data.password, salt);
    accounts[emailKey] = { user, salt, passwordDigest, verified: false };
    this.saveMockAccounts(accounts);

    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("vibe_quiz_pending_verify_email", emailKey);
        const existingMap = JSON.parse(localStorage.getItem("vibe_quiz_verify_tokens") || "{}");
        existingMap[emailKey] = mailPayload.verificationToken;
        localStorage.setItem("vibe_quiz_verify_tokens", JSON.stringify(existingMap));
        sessionStorage.setItem("vibe_quiz_pending_verify_email", emailKey);
        sessionStorage.setItem("vibe_quiz_verify_token", mailPayload.verificationToken);
      } catch {
        // ignore storage errors
      }
    }

    // Do not issue an active session until the user completes 6-digit OTP verification
    this.clearSession();
    return { user, token: null, requiresVerification: true };
  }

  async signOut(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    this.clearSession();
  }

  async forgotPassword(data: ForgotPasswordInput): Promise<{ message: string }> {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return {
      message: `Password reset link has been dispatched to ${data.email}. Please check your inbox.`,
    };
  }

  async resetPassword(_data: ResetPasswordInput): Promise<{ message: string }> {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return {
      message: "Your password has been successfully updated. You may now log in with your new credentials.",
    };
  }

  async verifyEmail(data: VerifyEmailInput): Promise<{ success: boolean; message: string }> {
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (data.code === "000000") {
      throw new Error("Invalid or expired verification code. Please request a new code.");
    }
    return {
      success: true,
      message: "Email address verified successfully! Your account is now fully active.",
    };
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    const session = this.getStoredSession();
    return session?.user || null;
  }

  async getSession(): Promise<AuthSession> {
    const session = this.getStoredSession();
    if (session && session.isAuthenticated) {
      return session;
    }
    return {
      user: null,
      token: null,
      isAuthenticated: false,
      isMock: true,
    };
  }
}

/**
 * Singleton export of the Auth Service.
 * Uses SqliteAuthService (FastAPI + SQLite backend on Render via NEXT_PUBLIC_API_URL),
 * with MockAuthService as an offline fallback when no backend URL is configured.
 */
export const authService: IAuthService =
  typeof window !== "undefined" && isExternalBackendConfigured()
    ? new SqliteAuthService()
    : new MockAuthService();
