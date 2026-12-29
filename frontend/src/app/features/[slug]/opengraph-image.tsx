import { OG_SIZE, ogCard } from "@/lib/og-card";
import { getFeaturePage } from "@/lib/features/pages";

// The page sets its own Open Graph fields, which replaces the site-wide share image, so each feature gets its own here.
export const alt = "A research feature of ToProt";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const p = getFeaturePage((await params).slug);
  return ogCard({ eyebrow: p?.name ?? "Features", title: p?.h1 ?? "Research features", footer: "Free to start" });
}
