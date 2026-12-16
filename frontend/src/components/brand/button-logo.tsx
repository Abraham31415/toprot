"use client";

import { AnimatedLogo } from "./animated-logo";
import type { LogoVariant } from "./logo-mark";

/**
 * A small looping ToProt logo for inside a button while its action runs, in place of the button's icon.
 * Decorative: the button's own text ("Searching...") says what is happening. Use variant "dark" on filled (coloured) buttons.
 */
export function ButtonLogo({ variant = "light", size = 16 }: { variant?: LogoVariant; size?: number }) {
  return <AnimatedLogo size={size} variant={variant} once={false} duration={2.4} decorative className="flex-none" />;
}
