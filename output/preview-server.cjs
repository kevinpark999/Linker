const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { render } = require('../scripts/render.cjs');
const previewPath = path.join(__dirname, 'app-preview.html');
fs.writeFileSync(previewPath, render(), 'utf8');
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  if (pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
  const assets = new Set(['thinking-mode.html', 'thinking-mode.js', 'study-concepts.html', 'live-app.js', 'live-study.js', 'material-input.js']);
  const asset = pathname.slice(1);
  if (assets.has(asset)) {
    response.writeHead(200, { 'Content-Type': asset.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(fs.readFileSync(path.join(__dirname, asset)));
    return;
  }
  if (pathname !== '/' && pathname !== '/app-preview.html') { response.writeHead(404); response.end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(render());
});
const port = Number(process.env.PORT || 5217);
server.listen(port, '127.0.0.1', () => process.stdout.write(`Preview: http://127.0.0.1:${port}/\n`));
