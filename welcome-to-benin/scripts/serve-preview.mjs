// Sert la prévisualisation : http://localhost:3069  (preview/ + public/ comme racine statique)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp' };
const roots = [path.resolve('preview'), path.resolve('public')];
http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const rel = url === '/' ? 'index.html' : url.slice(1);
  for (const r of roots) {
    const f = path.join(r, rel);
    if (f.startsWith(r) && fs.existsSync(f) && fs.statSync(f).isFile()) {
      const size = fs.statSync(f).size; const range = req.headers.range;
      const type = types[path.extname(f).toLowerCase()] ?? 'application/octet-stream';
      if (range) {
        const [a, b] = range.replace('bytes=', '').split('-'); const start = Number(a); const end = b ? Number(b) : size - 1;
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        return fs.createReadStream(f, { start, end }).pipe(res);
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
      return fs.createReadStream(f).pipe(res);
    }
  }
  res.writeHead(404); res.end('not found');
}).listen(3069, () => console.log('Prévisualisation : http://localhost:3069'));
