// 本地静态服务器：本机 Python http.server 会把 .js 当成 text/plain，ES module 会被浏览器拒绝，所以用 Node 显式指定 MIME。
// 同时提供 ETag 协商缓存、带 ?v= 资源的强缓存，以及 gzip / brotli 压缩（three.js 与 GLB 体积较大，明文传输明显偏慢）。
// 用法：node serve.mjs [port]，默认 8123。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';

const ROOT = resolve(process.cwd());
const PORT = Number(process.argv[2] || 8123);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

// 已压缩格式（png/jpg/webp/woff2）再压缩没有收益，只压文本与几何数据。
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.glb', '.gltf', '.txt', '.md']);

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const encoded = new Map();

function pickEncoding(header, ext) {
  if (!COMPRESSIBLE.has(ext) || !header) return null;
  const accept = String(header).toLowerCase();
  if (accept.includes('br')) return 'br';
  if (accept.includes('gzip')) return 'gzip';
  return null;
}

async function compress(body, encoding) {
  return encoding === 'br'
    ? brotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
    : gzipAsync(body, { level: 6 });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(ROOT, path));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    let target = file;
    const info = await stat(file).catch(() => null);
    if (info && info.isDirectory()) target = join(file, 'index.html');

    const targetInfo = await stat(target);
    const etag = `W/"${targetInfo.size.toString(16)}-${Math.trunc(targetInfo.mtimeMs).toString(16)}"`;
    const ext = extname(target).toLowerCase();
    // 带 ?v= 的资源按约定「改文件必须升版本号」，可以缓存一周；其余走 ETag 协商。
    // 不写 immutable：版本号漏改时，强制刷新仍能立刻拿到新文件。
    const cacheControl = url.searchParams.has('v') ? 'public, max-age=604800' : 'no-cache';

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl, Vary: 'Accept-Encoding' }).end();
      return;
    }

    const body = await readFile(target);
    const encoding = pickEncoding(req.headers['accept-encoding'], ext);
    let payload = body;
    if (encoding) {
      const key = `${target}|${etag}|${encoding}`;
      if (!encoded.has(key)) {
        if (encoded.size > 256) encoded.clear();
        encoded.set(key, await compress(body, encoding));
      }
      payload = encoded.get(key);
    }

    const headers = {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
      ETag: etag,
      Vary: 'Accept-Encoding',
      'Content-Length': payload.length
    };
    if (encoding) headers['Content-Encoding'] = encoding;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : payload);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`serving ${ROOT} at http://127.0.0.1:${PORT}/`);
});
