const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { render, root } = require('./render.cjs');
const { headers } = require('../vercel.json');
// Only these public files may enter deployment output. Never copy the workspace.
const assets = [
  'thinking-mode.html', 'thinking-mode.js', 'study-concepts.html', 'live-app.js', 'live-study.js', 'material-input.js', 'math-text.js',
  'manifest.webmanifest', 'install.js', 'sw.js', 'linker-192.png', 'linker-512.png', 'linker-maskable.png',
  'privacy.html', 'privacy.js'
];
const vendorAssets = {
  'katex.min.js': path.join(path.dirname(require.resolve('katex')), 'katex.min.js'),
  'katex-license.txt': path.join(path.dirname(require.resolve('katex')), '..', 'LICENSE')
};
function build() {
  const files = new Map();
  function externalizeScripts(html) {
    return html.replace(/<script>([\s\S]*?)<\/script>/gi, (_, script) => {
      const hash = createHash('sha256').update(script).digest('hex');
      const name = `script-${hash}.js`;
      files.set(name, script);
      return `<script src="${name}"></script>`;
    });
  }
  const html = externalizeScripts(render()
    .replace('<body>', '<body data-live-app>')
    .replace('id="account-login"', 'id="account-login" hidden'));
  files.set('index.html', html);
  files.set('app-preview.html', html);
  for (const asset of assets) {
    const source = fs.readFileSync(path.join(root, 'output', asset));
    files.set(asset, asset.endsWith('.html') ? externalizeScripts(source.toString('utf8')) : source);
  }
  files.set('robots.txt', 'User-agent: *\nDisallow: /\n');
  for (const [name, source] of Object.entries(vendorAssets)) files.set(name, fs.readFileSync(source));

  for (const relative of ['dist', '.vercel/output/static']) {
    const target = path.resolve(root, relative);
    fs.mkdirSync(target, { recursive: true });
    // Remove stale files from these dedicated build output directories.
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      if (!entry.isFile()) throw new Error(`Unexpected directory in build output: ${entry.name}`);
      fs.unlinkSync(path.join(target, entry.name));
    }
    for (const [name, contents] of files) fs.writeFileSync(path.join(target, name), contents);
  }
  // Vercel Build Output API: deploy exactly the files built and checked in CI.
  fs.writeFileSync(path.join(root, '.vercel/output/config.json'), JSON.stringify({
    version: 3,
    routes: [
      { src: '/(.*)', headers: Object.fromEntries(headers[0].headers.map(({ key, value }) => [key, value])), continue: true },
      { handle: 'filesystem' }
    ]
  }, null, 2) + '\n');
  console.log('Built the app frontend in dist/ and .vercel/output/.');
}
if (require.main === module) build();
module.exports = { build, assets, vendorAssets };
