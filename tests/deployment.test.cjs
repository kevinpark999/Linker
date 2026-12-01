const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build, assets } = require('../scripts/build.cjs');
const { render, root } = require('../scripts/render.cjs');
test('Vercel upload rules retain every input needed by the build command', () => {
  const rules = fs.readFileSync(path.join(root, '.vercelignore'), 'utf8')
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const required = [
    'package.json', 'vercel.json', 'tests/deployment.test.cjs',
    'scripts/check.cjs', 'scripts/build.cjs', 'scripts/render.cjs',
    'output/preview-shell.html', 'output/study-app.fragment.html', ...assets.map(name => `output/${name}`)
  ];
  for (const file of required) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing build input: ${file}`);
    const parts = file.split('/');
    const candidates = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
    for (const rule of rules) {
      const pattern = rule.replace(/^\//, '').replace(/\/$/, '');
      assert.ok(!candidates.some(candidate => path.matchesGlob(candidate, pattern) ||
        (!pattern.includes('/') && path.matchesGlob(path.posix.basename(candidate), pattern))),
      `Vercel upload rule ${rule} excludes required build input ${file}`);
    }
  }
});
test('deployment contains the assembled app and only public allowlisted assets', () => {
  build();
  const expected = [...assets, 'index.html', 'app-preview.html', 'robots.txt'].sort();
  for (const directory of ['dist', '.vercel/output/static']) {
    const target = path.join(root, directory);
    assert.deepEqual(fs.readdirSync(target).sort(), expected);
    assert.equal(fs.readFileSync(path.join(target, 'index.html'), 'utf8'), render());
    for (const asset of assets) assert.deepEqual(fs.readFileSync(path.join(target, asset)), fs.readFileSync(path.join(root, 'output', asset)));
    for (const name of expected.filter(value => value.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(target, name), 'utf8');
      for (const [, link] of html.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)) {
        if (/^(?:https?:|data:|mailto:|\/\/)/.test(link)) continue;
        assert.ok(fs.existsSync(path.join(target, link.split(/[?#]/)[0])), `${name}: missing ${link}`);
      }
    }
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, '.vercel/output/config.json'))).version, 3);
});
