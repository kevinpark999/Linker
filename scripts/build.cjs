const fs = require('node:fs');
const path = require('node:path');
const { render, root } = require('./render.cjs');
// Only these public files may enter deployment output. Never copy the workspace.
const assets = ['thinking-mode.html', 'thinking-mode.js', 'study-concepts.html'];
function build() {
  const html = render();
  for (const relative of ['dist', '.vercel/output/static']) {
    const target = path.resolve(root, relative);
    fs.mkdirSync(target, { recursive: true });
    // Clean only known generated files; never recursively delete a computed path.
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      if (!entry.isFile()) throw new Error(`Unexpected directory in build output: ${entry.name}`);
      fs.unlinkSync(path.join(target, entry.name));
    }
    fs.writeFileSync(path.join(target, 'index.html'), html);
    fs.writeFileSync(path.join(target, 'app-preview.html'), html);
    for (const asset of assets) fs.copyFileSync(path.join(root, 'output', asset), path.join(target, asset));
    fs.writeFileSync(path.join(target, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  }
  // Vercel Build Output API: deploy exactly the files built and checked in CI.
  fs.writeFileSync(path.join(root, '.vercel/output/config.json'), JSON.stringify({
    version: 3,
    routes: [
      { src: '/(.*)', headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'public, max-age=0, must-revalidate'
      }, continue: true },
      { handle: 'filesystem' }
    ]
  }, null, 2) + '\n');
  console.log('Built dist/ and .vercel/output/ (static prototype; no live authentication or AI).');
}
if (require.main === module) build();
module.exports = { build, assets };
