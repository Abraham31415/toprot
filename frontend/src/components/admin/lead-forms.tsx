"use client";

import { useActionState } from "react";
import { addFactAction, countryRuleAction, deleteFactAction, importAction, saveSourceAction, statusAction, suppressAction, updateLeadAction } from "@/app/admin/leads/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { BASES, FACT_CATEGORIES, POSITIONS, SOURCE_KINDS, type Basis, type Position, type SourceKind } from "@/lib/leads/types";
import { Field, buttonCls, dangerButtonCls, inputCls } from "./ui";

// Forms for the lead engine. The server re-checks everything; these only collect the choices and show the server's answer.

function Result({ state }: { state: ActionResult | undefined }) {
  if (!state) return null;
  return <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>;
}
const secondaryCls = "h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary disabled:opacity-60";
const areaCls = "w-full rounded-control border border-line-strong bg-surface px-2.5 py-2 text-sm text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/25";

export type SourceOption = { id: string; name: string; kind: SourceKind; default_basis: Basis; terms_note: string; description: string };

export function SourceForm({ source }: { source?: SourceOption }) {
  const [state, action, pending] = useActionState(saveSourceAction, undefined);
  return (
    <form action={action} className="space-y-3">
      {source && <input type="hidden" name="id" value={source.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name"><input name="name" required maxLength={120} defaultValue={source?.name} className={inputCls} /></Field>
        <Field label="Kind">
          <select name="kind" defaultValue={source?.kind ?? "csv"} className={inputCls}>{Object.entries(SOURCE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Usual legal basis">
          <select name="default_basis" defaultValue={source?.default_basis ?? "consent"} className={inputCls}>{Object.entries(BASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
      </div>
      <Field label="How the contacts were obtained, and on what terms">
        <textarea name="terms_note" required minLength={10} maxLength={2000} rows={2} defaultValue={source?.terms_note} className={areaCls} />
      </Field>
      <Field label="Description (optional)"><input name="description" maxLength={2000} defaultValue={source?.description} className={inputCls} /></Field>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={buttonCls}>{source ? "Save source" : "Add source"}</button><Result state={state} /></div>
    </form>
  );
}

export function ImportForm({ sources }: { sources: SourceOption[] }) {
  const [state, action, pending] = useActionState(importAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Source">
          <select name="source" required className={inputCls}>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </Field>
        <Field label="Legal basis for rows that do not give one">
          <select name="basis" defaultValue="" className={inputCls}>
            <option value="">The source&rsquo;s usual basis</option>
            {Object.entries(BASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      <Field label="CSV file (up to 2 MB)"><input type="file" name="file" accept=".csv,text/csv" className="block w-full text-sm" /></Field>
      <Field label="Or paste the rows"><textarea name="csv" rows={5} className={`${areaCls} font-mono text-xs`} placeholder="email,full_name,institution,country,position,discipline" /></Field>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="lawful" required className="mt-0.5 h-4 w-4" />These contacts were obtained lawfully from this source, and the legal basis for contacting each one is recorded.</label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={buttonCls}>{pending ? "Importing…" : "Import"}</button><Result state={state} /></div>
    </form>
  );
}

export type LeadEdit = {
  id: string; full_name: string | null; institution: string | null; country: string | null; position: Position; discipline: string | null;
  research_interests: string | null; profile_url: string | null; lawful_basis: Basis; basis_evidence: string | null; consent_at: string | null; notes: string | null;
};

export function LeadEditForm({ lead }: { lead: LeadEdit }) {
  const [state, action, pending] = useActionState(updateLeadAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={lead.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name"><input name="full_name" maxLength={200} defaultValue={lead.full_name ?? ""} className={inputCls} /></Field>
        <Field label="Institution"><input name="institution" maxLength={300} defaultValue={lead.institution ?? ""} className={inputCls} /></Field>
        <Field label="Country code"><input name="country" maxLength={2} defaultValue={lead.country ?? ""} className={`${inputCls} uppercase`} /></Field>
        <Field label="Position">
          <select name="position" defaultValue={lead.position} className={inputCls}>{Object.entries(POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Discipline"><input name="discipline" maxLength={200} defaultValue={lead.discipline ?? ""} className={inputCls} /></Field>
        <Field label="Public profile link"><input name="profile_url" type="url" maxLength={1000} defaultValue={lead.profile_url ?? ""} className={inputCls} /></Field>
        <Field label="Legal basis">
          <select name="lawful_basis" defaultValue={lead.lawful_basis} className={inputCls}>{Object.entries(BASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Consent date"><input name="consent_at" type="date" defaultValue={lead.consent_at?.slice(0, 10) ?? ""} className={inputCls} /></Field>
      </div>
      <Field label="Evidence for the legal basis"><input name="basis_evidence" maxLength={1000} defaultValue={lead.basis_evidence ?? ""} className={inputCls} /></Field>
      <Field label="Research interests (as the source gives them)"><textarea name="research_interests" rows={2} maxLength={2000} defaultValue={lead.research_interests ?? ""} className={areaCls} /></Field>
      <Field label="Notes"><textarea name="notes" rows={2} maxLength={2000} defaultValue={lead.notes ?? ""} className={areaCls} /></Field>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={buttonCls}>Save</button><Result state={state} /></div>
    </form>
  );
}

export function AddFactForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(addFactAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="lead" value={leadId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kind">
          <select name="kind" defaultValue="verified" className={inputCls}><option value="verified">Verified: I checked the link</option><option value="reported">Reported: from the source, no link</option></select>
        </Field>
        <Field label="About">
          <select name="category" defaultValue="publication" className={inputCls}>{Object.entries(FACT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
      </div>
      <Field label="Fact"><input name="text" required maxLength={500} className={inputCls} /></Field>
      <Field label="Link to the page that shows it"><input name="source_url" type="url" maxLength={1000} className={inputCls} /></Field>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={secondaryCls}>Add fact</button><Result state={state} /></div>
    </form>
  );
}

export function DeleteFactButton({ factId }: { factId: string }) {
  const [state, action, pending] = useActionState(deleteFactAction, undefined);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="fact" value={factId} />
      <button type="submit" disabled={pending} className="text-xs font-medium text-danger-ink hover:underline">Remove</button>
      {state && !state.ok && <Result state={state} />}
    </form>
  );
}

export function StatusForm({ leadId, excluded }: { leadId: string; excluded: boolean }) {
  const [state, action, pending] = useActionState(statusAction, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={leadId} />
      <input type="hidden" name="status" value={excluded ? "active" : "excluded"} />
      {!excluded && <Field label="Why exclude"><input name="reason" required minLength={3} maxLength={500} className={inputCls} /></Field>}
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={excluded ? secondaryCls : dangerButtonCls}>{excluded ? "Include again" : "Exclude"}</button><Result state={state} /></div>
    </form>
  );
}

export function SuppressForm({ email, leadId }: { email?: string; leadId?: string }) {
  const [state, action, pending] = useActionState(suppressAction, undefined);
  return (
    <form action={action} className="space-y-2">
      {leadId && <input type="hidden" name="lead" value={leadId} />}
      {email ? <input type="hidden" name="email" value={email} /> : <Field label="Email"><input name="email" type="email" required className={inputCls} /></Field>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reason">
          <select name="reason" defaultValue="requested" className={inputCls}><option value="requested">They asked not to be contacted</option><option value="manual">Other</option></select>
        </Field>
        <Field label="Note (optional)"><input name="note" maxLength={500} className={inputCls} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={dangerButtonCls}>Suppress</button><Result state={state} /></div>
    </form>
  );
}

export function CountryRuleForm({ country, bases, note }: { country?: string; bases?: string[]; note?: string }) {
  const [state, action, pending] = useActionState(countryRuleAction, undefined);
  return (
    <form action={action} className="space-y-3">
      {country ? <input type="hidden" name="country" value={country} /> : <Field label="Country code"><input name="country" required maxLength={2} className={`${inputCls} w-24 uppercase`} /></Field>}
      <fieldset>
        <legend className="type-label">Outreach allowed on</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {Object.entries(BASES).map(([k, v]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" name="bases" value={k} defaultChecked={bases ? bases.includes(k) : k === "consent"} className="h-4 w-4" />{v}</label>)}
        </div>
      </fieldset>
      <Field label="Why (law or advice you relied on)"><input name="note" maxLength={1000} defaultValue={note ?? ""} className={inputCls} /></Field>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={pending} className={secondaryCls}>{country ? "Save" : "Add rule"}</button><Result state={state} /></div>
    </form>
  );
}
