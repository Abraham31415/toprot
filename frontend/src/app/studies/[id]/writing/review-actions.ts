"use server";

import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { prismaSvg } from "@/lib/review/prisma";
import { prismaFor, robPlots } from "@/lib/review/report-data";
import { TOOLS } from "@/lib/review/rob";

// The review's figures for Writing (lib/review/report-data.ts): the PRISMA 2020 flow diagram and the risk of bias plots, drawn from the
// review as it is now. The browser turns the SVG into a PNG and stores it with the manuscript's other figures.

export type ReviewFigureId = string;
const FIGURE_ID = new RegExp(`^(prisma|rob_(traffic|summary)_(${TOOLS.map((t) => t.id).join("|")}))$`);

/** The review figures there is something to draw for. */
export async function listReviewFigures(studyId: string): Promise<{ figures?: { id: ReviewFigureId; label: string }[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown project." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const plots = await robPlots(a.supabase, studyId);
  return {
    figures: [
      { id: "prisma", label: "PRISMA 2020 flow diagram" },
      ...plots.flatMap((p) => [{ id: `rob_traffic_${p.tool}`, label: `${p.name}: traffic-light plot` }, { id: `rob_summary_${p.tool}`, label: `${p.name}: summary plot` }]),
    ],
  };
}

/** One review figure as SVG, with its title for the caption. */
export async function getReviewFigure(studyId: string, id: ReviewFigureId): Promise<{ svg?: string; title?: string; error?: string }> {
  if (!isUuid(studyId) || typeof id !== "string" || !FIGURE_ID.test(id)) return { error: "Unknown figure." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  if (id === "prisma") {
    const counts = await prismaFor(a.supabase, studyId);
    if (!counts) return { error: "Search and screening is not available yet, so there is no PRISMA diagram to draw." };
    return { svg: prismaSvg(counts), title: "PRISMA 2020 flow diagram" };
  }
  const [, kind, tool] = /^rob_(traffic|summary)_(.+)$/.exec(id)!;
  const p = (await robPlots(a.supabase, studyId)).find((x) => x.tool === tool);
  if (!p) return { error: "There are no risk of bias assessments with that tool any more." };
  return { svg: kind === "traffic" ? p.traffic : p.summary, title: `Risk of bias (${p.name}): ${kind === "traffic" ? "traffic-light plot" : "summary plot"}` };
}
