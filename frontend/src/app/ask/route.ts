import { assistantPath, cleanQuestion, PUBLIC_QUESTION_CHARS } from "@/lib/assistant/free-question";
import { handOff } from "@/lib/auth/hand-off";

// Where the question box on /features/ai-assistant goes: the assistant with the question in its box, by way of sign-up for someone without
// an account.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const question = cleanQuestion(new URL(request.url).searchParams.get("q"), PUBLIC_QUESTION_CHARS);
  return handOff(request, question ? assistantPath(question) : null, "/features/ai-assistant");
}
