// Regenerates the About page images (public/images/about/*). Needs `sharp` (npm i -D sharp).
// - small / big WebP versions of the café photos in public/images
// - original vector illustrations for the Standard PC, Pro PC and PS5 cards (no photos exist for them)
const path = require("path");
const sharp = require(process.env.SHARP_PATH || "sharp");
const root = path.resolve(__dirname, "..");
const out = (n) => path.join(root, "public/images/about", n);

const fan = (cx, cy, r, tone) => `
  <g transform="translate(${cx} ${cy})">
    <circle r="${r}" fill="#0a0b11" stroke="${tone}" stroke-width="2.5"/>
    ${[0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="0" cy="${-r * 0.45}" rx="${r * 0.2}" ry="${r * 0.42}" fill="${tone}" fill-opacity="0.55" transform="rotate(${a})"/>`).join("")}
    <circle r="${r * 0.18}" fill="${tone}"/>
  </g>`;

const pcCase = (accent, accent2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 440" width="900" height="1320">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.22"/><stop offset="0.55" stop-color="#0b0c12" stop-opacity="0.92"/><stop offset="1" stop-color="${accent2}" stop-opacity="0.2"/></linearGradient>
    <filter id="f" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect x="38" y="16" width="224" height="384" rx="22" fill="#0b0c12" stroke="${accent}" stroke-width="3" filter="url(#f)"/>
  <rect x="64" y="400" width="26" height="10" rx="4" fill="#15161f"/><rect x="210" y="400" width="26" height="10" rx="4" fill="#15161f"/>
  ${[0, 1, 2, 3, 4].map((i) => `<rect x="${96 + i * 20}" y="26" width="12" height="3" rx="1.5" fill="${accent}" fill-opacity="0.35"/>`).join("")}
  <rect x="52" y="40" width="196" height="312" rx="14" fill="url(#g)" stroke="${accent2}" stroke-opacity="0.5"/>
  ${fan(88, 92, 26, accent)}${fan(88, 160, 26, accent2)}${fan(88, 228, 26, accent)}
  <rect x="132" y="56" width="104" height="176" rx="8" fill="#12141d" stroke="${accent}" stroke-opacity="0.45"/>
  ${fan(170, 98, 24, accent2)}
  ${[0, 1, 2, 3].map((i) => `<rect x="${204 + i * 6}" y="66" width="4" height="60" rx="2" fill="${accent2}" fill-opacity="0.8"/>`).join("")}
  <rect x="118" y="244" width="124" height="40" rx="7" fill="#171a26" stroke="${accent}" stroke-width="2" filter="url(#f)"/>
  ${fan(150, 264, 13, accent2)}${fan(208, 264, 13, accent2)}
  <rect x="120" y="286" width="120" height="3" rx="1.5" fill="${accent}"/>
  <rect x="52" y="304" width="196" height="48" rx="10" fill="#0d0e15"/>
  ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${72 + i * 24}" y="318" width="14" height="3" rx="1.5" fill="${accent}" fill-opacity="0.3"/>`).join("")}
  <circle cx="150" cy="378" r="7" fill="${accent}" filter="url(#f)"/>
  <polygon points="58,44 118,44 58,150" fill="#fff" fill-opacity="0.05"/>
</svg>`;

const console5 = (accent, accent2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 440" width="900" height="1320">
  <defs>
    <linearGradient id="s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#D9DEE8"/><stop offset="0.5" stop-color="#FFFFFF"/><stop offset="1" stop-color="#D3D9E4"/></linearGradient>
    <filter id="f" x="-40%" y="-10%" width="180%" height="120%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <path d="M96 388h108l14 24H82z" fill="#14161d"/><ellipse cx="150" cy="414" rx="78" ry="9" fill="#000" fill-opacity="0.35"/>
  <rect x="112" y="34" width="76" height="356" rx="22" fill="#0b0c10"/>
  <path d="M118 34C58 58 46 176 54 262c5 62 34 112 64 128z" fill="url(#s)"/>
  <path d="M182 34c60 24 72 142 64 228-5 62-34 112-64 128z" fill="url(#s)"/>
  <rect x="146" y="64" width="8" height="300" rx="4" fill="${accent}" filter="url(#f)"/>
  <rect x="128" y="360" width="44" height="6" rx="3" fill="${accent2}" fill-opacity="0.8"/>
  <path d="M76 90c-10 40-12 96-8 140" stroke="#fff" stroke-opacity="0.55" stroke-width="5" stroke-linecap="round" fill="none"/>
  <circle cx="150" cy="44" r="4" fill="#1d2029"/>
</svg>`;

(async () => {
  const art = { "pc-standard": pcCase("#FF007F", "#00E5FF"), "pc-pro": pcCase("#00B8D9", "#2BD9BE"), ps5: console5("#0070D1", "#5CC8FF") };
  for (const [name, svg] of Object.entries(art)) {
    const buf = Buffer.from(svg);
    await sharp(buf, { density: 144 }).resize({ width: 900 }).webp({ quality: 88 }).toFile(out(`${name}-big.webp`));
    await sharp(buf, { density: 96 }).resize({ width: 300 }).webp({ quality: 85 }).toFile(out(`${name}-small.webp`));
  }
  const photos = { "hot-drinks": "hot-drinks.png", "cold-drinks": "cold-drinks.png", food: "food.png" };
  for (const [name, file] of Object.entries(photos)) {
    const src = path.join(root, "public/images", file);
    await sharp(src).webp({ quality: 90 }).toFile(out(`${name}-big.webp`)); // original resolution
    await sharp(src).resize({ width: 240 }).webp({ quality: 85 }).toFile(out(`${name}-small.webp`));
  }
  console.log("done");
})().catch((e) => { console.error(e); process.exit(1); });
