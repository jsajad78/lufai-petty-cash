// Copies the font and the Excel library from node_modules into server/vendor (run inside the Docker build).
import { mkdir, copyFile, writeFile, cp } from 'node:fs/promises';

const nm = p => new URL('../node_modules/' + p, import.meta.url);
const out = p => new URL('./vendor/' + p, import.meta.url);
await mkdir(out(''), { recursive: true });
await copyFile(nm('xlsx/dist/xlsx.full.min.js'), out('xlsx.full.min.js'));
// Render private PDF attachments locally, page by page, for the print packet.
await copyFile(nm('pdfjs-dist/build/pdf.mjs'), out('pdf.mjs'));
await copyFile(nm('pdfjs-dist/build/pdf.worker.mjs'), out('pdf.worker.mjs'));
await copyFile(nm('pdfjs-dist/LICENSE'), out('PDFjs-LICENSE.txt'));
for (const name of ['cmaps', 'standard_fonts', 'wasm']) await cp(nm(`pdfjs-dist/${name}`), out(name), { recursive: true });
await copyFile(nm('vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2'), out('Vazirmatn.woff2'));
await copyFile(nm('vazirmatn/OFL.txt'), out('Vazirmatn-OFL.txt'));
await writeFile(out('vazirmatn.css'), `@font-face{font-family:'Vazirmatn';src:url('/vendor/Vazirmatn.woff2') format('woff2-variations'),url('/vendor/Vazirmatn.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap}\n`);
console.log('vendor files ready');
