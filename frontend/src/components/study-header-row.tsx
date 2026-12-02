"use client";

import { useSelectedLayoutSegments } from "next/navigation";
import type { ReactNode } from "react";

/**
 * The project's breadcrumb and Share row. Most project pages sit in a centred 1024px column; the Data Studio dataset
 * workspace (data/[datasetId]) is full width, so on that page the row is full width too and lines up with it.
 */
export function StudyHeaderRow({ children }: { children: ReactNode }) {
  const segments = useSelectedLayoutSegments();
  const fullWidth = segments.length === 2 && segments[0] === "data" && segments[1] !== "mapping";
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 pt-6 ${fullWidth ? "px-4 sm:px-6" : "mx-auto max-w-5xl px-6"}`}>
      {children}
    </div>
  );
}
