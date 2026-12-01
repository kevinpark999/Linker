const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build, assets } = require('../scripts/build.cjs');
const { render, root } = require('../scripts/render.cjs');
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
