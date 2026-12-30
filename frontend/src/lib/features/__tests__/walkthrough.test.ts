import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WALKTHROUGH } from "@/lib/clips";

const file = (f: string) => join(process.cwd(), "public", f);
const seconds = (t: string) => t.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

describe("the homepage's walkthrough", () => {
  it("has its video, first picture and a sound track", () => {
    for (const f of [WALKTHROUGH.src, WALKTHROUGH.poster, WALKTHROUGH.subtitles]) expect(existsSync(file(f)), f).toBe(true);
    expect(readFileSync(file(WALKTHROUGH.src)).includes("mp4a")).toBe(true);
  });

  it("has subtitles in order, inside the video's length, long enough to read", () => {
    const text = readFileSync(file(WALKTHROUGH.subtitles), "utf8"), [head, ...cues] = text.trim().split("\n\n");
    const [, min, sec] = WALKTHROUGH.duration.match(/^(\d+) min (\d+) s$/)!;
    expect(head).toBe("WEBVTT");
    expect(text).not.toMatch(/\u2014/);
    let last = 0;
    for (const cue of cues) {
      const [time, ...lines] = cue.split("\n"), [from, to] = time.split(" --> ").map(seconds);
      expect(from, cue).toBeGreaterThanOrEqual(last);
      expect(to - from, cue).toBeGreaterThanOrEqual(1);
      expect(lines.length, cue).toBeLessThanOrEqual(2);
      last = to;
    }
    expect(last).toBeLessThanOrEqual(Number(min) * 60 + Number(sec));
  });
});
