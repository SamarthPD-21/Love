"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/useAuthStore";
import { AppShell } from "@/components/layout/AppShell";

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuthStore();

  useEffect(() => {
    // If auth state initialization is done and user is not authenticated, redirect to login
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading) {
    return (
      <div role="status" className="loading-area flex min-h-dvh bg-background">
        <span className="sr-only">Loading session</span>
        <div aria-hidden="true" className="hidden w-[280px] shrink-0 border-r border-border bg-card lg:block" />
        <div aria-hidden="true" className="min-w-0 flex-1">
          <div className="h-[68px] border-b border-border/10" />
          <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 lg:px-8">
            <div className="loading-shape h-64 rounded-3xl" />
            <div className="loading-shape h-32 rounded-2xl" />
          </div>
        </div>
        <div aria-hidden="true" className="fixed inset-x-0 bottom-0 h-[68px] border-t border-border bg-card lg:hidden" />
      </div>
    );
  }

  // If not authenticated, render nothing while redirecting
  if (!isAuthenticated) {
    return null;
  }

  // If authenticated, render app shell
  return <AppShell>{children}</AppShell>;
}
