import type { NextConfig } from "next";
import { SLUG_ALIASES } from "./src/lib/tools/aliases";
import { RENAMED_GUIDES } from "./src/lib/resources/renamed";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isPublishedGuide, parseGuide } from "./src/lib/resources/guide-core.mjs";

// Whether at least one research guide passes the publication gate. Decided at build time (publishing a guide is a commit and a deploy),
// and used to show "Resources" in the header and footer only when there is something to read.
function hasPublishedGuides(): boolean {
  try {
    const dir = path.join(process.cwd(), "content", "guides");
    return readdirSync(dir).filter((f) => f.endsWith(".md")).some((f) => isPublishedGuide(parseGuide(f.replace(/\.md$/, ""), readFileSync(path.join(dir, f), "utf8"))));
  } catch {
    return false;
  }
}

// Headers that are safe for every page. They do not change how any page works: they stop other sites from framing ToProt,
// stop browsers guessing content types, limit what is sent in the Referer header and switch off device features the
// site never uses. A full script policy (CSP with nonces) is a larger change and is not included here.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // PDF.js (inside unpdf) loads its own worker and wasm files, so keep it out of the bundle and load it from node_modules. The same for OCR:
  // Tesseract runs its wasm core in a worker thread, and the page images are drawn with the native canvas package.
  serverExternalPackages: ["unpdf", "tesseract.js", "tesseract.js-core", "@napi-rs/canvas"],
  poweredByHeader: false,
  env: { NEXT_PUBLIC_HAS_PUBLISHED_GUIDES: hasPublishedGuides() ? "1" : "0" },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Calculators whose public address changed for search: the old address keeps working with a permanent redirect.
  async redirects() {
    return [
      ...Object.entries(SLUG_ALIASES).map(([from, to]) => ({ source: `/tools/${from}`, destination: `/tools/${to}`, permanent: true })),
      // Guides whose address changed: the old address redirects to the new one.
      ...Object.entries(RENAMED_GUIDES).map(([from, to]) => ({ source: `/resources/${from}`, destination: `/resources/${to}`, permanent: true })),
      // The Documentation page was removed; How it works covers the same ground.
      { source: "/docs", destination: "/how-it-works", permanent: true },
      // The sample study page was removed; old links and search results go to How it works.
      { source: "/examples", destination: "/how-it-works", permanent: true },
      { source: "/examples/:path*", destination: "/how-it-works", permanent: true },
    ];
  },
  // The guide pages that are rendered on request (admin list and draft preview) read Markdown from content/guides at run time, so include it.
  outputFileTracingIncludes: {
    "/admin/guides": ["./content/guides/**/*"],
    "/resources/preview/[slug]": ["./content/guides/**/*"],
    // The publication package formats manuscripts on the server with the bundled citation styles and locales.
    "/api/studies/[id]/package": ["./public/csl/**/*"],
    // OCR loads its worker script, wasm core and English model by file path at run time, which the tracer cannot follow.
    "/api/library/ocr": [
      "./node_modules/tesseract.js/src/**/*",
      // Packages the worker script requires: it runs in its own thread, so nothing traces from it.
      "./node_modules/{bmp-js,zlibjs,wasm-feature-detect,is-url,idb-keyval,regenerator-runtime,node-fetch,whatwg-url,tr46,webidl-conversions}/**/*",
      "./node_modules/tesseract.js-core/*.{js,wasm}",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/**/*",
    ],
  },
};

export default nextConfig;
