import { handOff } from "@/lib/auth/hand-off";
import { cleanTitle, newProjectPath } from "@/lib/protocol/start-title";

// Where the title box on /features/protocol-builder goes: the new project form, by way of sign-up for someone without an account.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const title = cleanTitle(new URL(request.url).searchParams.get("title"));
  return handOff(request, title ? newProjectPath(title) : null, "/features/protocol-builder");
}
