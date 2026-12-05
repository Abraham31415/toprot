import { OG_SIZE, ogCard } from "@/lib/og-card";
import { categoryOf, getArticle, isPublished } from "@/lib/resources/articles";

// The guide sets its own Open Graph fields, which replaces the site-wide share image, so each published guide gets its own here.
export const alt = "A research guide on ToProt";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const found = getArticle(slug);
  const a = found && isPublished(found) ? found : undefined;
  return ogCard({
    eyebrow: a ? `Research guide: ${categoryOf(a.category)?.name ?? "Methods"}` : "Research guides",
    title: a?.title ?? "Research guides",
    footer: "toprot.org/resources",
  });
}
