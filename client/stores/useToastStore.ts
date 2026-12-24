import { create } from "zustand";

export interface Toast {
  id: string;
  message: string;
  type: "success" | "error" | "info" | "celebration" | "hug";
  emoji?: string;
}

interface ToastStore {
  toasts: Toast[];
  showToast: (message: string, type?: Toast["type"], emoji?: string) => void;
  dismissToast: (id: string) => void;
}

// Hugs that arrive close together share one toast, which stays 3s after the latest.
let hugTimer: ReturnType<typeof setTimeout> | undefined;

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  showToast: (message, type = "success", emoji) => {
    const id = type === "hug" ? "hug" : Math.random().toString(36).substring(2, 9);
    set((state) => ({
      toasts: state.toasts.some((t) => t.id === id)
        ? state.toasts.map((t) => (t.id === id ? { id, message, type, emoji } : t))
        : [...state.toasts, { id, message, type, emoji }],
    }));
    
    // Auto dismiss after 3.5 seconds (celebration toasts linger a bit longer).
    const delay = type === "celebration" ? 5000 : type === "hug" ? 3000 : 3500;
    if (type === "hug") clearTimeout(hugTimer);
    const timer = setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, delay);
    if (type === "hug") hugTimer = timer;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));
