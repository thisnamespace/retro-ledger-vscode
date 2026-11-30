'use strict';
// Checks that package.json and the code agree, so nothing the manifest
// promises is missing and nothing the code does is undeclared.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const ext = fs.readFileSync(path.join(root, 'src', 'extension.js'), 'utf8');
const lock = require('../package-lock.json');

test('it runs in untrusted and virtual workspaces, because it only reads', () => {
  assert.deepEqual(pkg.capabilities, { untrustedWorkspaces: { supported: true }, virtualWorkspaces: true });
});

test('it starts only in workspaces that have a ledger or an audit log', () => {
  assert.deepEqual(pkg.activationEvents, ['workspaceContains:.retro/ledger.json', 'workspaceContains:.retro/audit.jsonl']);
});

test('it has no runtime dependencies', () => {
  assert.equal(pkg.dependencies, undefined);
  assert.equal(Object.keys(lock.packages['']?.dependencies ?? {}).length, 0);
});

test('every command in the manifest is registered, and every registered command is in the manifest', () => {
  const declared = pkg.contributes.commands.map((c) => c.command).sort();
  const registered = [...ext.matchAll(/registerCommand\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(registered, declared);
});

test('every view the code creates is declared, and menus refer only to declared views and commands', () => {
  const views = pkg.contributes.views.retroLedger.map((v) => v.id).sort();
  assert.deepEqual([...ext.matchAll(/createTreeView\('([^']+)'/g)].map((m) => m[1]).sort(), views);
  const commands = new Set(pkg.contributes.commands.map((c) => c.command));
  for (const [where, entries] of Object.entries(pkg.contributes.menus)) {
    for (const entry of entries) {
      assert.ok(commands.has(entry.command), `${where} refers to ${entry.command}`);
      for (const view of entry.when.matchAll(/view == ([\w.]+)/g)) assert.ok(views.includes(view[1]), `${where} refers to view ${view[1]}`);
    }
  }
  const rulesWelcome = pkg.contributes.viewsWelcome.find((w) => w.view === 'retroLedger.rules').contents;
  assert.match(rulesWelcome, /\[Install the skill\]\(https:\/\/github\.com\/thisnamespace\/retro-ledger#install\)/);
  assert.ok(rulesWelcome.indexOf('Install the skill') < rulesWelcome.indexOf('command:retroLedger.runRetro'), 'install link comes before the run link');
  assert.match(pkg.description, /Needs the retro-ledger skill/);
  for (const welcome of pkg.contributes.viewsWelcome) {
    assert.ok(views.includes(welcome.view));
    for (const link of welcome.contents.matchAll(/\(command:([\w.]+)\)/g)) assert.ok(commands.has(link[1]), `welcome links to ${link[1]}`);
  }
  assert.match(ext, /statusBar\.command = 'retroLedger\.rules\.focus'/);
});

test('settings read in the code are declared with the same defaults', () => {
  const props = pkg.contributes.configuration.properties;
  const read = [...ext.matchAll(/getConfiguration\('retroLedger'\)\.get\('(\w+)', ([^)]+)\)/g)].map((m) => [m[1], JSON.parse(m[2])]);
  assert.equal(read.length, 2);
  for (const [key, fallback] of read) assert.equal(props[`retroLedger.${key}`]?.default, fallback, key);
});

test('the VS Code API types are no newer than the oldest VS Code it claims to support', () => {
  const engine = pkg.engines.vscode.replace(/^\^/, '');
  const types = pkg.devDependencies['@types/vscode'].replace(/^\^/, '');
  const parts = (v) => v.split('.').map(Number);
  const [a, b] = [parts(types), parts(engine)];
  assert.ok(a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] <= b[2]))), `@types/vscode ${types} is newer than engine ${engine}`);
});

test('the files the manifest points at exist', () => {
  assert.ok(fs.existsSync(path.join(root, pkg.main)));
  for (const c of pkg.contributes.viewsContainers.activitybar) assert.ok(fs.existsSync(path.join(root, c.icon)));
  for (const f of ['README.md', 'LICENSE', 'CHANGELOG.md']) assert.ok(fs.existsSync(path.join(root, f)), f);
});

test('the Marketplace icon is a PNG of at least 128 by 128 pixels', () => {
  const png = fs.readFileSync(path.join(root, pkg.icon));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'not a PNG');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.ok(width >= 128 && height >= 128, `${width}x${height}`);
  assert.equal(width, height);
});

test('the homepage is the Retro Ledger page on the publisher site', () => {
  assert.equal(pkg.homepage, 'https://thisnamespace.com/retro-ledger');
  assert.equal(pkg.repository.url, 'https://github.com/thisnamespace/retro-ledger-vscode');
});

test('the README gives the size of the source to within 5%', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const claimed = Number(readme.match(/two files, about (\d+) lines/)?.[1]);
  const actual = ['extension.js', 'model.js']
    .map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8').split('\n').length - 1)
    .reduce((a, b) => a + b, 0);
  assert.ok(claimed, 'the README states a line count for the source');
  assert.ok(Math.abs(claimed - actual) <= actual * 0.05, `the README says about ${claimed} lines and the source has ${actual}`);
});
