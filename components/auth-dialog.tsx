"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Check, Github, LoaderCircle, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type AuthUser = { id: string; name: string; email: string };
export type AuthResult = { user: AuthUser; credits: number };
export type AuthMode = "sign-in" | "sign-up";
export type SocialProvider = "google" | "github";

type AuthDialogProps = {
  open: boolean;
  mode: AuthMode;
  onOpenChange: (open: boolean) => void;
  onModeChange: (mode: AuthMode) => void;
  onAuthenticated: (result: AuthResult) => void;
  onSocialSignIn: (provider: SocialProvider) => boolean;
};

export function AuthDialog({
  open,
  mode,
  onOpenChange,
  onModeChange,
  onAuthenticated,
  onSocialSignIn,
}: AuthDialogProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const isSignUp = mode === "sign-up";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch(`/api/cloudhike/auth/${isSignUp ? "sign-up" : "sign-in"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isSignUp ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
          ? result.error
          : "We couldn’t sign you in. Please try again.";
        throw new Error(message);
      }
      if (!result || typeof result !== "object" || !("user" in result)) {
        throw new Error("The server returned an unexpected response.");
      }
      const authResult = result as AuthResult;
      if (!authResult.user?.id || !authResult.user?.email) {
        throw new Error("The server returned an incomplete account.");
      }
      onAuthenticated({
        user: authResult.user,
        credits: Number.isInteger(authResult.credits) ? authResult.credits : 0,
      });
      setName("");
      setEmail("");
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[430px] rounded-2xl border border-[#eceaf3] bg-white p-0 text-[#292a30] shadow-[0_24px_80px_rgba(32,28,66,.22)]">
        <div className="px-7 pb-7 pt-8 sm:px-9 sm:pb-9 sm:pt-9">
          <DialogHeader className="gap-0 text-center">
            <div className="mx-auto mb-4 grid size-12 place-items-center rounded-[15px] bg-[#f0eeff] text-[#665ddd]">
              <Sparkles size={21} />
            </div>
            <DialogTitle className="text-[23px] font-bold tracking-[-.7px] text-[#292a30]">
              {isSignUp ? "Your idea starts here." : "Welcome back."}
            </DialogTitle>
            <DialogDescription className="mt-2 text-[13px] leading-5 text-[#858691]">
              {isSignUp ? "Create your account and get 100 free credits to build with." : "Sign in to pick up where your next big idea left off."}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-6 grid grid-cols-2 rounded-lg bg-[#f6f6f9] p-1" aria-label="Choose authentication method">
            <button type="button" onClick={() => { setError(""); onModeChange("sign-in"); }} className={`rounded-md py-2 text-xs font-semibold transition ${!isSignUp ? "bg-white text-[#5149c9] shadow-sm" : "text-[#858691] hover:text-[#42434b]"}`}>Sign in</button>
            <button type="button" onClick={() => { setError(""); onModeChange("sign-up"); }} className={`rounded-md py-2 text-xs font-semibold transition ${isSignUp ? "bg-white text-[#5149c9] shadow-sm" : "text-[#858691] hover:text-[#42434b]"}`}>Create account</button>
          </div>

          {isSignUp && <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#e4f1e9] bg-[#f5fbf7] px-3 py-2.5 text-[11px] font-medium text-[#44815e]"><span className="grid size-5 place-items-center rounded-full bg-[#e4f3e9]"><Check size={12} /></span>100 free credits are added once when your account is created.</div>}

          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => { if (!onSocialSignIn("google")) setError("Allow pop-ups for AppForge, then try Google sign-in again."); }} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#e7e6ed] bg-white text-[11px] font-semibold text-[#44454d] transition hover:border-[#c9c6dc] hover:bg-[#fcfcfe]">
              <span className="font-bold text-[15px] text-[#4285f4]">G</span>Google
            </button>
            <button type="button" onClick={() => { if (!onSocialSignIn("github")) setError("Allow pop-ups for AppForge, then try GitHub sign-in again."); }} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#e7e6ed] bg-white text-[11px] font-semibold text-[#44454d] transition hover:border-[#c9c6dc] hover:bg-[#fcfcfe]">
              <Github size={16} />GitHub
            </button>
          </div>
          <div className="my-4 flex items-center gap-3 text-[9px] font-medium uppercase tracking-[1px] text-[#a0a0a8]"><span className="h-px flex-1 bg-[#efeff3]" />or continue with email<span className="h-px flex-1 bg-[#efeff3]" /></div>

          <form onSubmit={submit} className="space-y-3.5">
            {isSignUp && <div className="space-y-1.5"><label htmlFor="auth-name" className="text-[11px] font-semibold text-[#555660]">Your name</label><input id="auth-name" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" className="h-10 w-full rounded-lg border border-[#e7e6ed] bg-white px-3 text-[13px] outline-none placeholder:text-[#adaeb7] focus:border-[#aaa4f1] focus:ring-3 focus:ring-[#635bdf]/10" /></div>}
            <div className="space-y-1.5"><label htmlFor="auth-email" className="text-[11px] font-semibold text-[#555660]">Email address</label><input id="auth-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="h-10 w-full rounded-lg border border-[#e7e6ed] bg-white px-3 text-[13px] outline-none placeholder:text-[#adaeb7] focus:border-[#aaa4f1] focus:ring-3 focus:ring-[#635bdf]/10" /></div>
            <div className="space-y-1.5"><label htmlFor="auth-password" className="text-[11px] font-semibold text-[#555660]">Password</label><input id="auth-password" type="password" autoComplete={isSignUp ? "new-password" : "current-password"} required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" className="h-10 w-full rounded-lg border border-[#e7e6ed] bg-white px-3 text-[13px] outline-none placeholder:text-[#adaeb7] focus:border-[#aaa4f1] focus:ring-3 focus:ring-[#635bdf]/10" /></div>
            {error && <p role="alert" className="rounded-lg border border-[#f1d8d8] bg-[#fff7f7] px-3 py-2 text-[11px] leading-4 text-[#a54242]">{error}</p>}
            <button type="submit" disabled={loading} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#635bdf] text-[12px] font-semibold text-white shadow-[0_4px_10px_rgba(99,91,223,.2)] transition hover:bg-[#5149c9] disabled:cursor-wait disabled:opacity-65">
              {loading ? <><LoaderCircle size={15} className="animate-spin" />{isSignUp ? "Creating your account…" : "Signing you in…"}</> : <>{isSignUp ? "Create free account" : "Sign in to AppForge"}<ArrowRight size={15} /></>}
            </button>
          </form>
          <p className="mt-4 text-center text-[10px] leading-4 text-[#9a9aa3]">Your account is secured by CloudHike. We’ll never share your details.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
