/** Works something out the first time it is asked for, and keeps it. */
export const once = <T>(make: () => T) => { let kept: { value: T } | undefined; return () => (kept ??= { value: make() }).value; };
