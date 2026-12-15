// Builds the app icons: a CD half pulled out of its jewel case, standing in a
// wooden crate. Two looks share one drawing:
//   color — the iPhone / default icon set (manifest.webmanifest)
//   paper — high-contrast grayscale for monochrome reflective screens such as
//           the Daylight DC-1 (manifest-paper.webmanifest)
// Writes the SVG sources to scripts/icons/ and the PNGs to public/.
// Run: node scripts/icons/render-icons.mjs  (uses the preinstalled Playwright)
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// CommonJS require so NODE_PATH (where the preinstalled Playwright lives) is honoured.
const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "..", "..", "public");

const CX = 256, CY = 196, R = 118; // the disc

// A wedge of the disc from angle a0 to a1 (degrees, 0 = right, clockwise).
function wedge(a0, a1, r = R) {
  const p = (a) => [CX + r * Math.cos((a * Math.PI) / 180), CY + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${CX} ${CY} L${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}Z`;
}

const PALETTES = {
  color: {
    bg: `<radialGradient id="bg" cx="50%" cy="62%" r="70%"><stop offset="0" stop-color="#3a1d0b"/><stop offset=".55" stop-color="#160c08"/><stop offset="1" stop-color="#09070a"/></radialGradient>`,
    bgFill: "url(#bg)",
    defs: `
      <radialGradient id="silver" cx="42%" cy="38%" r="70%">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#d9dbe2"/><stop offset=".8" stop-color="#a9adb8"/><stop offset="1" stop-color="#e4e6ec"/>
      </radialGradient>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b0743a"/><stop offset="1" stop-color="#7a4719"/></linearGradient>
      <linearGradient id="post" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a5422"/><stop offset="1" stop-color="#5e3512"/></linearGradient>
      <linearGradient id="insert" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a1a"/><stop offset=".6" stop-color="#e0400a"/><stop offset="1" stop-color="#9c1d06"/></linearGradient>
      <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter>`,
    stroke: "#1a0d05", sw: 4,
    back: "#3b220f", backTop: "#5a3618",
    disc: "url(#silver)", discEdge: "#7d828f",
    sheen: (clip) => `
      <g clip-path="url(#${clip})" filter="url(#soft)" opacity=".75">
        <path d="${wedge(200, 228)}" fill="#ff3d6e"/>
        <path d="${wedge(228, 252)}" fill="#ffd23d"/>
        <path d="${wedge(252, 276)}" fill="#46e38a"/>
        <path d="${wedge(276, 302)}" fill="#3db4ff"/>
        <path d="${wedge(302, 330)}" fill="#a65cff"/>
        <path d="${wedge(20, 48)}" fill="#ff3d6e"/>
        <path d="${wedge(48, 72)}" fill="#ffd23d"/>
        <path d="${wedge(72, 96)}" fill="#46e38a"/>
        <path d="${wedge(96, 122)}" fill="#3db4ff"/>
        <path d="${wedge(122, 150)}" fill="#a65cff"/>
      </g>
      <g clip-path="url(#${clip})" opacity=".55"><path d="${wedge(236, 252)}" fill="#ffffff" filter="url(#soft)"/></g>`,
    rings: `<circle cx="${CX}" cy="${CY}" r="${R - 6}" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="2"/>`,
    hubFill: "#e9ebf0", hubStroke: "#9aa0ac", hubSw: 2, hole: "#0e0907", holeStroke: "#7d828f", holeSw: 2,
    case: "#2a1d16", caseStroke: "#0d0704", caseSw: 4, insert: "url(#insert)", hinge: "#1a110c", hingeLine: "#4a372a",
    art: `<path d="M172 250 H292 M172 268 H244" stroke="#ffe0c2" stroke-width="8" stroke-linecap="round"/><rect x="318" y="244" width="40" height="40" rx="4" fill="#ffe0c2" opacity=".85"/>`,
    glint: `<path d="M146 224 H376" stroke="#ffffff" stroke-opacity=".55" stroke-width="3" stroke-linecap="round"/>`,
    slat: "url(#wood)", post: "url(#post)", gap: "#170b04", grain: "#5e3512", grainOp: ".55", nail: "#2a1608", handle: "#170b04",
    shadow: true,
  },
  paper: {
    bg: "", bgFill: "#ffffff",
    defs: "",
    stroke: "#000000", sw: 8,
    back: "#555555", backTop: "#555555",
    disc: "#e2e2e2", discEdge: "#000000",
    // Sheen as value, not hue: two pale highlight wedges and two mid-gray ones.
    sheen: (clip) => `
      <g clip-path="url(#${clip})">
        <path d="${wedge(222, 262)}" fill="#ffffff"/>
        <path d="${wedge(42, 82)}" fill="#ffffff"/>
        <path d="${wedge(290, 318)}" fill="#b4b4b4"/>
        <path d="${wedge(110, 138)}" fill="#b4b4b4"/>
      </g>`,
    rings: `<circle cx="${CX}" cy="${CY}" r="${R - 26}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="3"/>`,
    hubFill: "#ffffff", hubStroke: "#000000", hubSw: 5, hole: "#ffffff", holeStroke: "#000000", holeSw: 6,
    case: "#ffffff", caseStroke: "#000000", caseSw: 8, insert: "#000000", hinge: "#ffffff", hingeLine: "#000000",
    art: `<path d="M172 250 H292 M172 268 H244" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/><rect x="318" y="244" width="40" height="40" rx="4" fill="#ffffff"/>`,
    glint: "",
    slat: "#3a3a3a", post: "#000000", gap: "#000000", grain: "#8a8a8a", grainOp: "1", nail: "#ffffff", handle: "#000000",
    shadow: false,
  },
};

function art(p) {
  const s = p.stroke;
  return `
  <!-- crate back wall, seen over the front -->
  <rect x="72" y="262" width="368" height="56" rx="4" fill="${p.back}" stroke="${s}" stroke-width="${p.sw}"/>
  <rect x="72" y="262" width="368" height="10" rx="3" fill="${p.backTop}"/>

  <!-- the disc, half out of its case -->
  <clipPath id="discClip"><circle cx="${CX}" cy="${CY}" r="${R}"/></clipPath>
  <circle cx="${CX}" cy="${CY}" r="${R}" fill="${p.disc}"/>
  ${p.sheen("discClip")}
  ${p.rings}
  <circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${p.discEdge}" stroke-width="${p.sw}"/>
  <circle cx="${CX}" cy="${CY}" r="38" fill="${p.hubFill}" stroke="${p.hubStroke}" stroke-width="${p.hubSw}"/>
  <circle cx="${CX}" cy="${CY}" r="14" fill="${p.hole}" stroke="${p.holeStroke}" stroke-width="${p.holeSw}"/>

  <!-- jewel case -->
  ${p.shadow ? `<rect x="128" y="222" width="264" height="120" fill="#000" opacity=".45" filter="url(#shadow)"/>` : ""}
  <rect x="124" y="216" width="264" height="140" rx="6" fill="${p.case}" stroke="${p.caseStroke}" stroke-width="${p.caseSw}"/>
  <rect x="154" y="228" width="222" height="120" rx="2" fill="${p.insert}"/>
  ${p.art}
  <rect x="128" y="220" width="22" height="132" fill="${p.hinge}"/>
  <path d="M132 236 H146 M132 252 H146 M132 268 H146 M132 284 H146 M132 300 H146" stroke="${p.hingeLine}" stroke-width="3"/>
  <path d="M150 218 V352" stroke="${p.caseStroke}" stroke-width="${p.caseSw / 2}"/>
  ${p.glint}

  <!-- crate front: two slats between corner posts -->
  <rect x="64" y="304" width="384" height="148" rx="6" fill="${p.gap}" stroke="${s}" stroke-width="${p.sw}"/>
  <rect x="64" y="304" width="384" height="66" rx="5" fill="${p.slat}" stroke="${s}" stroke-width="${p.sw}"/>
  <rect x="64" y="384" width="384" height="68" rx="5" fill="${p.slat}" stroke="${s}" stroke-width="${p.sw}"/>
  <g stroke="${p.grain}" stroke-opacity="${p.grainOp}" stroke-width="3" fill="none" stroke-linecap="round">
    <path d="M108 326 C160 320 190 332 222 326"/><path d="M300 356 C340 350 360 360 404 352"/>
    <path d="M110 410 C170 402 230 418 300 408"/><path d="M180 432 C240 426 300 440 400 430"/>
  </g>
  <rect x="216" y="322" width="80" height="26" rx="13" fill="${p.handle}" stroke="${s}" stroke-width="${p.sw / 2}"/>
  <rect x="64" y="304" width="36" height="148" rx="5" fill="${p.post}" stroke="${s}" stroke-width="${p.sw}"/>
  <rect x="412" y="304" width="36" height="148" rx="5" fill="${p.post}" stroke="${s}" stroke-width="${p.sw}"/>
  <g fill="${p.nail}">
    <circle cx="82" cy="322" r="5"/><circle cx="82" cy="352" r="5"/><circle cx="82" cy="404" r="5"/><circle cx="82" cy="434" r="5"/>
    <circle cx="430" cy="322" r="5"/><circle cx="430" cy="352" r="5"/><circle cx="430" cy="404" r="5"/><circle cx="430" cy="434" r="5"/>
  </g>`;
}

// scale < 1 shrinks the drawing toward the centre (maskable safe zone is a
// circle of radius 40% = 204.8px; the crate corners sit 271px out, so 0.74).
function svg(look, { scale = 1, dy = 0 } = {}) {
  const p = PALETTES[look];
  const t = `translate(256 ${256 + dy}) scale(${scale}) translate(-256 -256)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>${p.bg}${p.defs}</defs>
  <rect width="512" height="512" fill="${p.bgFill}"/>
  <g transform="${t}">${art(p)}
  </g>
</svg>
`;
}

// The drawing spans y 78..456, a little below centre: nudge it up.
const FULL = { scale: 0.96, dy: -8 };
const MASK = { scale: 0.74, dy: -6 };

const outputs = [];
for (const look of ["color", "paper"]) {
  const suffix = look === "color" ? "" : "-paper";
  const full = svg(look, FULL), mask = svg(look, MASK);
  writeFileSync(join(here, `icon${suffix}.svg`), full);
  writeFileSync(join(here, `icon-maskable${suffix}.svg`), mask);
  outputs.push(
    [full, 180, `apple-touch-icon${suffix}.png`],
    [full, 192, `icon-192${suffix}.png`],
    [full, 512, `icon-512${suffix}.png`],
    [mask, 512, `icon-maskable-512${suffix}.png`],
  );
}
// Favicon: the full-colour drawing, as SVG.
writeFileSync(join(pub, "favicon.svg"), svg("color", FULL));

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [src, size, name] of outputs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0">${src.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`
  );
  mkdirSync(pub, { recursive: true });
  await page.screenshot({ path: join(pub, name), omitBackground: false, clip: { x: 0, y: 0, width: size, height: size } });
  console.log("wrote", name);
}
await browser.close();
