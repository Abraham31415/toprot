"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { createStudy, type CreateStudyState } from "@/app/studies/actions";
import { FormError } from "@/components/auth/fields";
import { Hint } from "@/components/ds/hint";
import { DesignHelpLink } from "@/components/design-help-link";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { PROTOCOL_SWITCH_LABEL, REC_SWITCH_LABEL, STAGE_LABEL, resolvePathway, stagePurpose, stageSwitches } from "@/lib/protocol/pathways";
import { newProjectPath } from "@/lib/protocol/start-title";

const initialState: CreateStudyState = undefined;
const LISTED = new Set(STUDY_DESIGN_OPTIONS.flatMap((g) => g.options));

/**
 * Starting a project. A single "New research project" button opens a small form under the header (one primary action, no competing input).
 * With no projects yet the form is already open and the button reads "Create first project".
 */
export function NewProjectPanel({ startOpen = false, first = false, teamId, suggestedDesign, suggestedTitle }: {
  startOpen?: boolean; first?: boolean; teamId?: string;
  /** A design the Study Design Assistant sent back (`?design=`). Opens the form with it selected; nothing is created until they submit. */
  suggestedDesign?: string;
  /** A title typed on the Protocol Builder's page (`?title=`). Opens the form with it filled in, in the same way. */
  suggestedTitle?: string;
}) {
  const [state, formAction, pending] = useActionState(createStudy, initialState);
  const suggested = suggestedDesign && LISTED.has(suggestedDesign) ? suggestedDesign : "";
  const [open, setOpen] = useState(startOpen || !!suggested || !!suggestedTitle);
  const [title, setTitle] = useState(suggestedTitle ?? "");
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const wasOpened = useRef(false);
  // Move focus with the interface: into the field when the form opens, back to the button when it closes.
  useEffect(() => {
    if (open && !startOpen) input.current?.focus();
    if (!open && wasOpened.current) opener.current?.focus();
    wasOpened.current = open;
  }, [open, startOpen]);

  return (
    <div>
      {!open && (
        <button
          ref={opener} type="button" onClick={() => setOpen(true)} aria-expanded={false} aria-controls="new-project-form"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {first ? "Create first project" : teamId ? "New team project" : "New research project"}
        </button>
      )}
      {open && (
        <form
          id="new-project-form" action={formAction} aria-label={teamId ? "New team project" : "New research project"}
          onKeyDown={(e) => { if (e.key === "Escape" && !startOpen) setOpen(false); }}
          className="w-full max-w-xl rounded-card border border-line bg-surface p-4 shadow-card"
        >
          {teamId && <input type="hidden" name="team_id" value={teamId} />}
          <label htmlFor="new-project-title" className="text-sm font-medium text-ink">Project title</label>
          <input
            id="new-project-title" ref={input} name="title" required autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)}
            aria-describedby="new-project-hint"
            placeholder="e.g. Incidence of ROP among preterm infants at a referral hospital"
            className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-ink-muted outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 sm:text-sm"
          />
          <p id="new-project-hint" className="type-caption mt-1.5">A protocol is created for you to fill in, section by section.</p>
          {/* The title goes along to the Study Design Assistant and back, so asking it for help does not lose what was typed. */}
          <DesignPicker returnPath={teamId ? `/teams/${teamId}/projects` : title.trim() ? newProjectPath(title) : "/dashboard"} suggested={suggested} />
          {state?.error && <div className="mt-3"><FormError>{state.error}</FormError></div>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit" disabled={pending} aria-busy={pending || undefined}
              className="h-10 rounded-control bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
            >
              {pending ? "Creating..." : "Create project"}
            </button>
            {!startOpen && (
              <button
                type="button" onClick={() => setOpen(false)}
                className="inline-flex h-10 items-center gap-1.5 rounded-control px-3 text-sm font-medium text-ink-soft hover:bg-hover"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

/** The study design, the stages it gives, and switches for the optional ones. Sent with the form as study_design and stage_* fields. */
function DesignPicker({ returnPath, suggested }: { returnPath: string; suggested: string }) {
  const [design, setDesign] = useState(suggested);
  const [protocolOn, setProtocolOn] = useState(true);
  const [recOn, setRecOn] = useState(true);
  const resolved = resolvePathway({ studyDesign: design || null, stageSettings: { protocol: protocolOn, recWarning: recOn } });
  const pathway = resolved.pathway;
  const switches = stageSwitches(pathway);

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label htmlFor="new-project-design" className="text-sm font-medium text-ink">Study design</label>
        <DesignHelpLink returnPath={returnPath} />
      </div>
      <select
        id="new-project-design" name="study_design" value={design} onChange={(e) => setDesign(e.target.value)}
        className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 sm:text-sm"
      >
        <option value="">Not decided yet</option>
        {STUDY_DESIGN_OPTIONS.map((g) => (
          <optgroup key={g.group} label={g.group}>
            {g.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </optgroup>
        ))}
      </select>
      {suggested && design === suggested && (
        <p className="type-caption mt-1.5">Suggested by the Study Design Assistant. Pick a more exact type if one fits better.</p>
      )}
      {pathway && (
        <div className="mt-2 rounded-control bg-surface-soft p-3 text-sm">
          <p className="font-medium text-ink">Path: {pathway.label}</p>
          <ol className="mt-1 flex flex-wrap gap-x-1 gap-y-0.5 text-xs text-ink-soft">
            {resolved.stages.map((s, i) => (
              <li key={s}>{i > 0 && <span aria-hidden="true">› </span>}{stagePurpose(pathway, s) ?? STAGE_LABEL[s]}</li>
            ))}
          </ol>
          {switches.protocol && (
            <>
              <input type="hidden" name="stage_protocol_present" value="1" />
              <label className="mt-2 flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" name="stage_protocol" checked={protocolOn} onChange={(e) => setProtocolOn(e.target.checked)} />
                {PROTOCOL_SWITCH_LABEL[pathway.id] ?? "Include a protocol"}
              </label>
            </>
          )}
          {switches.recWarning && (
            <>
              <input type="hidden" name="stage_recWarning_present" value="1" />
              <label className="mt-1 flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" name="stage_recWarning" checked={recOn} onChange={(e) => setRecOn(e.target.checked)} />
                {REC_SWITCH_LABEL}
              </label>
            </>
          )}
        </div>
      )}
      <Hint className="mt-2" label="Why pick a design now">
        <p>The design decides which stages the project goes through, for example a case report goes straight to the manuscript.</p>
        <p>You can change the design later in the protocol. Work is never deleted when the path changes.</p>
      </Hint>
    </div>
  );
}
