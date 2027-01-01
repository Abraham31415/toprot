import { NextResponse } from "next/server";
import { assistantPath, cleanQuestion, PUBLIC_QUESTION_CHARS } from "@/lib/assistant/free-question";
import { createClient } from "@/lib/supabase/server";

// Where the question box on /features/ai-assistant goes. A signed-in person opens the assistant with the question in its box; anyone else
// creates an account (or logs in from there) and then arrives at the same place. Nothing is asked of the AI here.
export const dynamic = "force-dynamic";

async function signedIn(): Promise<boolean> {
  try { return !!(await (await createClient()).auth.getUser()).data.user; } catch { return false; }
}

export async function GET(request: Request) {
  const url = new URL(request.url), question = cleanQuestion(url.searchParams.get("q"), PUBLIC_QUESTION_CHARS);
  const to = !question ? "/features/ai-assistant" : (await signedIn()) ? assistantPath(question) : `/register?${new URLSearchParams({ next: assistantPath(question) })}`;
  const res = NextResponse.redirect(new URL(to, url), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
