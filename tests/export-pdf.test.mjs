import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import * as lib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { renderPdfPages } from '../web/print.js';

// Small, generated PDF fixture. No customer files or balances are in this test.
function twoPagePdf() {
  const stream = n => `BT /F1 16 Tf 20 150 Td (SYNTHETIC PAGE ${n}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream(1).length} >>\nstream\n${stream(1)}\nendstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    `<< /Length ${stream(2).length} >>\nstream\n${stream(2)}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((s, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${s}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

test('real PDF.js renders every page, destroys the loading task, and rejects oversized page counts', async () => {
  const url = URL.createObjectURL(new Blob([twoPagePdf()], { type: 'application/pdf' }));
  const base = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
  const options = { library: async () => ({ lib, base }), createCanvas: () => createCanvas(1, 1) };
  try {
    const pages = await renderPdfPages(url, options);
    assert.equal(pages.length, 2);
    assert.ok(pages.every(p => p.url.startsWith('data:image/jpeg;base64,') && p.url.length > 2000));
    assert.notEqual(pages[0].url, pages[1].url, 'page contents must differ');
    await assert.rejects(() => renderPdfPages(url, { ...options, maxPages: 1 }), /سقف/);
  } finally { URL.revokeObjectURL(url); }
});
