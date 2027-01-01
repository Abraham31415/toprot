import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where a box on a public page goes. A signed-in person opens the screen it was for, with what they typed; anyone else creates an account
// (or logs in from there) and then arrives at the same place. Nothing is made or asked of the AI on the way.

async function signedIn(): Promise<boolean> {
  try { return !!(await (await createClient()).auth.getUser()).data.user; } catch { return false; }
}

/** `path`: the screen with the text in it, or null when nothing was typed, which goes back to `back`. */
export async function handOff(request: Request, path: string | null, back: string): Promise<NextResponse> {
  const to = !path ? back : (await signedIn()) ? path : `/register?${new URLSearchParams({ next: path })}`;
  const res = NextResponse.redirect(new URL(to, request.url), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
