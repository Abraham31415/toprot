"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

/** Inside a <Link>: a spinner from the moment the link is pressed until the next page starts to show, so a tap never looks ignored. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      <span className="sr-only">Opening</span>
    </>
  );
}
