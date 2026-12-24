"use client";

import { useActionState } from "react";
import { FormError, SubmitButton, TextField } from "@/components/auth/fields";
import { sendEmailConfirmation, type AddEmailState } from "./actions";

export function AddEmailForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(sendEmailConfirmation, undefined as AddEmailState);
  if (state?.sent) {
    return <p role="status" className="text-sm text-ink">We sent a link to <span className="break-all font-medium">{state.sent}</span>. Open it on this device while signed in, and your email is added.</p>;
  }
  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <TextField label="Your email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} />
      <FormError>{state?.error}</FormError>
      <div><SubmitButton pending={pending} pendingLabel="Sending...">Send confirmation link</SubmitButton></div>
    </form>
  );
}
