import { OG_SIZE, ogCard } from "@/lib/og-card";
import { getCalculator } from "@/lib/tools/registry";
import { TOOL_TITLES, getSeoPage, toolForPublicSlug } from "@/lib/tools/seo";
import { CATEGORIES } from "@/lib/tools/types";

// The page sets its own Open Graph fields, which replaces the site-wide share image, so each calculator gets its own here.
export const alt = "A free research calculator on ToProt";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tool = getCalculator(toolForPublicSlug(slug));
  const title = getSeoPage(slug)?.h1 ?? TOOL_TITLES[slug]?.h1 ?? tool?.name ?? "Research calculators";
  const category = CATEGORIES.find((c) => c.id === tool?.category)?.name ?? "Research tools";
  return ogCard({ eyebrow: category, title, footer: "Free, with formula, steps and references" });
}
