"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";

export default function AuthCallbackPage() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get("token");
    const providerError = params.get("error");
    window.history.replaceState(null, "", window.location.pathname);

    if (!token) {
      setError(providerError
        ? "Sign-in wasn’t completed. You can try again or use your email."
        : "We couldn’t find the sign-in response. Please try again.");
      return;
    }

    fetch("/api/cloudhike/auth/social-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        if (!response.ok) {
          const result = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(result?.error || "Unable to complete sign-in.");
        }
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: "appforge-cloudhike-auth-complete" }, window.location.origin);
          window.close();
          return;
        }
        router.replace("/");
        router.refresh();
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Unable to complete sign-in. Please try again.");
      });
  }, [router]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#fcfbff] px-6 text-center text-[#292a30]">
      <div className="mb-4 grid size-12 place-items-center rounded-[15px] bg-[#f0eeff] text-[#665ddd]"><Sparkles size={21} /></div>
      {error ? <><h1 className="text-xl font-bold">Couldn’t sign you in</h1><p role="alert" className="mt-2 max-w-sm text-sm text-[#777985]">{error}</p><a className="mt-5 rounded-lg bg-[#635bdf] px-4 py-2.5 text-sm font-semibold text-white" href="/">Return to AppForge</a></> : <><LoaderCircle size={20} className="animate-spin text-[#635bdf]" /><p className="mt-3 text-sm text-[#777985]">Finishing your sign-in…</p></>}
    </main>
  );
}
