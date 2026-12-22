import { afterEach, describe, expect, it, vi } from "vitest";
import { openSecret, sealSecret, secretsConfigured } from "../secrets";

const KEY_A = Buffer.alloc(32, 7).toString("base64"), KEY_B = Buffer.alloc(32, 9).toString("base64");
afterEach(() => { vi.unstubAllEnvs(); });

describe("sealed secrets", () => {
  it("opens what it sealed, with a fresh nonce each time", () => {
    vi.stubEnv("SECRETS_KEY", KEY_A);
    const a = sealSecret("zotero-key-123"), b = sealSecret("zotero-key-123");
    expect(a).not.toBe(b);
    expect(a).not.toContain("zotero-key-123");
    expect(openSecret(a)).toBe("zotero-key-123");
  });
  it("refuses an altered value or another key", () => {
    vi.stubEnv("SECRETS_KEY", KEY_A);
    const s = sealSecret("secret");
    const parts = s.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BB" : "AA");
    expect(openSecret(parts.join("."))).toBeNull();
    vi.stubEnv("SECRETS_KEY", KEY_B);
    expect(openSecret(s)).toBeNull();
  });
  it("is off without a 32-byte key", () => {
    vi.stubEnv("SECRETS_KEY", "");
    expect(secretsConfigured()).toBe(false);
    expect(() => sealSecret("x")).toThrow(/SECRETS_KEY/);
    vi.stubEnv("SECRETS_KEY", Buffer.alloc(16).toString("base64"));
    expect(secretsConfigured()).toBe(false);
  });
});
