import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

// A card that opens a page: its link covers the whole card, and the card (LIFTS) rises a little under the mouse.

export const LIFTS = "group relative transition duration-300 hover:shadow-raised motion-safe:hover:-translate-y-0.5";

export const CardLink = ({ href, className, children }: { href: string; className: string; children: ReactNode }) => (
  <Link href={href} prefetch={false} className={`inline-flex items-center gap-1.5 text-[15px] font-medium text-primary-hover after:absolute after:inset-0 after:rounded-frame hover:underline ${className}`}>
    {children}<ArrowRight className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-1" aria-hidden="true" />
  </Link>
);
