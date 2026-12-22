"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LogoLoader } from "@/components/brand/logo-loader";

// ToProt's looping logo, small at the top of the screen, from the moment a link inside the site is pressed until the new
// page starts to show, on every page. Button-style links show the logo inside the button instead (data-own-loader). Phones can take a few seconds to open a page that is not cached yet, and without this a tap looks
// ignored. It reacts only to plain clicks on links to another page of this site, and gives up after 20 seconds.
function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [active, setActive] = useState(false);
  const [seen, setSeen] = useState(`${pathname}?${search}`);
  const here = `${pathname}?${search}`;
  if (seen !== here) { setSeen(here); setActive(false); }

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.hasAttribute("data-own-loader") || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setActive(true);
    };
    // Capture phase: Next's Link cancels the browser's own navigation in its click handler, which runs after this.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setActive(false), 20_000);
    return () => clearTimeout(t);
  }, [active]);

  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-[100] flex justify-center">
      <span className="rounded-full border border-line bg-surface p-1.5 shadow-raised">
        <LogoLoader size={22} duration={2.4} label="Opening page" />
      </span>
    </div>
  );
}

export function NavProgress() {
  return <Suspense fallback={null}><Bar /></Suspense>;
}
