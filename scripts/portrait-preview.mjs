// Local-only GitHub Pages simulation for check-ui and the layered 404 portrait.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BASE_PATH } from '../src/data/site.config.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.json': 'application/json' };

export function preview() {
  return createServer(async (req, res) => {
    const send = (data, type, code = 200) => {
      res.writeHead(code, { 'Content-Type': type || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    };
    try {
      const route = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (!route.startsWith(BASE_PATH)) return send('', 'text/plain', 404);
      let file = path.resolve(dist, route.slice(BASE_PATH.length));
      const relative = path.relative(dist, file);
      if (relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(':')) return send('', 'text/plain', 403);
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      send(await readFile(file), mime[path.extname(file)]);
    } catch {
      try { send(await readFile(path.join(dist, '404.html')), mime['.html'], 404); }
      catch { send('Run npm run build first.', 'text/plain', 503); }
    }
  });
}

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4377);
  preview().listen(port, '127.0.0.1', () => {
    console.log('404     http://127.0.0.1:' + port + BASE_PATH + '123');
  });
}
