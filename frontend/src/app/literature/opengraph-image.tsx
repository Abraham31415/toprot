import { OG_SIZE, ogCard } from "@/lib/og-card";

// The page sets its own Open Graph fields, which replaces the site-wide share image, so it gets its own here.
export const alt = "ToProt Literature Explorer";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return ogCard({ eyebrow: "Literature Explorer", title: "Search PubMed, Europe PMC, OpenAlex and more at once", footer: "Free to search" });
}
