"use client";

import { useLinkStatus } from "next/link";
import { ButtonLogo } from "@/components/brand/button-logo";
import type { LogoVariant } from "@/components/brand/logo-mark";

/** Inside a <Link>: ToProt's looping logo from the moment the link is pressed until the next page starts to show. */
export function LinkPending({ variant = "light" }: { variant?: LogoVariant }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <ButtonLogo variant={variant} />
      <span className="sr-only">Opening</span>
    </>
  );
}
