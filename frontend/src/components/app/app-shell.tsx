"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand";
import { readNavCollapsed, readNavCollapsedOnServer, setNavCollapsed, subscribeNavCollapsed } from "@/lib/nav-pref";
import { Bell, BarChart3, BookOpen, Users2, CreditCard, FolderOpen, LayoutDashboard, Library, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Sparkles, UserCog, Users, Wrench, X, type LucideIcon } from "lucide-react";

type NavItem = {
  href: string; label: string; icon: LucideIcon;
  /** Shows the unread count. */ unreadBadge?: boolean;
  /** Other paths that belong to this item, so it stays highlighted there. */ also?: string[];
  /** Shown only to people who supervise or review a project (supervisors are optional). */ supervisorsOnly?: boolean;
};
type NavGroup = { label: string; items: NavItem[] };

// The main menu, outside projects. Each project has its own stage bar, so Writing lives there (its old address still opens the
// list of all writing, linked from the dashboard). Eleven items (twelve for supervisors), short enough to fit a laptop screen
// without scrolling.
export function navGroups(): NavGroup[] {
  return [
    {
      label: "Work",
      items: [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, also: ["/studies", "/writing"] },
        { href: "/supervisor", label: "Supervision", icon: Users, supervisorsOnly: true },
        { href: "/shared", label: "Shared with me", icon: FolderOpen },
        { href: "/notifications", label: "Notifications", icon: Bell, unreadBadge: true },
      ],
    },
    {
      label: "Research",
      items: [
        { href: "/literature", label: "Literature", icon: BookOpen },
        { href: "/library", label: "PDF library", icon: Library },
        { href: "/data-studio", label: "Data Studio", icon: BarChart3 },
        { href: "/tools", label: "Research tools", icon: Wrench, also: ["/calculator", "/citations"] },
        { href: "/assistant", label: "AI assistant", icon: Sparkles },
      ],
    },
    {
      label: "Account",
      items: [
        { href: "/account", label: "Account settings", icon: UserCog },
        { href: "/teams", label: "Teams", icon: Users2 },
        { href: "/billing", label: "Billing and credits", icon: CreditCard },
      ],
    },
  ];
}

const ROLE_NAME: Record<string, string> = { student: "Researcher", supervisor: "Supervisor" };

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/** What the shell shows about the signed-in person. It arrives after the shell has rendered (see AppFrame). */
export type ShellAccount = { fullName: string; role: string | null; unread: number; supervises?: boolean };
type AccountPromise = Promise<ShellAccount | null>;

function UnreadBadge({ account }: { account: AccountPromise }) {
  const unread = use(account)?.unread ?? 0;
  if (!unread) return null;
  return <span className="ml-auto rounded-full bg-primary px-1.5 text-xs font-semibold text-white rail-collapsed:absolute rail-collapsed:right-0.5 rail-collapsed:top-0 rail-collapsed:ml-0 rail-collapsed:px-1 rail-collapsed:text-[0.625rem] rail-collapsed:leading-4" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>;
}

/** Renders its child only for people who supervise or review a project. */
function SupervisorsOnly({ account, children }: { account: AccountPromise; children: ReactNode }) {
  return use(account)?.supervises ? <>{children}</> : null;
}

function AccountInfo({ account, railTitle }: { account: AccountPromise; railTitle: boolean }) {
  const a = use(account);
  const fullName = a?.fullName ?? "";
  return (
    <>
      <span aria-hidden="true" title={railTitle ? fullName : undefined} className="mx-auto hidden h-8 w-8 items-center justify-center rounded-full bg-surface-soft text-xs font-semibold text-primary-hover rail-collapsed:flex">{initials(fullName)}</span>
      <p className="truncate px-3 text-sm font-medium text-ink rail-collapsed:sr-only" title={fullName}>{fullName}</p>
      <p className="type-caption px-3 rail-collapsed:hidden">{a?.role ? ROLE_NAME[a.role] ?? a.role : ""}</p>
    </>
  );
}

/** Holds the space of the name and role lines while the account loads, so the sidebar does not jump. */
function AccountInfoFallback() {
  return (
    <div aria-hidden="true">
      <span className="mx-auto hidden h-8 w-8 rounded-full bg-surface-soft rail-collapsed:block" />
      <p className="mx-3 h-5 w-32 rounded bg-surface-soft rail-collapsed:hidden" />
      <p className="mx-3 mt-1 h-4 w-20 rounded bg-surface-soft rail-collapsed:hidden" />
    </div>
  );
}

/**
 * Signed-in chrome: grouped sidebar on desktop, top bar with a drawer on mobile. On desktop the sidebar collapses to an icon
 * rail. The rail's look is driven by CSS (rail-collapsed, from <html data-nav>) so it is right before hydration; React state
 * only supplies the toggle's label, aria-expanded and the rail tooltips.
 */
export function AppShell({ account, children }: { account: AccountPromise; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const collapsed = useSyncExternalStore(subscribeNavCollapsed, readNavCollapsed, readNavCollapsedOnServer);
  const groups = navGroups();
  const isActive = (item: NavItem) => [item.href, ...(item.also ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));

  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) { setSeenPath(pathname); setOpen(false); }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); toggle.current?.focus(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const navLink = (item: NavItem, rail: boolean) => {
    const active = isActive(item);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          onClick={() => setOpen(false)}
          aria-current={active ? "page" : undefined}
          title={rail && collapsed ? item.label : undefined}
          className={`type-nav relative flex items-center gap-3 rounded-control px-3 transition-colors ${rail ? "py-[clamp(0.25rem,1.1vh,0.625rem)]" : "py-2.5"} rail-collapsed:justify-center rail-collapsed:px-0 ${active ? "bg-surface-soft text-primary-hover" : "text-ink-soft hover:bg-hover hover:text-ink"}`}
        >
          <item.icon className="h-4 w-4 flex-none" aria-hidden="true" />
          <span className="rail-collapsed:sr-only">{item.label}</span>
          {item.unreadBadge && <Suspense fallback={null}><UnreadBadge account={account} /></Suspense>}
        </Link>
      </li>
    );
  };

  /** `rail` is the desktop sidebar, which can collapse; the mobile drawer always shows the full list. */
  const navContent = (rail: boolean) => (
    <>
      {/* The phone drawer sits under the top bar, which already shows the logo. */}
      {rail && (
        <div className="flex items-center justify-between gap-2 rail-collapsed:flex-col rail-collapsed:gap-3">
          <Link href="/" className="inline-flex items-center gap-2 rounded-control px-3 text-lg font-semibold tracking-tight text-ink rail-collapsed:px-0" onClick={() => setOpen(false)}>
            <BrandLogo />
            <span className="rail-collapsed:sr-only">ToProt</span>
          </Link>
          <button
            type="button" aria-expanded={!collapsed} aria-controls="app-sidebar" onClick={() => setNavCollapsed(!collapsed)}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
            className="flex-none rounded-control p-1.5 text-ink-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <PanelLeftClose className="h-4 w-4 rail-collapsed:hidden" aria-hidden="true" />
            <PanelLeftOpen className="hidden h-4 w-4 rail-collapsed:block" aria-hidden="true" />
            <span className="sr-only">{collapsed ? "Expand navigation" : "Collapse navigation"}</span>
          </button>
        </div>
      )}
      <nav aria-label="App" className={`flex flex-col rail-collapsed:gap-2 ${rail ? "mt-[clamp(0.75rem,2.2vh,1.5rem)] gap-[clamp(0.5rem,2.2vh,1.5rem)]" : "gap-6"}`}>
        {groups.map((g, i) => (
          <div key={g.label} className={i > 0 ? "rail-collapsed:border-t rail-collapsed:border-line rail-collapsed:pt-2" : undefined}>
            <p aria-hidden="true" className={`type-eyebrow px-3 rail-collapsed:hidden ${rail ? "pb-1" : "pb-2"}`}>{g.label}</p>
            <ul aria-label={g.label} className={`flex flex-col ${rail ? "gap-0.5" : "gap-1"}`}>
              {g.items.map((item) => item.supervisorsOnly
                ? <Suspense key={item.href} fallback={null}><SupervisorsOnly account={account}>{navLink(item, rail)}</SupervisorsOnly></Suspense>
                : navLink(item, rail))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="mt-auto flex items-center gap-1 border-t border-line pt-3 max-lg:mt-8 max-lg:pt-4 rail-collapsed:flex-col rail-collapsed:gap-2">
        <div className="min-w-0 flex-1 rail-collapsed:flex-none">
          <Suspense fallback={<AccountInfoFallback />}><AccountInfo account={account} railTitle={rail && collapsed} /></Suspense>
        </div>
        <form action="/logout" method="post">
          <button type="submit" title="Log out" className="flex items-center justify-center rounded-control p-2 text-ink-soft hover:bg-hover hover:text-ink">
            <LogOut className="h-4 w-4 flex-none" aria-hidden="true" />
            <span className="sr-only">Log out</span>
          </button>
        </form>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      <a href="#app-main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:shadow-raised">
        Skip to content
      </a>
      <aside id="app-sidebar" data-rail="" className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface p-4 lg:flex short:py-3 rail-collapsed:w-16 rail-collapsed:px-2">{navContent(true)}</aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <Link href="/" className="inline-flex items-center gap-2 rounded-control text-lg font-semibold tracking-tight text-ink"><BrandLogo />ToProt</Link>
        <button
          ref={toggle} type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="app-drawer"
          onClick={() => setOpen((v) => !v)} className="rounded-control border border-line-strong bg-surface p-2 text-ink"
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </header>

      {open && (
        <div id="app-drawer" className="fixed inset-x-0 bottom-0 top-[57px] z-20 flex flex-col overflow-y-auto bg-surface p-4 lg:hidden">{navContent(false)}</div>
      )}

      <div id="app-main" className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
