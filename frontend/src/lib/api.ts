/**
 * Centralized API endpoint resolver and auth header helper.
 * In production (Vercel + Render), set NEXT_PUBLIC_API_URL to your Render service URL
 * (e.g., https://vibequiz-backend.onrender.com).
 * When empty (or accidentally left pointing to localhost on a deployed origin),
 * falls back cleanly to same-origin Next.js API routes (/api/...).
 */
function resolveApiBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_API_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return "";

  if (typeof window !== "undefined") {
    const pageHost = window.location.hostname;
    const isLocalPage = pageHost === "localhost" || pageHost === "127.0.0.1";
    const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw);
    if (!isLocalPage && isLocalTarget) {
      return "";
    }
  }

  return raw;
}

export function getApiUrl(path: string): string {
  const baseUrl = resolveApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export function isExternalBackendConfigured(): boolean {
  return Boolean(resolveApiBaseUrl());
}

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("vibe_quiz_auth_session");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token || null;
  } catch {
    return null;
  }
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getAuthToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

const USER_DATA_CACHE_KEYS = [
  "vibe_quiz_saved_quizzes",
  "vibe_quiz_saved_results",
  "vibe_quiz_attempt_store",
  "vibe_quiz_active_store",
];

export function clearUserDataCaches(): void {
  if (typeof window === "undefined") return;
  for (const key of USER_DATA_CACHE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}

export function clearAllAuthAndDataCaches(): void {
  clearUserDataCaches();
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem("vibe_quiz_auth_session");
  } catch {
    // Ignore storage errors
  }
}
