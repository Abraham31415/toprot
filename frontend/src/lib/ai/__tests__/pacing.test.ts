import { describe, expect, it } from "vitest";
import { retryWhenBusy } from "../pacing";

const noSleep = async () => {};

describe("pacing AI requests at the per-minute limit", () => {
  it("waits and sends the same request again until the limit lets it through", async () => {
    const answers = [{ ok: false, busy: true, error: "too quickly" }, { ok: false, busy: true, error: "too quickly" }, { ok: true, value: 7 }];
    let sent = 0; const waits: boolean[] = [];
    const r = await retryWhenBusy(async () => answers[sent++], { waitMs: 15000, retries: 8, stop: { current: false }, onWait: (w) => waits.push(w), sleep: noSleep });
    expect(r).toEqual({ ok: true, value: 7 });
    expect(sent).toBe(3);
    expect(waits).toEqual([true, false, true, false]);
  });
  it("does not send again for any other error, after the last try, or once stopped", async () => {
    let sent = 0;
    expect(await retryWhenBusy(async () => { sent++; return { ok: false, error: "No credits" }; }, { waitMs: 1, retries: 8, stop: { current: false }, sleep: noSleep })).toEqual({ ok: false, error: "No credits" });
    expect(sent).toBe(1);
    sent = 0;
    await retryWhenBusy(async () => { sent++; return { ok: false, busy: true }; }, { waitMs: 1, retries: 3, stop: { current: false }, sleep: noSleep });
    expect(sent).toBe(4);
    sent = 0;
    const stop = { current: false };
    await retryWhenBusy(async () => { sent++; return { ok: false, busy: true }; }, { waitMs: 1, retries: 8, stop, sleep: async () => { stop.current = true; } });
    expect(sent).toBe(1);
  });
});
