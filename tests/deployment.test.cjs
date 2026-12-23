const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build, assets, vendorAssets } = require('../scripts/build.cjs');
const { root } = require('../scripts/render.cjs');
test('Vercel upload rules retain every input needed by the build command', () => {
  const rules = fs.readFileSync(path.join(root, '.vercelignore'), 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const required = [
    'package.json', 'vercel.json', 'tests/deployment.test.cjs',
    'scripts/check.cjs', 'scripts/build.cjs', 'scripts/render.cjs',
    'output/preview-shell.html', 'output/study-app.fragment.html', ...assets.map(name => `output/${name}`),
    ...fs.readdirSync(path.join(root, 'server/study-skills')).map(name => `server/study-skills/${name}/SKILL.md`)
  ];
  for (const file of required) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing build input: ${file}`);
    const parts = file.split('/');
    const candidates = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
    for (const rule of rules) {
      const pattern = rule.replace(/^\//, '').replace(/\/$/, '');
      assert.ok(!candidates.some(candidate => path.matchesGlob(candidate, pattern) ||
        (!rule.startsWith('/') && !pattern.includes('/') && path.matchesGlob(path.posix.basename(candidate), pattern))),
      `Vercel upload rule ${rule} excludes required build input ${file}`);
    }
  }
});

test('the API function includes language skills without publishing them as static assets', () => {
  const {functions} = require('../vercel.json');
  assert.equal(functions['api/*.mjs'].includeFiles, 'server/study-skills/**/SKILL.md');
});
test('deployment contains the assembled app and only public allowlisted assets', () => {
  build();
  const expected = [...assets, ...Object.keys(vendorAssets), 'index.html', 'app-preview.html', 'robots.txt'].sort();
  for (const directory of ['dist', '.vercel/output/static']) {
    const target = path.join(root, directory);
    const referencedScripts = new Set();
    const index = fs.readFileSync(path.join(target, 'index.html'), 'utf8');
    assert.equal(index, fs.readFileSync(path.join(target, 'app-preview.html'), 'utf8'));
    assert.match(index, /id="study-screens"/);
    for (const name of expected.filter(value => value.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(target, name), 'utf8');
      assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)|<[^>]*\son[a-z]+\s*=/i);
      for (const [, src] of html.matchAll(/<script src="(script-[a-f0-9]{64}\.js)"><\/script>/g)) referencedScripts.add(src);
      for (const [, link] of html.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)) {
        if (/^(?:https?:|data:|mailto:|\/\/)/.test(link)) continue;
        assert.ok(fs.existsSync(path.join(target, link.split(/[?#]/)[0])), `${name}: missing ${link}`);
      }
    }
    assert.deepEqual(fs.readdirSync(target).sort(), [...expected, ...referencedScripts].sort());
    assert.ok(referencedScripts.size > 0);
  }
  const config = JSON.parse(fs.readFileSync(path.join(root, '.vercel/output/config.json')));
  assert.equal(config.version, 3);
  assert.match(config.routes[0].headers['Content-Security-Policy'], /script-src 'self';/);
  assert.match(config.routes[0].headers['Content-Security-Policy'], /frame-ancestors 'none'/);
});

test('the installable app starts at a clean URL with intact icons and permitted resources', () => {
  const target = path.join(root, 'dist');
  const html = fs.readFileSync(path.join(target, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="manifest.webmanifest"/);
  assert.match(html, /<script defer src="install.js"><\/script>/);
  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'manifest.webmanifest')));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.short_name, 'Linker');
  for (const size of ['192x192', '512x512']) {
    assert.ok(manifest.icons.some(icon => icon.sizes === size && !icon.purpose));
  }
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  for (const {src, sizes} of manifest.icons) {
    const png = fs.readFileSync(path.join(target, src));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes);
    assert.deepEqual(png, fs.readFileSync(path.join(root, 'output', src)));
  }
  const policy = require('../vercel.json').headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
  assert.match(policy, /manifest-src 'self'/);
  assert.match(policy, /worker-src 'self'/);
});

test('offline fallback handles only launching Linker, leaving API and auth traffic alone', async () => {
  const origin = 'https://linker.example';
  let handle;
  const self = {location: {origin}, addEventListener(name, callback) { if (name === 'fetch') handle = callback; }};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'dist/sw.js'), 'utf8'), {
    self, Response, fetch: async () => { throw new Error('offline'); }
  });
  function request(pathname, mode = 'navigate', method = 'GET') {
    let response;
    handle({request: {method, mode, url: origin + pathname}, respondWith(value) { response = value; }});
    return response;
  }
  assert.equal(request('/api/auth/callback/google?code=example'), undefined);
  assert.equal(request('/?account=verified'), undefined);
  assert.equal(request('/api/profile', 'cors'), undefined);
  assert.equal(request('/api/material', 'cors', 'POST'), undefined);
  const offline = await request('/');
  assert.equal(offline.headers.get('Cache-Control'), 'no-store');
  assert.match(await offline.text(), /href="\/">다시 시도/);
});
