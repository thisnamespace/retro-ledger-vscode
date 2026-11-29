'use strict';
// The published extension must contain only its own readable source and
// documents: no bundled dependencies, no test fixtures, no build tooling.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('the package contains exactly the extension\'s source, icon and documents', () => {
  const vsce = path.join(root, 'node_modules', '@vscode', 'vsce', 'vsce');
  const listed = execFileSync(process.execPath, [vsce, 'ls'], { cwd: root, encoding: 'utf8' })
    .split('\n').map((l) => l.trim()).filter(Boolean).sort();
  assert.deepEqual(listed, ['CHANGELOG.md', 'LICENSE', 'README.md', 'media/icon.png', 'media/icon.svg', 'package.json', 'src/extension.js', 'src/model.js']);
});
