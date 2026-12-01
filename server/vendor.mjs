// Copies the font and the Excel library from node_modules into server/vendor (run inside the Docker build).
import { mkdir, copyFile, writeFile } from 'node:fs/promises';

const nm = p => new URL('../node_modules/' + p, import.meta.url);
const out = p => new URL('./vendor/' + p, import.meta.url);
await mkdir(out(''), { recursive: true });
await copyFile(nm('xlsx/dist/xlsx.full.min.js'), out('xlsx.full.min.js'));
await copyFile(nm('vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2'), out('Vazirmatn.woff2'));
await copyFile(nm('vazirmatn/OFL.txt'), out('Vazirmatn-OFL.txt'));
await writeFile(out('vazirmatn.css'), `@font-face{font-family:'Vazirmatn';src:url('/vendor/Vazirmatn.woff2') format('woff2-variations'),url('/vendor/Vazirmatn.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap}\n`);
console.log('vendor files ready');
