"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { EmailOtpType } from "@supabase/supabase-js";
import { takeReturnPath } from "@/app/auth/actions";

const LABELS: Partial<Record<EmailOtpType, { title: string; button: string; onSuccess: string }>> = {
  recovery: {
    title: "Confirm it's you, then choose a new password.",
    button: "Confirm password reset",
    onSuccess: "/reset-password",
  },
  signup: {
    title: "Confirm your email to finish creating your account.",
    button: "Confirm email",
    onSuccess: "/",
  },
  email_change: {
    title: "Confirm your new email address.",
    button: "Confirm new email",
    onSuccess: "/",
  },
};

export function ConfirmForm({ tokenHash, type }: { tokenHash: string; type: EmailOtpType }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = LABELS[type] ?? { title: "Confirm to continue.", button: "Confirm", onSuccess: "/" };

  async function handleClick() {
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      setError(error.message);
      setPending(false);
    } else {
      // A new account goes back to where the person was when they signed up (for example the Literature Explorer), if this browser knows.
      const back = type === "signup" ? await takeReturnPath().catch(() => null) : null;
      router.push(back ?? copy.onSuccess);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-navy/65">{copy.title}</p>
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        className="rounded-lg bg-cobalt py-2.5 text-sm font-medium text-white transition-colors hover:bg-cobalt-dark disabled:opacity-50"
      >
        {pending ? "Confirming..." : copy.button}
      </button>
      {error && (
        <p className="text-sm text-red-600">
          {error} — this link may have already been used or expired.{" "}
          {type === "recovery" ? (
            <>
              Request a new one from the{" "}
              <a href="/forgot-password" className="font-medium underline">
                forgot password
              </a>{" "}
              page.
            </>
          ) : type === "signup" ? (
            <>
              Try{" "}
              <a href="/register" className="font-medium underline">
                registering
              </a>{" "}
              again.
            </>
          ) : (
            <>Request a new link and use it within the hour.</>
          )}
        </p>
      )}
    </div>
  );
}
