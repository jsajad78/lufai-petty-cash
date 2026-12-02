// Local preview: serves web/ and answers /api with the Apps Script code running on the in-memory runtime.
// Usage: npm run dev  → http://localhost:8080  (initial passwords at /__passwords; loopback only). Data lives in memory only.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createRuntime } from './gas-mock.mjs';

// A tiny stand-in for DeepSeek so the agent flow can be clicked through without a key.
const fakeDeepSeek = body => {
  // Match only the person's message and real image parts, not the server's scaffolding text (it mentions «شارژ ناتمام»).
  const content = body.messages.at(-1).content, parts = Array.isArray(content) ? content : [{ type: 'text', text: String(content) }];
  const msg = parts.map(x => x.type === 'image_url' ? 'image' : String(x.text || '').split('پیام کاربر:\n').slice(1).join('')).join(' ');
  const plan = /روکش/.test(msg) ? { intent: 'cover', reply: 'هزینه‌های آماده:' }
    : /شارژ/.test(msg) ? { intent: 'charge', reply: 'شارژ را بررسی کن.', charge: { amount_rial: null, custodian: null } }
    : /مانده/.test(msg) ? { intent: 'balance', reply: 'مانده:' }
    : /image/.test(msg) ? { intent: 'expense', reply: 'فاکتور و فیش را خواندم.', expenses: [{ amount_rial: 35000000, description: 'خرید کارتریج', method: 'card', categoryId: 'office', confidence: 0.9, images: [0, 1] }], images: [{ index: 0, kind: 'invoice' }, { index: 1, kind: 'slip' }] }
    : { intent: 'chat', reply: 'dev: بدون کلید واقعی، موتور قاعده پاسخ می‌دهد.' };
  if (!/image|روکش|شارژ|مانده/.test(msg)) return { status: 500, json: { error: { message: 'dev' } } };
  return { json: { choices: [{ finish_reason:'stop', message:{role:'assistant',content:JSON.stringify(plan)} }] } };
};
const rt = createRuntime({ ai: fakeDeepSeek });
rt.setup();
rt.props.set('DEEPSEEK_API_KEY', 'dev-fake');
const port = Number(process.env.PORT || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.wasm':'application/wasm', '.woff2':'font/woff2', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp' };
createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/api') {
      let body = ''; for await (const c of req) body += c;
      const { action, payload, token } = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(rt.api(action, payload, token)));
    }
    if (req.url === '/config.js') { res.writeHead(200, { 'Content-Type': types['.js'] }); return res.end("window.LUFAI_API_URL = '/api';window.LUFAI_PDF_BASE='/vendor/';"); }
    // The bundled Apps Script page, with google.script.run bridged to /api (checks the one-file build).
    if (req.url === '/gas') {
      const shim = `<script>window.google={script:{get run(){let ok=()=>{},bad=()=>{};const r={withSuccessHandler(f){ok=f;return r},withFailureHandler(f){bad=f;return r},api(a,p,t){fetch('/api',{method:'POST',body:JSON.stringify({action:a,payload:p,token:t})}).then(x=>x.json()).then(ok,bad)}};return r}}}</script>`;
      const html = (await readFile(new URL('../apps-script/Index.html', import.meta.url), 'utf8')).replace('<head>', '<head>' + shim);
      res.writeHead(200, { 'Content-Type': types['.html'] }); return res.end(html);
    }
    if (req.url === '/__passwords') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(rt.sheetRows('رمزهای اولیه'))); }
    const path = req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]);
    if(path.includes('..') || path.includes('\\')) {res.writeHead(400);return res.end();}
    let file = await readFile(new URL(path.startsWith('/vendor/') ? '../server'+path : '../web'+path, import.meta.url));
    if(path==='/index.html')file=Buffer.from(file.toString().replace('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js','/vendor/xlsx.full.min.js').replace(/https:\/\/fonts\.googleapis\.com\/css2[^"]*/, '/vendor/vazirmatn.css'));
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }); res.end(file);
  } catch { res.writeHead(404); res.end(); }
}).listen(port, '127.0.0.1', () => console.log(`dev: http://127.0.0.1:${port} (test memory only; initial passwords at /__passwords)`));
