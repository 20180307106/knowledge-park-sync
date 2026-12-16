// Images are stored as base64 text (*.webp.b64) so the repo stays text-only;
// decode them back to .webp before the server starts.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('../public/assets/', import.meta.url).pathname;
let n = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.webp.b64')) {
      writeFileSync(p.slice(0, -4), Buffer.from(readFileSync(p, 'utf8'), 'base64'));
      n++;
    }
  }
})(root);
console.log(`decoded ${n} images`);
