import { create } from "zustand";
import type { User } from "@/types";
import { getStoredUser, getStoredToken } from "@/lib/auth";
import { accountOf, dropAccountState, endSession } from "@/lib/session";
import { refreshSocketToken } from "@/lib/socket";

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  setAuth: (user: User, token: string) => void;
  setUser: (user: User) => void;
  clearAuth: () => void;
  initialize: () => void;
  /** Catches up with a sign-in or sign-out made in another tab. */
  followStoredSession: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: true,

  setAuth: (user, token) => {
    if (typeof window !== "undefined") {
      if (get().user?._id !== user._id) dropAccountState();
      // The user goes first, so a tab that reacts to the token finds both.
      localStorage.setItem("home-user", JSON.stringify(user));
      localStorage.setItem("home-token", token);
    }
    set({ user, token, isAuthenticated: true, isLoading: false });
  },

  setUser: (user) => {
    // An answer that arrives after someone else signed in belongs to nobody here.
    if (get().user?._id !== user._id || accountOf(getStoredToken()) !== user._id) return;
    if (typeof window !== "undefined") {
      localStorage.setItem("home-user", JSON.stringify(user));
    }
    set({ user });
  },

  clearAuth: () => {
    if (typeof window !== "undefined") endSession();
    set({ user: null, token: null, isAuthenticated: false, isLoading: false });
  },

  initialize: () => {
    const user = getStoredUser();
    const token = getStoredToken();
    if (user && token && accountOf(token) === user._id) {
      set({ user, token, isAuthenticated: true, isLoading: false });
    } else {
      // A stored user from another account is not trusted: sign out, so the next sign-in starts clean.
      if (user && token) endSession();
      set({ isLoading: false });
    }
  },

  followStoredSession: () => {
    const token = getStoredToken();
    const next = accountOf(token);
    const current = get().user?._id ?? null;
    if (token && current && next === current) {
      // Same account with a new token (the password changed): carry on.
      set({ token });
      refreshSocketToken(token);
      return;
    }
    if (current === next) return;
    if (!current && window.location.pathname !== "/login") return;
    // Show the loading screen, not the old account's pages, while the new one loads.
    set({ user: null, token: null, isAuthenticated: false, isLoading: true });
    dropAccountState();
    window.location.replace(next ? "/" : "/login");
  },
}));
