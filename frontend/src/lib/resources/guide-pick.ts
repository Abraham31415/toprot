import { z } from "zod";
import { ALL_TOOLS, toolHref } from "@/lib/tools/registry";

// "Ask AI which guide fits" on the Resources page. The person describes their study question; AI picks one published guide and, where
// one fits, the tool that puts it into practice. Only guides and tools from the lists below can be picked, and every link is built
// here from the pick, never taken from the model's text.

export type GuideOption = { slug: string; title: string; summary: string; tools: string[] };

export function guideCatalogue(guides: GuideOption[]): string {
  const g = guides.map((x) => `- ${x.slug}: ${x.title}. ${x.summary} Linked tools: ${x.tools.join(", ") || "none"}.`).join("\n");
  const t = ALL_TOOLS.map((x) => `- ${x.slug}: ${x.name}. ${x.summary}`).join("\n");
  return `GUIDES:\n${g}\n\nTOOLS:\n${t}`;
}

export const GUIDE_PICK_SYSTEM = `You help health researchers find the ToProt guide that answers the study question they describe, and the tool that puts it into practice.
Pick one guide from GUIDES by its slug, or "none" if no guide fits. Pick one tool from TOOLS by its slug, or "none"; prefer a tool the guide links to when it fits the question.
Give a one-sentence reason in plain words that names what in their description led to the choice. Never invent a guide or a tool.

`;

export const GuidePickSchema = z.object({
  guide: z.string().describe('A slug from GUIDES, or "none"'),
  tool: z.string().describe('A slug from TOOLS, or "none"'),
  reason: z.string().describe("One plain sentence"),
});

export type GuidePick = { guide: { slug: string; title: string; href: string } | null; tool: { name: string; href: string } | null; reason: string };

/** What the model answered, checked against the lists: an unknown slug is no pick, and links are built from the slugs. */
export function readGuidePick(raw: z.infer<typeof GuidePickSchema>, guides: GuideOption[]): GuidePick {
  const reason = String(raw.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const g = guides.find((x) => x.slug === raw.guide);
  const t = ALL_TOOLS.find((x) => x.slug === raw.tool);
  const href = t ? toolHref(t) : null;
  return {
    guide: g ? { slug: g.slug, title: g.title, href: `/resources/${g.slug}` } : null,
    tool: t && href ? { name: t.name, href } : null,
    reason: reason || (g || t ? "" : "No guide or tool fits this description yet."),
  };
}
