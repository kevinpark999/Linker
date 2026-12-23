const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { render, root } = require('./render.cjs');
const inputs = ['output/study-app.fragment.html', 'output/preview-shell.html', 'output/thinking-mode.html', 'output/thinking-mode.js', 'output/study-concepts.html', 'output/live-app.js', 'output/live-study.js', 'output/material-input.js'];
inputs.push('output/install.js', 'output/sw.js', 'output/privacy.js', 'output/privacy.html');
for (const relative of inputs) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  if (/[A-Z]:[\\/](?:Users|Program Files)[\\/]/i.test(source)) throw new Error(`Local absolute path in ${relative}`);
  if (relative.endsWith('.js')) new vm.Script(source, { filename: relative });
  for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=|\btype\s*=\s*["'](?:application\/ld\+json|application\/json|module)["']/i.test(match[1])) {
      new vm.Script(match[2], { filename: relative });
    }
  }
}
const html = render();
if (!html.includes('id="study-screens"') || html.includes('<!--APP-->')) throw new Error('App assembly failed.');
for (const file of ['package.json', 'vercel.json', 'output/manifest.webmanifest']) JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
console.log('Checked app assembly, inline JavaScript syntax, and portable paths.');
