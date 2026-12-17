"use client";

import { createContext, useContext, type ReactNode } from "react";

const InAppShellContext = createContext(false);

/** Marks everything inside as shown within the signed-in app shell, so a public page drops its own header and footer. */
export function InAppShell({ children }: { children: ReactNode }) {
  return <InAppShellContext.Provider value={true}>{children}</InAppShellContext.Provider>;
}

/**
 * The chrome of a public page. On its own it is the public header, main area and footer. Inside the signed-in shell (InAppShell) it is
 * only the main area, because the sidebar is already there and a second header would also read as signed out.
 */
export function PublicChrome({ header, footer, children }: { header: ReactNode; footer: ReactNode; children: ReactNode }) {
  const inApp = useContext(InAppShellContext);
  if (inApp) return <main id="main" className="min-w-0">{children}</main>;
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink [color-scheme:light]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:shadow-raised">
        Skip to content
      </a>
      {header}
      <main id="main" className="flex-1">{children}</main>
      {footer}
    </div>
  );
}
