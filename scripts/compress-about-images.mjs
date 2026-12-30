// One-off (rerunnable) image optimizer for public/images/about/.
// The owner's photos were placed here at 1.3–3.9 MB each (19 MB total), which made /about very
// slow to load. This script resizes + re-encodes them in place:
//   *small.jpg → max width 800px  (card layer, 3:4, retina)
//   *big.jpg   → max width 1600px (full-screen background)
// Originals are backed up to data/backups/about-originals/ (git-ignored) before overwriting.
// Usage: node scripts/compress-about-images.cjs
import { mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(process.cwd(), "public", "images", "about");
const backupDir = path.join(process.cwd(), "data", "backups", "about-originals");
mkdirSync(backupDir, { recursive: true });

const files = readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f));
if (files.length === 0) {
  console.log(`No images found in ${dir}`);
  process.exit(0);
}

let beforeTotal = 0;
let afterTotal = 0;
for (const name of files) {
  const file = path.join(dir, name);
  const before = statSync(file).size;
  beforeTotal += before;

  // Back up the original once (never overwrite an existing backup).
  const backup = path.join(backupDir, name);
  if (!statSync(backup, { throwIfNoEntry: false })) writeFileSync(backup, readFileSync(file));

  const isBig = /big/i.test(name);
  const maxW = isBig ? 1600 : 800;

  let pipe = sharp(file).rotate(); // honor EXIF orientation
  pipe = isBig
    ? pipe.resize({ width: maxW, withoutEnlargement: true })
    : pipe.resize({ width: maxW, height: Math.round(maxW * 4 / 3), fit: "cover", withoutEnlargement: true });

  const buf = await pipe.jpeg({ quality: isBig ? 74 : 78, mozjpeg: true }).toBuffer();
  writeFileSync(file, buf);
  const after = buf.length;
  afterTotal += after;
  console.log(`${name}:  ${(before / 1024 / 1024).toFixed(2)} MB  →  ${(after / 1024).toFixed(0)} KB`);
}

console.log(
  `\nTotal: ${(beforeTotal / 1024 / 1024).toFixed(1)} MB → ${(afterTotal / 1024 / 1024).toFixed(2)} MB` +
  ` (originals backed up in ${path.relative(process.cwd(), backupDir)})`
);
