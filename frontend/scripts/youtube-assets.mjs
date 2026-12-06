// Builds the YouTube channel artwork from the brand geometry in src/components/brand/logo-geometry.ts.
//   node scripts/youtube-assets.mjs
// Writes: public/brand/youtube-logo.png   (800x800 profile picture; YouTube crops it to a circle)
//         public/brand/youtube-banner.png (2560x1440; the part visible on every device is the centred 1546x423 band)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const geo = readFileSync(join(root, "src/components/brand/logo-geometry.ts"), "utf8");
const P = (name) => geo.match(new RegExp(`LOGO_${name}_PATH =\\s*"([^"]+)"`))[1];
const [RING, HANDLE, CHEVRON, DIAMOND] = ["RING", "HANDLE", "CHEVRON", "DIAMOND"].map(P);
const NAVY = "#142c50", TEAL = "#0bae9b", FRAME_DK = "#dbe4f5", TEAL_DK = "#2fd3bd", PAPER = "#f8fafc";
const FONT = "Segoe UI, Helvetica Neue, Arial, sans-serif";

const art = (frame, pages, fc, pc) =>
  `<g stroke-linecap="round" stroke-linejoin="round"><g stroke="${fc}" stroke-width="${frame}" fill="none"><path d="${RING}"/><path d="${HANDLE}"/></g>` +
  `<g stroke="${pc}" stroke-width="${pages}" fill="none"><path d="${CHEVRON}"/><path d="${DIAMOND}"/></g></g>`;

// Profile picture: the mark on the brand's paper colour, kept inside the circle YouTube crops to.
const LOGO = 800, PAD = 0.2, inner = LOGO * (1 - 2 * PAD);
const logoSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${LOGO}" height="${LOGO}"><rect width="${LOGO}" height="${LOGO}" fill="${PAPER}"/>` +
  `<svg x="${PAD * LOGO}" y="${PAD * LOGO}" width="${inner}" height="${inner}" viewBox="0 0 64 64" fill="none">${art(4.6, 2.1, NAVY, TEAL)}</svg></svg>`;
writeFileSync(join(root, "public/brand/youtube-logo.png"), await sharp(Buffer.from(logoSvg), { density: 192 }).resize(LOGO, LOGO).png().toBuffer());

// Banner: navy, so it reads on YouTube's light and dark themes. Everything sits in the centred safe band.
const W = 2560, H = 1440, MARK = 300, GAP = 56;
const TEXT_W = 760;
const x0 = Math.round((W - (MARK + GAP + TEXT_W)) / 2);
const markY = Math.round(H / 2 - MARK / 2);
const bannerSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#173660"/><stop offset="1" stop-color="#0f2342"/></linearGradient></defs>` +
  `<rect width="${W}" height="${H}" fill="url(#g)"/>` +
  `<svg x="${x0}" y="${markY}" width="${MARK}" height="${MARK}" viewBox="0 0 64 64" fill="none">${art(4.6, 2.1, FRAME_DK, TEAL_DK)}</svg>` +
  `<text x="${x0 + MARK + GAP}" y="${H / 2 + 28}" font-family="${FONT}" font-size="168" font-weight="700" fill="#ffffff" letter-spacing="-3">ToProt</text>` +
  `<text x="${x0 + MARK + GAP + 4}" y="${H / 2 + 98}" font-family="${FONT}" font-size="46" fill="${TEAL_DK}">From research idea to publication.</text>` +
  `</svg>`;
writeFileSync(join(root, "public/brand/youtube-banner.png"), await sharp(Buffer.from(bannerSvg)).png().toBuffer());
console.log("youtube assets written");
