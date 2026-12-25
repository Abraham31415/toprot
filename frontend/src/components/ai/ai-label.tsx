import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Hint } from "@/components/ds/hint";

// One label on everything AI writes, wherever it appears. The detail sits behind a Hint so the screen stays quiet; standing AI notes
// and safeguards live on the Terms page (/terms#ai), not on working screens.

export function AiLabel({ className = "", note }: { className?: string; note?: string }) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <span className="inline-flex items-center gap-1 rounded-full bg-soft px-2 py-0.5 text-xs font-semibold text-cobalt-dark">
        <Sparkles className="h-3 w-3" aria-hidden="true" />AI draft, check before use
      </span>
      <Hint label="About AI drafts">
        <p>{note ?? "This was written by AI from your own project material. It can be wrong or miss things, so check it against your sources before you use it."}</p>
        <p>Nothing changes in your project until you choose to use it. <Link href="/terms#ai" className="text-cobalt underline">How AI works in ToProt</Link></p>
      </Hint>
    </span>
  );
}
