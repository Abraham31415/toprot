"use client";

import { Sparkles } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { ButtonLogo } from "@/components/brand/button-logo";
import { noteAiButtonPress } from "./cost-approval";

// The one way ToProt offers AI: a sparkle and a plain verb (Draft, Check, Suggest, Ask). While it works, the sparkle becomes the ToProt
// logo and the verb becomes what it is doing ("Drafting..."). Every AI feature uses this, so AI always looks the same.

type Props = {
  /** The verb shown when idle, e.g. "Draft", "Check", "Suggest", "Ask". */
  label: string;
  /** What it says while working, e.g. "Drafting...". */
  busyLabel?: string;
  busy?: boolean;
  /** primary: the main action of a screen. secondary: an AI helper beside other controls. */
  tone?: "primary" | "secondary";
  size?: "sm" | "md";
  /** Show only the sparkle on narrow screens (the label stays for screen readers and on wider screens). */
  compact?: boolean;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">;

const TONE = {
  primary: "bg-cobalt text-white hover:bg-cobalt-dark disabled:opacity-50",
  secondary: "border border-cobalt/60 bg-white text-cobalt-dark hover:bg-soft disabled:opacity-50",
} as const;
const SIZE = { sm: "min-h-8 px-2.5 py-1 text-xs gap-1", md: "min-h-10 px-4 py-2 text-sm gap-1.5" } as const;

export function AiButton({ label, busyLabel, busy = false, tone = "secondary", size = "sm", compact = false, className = "", disabled, type = "button", onClick, ...rest }: Props) {
  const text = busy ? (busyLabel ?? "Working...") : label;
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} data-ai-button=""
      className={`inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors disabled:cursor-not-allowed ${SIZE[size]} ${TONE[tone]} ${className}`} {...rest}
      onClick={(e) => { noteAiButtonPress(e.currentTarget); onClick?.(e); }}>
      {busy ? <ButtonLogo variant={tone === "primary" ? "dark" : "light"} size={size === "sm" ? 14 : 16} /> : <Sparkles className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />}
      <span className={compact && !busy ? "max-sm:sr-only" : ""}>{text}</span>
    </button>
  );
}
