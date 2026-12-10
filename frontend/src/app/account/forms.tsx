"use client";

import { useActionState, type ReactNode } from "react";
import { FormError, PasswordField, SubmitButton, TextField } from "@/components/auth/fields";
import { changeEmail, changePassword, deleteAccount, saveProfile, type FormState } from "./actions";

const initial: FormState = undefined;

function Section({ title, lead, children, tone = "default", id }: { title: string; lead?: ReactNode; children: ReactNode; tone?: "default" | "danger"; id: string }) {
  return (
    <section aria-labelledby={id} className={`rounded-card border bg-surface p-5 ${tone === "danger" ? "border-danger-line" : "border-line"}`}>
      <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
      {lead && <div className="mt-1 text-sm text-ink-soft">{lead}</div>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Done = ({ children }: { children?: string }) => (children ? <p role="status" className="text-sm text-ink-soft">{children}</p> : null);

export function ProfileForm({ fullName, institution }: { fullName: string; institution: string }) {
  const [state, action, pending] = useActionState(saveProfile, initial);
  return (
    <Section id="profile-title" title="Your details" lead="Shown to people you work with on shared projects.">
      <form action={action} className="flex max-w-md flex-col gap-4">
        <TextField label="Full name" name="full_name" autoComplete="name" required maxLength={200} defaultValue={fullName} />
        <TextField label="Institution" name="institution" autoComplete="organization" maxLength={200} defaultValue={institution} hint="Optional." />
        <FormError>{state?.error}</FormError>
        <Done>{state?.ok}</Done>
        <div><SubmitButton pending={pending} pendingLabel="Saving...">Save details</SubmitButton></div>
      </form>
    </Section>
  );
}

export function EmailForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(changeEmail, initial);
  return (
    <Section id="email-title" title="Email address" lead={<>You sign in with <span className="font-medium text-ink">{email}</span>.</>}>
      <form action={action} className="flex max-w-md flex-col gap-4">
        <TextField label="New email address" name="email" type="email" autoComplete="email" inputMode="email" required />
        <FormError>{state?.error}</FormError>
        <Done>{state?.ok}</Done>
        <div><SubmitButton pending={pending} pendingLabel="Sending...">Change email</SubmitButton></div>
      </form>
    </Section>
  );
}

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [state, action, pending] = useActionState(changePassword, initial);
  return (
    <Section id="password-title" title="Password"
      lead={hasPassword ? "Change the password you sign in with." : "You sign in with Google. You can also set a password, to sign in with your email address."}>
      <form action={action} className="flex max-w-md flex-col gap-4">
        {hasPassword && <PasswordField label="Current password" name="current_password" autoComplete="current-password" required />}
        <PasswordField label="New password" name="new_password" autoComplete="new-password" required minLength={8} maxLength={72} hint="At least 8 characters." />
        <PasswordField label="New password again" name="confirm_password" autoComplete="new-password" required minLength={8} maxLength={72} />
        <FormError>{state?.error}</FormError>
        <Done>{state?.ok}</Done>
        <div><SubmitButton pending={pending} pendingLabel="Saving...">{hasPassword ? "Change password" : "Set password"}</SubmitButton></div>
      </form>
    </Section>
  );
}

export function DeleteForm({ email, hasPassword, blockers, projects }: {
  email: string; hasPassword: boolean; blockers: string[]; projects: { id: string; title: string; members: number }[];
}) {
  const [state, action, pending] = useActionState(deleteAccount, initial);
  const shared = projects.filter((p) => p.members > 0);
  return (
    <Section id="delete-title" tone="danger" title="Delete your account"
      lead="This removes your account and cannot be undone. Download your data first if you want to keep a copy.">
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">
        <li>
          {projects.length === 0 ? "You do not own any projects." : `The ${projects.length === 1 ? "project" : `${projects.length} projects`} you own ${projects.length === 1 ? "is" : "are"} deleted, with their protocols, data and files.`}
          {shared.length > 0 && <span className="font-medium text-ink"> {shared.length === 1 ? "One of them is" : `${shared.length} of them are`} shared, and the people you share {shared.length === 1 ? "it" : "them"} with lose access: {shared.map((p) => p.title).join(", ")}.</span>}
        </li>
        <li>Your PDF library, AI assistant conversations, notifications and credits are deleted.</li>
        <li>On projects other people own, your comments and edits stay, without your name. Your approvals as a supervisor are removed.</li>
        <li>Records of payments are kept for our accounts, no longer linked to you.</li>
      </ul>
      {blockers.length > 0 ? (
        <div className="mt-4 rounded-control border border-line bg-hover px-3 py-2 text-sm text-ink">
          <p className="font-medium">Before you can delete your account:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      ) : (
        <form action={action} className="mt-4 flex max-w-md flex-col gap-4">
          <TextField label={<>Type <span className="font-mono">{email}</span> to confirm</>} name="confirm_email" type="text" autoComplete="off" spellCheck={false} required />
          {hasPassword
            ? <PasswordField label="Your password" name="password" autoComplete="current-password" required />
            : <p className="text-sm text-ink-soft">You sign in with Google, so you need to have signed in within the last 30 minutes. If not, sign out and in again first.</p>}
          <FormError>{state?.error}</FormError>
          <div><SubmitButton pending={pending} pendingLabel="Deleting...">Delete my account</SubmitButton></div>
        </form>
      )}
    </Section>
  );
}
