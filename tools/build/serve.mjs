import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { basePath, root } from '../config.mjs';

const dir = resolve(root, 'web', 'out');
const prefix = basePath();
const portAt = process.argv.indexOf('--port');
const hostAt = process.argv.indexOf('--hostname');
const port = portAt === -1 ? 3001 : Number(process.argv[portAt + 1]);
const host = hostAt === -1 ? '127.0.0.1' : process.argv[hostAt + 1];
if (!existsSync(join(dir, 'index.html'))) throw new Error('请先运行 npm run build');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('预览端口无效');

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.ttf': 'font/ttf' };
createServer((request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new Error('method');
    if (prefix && path === '/') {
      response.writeHead(302, { Location: prefix + '/' }).end();
      return;
    }
    if (prefix && !path.startsWith(prefix + '/')) throw new Error('prefix');
    let file = resolve(dir, '.' + path.slice(prefix.length));
    if (file !== dir && !file.startsWith(dir + sep)) throw new Error('path');
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!statSync(file).isFile()) throw new Error('file');
    response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, host, () => console.log('http://' + host + ':' + port + prefix + '/'));
