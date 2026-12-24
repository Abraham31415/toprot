import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { designAssistantHref } from "@/lib/tools/design-handoff";

/**
 * A small link from a study design picker to the Study Design Assistant. The assistant can send its best-fitting design back to
 * `returnPath`, where the picker pre-selects it without saving.
 */
export function DesignHelpLink({ returnPath, className = "" }: { returnPath: string; className?: string }) {
  return (
    <Link href={designAssistantHref(returnPath)} className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium text-cobalt hover:underline ${className}`}>
      <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
      Not sure? Get help choosing
    </Link>
  );
}
