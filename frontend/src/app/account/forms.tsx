"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { FormError, PasswordField, SubmitButton, TextField } from "@/components/auth/fields";
import { buttonClass, Hint } from "@/components/ds";
import { orcidUrl } from "@/lib/orcid/orcid";
import { OrcidButtonLink, OrcidIcon } from "@/components/auth/social-button";
import { PROVIDER_NAME, type Provider } from "@/lib/cloud/providers";
import { ProviderIcon } from "@/components/cloud/provider-icon";
import type { CloudStatus } from "@/lib/cloud/tokens";
import { changeEmail, changePassword, deleteAccount, disconnectCloud, saveProfile, unlinkOrcid, type FormState } from "./actions";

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

const ORCID_STATUS: Record<string, { kind: "ok" | "error"; text: string }> = {
  linked: { kind: "ok", text: "Your ORCID iD is linked." },
  taken: { kind: "error", text: "That ORCID iD is already linked to another ToProt account. Unlink it there first." },
  cancelled: { kind: "error", text: "ORCID sign-in was cancelled, so nothing was linked." },
  error: { kind: "error", text: "ORCID could not confirm your iD just now. Try again." },
  off: { kind: "error", text: "ORCID linking is not switched on for ToProt yet." },
};

/** Link a verified ORCID iD (by signing in to ORCID) or remove it. Shown beside your name on title pages you export. */
export function OrcidSection({ orcid, configured, status }: { orcid: string | null; configured: boolean; status?: string }) {
  const [state, action, pending] = useActionState(unlinkOrcid, initial);
  const note = status ? ORCID_STATUS[status] : undefined;
  const linked = state?.ok ? null : orcid;
  return (
    <Section id="orcid-title" title="ORCID iD" lead={linked ? <span className="inline-flex flex-wrap items-center gap-1.5">Linked: <OrcidIcon size={16} /><a href={orcidUrl(linked)} target="_blank" rel="noreferrer" className="break-all font-medium text-primary underline">{orcidUrl(linked)}</a></span> : "Link your ORCID iD to show it beside your name on title pages and author lists."}>
      <div className="flex max-w-md flex-col gap-3">
        {note && !state && (note.kind === "ok" ? <Done>{note.text}</Done> : <FormError>{note.text}</FormError>)}
        <FormError>{state?.error}</FormError>
        <Done>{state?.ok}</Done>
        {linked ? (
          <form action={action}><button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass("secondary")}>{pending ? "Removing..." : "Unlink ORCID iD"}</button></form>
        ) : configured ? (
          <div><OrcidButtonLink href="/account/orcid/start" className="w-full sm:w-auto">Link with ORCID</OrcidButtonLink></div>
        ) : (
          <p className="text-sm text-ink-soft">ORCID linking is not switched on yet.</p>
        )}
        <Hint>You sign in at orcid.org and ORCID tells ToProt your iD, so only your own iD can be linked. ToProt reads nothing else from your ORCID record.</Hint>
      </div>
    </Section>
  );
}

const CLOUD_STATUS: Record<string, { kind: "ok" | "error"; text: (name: string) => string }> = {
  connected: { kind: "ok", text: (n) => `${n} is connected.` },
  cancelled: { kind: "error", text: (n) => `${n} sign-in was cancelled, so nothing was connected.` },
  noscope: { kind: "error", text: (n) => `${n} was not connected because file access was not allowed. Connect again and leave file access ticked.` },
  nodb: { kind: "error", text: () => "Cloud connections need a database update that is not in place yet." },
  error: { kind: "error", text: (n) => `${n} could not be connected just now. Try again.` },
  off: { kind: "error", text: () => "That connection is not switched on for ToProt yet." },
};

/** Connect or disconnect Google Drive and OneDrive, used to bring files in and save files out. */
export function CloudSection({ connections, configured, status, statusProvider }: {
  connections: CloudStatus[]; configured: Record<Provider, boolean>; status?: string; statusProvider?: string;
}) {
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [gone, setGone] = useState<Provider[]>([]);
  const [pending, start] = useTransition();
  const note = status ? CLOUD_STATUS[status] : undefined;
  const noteName = statusProvider === "google" || statusProvider === "microsoft" ? PROVIDER_NAME[statusProvider] : "The connection";
  return (
    <Section id="cloud-title" title="Google Drive and OneDrive" lead="Connect to bring files into your projects and save exports to your own folders.">
      <div className="flex max-w-md flex-col gap-3">
        {note && !msg && (note.kind === "ok" ? <Done>{note.text(noteName)}</Done> : <FormError>{note.text(noteName)}</FormError>)}
        <FormError>{msg?.error}</FormError>
        <Done>{msg?.ok}</Done>
        <ul className="flex flex-col gap-2">
          {(["google", "microsoft"] as Provider[]).map((p) => {
            const c = gone.includes(p) ? undefined : connections.find((x) => x.provider === p);
            return (
              <li key={p} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink"><ProviderIcon provider={p} size={18} />{PROVIDER_NAME[p]}</p>
                  <p className="truncate text-xs text-ink-soft">
                    {c ? (c.status === "reconnect" ? "Access has ended. Connect again." : `Connected${c.email ? ` as ${c.email}` : ""}`) : configured[p] ? "Not connected" : "Not switched on yet"}
                  </p>
                </div>
                {c && c.status === "ok" ? (
                  <button type="button" disabled={pending} className={buttonClass("secondary")} onClick={() => start(async () => {
                    if (!window.confirm(`Disconnect ${PROVIDER_NAME[p]}? Files already in ToProt stay, and nothing in ${PROVIDER_NAME[p]} is deleted.`)) return;
                    const r = await disconnectCloud(p);
                    setMsg(r ?? null);
                    if (r?.ok) setGone((g) => [...g, p]);
                  })}>Disconnect</button>
                ) : configured[p] ? (
                  <a href={`/account/cloud/${p}/start`} className={buttonClass("secondary")}>{c ? "Connect again" : "Connect"}</a>
                ) : null}
              </li>
            );
          })}
        </ul>
        <Hint>Google Drive gives ToProt only the files you pick or the files ToProt saves for you, never the rest of your Drive. OneDrive has no such narrow permission, so ToProt asks for access to your files but only opens the ones you pick or the ones it saved. Some universities ask an IT admin to approve outside apps first. Disconnecting removes ToProt&apos;s access; nothing in your Drive or OneDrive is deleted.</Hint>
      </div>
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
