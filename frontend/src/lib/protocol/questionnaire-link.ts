// Which protocol version a saved questionnaire is tied to (reorganisation plan, PR 17). Data collection follows the approved protocol:
// the locked (registered) version, REC approved or not yet. A questionnaire saved before the protocol was locked, or against an older
// version, is shown as needing a fresh save so it ties to the version in force.

export type LinkVersion = { id: string; version_number: number; status: string; rec_approved_on?: string | null };

/** The version new questionnaire saves tie to: the locked one when there is one, otherwise the newest version. */
export function questionnaireTarget(versions: LinkVersion[]): LinkVersion | null {
  return versions.find((v) => v.status === "registered") ?? [...versions].sort((a, b) => b.version_number - a.version_number)[0] ?? null;
}

export type TieState = { kind: "approved" | "locked" | "draft" | "older" | "none"; text: string };

/** How a questionnaire version stands against the version in force, in words for its row. */
export function tieState(linkedId: string | null, versions: LinkVersion[]): TieState {
  const target = questionnaireTarget(versions);
  const linked = versions.find((v) => v.id === linkedId) ?? null;
  if (!linked) return { kind: "none", text: "Not tied to a protocol version. Open and save it again to tie it." };
  if (target && linked.id !== target.id) {
    return { kind: "older", text: `Tied to protocol v${linked.version_number}; the protocol in force is v${target.version_number}. Open and save it again to tie it.` };
  }
  if (linked.status === "registered") {
    return linked.rec_approved_on
      ? { kind: "approved", text: `Tied to the REC approved protocol (v${linked.version_number}).` }
      : { kind: "locked", text: `Tied to the locked protocol (v${linked.version_number}), not yet marked REC approved.` };
  }
  return { kind: "draft", text: `Tied to the draft protocol (v${linked.version_number}). Save it again once the protocol is locked.` };
}
