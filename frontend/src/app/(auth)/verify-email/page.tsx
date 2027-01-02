"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { MailCheck, RefreshCw, CheckCircle2, AlertCircle, ArrowRight } from "lucide-react";
import { verifyEmailSchema, VerifyEmailInput } from "@/lib/validations/auth";
import { getApiUrl, isExternalBackendConfigured } from "@/lib/api";
import { useAuthStore } from "@/features/auth/auth-store";
import { completeMockVerification } from "@/services/auth.service";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";

function VerifyEmailForm() {
  const searchParams = useSearchParams();
  const { checkAuth } = useAuthStore();
  const paramEmail = (searchParams.get("email") || "").trim();
  const [pendingEmail, setPendingEmail] = React.useState("");
  const [manualEmail, setManualEmail] = React.useState("");

  React.useEffect(() => {
    if (paramEmail) return;
    try {
      const pending =
        localStorage.getItem("vibe_quiz_pending_verify_email") ||
        sessionStorage.getItem("vibe_quiz_pending_verify_email");
      if (pending) {
        queueMicrotask(() => setPendingEmail(pending));
      }
    } catch {
      // ignore
    }
  }, [paramEmail]);

  const resolvedEmail = (paramEmail || pendingEmail || manualEmail).trim().toLowerCase();
  const emailParam = resolvedEmail || "your email address";

  const [isLoading, setIsLoading] = React.useState(false);
  const [resendCooldown, setResendCooldown] = React.useState(30);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<VerifyEmailInput>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { code: "" },
  });

  // Countdown timer for resend
  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const onSubmit = async (data: VerifyEmailInput) => {
    if (!resolvedEmail) {
      setErrorMessage("Please enter the email address you signed up with.");
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      let verificationToken: string | undefined;
      if (typeof window !== "undefined") {
        try {
          const mapRaw = localStorage.getItem("vibe_quiz_verify_tokens");
          if (mapRaw) {
            const tokenMap = JSON.parse(mapRaw) as Record<string, string>;
            verificationToken = tokenMap[resolvedEmail];
          }
          if (!verificationToken) {
            verificationToken = sessionStorage.getItem("vibe_quiz_verify_token") || undefined;
          }
        } catch {
          // ignore
        }
      }

      const verifyRes = await fetch(getApiUrl("/api/auth/verify-code"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: resolvedEmail,
          code: data.code.replace(/\s+/g, "").trim(),
          verificationToken,
        }),
      });

      const payload = await verifyRes.json().catch(() => ({}));
      if (verifyRes.ok) {
        if (payload.user && payload.token && typeof window !== "undefined") {
          try {
            localStorage.setItem(
              "vibe_quiz_auth_session",
              JSON.stringify({
                user: payload.user,
                token: payload.token,
                isAuthenticated: true,
                isMock: false,
              })
            );
            localStorage.removeItem("vibe_quiz_pending_verify_email");
            sessionStorage.removeItem("vibe_quiz_pending_verify_email");
            sessionStorage.removeItem("vibe_quiz_verify_token");
          } catch {
            // ignore storage failure
          }
        } else if (!isExternalBackendConfigured()) {
          completeMockVerification(resolvedEmail);
        }
        await checkAuth();
        setSuccessMessage("Your email has been successfully verified! You can now access your dashboard.");
        return;
      }

      setErrorMessage(
        payload.detail || payload.error || "Invalid or expired code. Please check your inbox or click resend."
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to verify code right now. Please try again.";
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || !resolvedEmail) return;
    setResendCooldown(45);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const res = await fetch(getApiUrl("/api/auth/send-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resolvedEmail }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(payload.detail || payload.error || "Could not resend verification email.");
        return;
      }
      if (payload.verificationToken && typeof window !== "undefined") {
        try {
          const mapRaw = localStorage.getItem("vibe_quiz_verify_tokens");
          const tokenMap = mapRaw ? (JSON.parse(mapRaw) as Record<string, string>) : {};
          tokenMap[resolvedEmail] = payload.verificationToken;
          localStorage.setItem("vibe_quiz_verify_tokens", JSON.stringify(tokenMap));
          sessionStorage.setItem("vibe_quiz_verify_token", payload.verificationToken);
        } catch {
          // ignore
        }
      }
      setInfoMessage(`A new verification code has been dispatched to ${resolvedEmail}.`);
    } catch {
      setErrorMessage("Could not connect to email service. Please try again shortly.");
    }
  };

  return (
    <Card className="border-slate-200/90 shadow-lg">
      <CardHeader className="space-y-1.5 text-center">
        <div className="mx-auto w-10 h-10 rounded-xl bg-vibe-blue-light text-vibe-blue flex items-center justify-center mb-1">
          <MailCheck className="w-5 h-5" />
        </div>
        <CardTitle className="text-2xl font-bold font-heading text-slate-900">
          Verify Your Email
        </CardTitle>
        <CardDescription>
          We sent a 6-digit confirmation code to{" "}
          <span className="font-semibold text-slate-800">{emailParam}</span>.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {successMessage ? (
          <div className="space-y-4 py-2">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-emerald-900">
                Email Verified!
              </p>
              <p className="text-xs text-emerald-700 leading-relaxed">
                {successMessage}
              </p>
            </div>
            <Link href="/dashboard" className="block w-full">
              <Button variant="default" size="lg" className="w-full">
                Proceed to Dashboard
                <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </Link>
          </div>
        ) : (
          <>
            {infoMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {!paramEmail && !pendingEmail && (
                <div className="space-y-1.5">
                  <Label htmlFor="verifyEmailInput" required>
                    Account Email
                  </Label>
                  <Input
                    id="verifyEmailInput"
                    type="email"
                    placeholder="name@example.com"
                    value={manualEmail}
                    onChange={(e) => setManualEmail(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="code" required>
                  6-Digit Verification Code
                </Label>
                <Input
                  id="code"
                  type="text"
                  maxLength={6}
                  placeholder="123456"
                  className="text-center font-mono text-lg tracking-widest"
                  error={!!errors.code}
                  {...register("code")}
                />
                {errors.code && (
                  <p className="text-xs text-red-500 text-center">{errors.code.message}</p>
                )}
              </div>

              <Button
                type="submit"
                variant="default"
                size="lg"
                className="w-full text-base font-bold shadow-md shadow-primary-purple/20"
                isLoading={isLoading}
              >
                Verify & Continue
              </Button>
            </form>

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={handleResend}
                disabled={resendCooldown > 0}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-purple disabled:text-slate-400 hover:underline focus:outline-none"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {resendCooldown > 0
                    ? `Resend code in ${resendCooldown}s`
                    : "Resend verification code"}
                </span>
              </button>
            </div>
          </>
        )}
      </CardContent>

      <CardFooter className="justify-center border-t border-slate-100 pt-4">
        <Link
          href="/login"
          className="text-xs font-semibold text-slate-600 hover:text-primary-purple transition-colors"
        >
          Back to Sign In
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense
      fallback={
        <Card className="border-slate-200/90 shadow-lg p-8 text-center text-slate-500 text-sm">
          Loading verification...
        </Card>
      }
    >
      <VerifyEmailForm />
    </React.Suspense>
  );
}
