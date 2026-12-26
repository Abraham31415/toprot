// AI requests are limited per person per minute (max_ops_per_minute_per_user) and to a few at once. A long run of requests, such
// as screening suggestions for a big review, reaches the limit; instead of stopping there, it waits and sends the same request
// again, on the same model, until the limit lets it through. Nothing here changes which model is used or what is sent.

export type Busy = { ok: false; busy?: boolean };

/** Sends a request, and while the answer says only that the limit was reached, waits and sends it again (at most `retries` times). */
export async function retryWhenBusy<T extends { ok: boolean }>(
  send: () => Promise<T>,
  opts: { waitMs: number; retries: number; stop: { current: boolean }; onWait?: (waiting: boolean) => void; sleep?: (ms: number, stop: { current: boolean }) => Promise<void> },
): Promise<T> {
  const sleep = opts.sleep ?? pause;
  let r = await send();
  for (let tries = 0; !r.ok && (r as unknown as Busy).busy && tries < opts.retries && !opts.stop.current; tries++) {
    opts.onWait?.(true);
    await sleep(opts.waitMs, opts.stop);
    opts.onWait?.(false);
    if (opts.stop.current) break;
    r = await send();
  }
  return r;
}

/** Waits, ending early when the run is stopped. */
export async function pause(ms: number, stop: { current: boolean }): Promise<void> {
  for (let t = 0; t < ms && !stop.current; t += 500) await new Promise((res) => setTimeout(res, Math.min(500, ms - t)));
}
