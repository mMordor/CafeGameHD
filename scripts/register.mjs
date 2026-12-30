// Lets plain Node run the TypeScript domain/storage code (used by tests and scripts):
// resolves extensionless relative imports and the "@/" alias, and loads .env.local
// (Next loads it for the app; plain node does not).
import { readFileSync } from "node:fs";
import { register } from "node:module";
import path from "node:path";

for (const name of [".env.local", ".env"]) {
  let text;
  try {
    text = readFileSync(path.join(process.cwd(), name), "utf8");
  } catch {
    continue;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[m[1]] === undefined || process.env[m[1]] === "") process.env[m[1]] = val;
  }
}

register("./loader.mjs", import.meta.url);
