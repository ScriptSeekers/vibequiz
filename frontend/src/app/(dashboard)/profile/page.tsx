"use client";

import * as React from "react";
import Link from "next/link";
import { useAuthStore } from "@/features/auth/auth-store";
import { getApiUrl, getAuthHeaders, isExternalBackendConfigured } from "@/lib/api";
import { User, CheckCircle2, LogIn, UserPlus } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function ProfilePage() {
  const { user, isAuthenticated, checkAuth } = useAuthStore();

  if (!isAuthenticated || !user) {
    return (
      <div className="p-8 sm:p-12 text-center rounded-3xl bg-white border border-slate-200/80 shadow-xs space-y-5 max-w-xl mx-auto my-8">
        <div className="w-14 h-14 rounded-2xl bg-primary-purple-light text-primary-purple flex items-center justify-center mx-auto">
          <User className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h2 className="font-heading font-extrabold text-slate-900 text-xl sm:text-2xl">
            Sign In to Manage Your Profile
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            Create an account or sign in to customize your academic tier, preferred language, and study goals.
          </p>
        </div>
        <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link href="/login" className="w-full sm:w-auto">
            <Button variant="default" size="default" className="w-full sm:w-auto font-bold min-h-[44px]">
              <LogIn className="w-4 h-4 mr-1.5" />
              Sign In
            </Button>
          </Link>
          <Link href="/signup" className="w-full sm:w-auto">
            <Button variant="outline" size="default" className="w-full sm:w-auto min-h-[44px]">
              <UserPlus className="w-4 h-4 mr-1.5" />
              Create Account
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const profileKey = `${user.id}_${user.fullName || ""}_${user.educationLevel || ""}_${user.preferredLanguage || ""}_${user.bio || ""}`;

  return <ProfileForm key={profileKey} user={user} checkAuth={checkAuth} />;
}

function ProfileForm({
  user,
  checkAuth,
}: {
  user: NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
  checkAuth: () => Promise<unknown>;
}) {
  const [fullName, setFullName] = React.useState(
    user.fullName || user.email.split("@")[0] || ""
  );
  const email = user.email;
  const [educationLevel, setEducationLevel] = React.useState(user?.educationLevel || "undergraduate");
  const [preferredLanguage, setPreferredLanguage] = React.useState(user?.preferredLanguage || "english");
  const [bio, setBio] = React.useState(user?.bio || "");
  const [isSaved, setIsSaved] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaved(false);
    if (isExternalBackendConfigured()) {
      try {
        const res = await fetch(getApiUrl("/api/auth/profile"), {
          method: "PATCH",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            fullName,
            educationLevel,
            preferredLanguage,
            bio,
          }),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          setSaveError(payload.detail || "Could not save profile changes.");
          return;
        }
        await checkAuth();
      } catch {
        setSaveError("Unable to reach the backend server. Please try again.");
        return;
      }
    }
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-4xl mx-auto">
      {/* Title */}
      <div className="space-y-1 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2">
          <Badge variant="purple" size="sm">Account Settings</Badge>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-slate-900 tracking-tight">
          User Profile
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Manage your account information, academic level, and personal preferences.
        </p>
      </div>

      {saveError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs text-red-700 animate-in fade-in-50">
          <span className="font-semibold">{saveError}</span>
        </div>
      )}

      {isSaved && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-800 animate-in fade-in-50">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold">Profile changes updated successfully.</span>
        </div>
      )}

      {/* Profile Card */}
      <Card className="border-slate-200/90 shadow-xs">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg">Personal Details</CardTitle>
          <CardDescription>
            Update your profile and academic context for calibrated quiz generation.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Avatar & Info */}
            <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
              <div className="relative">
                <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-gradient-to-tr from-primary-purple via-vibe-blue to-vibe-pink flex items-center justify-center text-white font-extrabold text-2xl shadow-md">
                  {(fullName || "U").charAt(0).toUpperCase()}
                </div>
              </div>

              <div className="space-y-1">
                <h3 className="font-heading font-bold text-slate-900 text-lg">
                  {fullName || email}
                </h3>
                <p className="text-xs text-slate-500">{email}</p>
                <Badge variant="blue" size="sm" className="capitalize">
                  {user.role || "Member"}
                </Badge>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Full Name */}
              <div className="space-y-1.5">
                <Label htmlFor="fullName" required>
                  Full Name
                </Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your name"
                />
              </div>

              {/* Email */}
              <div className="space-y-1.5">
                <Label htmlFor="email" required>
                  Email Address
                </Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  disabled
                  className="bg-slate-50 text-slate-500 cursor-not-allowed"
                />
              </div>

              {/* Education Level */}
              <div className="space-y-1.5">
                <Label htmlFor="educationLevel">Default Education Tier</Label>
                <select
                  id="educationLevel"
                  value={educationLevel}
                  onChange={(e) => setEducationLevel(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-purple/20 min-h-[44px]"
                >
                  <option value="school">School (K-10)</option>
                  <option value="higher-secondary">Higher Secondary (11-12)</option>
                  <option value="undergraduate">Undergraduate (College)</option>
                  <option value="postgraduate">Postgraduate (University)</option>
                  <option value="professional">Professional / Licensure</option>
                </select>
              </div>

              {/* Preferred Language */}
              <div className="space-y-1.5">
                <Label htmlFor="preferredLanguage">Preferred Language</Label>
                <select
                  id="preferredLanguage"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-purple/20 min-h-[44px]"
                >
                  <option value="english">English</option>
                  <option value="hindi">Hindi (हिंदी)</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </div>
            </div>

            {/* Bio */}
            <div className="space-y-1.5">
              <Label htmlFor="bio">Academic Bio & Study Goals</Label>
              <textarea
                id="bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-purple/20"
                placeholder="Mention your target exams (e.g. UPSC, GATE, GRE, Finals)..."
              />
            </div>

            <Button type="submit" variant="default" size="lg" className="font-bold min-h-[44px]">
              Save Profile Changes
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
