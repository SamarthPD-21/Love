import api from "./api";
import { disconnectSocket, refreshSocketToken } from "./socket";
import type { AuthResponse, LoginPayload, RegisterPayload, User } from "@/types";

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/login", payload);
  if (typeof window !== "undefined") {
    localStorage.setItem("home-token", data.token);
    localStorage.setItem("home-user", JSON.stringify(data.user));
  }
  return data;
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/register", payload);
  if (typeof window !== "undefined") {
    localStorage.setItem("home-token", data.token);
    localStorage.setItem("home-user", JSON.stringify(data.user));
  }
  return data;
}

export async function generateInvite(): Promise<{ inviteCode: string }> {
  const { data } = await api.post<{ inviteCode: string }>("/auth/invite");
  return data;
}

export async function registerCreator(payload: Omit<RegisterPayload, "inviteCode">): Promise<AuthResponse & { inviteCode: string }> {
  const { data } = await api.post<AuthResponse & { inviteCode: string }>("/auth/invite", payload);
  if (typeof window !== "undefined") {
    localStorage.setItem("home-token", data.token);
    localStorage.setItem("home-user", JSON.stringify(data.user));
  }
  return data;
}

export async function getCurrentUser(): Promise<User> {
  const { data } = await api.get<User>("/auth/me");
  return data;
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem("home-user");
  if (!stored) return null;
  try {
    return JSON.parse(stored) as User;
  } catch {
    return null;
  }
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("home-token");
}

export function logout(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem("home-token");
    localStorage.removeItem("home-user");
    disconnectSocket();
    window.location.href = "/login";
  }
}

export function isAuthenticated(): boolean {
  return !!getStoredToken();
}

export async function changePassword(payload: { currentPassword: string; newPassword: string }): Promise<void> {
  // Changing the password signs out every session; the reply carries a new token for this one.
  const { data } = await api.put<{ message: string; token: string }>("/auth/password", payload);
  if (typeof window !== "undefined") {
    localStorage.setItem("home-token", data.token);
    refreshSocketToken(data.token);
  }
}

export async function createPartnerResetCode(): Promise<{ code: string; partnerEmail: string; expiresAt: string }> {
  const { data } = await api.post<{ code: string; partnerEmail: string; expiresAt: string }>("/auth/partner-reset-code");
  return data;
}

export async function resetPassword(payload: { email: string; code: string; newPassword: string }): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/reset-password", payload);
  if (typeof window !== "undefined") {
    localStorage.setItem("home-token", data.token);
    localStorage.setItem("home-user", JSON.stringify(data.user));
  }
  return data;
}

export async function requestPasswordReset(email: string): Promise<string> {
  const { data } = await api.post<{ message: string }>("/auth/forgot-password", { email });
  return data.message;
}
