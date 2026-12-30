"use client";

import { create } from "zustand";
import { UserProfile } from "@/types/user";
import { authService, AuthSession } from "@/services/auth.service";
import { LoginInput, SignupInput } from "@/lib/validations/auth";
import { clearUserDataCaches } from "@/lib/api";
import { useAttemptStore } from "@/features/quiz-attempt/attempt-store";
import { useQuizStore } from "@/features/quiz-generation/quiz-store";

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
        clearUserDataCaches();
        useAttemptStore.getState().resetAttempt();
        useQuizStore.getState().resetDraft();
      }
      const { user } = await authService.signIn(credentials);
      if (!prevEmail) {
        // Clear any anonymous guest caches once authenticated to prevent cross-account bleed
        clearUserDataCaches();
        useAttemptStore.getState().resetAttempt();
        useQuizStore.getState().resetDraft();
      }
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
      clearUserDataCaches();
      useAttemptStore.getState().resetAttempt();
      useQuizStore.getState().resetDraft();
      const { user, token, requiresVerification } = await authService.signUp(data);
      const authenticated = Boolean(token) && !requiresVerification;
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
      clearUserDataCaches();
      useAttemptStore.getState().resetAttempt();
      useQuizStore.getState().resetDraft();
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },

  clearError: () => set({ error: null }),
}));
