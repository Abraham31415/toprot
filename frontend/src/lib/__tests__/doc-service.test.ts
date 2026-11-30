import { afterEach, describe, expect, it, vi } from "vitest";
import { docServiceHeaders, docServiceUrl, DOC_SERVICE_KEY_HEADER } from "../doc-service";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("document service settings", () => {
  it("prefers the server-only URL and trims a trailing slash", () => {
    vi.stubEnv("DOC_SERVICE_URL", "https://docs.example/");
    vi.stubEnv("NEXT_PUBLIC_DOC_SERVICE_URL", "https://old.example");
    expect(docServiceUrl()).toBe("https://docs.example");
  });
  it("falls back to the old public name while deployments move over, with a warning", () => {
    vi.stubEnv("DOC_SERVICE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DOC_SERVICE_URL", "https://old.example");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(docServiceUrl()).toBe("https://old.example");
  });
  it("is null when nothing is configured", () => {
    vi.stubEnv("DOC_SERVICE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DOC_SERVICE_URL", "");
    expect(docServiceUrl()).toBeNull();
  });
  it("sends the shared secret in its header", () => {
    vi.stubEnv("DOC_SERVICE_SECRET", "x".repeat(32));
    expect(docServiceHeaders({ "Content-Type": "application/json" })).toEqual({ "Content-Type": "application/json", [DOC_SERVICE_KEY_HEADER]: "x".repeat(32) });
    vi.stubEnv("DOC_SERVICE_SECRET", "");
    expect(docServiceHeaders()).toEqual({});
  });
});
