"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { UGANDA_SITE_OPTIONS, type OptionGroup } from "@/lib/protocol/options";
import {
  REGIONS, allocateByFlow, cleanSites, countryList, regionOf, rorSearchUrl, siteFromRor, siteLabel, siteRegion, sitesSampleCheck, sitesText, type StudySite,
} from "@/lib/protocol/sites";
import { Hint } from "@/components/ds/hint";
import { ComboInput, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

const control = "min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60";
const empty = (): StudySite => ({ name: "" });

/**
 * The study's sites, worldwide (reorganisation plan, PR 9): searched in the Research Organization Registry or typed, each with its
 * country, city and planned sample size. Saved on its own, with the first site's name kept in the old single site field.
 */
export function StudySites({ version, studyId, readOnly, remembered = [] }: {
  version: ProtocolVersionRow; studyId: string; readOnly: boolean;
  /** Sites from the person's own earlier protocols, suggested again. */
  remembered?: StudySite[];
}) {
  const [sites, setSites] = useState<StudySite[]>(() => {
    const s = cleanSites(version.sites, version.site);
    return s.length ? s : [empty()];
  });
  const clean = cleanSites(sites);
  const patch = { site: clean[0]?.name || null, sites: clean };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update, snapshot } = useProtocolLive();
  const countries = useMemo(() => countryList(), []);

  useEffect(() => {
    const c = cleanSites(sites);
    update({ site: sitesText(c), sites: c });
  }, [sites, update]);

  const set = (i: number, p: Partial<StudySite>) => setSites((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...p } : s)));
  const check = sitesSampleCheck(clean, snapshot.calculated_sample_size);
  const first = clean[0];
  // Shares the study's sample size across the sites by their weekly patient flow, once every site has one.
  const allocation = clean.length === sites.length ? allocateByFlow(clean, snapshot.calculated_sample_size) : null;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <span className="text-sm font-medium text-navy/85">Study sites</span>
        <Hint className="mt-1">
          <p>Search the Research Organization Registry, a free worldwide list of hospitals, universities and institutes, or type a site that is not listed and choose its country. Your sites are suggested again in later projects.</p>
          <p>For more than one site, give each its planned sample size. The first site&apos;s country and region tell the AI where to look for local and regional figures.</p>
          <p>To share the sample size across sites in proportion to their patient numbers, give each site its expected eligible patients a week, then tap Share by patient flow. The protocol document shows the allocation as a table under Sampling procedure.</p>
        </Hint>
      </div>
      {sites.map((s, i) => (
        <SiteRow
          key={i}
          index={i}
          site={s}
          many={sites.length > 1}
          readOnly={readOnly}
          remembered={remembered}
          countries={countries}
          onChange={(p) => set(i, p)}
          onRemove={() => setSites((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : [empty()]))}
        />
      ))}
      {first?.country && (
        <label className="flex flex-wrap items-center gap-2 text-xs text-navy/70">
          <span>Region for local and regional figures</span>
          <select
            value={siteRegion(first)}
            disabled={readOnly}
            onChange={(e) => set(0, { region: e.target.value === regionOf(first.country) ? undefined : e.target.value })}
            className={`${control} py-1 text-xs`}
          >
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      )}
      {allocation && !readOnly && allocation.some((n, i) => clean[i]?.sample_size !== n) && (
        <button
          type="button"
          onClick={() => setSites(clean.map((site, i) => ({ ...site, sample_size: allocation[i] })))}
          className="self-start rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-navy/85 hover:bg-navy/5"
        >
          Share by patient flow ({snapshot.calculated_sample_size?.toLocaleString("en-GB")})
        </button>
      )}
      {check?.differs && (
        <p className="text-xs text-amber-800">The sites add up to {check.sum.toLocaleString("en-GB")}, but the sample size is {snapshot.calculated_sample_size?.toLocaleString("en-GB")}.</p>
      )}
      {!readOnly && (
        <button type="button" onClick={() => setSites((prev) => [...prev, empty()])} className="self-start text-sm font-medium text-navy/75 hover:text-navy">
          + Add site
        </button>
      )}
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

function SiteRow({ index, site, many, readOnly, remembered, countries, onChange, onRemove }: {
  index: number; site: StudySite; many: boolean; readOnly: boolean; remembered: StudySite[];
  countries: { code: string; name: string }[]; onChange: (p: Partial<StudySite>) => void; onRemove: () => void;
}) {
  const id = useId();
  const [found, setFound] = useState<StudySite[]>([]);
  const [query, setQuery] = useState("");
  const abort = useRef<AbortController | null>(null);

  // Search the registry after a short pause in typing, from the browser, so each person stays far inside its rate limit.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) return;
    const t = setTimeout(async () => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      try {
        const res = await fetch(rorSearchUrl(q), { signal: ctl.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { items?: unknown[] };
        setFound((body.items ?? []).map(siteFromRor).filter((x): x is StudySite => !!x).slice(0, 8));
      } catch { /* offline or blocked: the name can still be typed */ }
    }, 450);
    return () => clearTimeout(t);
  }, [query]);

  // Each suggestion is shown as "Name, City, Country"; picking one fills the row.
  const byLabel = new Map<string, StudySite>();
  const groups: OptionGroup[] = [];
  const add = (group: string, list: StudySite[]) => {
    const labels = list.map((s) => { const l = siteLabel(s); byLabel.set(l, s); return l; });
    if (labels.length) groups.push({ group, options: [...new Set(labels)] });
  };
  add("Your earlier sites", remembered);
  add("Research Organization Registry", found);
  if (site.country === "UG") groups.push(...UGANDA_SITE_OPTIONS);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="sr-only">Site {index + 1} name</label>
          <ComboInput
            id={id}
            value={site.name}
            options={groups}
            disabled={readOnly}
            placeholder="Search or type a hospital, university or clinic"
            onChange={(v) => {
              const picked = byLabel.get(v);
              if (picked) { onChange({ ...picked, sample_size: site.sample_size, flow: site.flow, region: undefined }); return; }
              // A name from the Ugandan list keeps the country already chosen.
              onChange({ name: v, ror_id: undefined });
              setQuery(v);
            }}
          />
        </div>
        {!readOnly && (many || site.name) && (
          <button type="button" aria-label={`Remove site ${index + 1}`} onClick={onRemove} className="shrink-0 rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5">
            ×
          </button>
        )}
      </div>
      <div className={`grid grid-cols-1 gap-2 ${many ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
        <select value={site.country ?? ""} disabled={readOnly} aria-label={`Site ${index + 1} country`} onChange={(e) => onChange({ country: e.target.value || undefined, region: undefined })} className={control}>
          <option value="">Country…</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <input value={site.city ?? ""} disabled={readOnly} aria-label={`Site ${index + 1} city`} placeholder="City or district" onChange={(e) => onChange({ city: e.target.value })} className={control} />
        {many && (
          <input
            value={site.flow ?? ""}
            disabled={readOnly}
            inputMode="numeric"
            aria-label={`Site ${index + 1} eligible patients a week`}
            placeholder="Patients a week"
            onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onChange({ flow: Number.isFinite(n) && n > 0 ? n : null }); }}
            className={control}
          />
        )}
        <input
          value={site.sample_size ?? ""}
          disabled={readOnly}
          inputMode="numeric"
          aria-label={`Site ${index + 1} planned sample size`}
          placeholder={many ? "Planned sample size" : "Sample size (optional)"}
          onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onChange({ sample_size: Number.isFinite(n) && n > 0 ? n : null }); }}
          className={control}
        />
      </div>
    </div>
  );
}
