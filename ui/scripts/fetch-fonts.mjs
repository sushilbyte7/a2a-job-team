// Downloads Fontshare woff2 files into src/assets/fonts/ at build time.
// Font binaries are deliberately NOT committed — fetched during prebuild so
// the deployed site self-hosts its type and the repo stays text-only.
// Type system (see TYPOGRAPHY.md): Clash Display (display), General Sans
// (body/UI), JetBrains Mono (labels). Only the weights actually used.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FAMILIES = [
  { slug: 'clash-display', file: 'clash-display', weights: [600, 700] },
  { slug: 'general-sans', file: 'general-sans', weights: [400, 500, 600, 700] },
  { slug: 'jet-brains-mono', file: 'jetbrains-mono', weights: [400, 500, 700] },
];
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'fonts');
const force = process.argv.includes('--force');

await mkdir(outDir, { recursive: true });

for (const fam of FAMILIES) {
  const missing = [];
  for (const weight of fam.weights) {
    const file = join(outDir, `${fam.file}-${weight}.woff2`);
    if (!force) {
      try { await access(file); continue; } catch { /* not downloaded yet */ }
    }
    missing.push(weight);
  }
  if (missing.length === 0) {
    console.log(`${fam.file} fonts already present, skipping download.`);
    continue;
  }
  const cssUrl = `https://api.fontshare.com/v2/css?f[]=${fam.slug}@${fam.weights.join(',')}&display=swap`;
  const css = await (await fetch(cssUrl)).text();
  for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const weight = Number(block[1].match(/font-weight:\s*(\d+)/)?.[1]);
    const url = block[1].match(/url\('(?:https:)?\/\/([^']+\.woff2)'\)/)?.[1];
    if (!missing.includes(weight) || !url) continue;
    const res = await fetch(`https://${url}`);
    if (!res.ok) throw new Error(`Font download failed for ${fam.file} ${weight}: HTTP ${res.status}`);
    await writeFile(join(outDir, `${fam.file}-${weight}.woff2`), Buffer.from(await res.arrayBuffer()));
    console.log(`Downloaded ${fam.file}-${weight}.woff2`);
  }
}
