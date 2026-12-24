"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { resetPassword } from "@/lib/auth";
import { Logo } from "@/components/ui/Logo";
import { useAuthStore } from "@/stores/useAuthStore";

const inputClass =
  "w-full pl-10 pr-12 py-3 rounded-xl text-sm bg-muted/30 border border-border text-foreground transition-all duration-200 focus:border-primary focus:ring-1 focus:ring-primary focus:bg-background";

export function ResetPasswordForm({ email, token }: { email: string; token: string }) {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const linkIsValid = !!email && !!token;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords don't match");
      return;
    }
    setIsLoading(true);
    try {
      const data = await resetPassword({ email, code: token, newPassword: password });
      setAuth(data.user, data.token);
      router.push("/");
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || err.message || "Could not reset password");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="text-center mb-6">
        <Logo className="mb-4 inline-block h-16 w-16" />
        <h1 className="text-3xl font-bold tracking-tight text-foreground font-display">Choose a new password</h1>
        {linkIsValid && <p className="mt-2 text-sm text-muted-foreground">for {email}</p>}
      </div>

      <div className="glass rounded-3xl p-6 sm:p-8 space-y-4">
        {!linkIsValid ? (
          <div className="space-y-4 text-center">
            <p className="text-sm text-muted-foreground">
              This reset link is incomplete. Open the link from your email again, or request a new one.
            </p>
            <Link href="/forgot-password" className="inline-block w-full btn-primary">
              Request a New Link
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="reset-1" className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50" />
                <input
                  id="reset-1"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-0 flex h-[44px] w-[44px] items-center justify-center top-1/2 -translate-y-1/2 text-muted-foreground/50 hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reset-2" className="text-[10px] font-bold text-foreground/70 uppercase tracking-wider">Confirm Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50" />
                <input
                  id="reset-2"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Type it again"
                  className={inputClass}
                />
              </div>
            </div>

            {error && (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-xs text-rose-500 font-semibold text-center bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30">
                {error}
              </motion.p>
            )}

            <button type="submit" disabled={isLoading} className="w-full btn-primary mt-2">
              {isLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </span>
              ) : (
                "Save & Come Home ❤️"
              )}
            </button>

            <div className="flex justify-center gap-6 pt-2">
              <Link href="/forgot-password" className="inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-muted-foreground hover:text-primary transition-colors">
                Request a new link
              </Link>
              <Link href="/login" className="inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-muted-foreground hover:text-primary transition-colors">
                ← Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
