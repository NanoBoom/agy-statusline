import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'dist');
fs.rmSync(outDir, { recursive: true, force: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'agy-statusline.ts')],
  bundle: true,
  splitting: true,
  minify: true,
  treeShaking: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  packages: 'external',
  outdir: outDir,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  sourcemap: false,
  logLevel: 'info',
});
