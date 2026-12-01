import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
const assets = {};
for (const [route, file, type, binary] of [
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/auth.js', 'auth.js', 'text/javascript; charset=utf-8'],
  ['/catalog.js', 'catalog.js', 'text/javascript; charset=utf-8'],
  ['/evidence.js', 'evidence.js', 'text/javascript; charset=utf-8'],
  ['/tour.js', 'tour.js', 'text/javascript; charset=utf-8'],
  ['/brand/official.webp', 'brand/lufai-official.webp', 'image/webp', true],
  ['/favicon.ico', 'brand/lufai-favicon.png', 'image/png', true],
  ['/brand/vazirmatn.woff2', 'brand/Vazirmatn-Variable.woff2', 'font/woff2', true],
  ['/brand/OFL.txt', 'brand/OFL.txt', 'text/plain; charset=utf-8'],
  ['/print.js', 'print.js', 'text/javascript; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
  ['/manifest.webmanifest', 'manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['/sw.js', 'sw.js', 'text/javascript; charset=utf-8'],
  ['/pwa-192.png', 'brand/pwa-192.png', 'image/png', true],
  ['/pwa-512.png', 'brand/pwa-512.png', 'image/png', true],
]) {
  assets[route] = { body: await readFile('web/' + file, binary ? 'base64' : 'utf8'), type, binary };
}
await cp('worker', 'dist/server', { recursive: true });
await writeFile('dist/server/assets.js', 'export default ' + JSON.stringify(assets));
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
