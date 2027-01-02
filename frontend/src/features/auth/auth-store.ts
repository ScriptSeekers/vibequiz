"use client";

import { create } from "zustand";
import { UserProfile } from "@/types/user";
import { authService, AuthSession } from "@/services/auth.service";
import { LoginInput, SignupInput } from "@/lib/validations/auth";
import {
  clearUserDataCaches,
  fetchWithRetry,
  getApiUrl,
  getAuthHeaders,
  getAuthToken,
  getScopedStorageKey,
  isExternalBackendConfigured,
} from "@/lib/api";
import { useAttemptStore } from "@/features/quiz-attempt/attempt-store";
import { useQuizStore } from "@/features/quiz-generation/quiz-store";

async function migrateGuestCachesToActiveAccount(): Promise<void> {
  if (typeof window === "undefined") return;
  const guestQuizKey = "vibe_quiz_saved_quizzes_guest";
  const guestResultKey = "vibe_quiz_saved_results_guest";
  const userQuizKey = getScopedStorageKey("vibe_quiz_saved_quizzes");
  const userResultKey = getScopedStorageKey("vibe_quiz_saved_results");

  let guestQuizzes: Record<string, Record<string, unknown>> = {};
  let guestResults: Record<string, Record<string, unknown>> = {};
  try {
    const rawQ = localStorage.getItem(guestQuizKey);
    const rawR = localStorage.getItem(guestResultKey);
    if (rawQ) guestQuizzes = JSON.parse(rawQ);
    if (rawR) guestResults = JSON.parse(rawR);
  } catch {
    return;
  }

  const quizItems = Object.values(guestQuizzes);
  const resultItems = Object.values(guestResults);
  if (quizItems.length === 0 && resultItems.length === 0) return;

  if (isExternalBackendConfigured() && getAuthToken()) {
    for (const q of quizItems) {
      try {
        await fetchWithRetry(getApiUrl("/api/quizzes"), {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(q),
        });
      } catch {
        // Keep in scoped cache below if sync temporarily fails
      }
    }
    for (const r of resultItems) {
      try {
        await fetchWithRetry(getApiUrl("/api/results"), {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(r),
        });
      } catch {
        // Keep in scoped cache below if sync temporarily fails
      }
    }
  }

  // Merge guest items into user's scoped localStorage cache so nothing disappears
  if (userQuizKey !== guestQuizKey) {
    try {
      const existingQ = JSON.parse(localStorage.getItem(userQuizKey) || "{}");
      localStorage.setItem(userQuizKey, JSON.stringify({ ...guestQuizzes, ...existingQ }));
      localStorage.removeItem(guestQuizKey);
    } catch {
      // ignore
    }
  }
  if (userResultKey !== guestResultKey) {
    try {
      const existingR = JSON.parse(localStorage.getItem(userResultKey) || "{}");
      localStorage.setItem(userResultKey, JSON.stringify({ ...guestResults, ...existingR }));
      localStorage.removeItem(guestResultKey);
    } catch {
      // ignore
    }
  }
}

interface AuthState {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isInitialized: boolean;
  error: string | null;

  checkAuth: () => Promise<AuthSession>;
  login: (credentials: LoginInput) => Promise<void>;
  signup: (data: SignupInput) => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  isInitialized: false,
  error: null,

  checkAuth: async () => {
    try {
      const session = await authService.getSession();
      if (session.isAuthenticated) {
        await migrateGuestCachesToActiveAccount();
      }
      set({
        user: session.user,
        isAuthenticated: session.isAuthenticated,
        isInitialized: true,
      });
      return session;
    } catch {
      set({ user: null, isAuthenticated: false, isInitialized: true });
      return { user: null, token: null, isAuthenticated: false, isMock: true };
    }
  },

  login: async (credentials: LoginInput) => {
    set({ isLoading: true, error: null });
    try {
      const prevEmail = useAuthStore.getState().user?.email?.trim().toLowerCase();
      const nextEmail = credentials.email.trim().toLowerCase();
      if (prevEmail && prevEmail !== nextEmail) {
        useAttemptStore.getState().resetAttempt();
        useQuizStore.getState().resetDraft();
      }
      const { user } = await authService.signIn(credentials);
      await migrateGuestCachesToActiveAccount();
      set({ user, isAuthenticated: true, isLoading: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to log in. Please check your credentials.";
      set({
        error: msg,
        isLoading: false,
      });
      throw err;
    }
  },

  signup: async (data: SignupInput) => {
    set({ isLoading: true, error: null });
    try {
      const prevEmail = useAuthStore.getState().user?.email?.trim().toLowerCase();
      if (prevEmail) {
        useAttemptStore.getState().resetAttempt();
        useQuizStore.getState().resetDraft();
      }
      const { user, token, requiresVerification } = await authService.signUp(data);
      const authenticated = Boolean(token) && !requiresVerification;
      if (authenticated) {
        await migrateGuestCachesToActiveAccount();
      }
      set({ user: authenticated ? user : null, isAuthenticated: authenticated, isLoading: false });
      return requiresVerification;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create account. Please try again.";
      set({
        error: msg,
        isLoading: false,
      });
      throw err;
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      await authService.signOut();
    } catch {
      // Proceed with local cleanup even if server signout fails
    } finally {
      if (isExternalBackendConfigured()) {
        clearUserDataCaches();
      }
      useAttemptStore.getState().resetAttempt();
      useQuizStore.getState().resetDraft();
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },

  clearError: () => set({ error: null }),
}));
