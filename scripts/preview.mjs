import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { localRuntime } from './local-runtime.mjs';

const mode = '.preview';
const env = await localRuntime(mode);
await env.DB.prepare("INSERT OR IGNORE INTO members(email,name,actor_id,role) VALUES('owner@preview.invalid','حسابدار نمونه','preview-owner','owner')").bind().run();

await import('./build.mjs');
const { default: worker } = await import('../dist/server/index.js');
const portPosition = process.argv.indexOf('--port');
const port = portPosition < 0 ? Number(process.env.PORT || 3000) : Number(process.argv[portPosition + 1]);
createServer(async (incoming, outgoing) => {
  try {
    const headers = new Headers(incoming.headers);
    const id = 'owner';
    headers.set('oai-authenticated-user-id', 'preview-' + id);
    headers.set('oai-authenticated-user-email', id + '@preview.invalid');
    headers.set('oai-authenticated-user-full-name', encodeURIComponent(id === 'owner' ? 'حسابدار نمونه' : id));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    const request = new Request('http://' + headers.get('host') + incoming.url, {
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
}).listen(port, '0.0.0.0', () => console.log('Petty cash preview listening on port ' + port));
