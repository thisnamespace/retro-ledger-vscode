'use strict';
// These tests are the enforcement behind the README's privacy section. If one
// fails, a claim about what the extension does has stopped being true.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC).map((name) => ({ name, code: fs.readFileSync(path.join(SRC, name), 'utf8') }));
const all = files.map((f) => f.code).join('\n');

test('the source is exactly the two files the package ships', () => {
  assert.deepEqual(files.map((f) => f.name).sort(), ['extension.js', 'model.js']);
});

test('the only modules loaded are VS Code and the extension\'s own', () => {
  for (const { name, code } of files) {
    const loaded = [...code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s*\(\s*['"]([^'"]+)['"]|\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    const allowed = name === 'model.js' ? [] : ['vscode', './model'];
    assert.deepEqual(loaded.filter((m) => !allowed.includes(m)), [], `${name} loads something else`);
  }
  assert.equal(/\brequire\b/.test(files.find((f) => f.name === 'model.js').code.replace(/^\s*\/\/.*$/gm, '')), false, 'model.js must not load anything');
});

test('nothing in the source can reach the network or run a program', () => {
  const banned = [
    /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/,
    /child_process/, /\bspawn\b/, /\bexec(File)?(Sync)?\s*\(/, /\bfork\s*\(/,
    /createTerminal/, /\btasks\.executeTask/, /ShellExecution|ProcessExecution/,
    /\beval\s*\(/, /new Function\b/, /openExternal/, /\blm\.|selectChatModels|sendRequest/,
  ];
  for (const pattern of banned) assert.equal(pattern.test(all), false, `source matches ${pattern}`);
  assert.equal(/https?:\/\//.test(all), false, 'source contains a URL');
});

test('nothing in the source writes, moves or deletes a file', () => {
  for (const pattern of [/fs\.writeFile/, /fs\.delete/, /fs\.rename/, /fs\.copy/, /createDirectory/, /WorkspaceEdit/, /applyEdit/, /\.save\s*\(/, /\.edit\s*\(/]) {
    assert.equal(pattern.test(all), false, `source matches ${pattern}`);
  }
});

test('the files it reads are the two in .retro/ and, on request, the rule file the ledger names', () => {
  const reads = [...all.matchAll(/workspace\.fs\.(\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(reads)].sort(), ['readFile', 'stat']);
  const ext = files.find((f) => f.name === 'extension.js').code;
  assert.equal((ext.match(/readText\(/g) ?? []).length, 4, 'one helper plus three call sites');
  assert.match(ext, /readText\(vscode\.Uri\.joinPath\(retro, 'ledger\.json'\)\)/);
  assert.match(ext, /readText\(vscode\.Uri\.joinPath\(retro, 'audit\.jsonl'\)\)/);
  // The rule file is read only after its path has been checked.
  assert.match(ext, /const segments = model\.safeSegments\(change\.file\);\s*\n\s*if \(!segments\) \{/);
  assert.match(ext, /text = await readText\(uri\);/);
  // ...and after checking that no part of the path is a symbolic link.
  assert.ok(ext.indexOf('await throughSymlink(node.state.folder.uri, segments)') < ext.indexOf('text = await readText(uri);'));
  assert.match(ext, /stat\.type & vscode\.FileType\.SymbolicLink/);
});

test('every notification is built by model.notice, which removes link syntax', () => {
  const ext = files.find((f) => f.name === 'extension.js').code;
  const calls = [...ext.matchAll(/show(?:Warning|Information|Error)Message\(([^;]*?)\);/g)].map((m) => m[1]);
  assert.equal(calls.length, 9);
  // Options and buttons, where there are any, are fixed text from model.FIRST_RUN.
  for (const arg of calls) assert.match(arg, /^model\.notice\('\w+'(, \{[^}]*\})?\)(, model\.FIRST_RUN\.\w+)*$/, `a notification takes ${arg}`);
  assert.equal(/show(?:Warning|Information|Error)Message\(\s*`/.test(ext), false);
  assert.equal(/(showQuickPick|setStatusBarMessage|showInputBox)\([^)]*change\./.test(ext), false, 'ledger text reaches another message surface');
});

test('text from the ledger is never rendered as markdown, HTML or command links', () => {
  assert.equal(/isTrusted|supportHtml|supportThemeIcons|appendMarkdown/.test(all), false);
  assert.match(all, /tip\.appendText\(line\)/);
});

test('running a retro only types the prompt into the chat box', () => {
  const ext = files.find((f) => f.name === 'extension.js').code;
  assert.match(ext, /executeCommand\('workbench\.action\.chat\.open', \{ query: `\$\{model\.RETRO_PROMPT\} `, isPartialQuery: true \}\)/);
  const commands = [...ext.matchAll(/executeCommand\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(commands, ['workbench.action.chat.open']);
});

test('the install command is only ever copied, never run', () => {
  const ext = files.find((f) => f.name === 'extension.js').code;
  const model = require('../src/model');
  assert.equal(model.INSTALL_COMMAND, 'npx skills add thisnamespace/retro-ledger');
  const copied = [...ext.matchAll(/clipboard\.writeText\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(copied.sort(), ['model.INSTALL_COMMAND', 'model.RETRO_PROMPT']);
  assert.equal((ext.match(/INSTALL_COMMAND/g) ?? []).length, 1, 'used anywhere other than the clipboard');
});

test('the only command the source runs is the chat box, however the call is written', () => {
  // Counts every mention of executeCommand, so double quotes, template strings,
  // variables and commands['executeCommand'] are seen, not only single quotes.
  assert.equal((all.match(/\bexecuteCommand\b/g) ?? []).length, 1, 'executeCommand appears more than once');
  const first = [...all.matchAll(/\bexecuteCommand\s*\(\s*([^,)]*?)\s*[,)]/g)].map((m) => m[1]);
  assert.deepEqual(first, ["'workbench.action.chat.open'"]);
  for (const pattern of [/workbench\.action\.terminal/, /['"`]vscode\.open['"`]/, /\bUri\.parse\s*\(/]) {
    assert.equal(pattern.test(all), false, `source matches ${pattern}`);
  }
});
