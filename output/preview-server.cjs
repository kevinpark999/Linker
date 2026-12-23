const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { render } = require('../scripts/render.cjs');
const { assets, vendorAssets } = require('../scripts/build.cjs');
const previewPath = path.join(__dirname, 'app-preview.html');
fs.writeFileSync(previewPath, render(), 'utf8');
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  if (pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
  const asset = pathname.slice(1);
  if (assets.includes(asset) || Object.hasOwn(vendorAssets, asset)) {
    const type = {'.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'};
    response.writeHead(200, { 'Content-Type': type[path.extname(asset)] || 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(fs.readFileSync(vendorAssets[asset] ?? path.join(__dirname, asset)));
    return;
  }
  if (pathname !== '/' && pathname !== '/app-preview.html') { response.writeHead(404); response.end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(render());
});
const port = Number(process.env.PORT || 5217);
server.listen(port, '127.0.0.1', () => process.stdout.write(`Preview: http://127.0.0.1:${port}/\n`));
