// Whether the signed-in app's left navigation is collapsed to an icon rail. The choice lives in localStorage, per browser,
// and is mirrored onto <html data-nav="collapsed"> so CSS (the rail-collapsed variant in globals.css) can draw the right
// layout before React hydrates. Without storage the navigation is simply expanded.

export const NAV_PREF_KEY = "toprot:nav-collapsed";

/** Runs in <head> before first paint (see the root layout), so a collapsed rail never flashes open on load. */
export const NAV_PREF_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(NAV_PREF_KEY)})==="1")document.documentElement.dataset.nav="collapsed"}catch(e){}`;

const listeners = new Set<() => void>();

function apply(collapsed: boolean) {
  if (collapsed) document.documentElement.dataset.nav = "collapsed";
  else delete document.documentElement.dataset.nav;
  listeners.forEach((l) => l());
}

export function readNavCollapsed(): boolean {
  return document.documentElement.dataset.nav === "collapsed";
}

/** The server never knows the browser's choice, so it renders expanded; the head script has already set the layout. */
export function readNavCollapsedOnServer(): boolean {
  return false;
}

export function setNavCollapsed(collapsed: boolean) {
  apply(collapsed);
  try {
    localStorage.setItem(NAV_PREF_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage blocked or full: the choice holds for this page view only.
  }
}

/** Subscribe for useSyncExternalStore. Also follows the choice made in another tab of the same browser. */
export function subscribeNavCollapsed(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => { if (e.key === NAV_PREF_KEY) apply(e.newValue === "1"); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
