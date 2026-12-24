"use client";

import { useState } from "react";
import { KeyRound, Loader2, Copy, Check, LifeBuoy } from "lucide-react";
import { changePassword, createPartnerResetCode, requestPasswordReset } from "@/lib/auth";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

const inputClass =
  "w-full px-4 py-2.5 rounded-xl text-sm bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200";
const primaryButtonClass =
  "w-full py-2.5 rounded-xl font-semibold text-xs bg-primary hover:bg-primary-hover text-primary-foreground disabled:opacity-60 transition-all cursor-pointer shadow-md hover:shadow-lg active:scale-[0.98]";
const errorClass =
  "text-xs text-rose-500 font-semibold bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30";

export function SecuritySettings({
  hasPartner,
  partnerName,
}: {
  hasPartner: boolean;
  partnerName: string;
}) {
  const showToast = useToastStore((s) => s.showToast);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const email = useAuthStore((s) => s.user?.email);
  const [sendingLink, setSendingLink] = useState(false);
  const [linkNotice, setLinkNotice] = useState("");

  const [resetCode, setResetCode] = useState<{ code: string; partnerEmail: string; expiresAt: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [resetError, setResetError] = useState("");
  const [copied, setCopied] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("New passwords don't match");
      return;
    }
    setSaving(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast("Password updated! Other devices are signed out.", "success");
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Failed to update password");
    } finally {
      setSaving(false);
    }
  };

  const handleForgotCurrent = async () => {
    if (!email) return;
    setError("");
    setLinkNotice("");
    setSendingLink(true);
    try {
      await requestPasswordReset(email);
      setLinkNotice(`A reset link is on its way to ${email}. It works once, for 30 minutes.`);
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Couldn't send the reset email");
    } finally {
      setSendingLink(false);
    }
  };

  const handleGenerateCode = async () => {
    setResetError("");
    setGenerating(true);
    try {
      setResetCode(await createPartnerResetCode());
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setResetError(err.response?.data?.error || "Failed to create reset code");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = () => {
    if (!resetCode) return;
    navigator.clipboard.writeText(resetCode.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      {/* Change password */}
      <div className="bg-card/80 border border-border/50 backdrop-blur-md rounded-3xl p-6 shadow-xl space-y-4">
        <h3 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-primary" /> Change Password
        </h3>

        <form onSubmit={handleChangePassword} className="space-y-3">
          <input
            type="password"
            required
            autoComplete="current-password"
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputClass}
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            placeholder="New password (min 6 characters)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputClass}
          />
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={inputClass}
          />

          {error && <p className={errorClass}>{error}</p>}

          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Saving...
              </span>
            ) : (
              "Update Password"
            )}
          </button>

          <button
            type="button"
            onClick={handleForgotCurrent}
            disabled={sendingLink || !email}
            className="w-full py-2 text-xs font-semibold text-muted-foreground hover:text-primary disabled:opacity-60 transition-colors cursor-pointer"
          >
            {sendingLink ? "Sending..." : "Forgot your current password? Email me a link"}
          </button>
          {linkNotice && (
            <p role="status" className="text-xs text-foreground text-center">
              {linkNotice}
            </p>
          )}
        </form>
      </div>

      {/* Partner password recovery */}
      {hasPartner && (
        <div className="bg-card/80 border border-border/50 backdrop-blur-md rounded-3xl p-6 shadow-xl space-y-4">
          <h3 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-primary" /> Help {partnerName || "Partner"} Sign In
          </h3>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            If {partnerName || "your partner"} forgot their password, generate a one-time code and send it to them.
            They can use it under <span className="font-semibold">Forgot password?</span> on the sign-in page.
          </p>

          {resetCode ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-background border border-border font-mono">
                <span className="flex-1 text-base font-bold text-primary tracking-[0.2em] text-center select-all">
                  {resetCode.code}
                </span>
                <button
                  onClick={handleCopy}
                  className={cn(
                    "p-2 rounded-xl transition-all cursor-pointer",
                    copied ? "bg-emerald-50 text-emerald-500" : "bg-card border border-border"
                  )}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                For {resetCode.partnerEmail} · expires at {format(new Date(resetCode.expiresAt), "h:mm a")} · works once
              </p>
            </div>
          ) : (
            <button onClick={handleGenerateCode} disabled={generating} className={primaryButtonClass}>
              {generating ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Generating...
                </span>
              ) : (
                "Generate Reset Code"
              )}
            </button>
          )}

          {resetError && <p className={errorClass}>{resetError}</p>}
        </div>
      )}
    </>
  );
}
