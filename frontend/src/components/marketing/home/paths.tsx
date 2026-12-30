import { PATHWAYS, STAGE_ORDER, type PathwayId } from "@/lib/protocol/pathways";
import { THREAD } from "./motion";

// The way three other kinds of study take through the five stages, drawn as lines with a stop at each stage they have. The stops carry the
// names the app gives those stages (lib/protocol/pathways.ts).

const SHORT = { project: "Project", manuscript: "Manuscript" } as Record<string, string>;
const PATHS: { design: string; id: PathwayId }[] = [{ design: "Systematic review", id: "evidence_synthesis" }, { design: "Secondary analysis", id: "secondary_data" }, { design: "Case report", id: "direct_manuscript" }];

export function Paths() {
  return (
    <div className="mt-8 sm:mt-10">
      <h3 className="text-lg font-semibold tracking-[-0.01em] text-ink">Your study design sets the path</h3>
      <ul className="mt-4 grid gap-x-6 gap-y-4 rounded-card border border-line bg-surface px-3 py-4 shadow-card sm:px-5 lg:grid-cols-3">
        {PATHS.map((p) => (
          <li key={p.id} className="min-w-0 sm:max-lg:grid sm:max-lg:grid-cols-[9rem_minmax(0,1fr)]">
            <p className="px-1 text-[15px] font-medium leading-tight text-ink">{p.design}</p>
            <ol className="relative mt-3 grid grid-cols-5 sm:max-lg:mt-0.5">
              <span aria-hidden="true" className={`absolute left-[10%] right-[10%] top-[5px] h-[3px] ${THREAD}`} />
              {STAGE_ORDER.map((id, i) => {
                const stop = PATHWAYS[p.id].stages.find((s) => s.id === id);
                return stop && <li key={id} className="relative flex flex-col items-center gap-1.5 text-center text-xs leading-tight text-ink-soft" style={{ gridColumn: i + 1 }}><span aria-hidden="true" className="h-[13px] w-[13px] rounded-full border-[3px] border-teal-ink bg-surface" />{stop.purpose ?? SHORT[id]}</li>;
              })}
            </ol>
          </li>
        ))}
      </ul>
    </div>
  );
}
