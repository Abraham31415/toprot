import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where a box on a public page goes. A signed-in person opens the screen it was for, with what they typed; anyone else creates an account
// (or logs in from there) and then arrives at the same place. Nothing is made or asked of the AI on the way.

async function signedIn(): Promise<boolean> {
  try { return !!(await (await createClient()).auth.getUser()).data.user; } catch { return false; }
}

/** `path`: the screen with the text in it, or null when nothing was typed, which goes back to `back`. */
export async function handOff(path: string | null, back: string): Promise<NextResponse> {
  const to = !path ? back : (await signedIn()) ? path : `/register?${new URLSearchParams({ next: path })}`;
  // The address is sent without a host, so the browser stays on the one it used and keeps its session. One built from the request can
  // name another: the test server answers someone on 127.0.0.1 with "localhost", where they are signed out.
  return new NextResponse(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
