// Builds the whole thing into one HTML file, physics worker, bakes, fonts and all:
// dist-single/aftershock.html. For a Claude artifact, or handing somebody a copy without deploying.
import { build } from 'esbuild';
import { mkdir, readdir, writeFile } from 'node:fs/promises';

/** Replaces a module with other source, looked up by the end of its path. */
const swap = (file, contents) => ({
  name: `swap-${file}`,
  setup(b) {
    b.onLoad({ filter: new RegExp(`${file}\\.ts$`) }, () => ({ contents, loader: 'ts', resolveDir: process.cwd() }));
  },
});
const shared = { bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, outdir: 'out', logOverride: { 'empty-import-meta': 'silent' } };

const bakes = (await readdir('public/bake')).filter((f) => f.endsWith('.bin'));
const worker = await build({
  ...shared,
  entryPoints: ['src/sim/worker.ts'],
  loader: { '.bin': 'binary' },
  plugins: [swap('bakes', `
    ${bakes.map((f, i) => `import b${i} from './public/bake/${f}';`).join('\n')}
    const all: Record<string, Uint8Array> = { ${bakes.map((f, i) => `'${f}': b${i}`).join(', ')} };
    export const readBake = async (name: string) => all[name].slice().buffer;
  `)],
});
const page = await build({
  ...shared,
  entryPoints: ['src/main.tsx'],
  jsx: 'automatic',
  loader: { '.woff2': 'dataurl', '.woff': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
  plugins: [swap('spawn', `
    export const spawnWorker = () =>
      new Worker(URL.createObjectURL(new Blob([document.getElementById('worker')!.textContent!], { type: 'text/javascript' })));
  `)],
});
const text = (result, ext) => result.outputFiles.find((f) => f.path.endsWith(ext)).text;
const script = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<title>Aftershock</title>
<meta name="claude:search" content="Aftershock, a 3D game about tidying a candy store after an earthquake. Hunt 4,462 scattered sweets in first person, carry them in a basket, and sort them onto 54 candy racks, choosing which slots each brand gets. Fill a bowl of jawbreakers by hand, then scoop, split and pour the other 1,180 into jars. Reach goals, earn money, buy upgrades, a magnet, X-ray candy and a summon at the register, repair the store to make every piece pay more, put a giant gummy bear back together and buy him a golden top hat, and save with a code. Works on phones and computers. The menu also has a physics stress test with up to 8,000 items, four powers, a benchmark and a ten-minute soak.">
<style>${text(page, '.css')}</style>
</head>
<body>
<div id="root"></div>
<script type="text/plain" id="worker">${script(text(worker, '.js'))}</script>
<script>${script(text(page, '.js'))}</script>
</body>
</html>
`;
await mkdir('dist-single', { recursive: true });
await writeFile('dist-single/aftershock.html', html);
console.log(`dist-single/aftershock.html, ${(html.length / 1024 / 1024).toFixed(1)} MB`);
