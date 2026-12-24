"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { ThemeProvider } from "next-themes";
import { useEffect } from "react";
import { queryClient } from "@/lib/queryClient";
import { useAuthStore } from "@/stores/useAuthStore";

import { ToastContainer } from "@/components/ui/ToastContainer";

if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].includes("Encountered a script tag")) return;
    originalError.apply(console, args);
  };
}

function AuthInitializer({ children }: { children: React.ReactNode }) {
  const initialize = useAuthStore((s) => s.initialize);
  const followStoredSession = useAuthStore((s) => s.followStoredSession);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      // A null key means storage was cleared.
      if (event.key === "home-token" || event.key === null) followStoredSession();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [followStoredSession]);

  useEffect(() => {
    initialize();
    
    // Inject the correct socket/server URL so the Chrome extension reads it instantly
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
    const socketUrl = apiBase.replace(/\/api\/?$/, "");
    document.body.setAttribute("data-socket-url", socketUrl);

    // Sends visits to the site's other address when this one is down.
    if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, [initialize]);

  return <>{children}</>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem={true}
      disableTransitionOnChange={true}
    >
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="user">
          <AuthInitializer>
            {children}
            <ToastContainer />
          </AuthInitializer>
        </MotionConfig>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
