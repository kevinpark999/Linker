const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function render() {
  const shell = fs.readFileSync(path.join(root, 'output/preview-shell.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'output/study-app.fragment.html'), 'utf8');
  if (shell.split('<!--APP-->').length !== 2) throw new Error('Expected exactly one APP marker.');
  return shell.replace('<!--APP-->', () => app);
}
module.exports = { render, root };
