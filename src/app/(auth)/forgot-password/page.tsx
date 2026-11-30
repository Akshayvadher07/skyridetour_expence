"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, LockKeyhole, MapPin } from "lucide-react";

type Stage = "verify" | "password" | "complete";

const fieldClass = (invalid = false, withToggle = false) => [
  "w-full rounded-xl border bg-white/[0.08] px-4 py-2.5 text-sm text-white",
  "outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]",
  "placeholder:text-white/25",
  withToggle ? "pr-11" : "",
  invalid ? "border-red-400/60" : "border-white/10",
].join(" ");

export default function ForgotPasswordPage() {
  const [stage, setStage] = useState<Stage>("verify");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const verifyAccount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/password-reset/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, phone }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Account details could not be verified.");
        return;
      }
      setStage("password");
      setNotice("Account verified. Choose a new password to continue.");
    } catch {
      setError("Password reset is temporarily unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const updatePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError("Password must be 72 bytes or fewer.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/password-reset/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Unable to update your password. Verify your account again.");
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setStage("complete");
      setNotice("Your password has been updated. Sign in with your new password.");
    } catch {
      setError("Password reset is temporarily unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4">
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 text-center"
      >
        <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)]">
          <MapPin className="h-6 w-6 text-[var(--primary-foreground)]" />
        </div>
        <h1 className="text-2xl font-bold text-white">
          SkyRide<span className="text-[var(--primary)]">Tour</span>
        </h1>
        <p className="mt-1 text-sm text-white/50">Secure account recovery</p>
      </motion.header>

      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
        className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl sm:p-8"
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[var(--primary)]">
            {stage === "complete" ? <CheckCircle2 className="h-5 w-5" /> : <LockKeyhole className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="text-lg font-semibold text-white">
              {stage === "verify" ? "Forgot password" : stage === "password" ? "Create a new password" : "Password updated"}
            </h2>
            <p className="text-xs text-white/45">
              {stage === "verify" ? "Verify your account with your registered details." : stage === "password" ? "Choose a strong password for your account." : "Your account is ready to use again."}
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 flex gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div role="status" className="mb-4 flex gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {stage === "verify" && (
          <form onSubmit={verifyAccount} className="space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-white/70">Registered email address</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={fieldClass()}
              />
            </div>
            <div>
              <label htmlFor="phone" className="mb-1.5 block text-sm font-medium text-white/70">Registered phone number</label>
              <input
                id="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className={fieldClass()}
              />
            </div>
            <button type="submit" disabled={loading || !email.trim() || !phone.trim()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] shadow-lg transition hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60">
              {loading ? <><Loader2 className="h-4 w-4 animate-spin" />Verifying…</> : "Verify Account"}
            </button>
          </form>
        )}

        {stage === "password" && (
          <form onSubmit={updatePassword} className="space-y-4" noValidate>
            <div>
              <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium text-white/70">New password</label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={fieldClass(false, true)}
                />
                <button type="button" onClick={() => setShowPasswords((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-white/40 hover:text-white" aria-label={showPasswords ? "Hide password" : "Show password"}>
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-white/40">Use at least 8 characters (up to 72 bytes).</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-white/70">Confirm new password</label>
              <input
                id="confirm-password"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className={fieldClass()}
              />
            </div>
            <button type="submit" disabled={loading || !password || !confirmPassword} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] shadow-lg transition hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60">
              {loading ? <><Loader2 className="h-4 w-4 animate-spin" />Updating…</> : "Update Password"}
            </button>
          </form>
        )}

        {stage === "complete" && (
          <Link href="/login" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] shadow-lg transition hover:bg-[var(--primary-hover)]">
            Return to sign in
          </Link>
        )}
      </motion.section>

      {stage !== "complete" && (
        <p className="mt-5 text-center text-sm text-white/55">
          <Link href="/login" className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
          </Link>
        </p>
      )}
    </div>
  );
}
