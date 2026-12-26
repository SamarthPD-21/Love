"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Settings, Calendar, User, Link2, LogOut, Loader2, Copy, Check, Heart } from "lucide-react";
import { LoadError, Loading, useLoadStatus } from "@/components/ui/States";
import { Fields } from "@/components/ui/Fields";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { SecuritySettings } from "@/components/auth/SecuritySettings";

export default function SettingsPage() {
  const router = useRouter();
  const { user, setUser, clearAuth } = useAuthStore();
  const showToast = useToastStore((s) => s.showToast);

  const [loading, setLoading] = useState(true);
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [anniversary, setAnniversary] = useState("");
  const [relationshipStatus, setRelationshipStatus] = useState("pending");
  const [inviteCode, setInviteCode] = useState("");
  const [partnerName, setPartnerName] = useState("");
  /** The profile as it was loaded or last saved. */
  const [was, setWas] = useState({ name: "", avatar: "" });
  const [wasDate, setWasDate] = useState("");

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAnniversary, setSavingAnniversary] = useState(false);
  const [copied, setCopied] = useState(false);

  const [errorProfile, setErrorProfile] = useState("");
  const [errorAnniversary, setErrorAnniversary] = useState("");

  const load = useLoadStatus();

  const fetchDetails = async () => {
    try {
      const response = await api.get("/users/me");
      load.ok();
      if (response.data.user) {
        const u = response.data.user;
        setProfileName(u.name || "");
        setProfileAvatar(u.avatar || "");
        setWas({ name: u.name || "", avatar: u.avatar || "" });

        if (u.relationshipId) {
          const rel = u.relationshipId;
          setRelationshipStatus(rel.status || "pending");
          setInviteCode(rel.inviteCode || "");
          if (rel.startDate) {
            setAnniversary(format(new Date(rel.startDate), "yyyy-MM-dd"));
            setWasDate(format(new Date(rel.startDate), "yyyy-MM-dd"));
          }
        }

        if (u.partnerId) {
          setPartnerName(u.partnerId.name || "");
        }
      }
    } catch (err) {
      console.error("Failed to load settings details:", err);
      load.fail();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchDetails());
  }, []);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingAvatar(true);
    setErrorProfile("");
    const formData = new FormData();
    formData.append("files", file);

    try {
      const response = await api.post("/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (response.data?.urls?.[0]) {
        setProfileAvatar(response.data.urls[0]);
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setErrorProfile("Failed to upload avatar image");
      console.error(err);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim() || uploadingAvatar) return;
    // Only what changed here is sent, so a change made elsewhere is not undone.
    const changed = {
      ...(profileName !== was.name && { name: profileName }),
      ...(profileAvatar !== was.avatar && profileAvatar && { avatar: profileAvatar }),
    };
    if (Object.keys(changed).length === 0) return showToast("Profile updated successfully!", "success");
    setErrorProfile("");
    setSavingProfile(true);

    try {
      const response = await api.put("/users/me", changed);

      if (response.data.user) {
        setUser(response.data.user);
        setWas({ name: profileName, avatar: profileAvatar });
        showToast("Profile updated successfully!", "success");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setErrorProfile(err.response?.data?.error || "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdateAnniversary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!anniversary) return;
    // An untouched date is not sent, so one changed elsewhere is not undone.
    if (anniversary === wasDate) return showToast("Anniversary updated successfully!", "success");
    setErrorAnniversary("");
    setSavingAnniversary(true);

    try {
      const response = await api.put("/users/relationship", {
        startDate: anniversary,
      });

      if (response.data.relationship) {
        setWasDate(anniversary);
        showToast("Anniversary updated successfully!", "success");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setErrorAnniversary(err.response?.data?.error || "Failed to update anniversary");
    } finally {
      setSavingAnniversary(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLogout = () => {
    if (!confirm("Are you sure you want to log out?")) return;
    clearAuth();
    router.push("/login");
  };

  return (
    <div className="min-h-[calc(100dvh-6rem)] flex flex-col pb-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="type-title flex items-center gap-2">
          <Settings className="w-8 h-8 text-primary" /> Settings
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Customize your profile, anniversary dates, and connect your spaces ⚙️
        </p>
      </div>

      {loading ? (
        <Loading label="Loading settings" shape="form" count={3} className="grid grid-cols-1 lg:grid-cols-3 gap-8 max-w-5xl w-full" itemClassName="h-96" />
      ) : load.isLoadingError ? (
        <LoadError message="Couldn't load your settings." onRetry={() => { setLoading(true); fetchDetails(); }} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start max-w-5xl w-full">
          {/* Column 1: Profile settings */}
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm space-y-6">
            <h3 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
              <User className="w-4 h-4 text-primary" /> Profile Details
            </h3>

            <form onSubmit={handleUpdateProfile}>
              <Fields saving={savingProfile} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="settings-page-1" className="text-sm font-semibold text-muted-foreground">Your name</label>
                <input id="settings-page-1"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                />
              </div>

              <div className="space-y-3">
                <label className="text-sm font-semibold text-muted-foreground block">Profile photo</label>
                
                <div className="flex items-center gap-4">
                  {/* Photo Preview */}
                  <div className="w-16 h-16 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center overflow-hidden shrink-0">
                    {profileAvatar ? (
                      <img src={profileAvatar} alt="Avatar" className="w-full h-full object-cover" />
                    ) : (
                      <User className="w-8 h-8 text-primary" />
                    )}
                  </div>

                  {/* File input button */}
                  <div className="flex-1">
                    <label className="inline-block px-4 py-2.5 rounded-xl border border-border bg-background text-xs font-bold text-foreground cursor-pointer hover:bg-muted transition-colors">
                      {uploadingAvatar ? (
                        <span className="flex items-center gap-1.5">
                          <Loader2 className="w-4 h-4 animate-spin" /> Uploading...
                        </span>
                      ) : (
                        "Upload Photo 📸"
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={uploadingAvatar}
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </label>
                    <p className="text-xs text-muted-foreground mt-1.5">JPG, PNG, or GIF up to 5MB</p>
                  </div>
                </div>
              </div>

              {errorProfile && (
                <p className="text-xs text-primary font-semibold bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30">
                  {errorProfile}
                </p>
              )}

              <button
                type="submit"
                disabled={savingProfile || uploadingAvatar}
                className="btn-primary w-full"
              >
                {savingProfile ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                  </span>
                ) : (
                  "Update Profile"
                )}
              </button>
              </Fields>
            </form>
          </div>

          {/* Column 2: Anniversary settings */}
          <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm space-y-6">
            <h3 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary" /> Relationship Date
            </h3>

            <form onSubmit={handleUpdateAnniversary}>
              <Fields saving={savingAnniversary} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="settings-page-2" className="text-sm font-semibold text-muted-foreground">Anniversary date</label>
                <input id="settings-page-2"
                  type="date"
                  required
                  value={anniversary}
                  onChange={(e) => setAnniversary(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                />
              </div>

              {errorAnniversary && (
                <p className="text-xs text-primary font-semibold bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30">
                  {errorAnniversary}
                </p>
              )}

              <button
                type="submit"
                disabled={savingAnniversary}
                className="btn-primary w-full"
              >
                {savingAnniversary ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                  </span>
                ) : (
                  "Update Anniversary"
                )}
              </button>
              </Fields>
            </form>
          </div>

          {/* Column 3: Partner Connection / Logout */}
          <div className="space-y-6">
            {/* Connection status */}
            <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
                <Link2 className="w-4 h-4 text-primary" /> Connection Status
              </h3>

              {relationshipStatus === "active" ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 text-emerald-800 dark:text-emerald-400 text-xs font-semibold">
                    <Heart className="w-4 h-4 fill-emerald-500 text-emerald-500" />
                    <span>Connected with {partnerName || "Partner"}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    You have established a private, secure digital space with each other. Happy journaling!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="py-2 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 text-amber-800 dark:text-amber-400 text-xs font-semibold">
                    <span>Waiting for partner...</span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-muted-foreground">Share this code</label>
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-background border border-border font-mono">
                      <span className="flex-1 text-sm font-bold text-primary tracking-wider text-center select-all">{inviteCode}</span>
                      <button
                        onClick={handleCopyCode}
                        className={cn(
                          "rounded-xl transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center",
                          copied ? "bg-emerald-50 text-emerald-500" : "bg-card border border-border"
                        )}
                      >
                        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <SecuritySettings hasPartner={relationshipStatus === "active"} partnerName={partnerName} />

            {/* Logout panel */}
            <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm">
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30 text-rose-700 dark:text-rose-400 text-xs font-bold hover:bg-rose-100/50 transition-all cursor-pointer active:scale-[0.98]"
              >
                <LogOut className="w-4.5 h-4.5" />
                Sign Out from Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
