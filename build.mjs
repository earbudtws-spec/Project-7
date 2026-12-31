import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const out = 'android/app/src/main/assets/www';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({ entryPoints: ['web/app.js'], bundle: true, format: 'esm', target: 'chrome74', minify: false, external: ['node:module', 'module'], outfile: `${out}/app.js` });
for (const f of ['index.html', 'style.css', 'font.ttf']) cpSync(`web/${f}`, `${out}/${f}`);
cpSync('node_modules/manifold-3d/manifold.wasm', `${out}/manifold.wasm`);
