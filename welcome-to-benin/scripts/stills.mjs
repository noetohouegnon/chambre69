// Rend des images de contrôle (still) sans re-bundler à chaque fois.
// Usage : node scripts/stills.mjs <Composition> <outDir> <sec,sec,...>
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
import fs from 'node:fs';
const [, , id, outDir, secs] = process.argv;
fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts'), publicDir: path.resolve('public') });
const browserExecutable = '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const comp = await selectComposition({ serveUrl, id, browserExecutable });
for (const sec of secs.split(',').map(Number)) {
  const frame = Math.min(comp.durationInFrames - 1, Math.round(sec * comp.fps));
  await renderStill({ composition: comp, serveUrl, output: path.join(outDir, `${id}_${String(sec).replace('.', '_')}.jpg`), frame, imageFormat: 'jpeg', jpegQuality: 88, browserExecutable });
  console.log('still', id, sec);
}
