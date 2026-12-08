// Downloads JetBrains Mono woff2 files (Fontshare) into src/assets/fonts/.
// Font binaries are deliberately NOT committed — fetched at build time so
// the deployed site self-hosts the font and the repo stays text-only.
// Runs automatically before `npm run build` (prebuild); skips existing
// files; pass --force to re-fetch.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEIGHTS = [400, 500, 700];
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'fonts');
const force = process.argv.includes('--force');

await mkdir(outDir, { recursive: true });

const missing = [];
for (const weight of WEIGHTS) {
  const file = join(outDir, `jetbrains-mono-${weight}.woff2`);
  if (!force) {
    try { await access(file); continue; } catch { /* not downloaded yet */ }
  }
  missing.push(weight);
}
if (missing.length === 0) {
  console.log('JetBrains Mono fonts already present, skipping download.');
  process.exit(0);
}

const cssUrl = `https://api.fontshare.com/v2/css?f[]=jet-brains-mono@${WEIGHTS.join(',')}&display=swap`;
const css = await (await fetch(cssUrl)).text();

for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
  const weight = Number(block[1].match(/font-weight:\s*(\d+)/)?.[1]);
  const url = block[1].match(/url\('(?:https:)?\/\/([^']+\.woff2)'\)/)?.[1];
  if (!missing.includes(weight) || !url) continue;
  const res = await fetch(`https://${url}`);
  if (!res.ok) throw new Error(`Font download failed for weight ${weight}: HTTP ${res.status}`);
  await writeFile(join(outDir, `jetbrains-mono-${weight}.woff2`), Buffer.from(await res.arrayBuffer()));
  console.log(`Downloaded jetbrains-mono-${weight}.woff2`);
}
