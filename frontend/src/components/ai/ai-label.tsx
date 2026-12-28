import Link from "next/link";
import { CircleHelp, Sparkles } from "lucide-react";

// One label on everything AI writes, wherever it appears: a small "AI draft" tag. Tapping it opens what it means, so the screen
// stays quiet; standing AI notes and safeguards live on the Terms page (/terms#ai), not on working screens.

export function AiLabel({ className = "", note }: { className?: string; note?: string }) {
  return (
    <details className={`group inline-block max-w-full text-xs text-navy/70 ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full bg-soft px-2 py-0.5 font-semibold text-cobalt-dark hover:bg-soft/70 [&::-webkit-details-marker]:hidden">
        <Sparkles className="h-3 w-3" aria-hidden="true" />AI draft
        <span className="sr-only">, check before use. About AI drafts</span>
        <CircleHelp className="h-3 w-3 opacity-60" aria-hidden="true" />
      </summary>
      <div className="mt-1 max-w-prose space-y-1">
        <p>{note ?? "This was written by AI from your own project material. It can be wrong or miss things, so check it against your sources before you use it."}</p>
        <p>Nothing changes in your project until you choose to use it. <Link href="/terms#ai" className="text-cobalt underline">How AI works in ToProt</Link></p>
      </div>
    </details>
  );
}
