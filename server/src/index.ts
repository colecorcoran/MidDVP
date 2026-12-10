// One web service: serves the built game and runs the multiplayer socket on the same port.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { Server } from 'socket.io';

const port = Number(process.env.PORT) || 3001;
const dist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const zipped = new Map<string, Buffer>();

async function serve(req: IncomingMessage, res: ServerResponse) {
  let path = (req.url ?? '/').split('?')[0];
  if (path === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  if (path === '/') path = '/index.html';
  const file = normalize(join(dist, path));
  if (!file.startsWith(dist.endsWith(sep) ? dist : dist + sep)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    let body: Buffer = await readFile(file);
    const headers: Record<string, string> = {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (/\.(js|json|css|html)$/.test(file) && /\bgzip\b/.test(String(req.headers['accept-encoding']))) {
      if (!zipped.has(file)) zipped.set(file, gzipSync(body));
      body = zipped.get(file)!;
      headers['content-encoding'] = 'gzip';
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found. Run "npm run build" first.');
  }
}

const http = createServer((req, res) => void serve(req, res));
const io = new Server(http, { maxHttpBufferSize: 10_000 });

io.on('connection', (socket) => {
  console.log('player connected', socket.id);
  socket.on('disconnect', () => console.log('player left', socket.id));
});

http.listen(port, '0.0.0.0', () => {
  console.log(`MidDVP is running:  http://localhost:${port}`);
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) console.log(`Same Wi-Fi players:  http://${net.address}:${port}`);
    }
  }
});
