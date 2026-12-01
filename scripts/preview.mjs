import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { localRuntime } from './local-runtime.mjs';

const mode = '.preview';
const env = await localRuntime(mode);
env.ZARYAAL_OWNER_EMAIL = 'admin@zaryaal.app';
for (const name of ['ZARYAAL_SHEETS_URL', 'ZARYAAL_SHEETS_TOKEN']) {
  if (process.env[name]) env[name] = process.env[name];
}

await import('./build.mjs');
const { default: worker } = await import('../dist/server/index.js');
const arg = name => {
  const position = process.argv.indexOf('--' + name);
  return position < 0 ? null : process.argv[position + 1];
};
const port = Number(arg('port') ?? process.env.PORT ?? 3000);
const host = arg('host') ?? process.env.HOST ?? '127.0.0.1';
createServer(async (incoming, outgoing) => {
  try {
    const headers = new Headers(incoming.headers);
    const id = 'owner';
    headers.set('oai-authenticated-user-id', 'preview-' + id);
    headers.set('oai-authenticated-user-email', id + '@preview.invalid');
    headers.set('oai-authenticated-user-full-name', encodeURIComponent(id === 'owner' ? 'حسابدار نمونه' : id));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    const request = new Request('http://' + (headers.get('host') || 'localhost') + incoming.url, {
      method: incoming.method, headers, ...(incoming.method === 'POST' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
    console.error(error.message);
  }
}).listen(port, host, () => console.log('Petty cash preview listening on http://' + host + ':' + port));
