'use strict';
// Runs inside a real VS Code (npm run test:vscode), with a copy of the
// fixture workspace open and no other extensions enabled.

const assert = require('node:assert/strict');
const vscode = require('vscode');
const model = require('../../src/model');

const ID = 'thisnamespace.retro-ledger';
const decoder = new TextDecoder();
const encoder = new TextEncoder();

let api;
const folder = () => vscode.workspace.workspaceFolders[0].uri;
const ledgerUri = () => vscode.Uri.joinPath(folder(), '.retro', 'ledger.json');
const auditUri = () => vscode.Uri.joinPath(folder(), '.retro', 'audit.jsonl');

/** Resolves once the store matches `done`, polling in case the watcher fires more than once. */
async function until(done) {
  const deadline = Date.now() + 10000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('the views did not settle');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Resolves once the extension has re-read the files, or fails after 10 seconds. */
function nextRefresh() {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { sub.dispose(); reject(new Error('the views did not refresh')); }, 10000);
    const sub = api.store.onDidChange(() => { clearTimeout(timer); sub.dispose(); resolve(); });
  });
}

/** Writes the ledger, waits for the views to pick it up, and returns a function that puts it back. */
async function withLedger(edit) {
  const original = await vscode.workspace.fs.readFile(ledgerUri());
  const data = JSON.parse(decoder.decode(original));
  const refreshed = nextRefresh();
  await vscode.workspace.fs.writeFile(ledgerUri(), encoder.encode(JSON.stringify(edit(data))));
  await refreshed;
  return async () => {
    const back = nextRefresh();
    await vscode.workspace.fs.writeFile(ledgerUri(), original);
    await back;
  };
}

// MarkdownString.appendText escapes markdown and turns spaces into &nbsp;.
// This undoes that, to compare against the text that was put in.
const plain = (md) => md.value.replace(/&nbsp;/g, ' ').replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1');

const groupsOf = async () => (await api.rules.getChildren()).map((n) => n.group);
const entryNode = async (id) => {
  for (const group of await api.rules.getChildren()) {
    const found = (await api.rules.getChildren(group)).find((n) => n.view.id === id);
    if (found) return found;
  }
  throw new Error(`no node for ${id}`);
};

suite('Retro Ledger inside VS Code', () => {
  suiteSetup(async function () {
    this.timeout(60000);
    const extension = vscode.extensions.getExtension(ID);
    assert.ok(extension, `${ID} is not installed`);
    api = await extension.activate();
    await api.store.loading;
  });

  test('it activates because the workspace has a ledger', () => {
    assert.equal(vscode.extensions.getExtension(ID).isActive, true);
    assert.equal(api.store.withLedger().length, 1);
  });

  test('VS Code sees that it supports Restricted Mode and virtual workspaces', () => {
    // The test runner always starts VS Code with --disable-workspace-trust,
    // so Restricted Mode itself cannot be exercised here. This checks that VS
    // Code read the declaration; test/privacy.test.js checks that nothing in
    // the source needs trust.
    const { capabilities } = vscode.extensions.getExtension(ID).packageJSON;
    assert.deepEqual(capabilities, { untrustedWorkspaces: { supported: true }, virtualWorkspaces: true });
  });

  test('all of its commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const id of ['retroLedger.refresh', 'retroLedger.openRule', 'retroLedger.runRetro', 'retroLedger.copyPrompt', 'retroLedger.openLedger', 'retroLedger.openAuditLog', 'retroLedger.rules.focus']) {
      assert.ok(all.includes(id), id);
    }
  });

  test('the Rules view shows the ledger grouped as the model groups it', async () => {
    const groups = await groupsOf();
    const today = model.utcDay();
    const parsed = api.store.withLedger()[0].ledger;
    assert.deepEqual(groups.map((g) => [g.id, g.items.length]), model.groups(parsed, today).map((g) => [g.id, g.items.length]));
    const counts = Object.fromEntries(groups.map((g) => [g.id, g.items.length]));
    // These do not depend on today's date.
    assert.deepEqual([counts.kept, counts.removed, counts.declined, (counts.due ?? 0) + (counts.active ?? 0)], [1, 1, 1, 3]);
    const item = api.rules.getTreeItem((await api.rules.getChildren())[0]);
    assert.equal(item.collapsibleState, vscode.TreeItemCollapsibleState.Expanded);
  });

  test('a rule shows plain-text details and opens its file at the rule', async () => {
    const node = await entryNode('R-004');
    const item = api.rules.getTreeItem(node);
    assert.equal(item.label, 'Agent rebuilt a component that already existed');
    assert.ok(item.tooltip instanceof vscode.MarkdownString);
    assert.equal(item.tooltip.isTrusted, undefined);
    assert.ok(plain(item.tooltip).includes('Change: Look in src/ui first'), plain(item.tooltip));
    assert.equal(item.command.command, 'retroLedger.openRule');

    const result = await vscode.commands.executeCommand(item.command.command, ...item.command.arguments);
    assert.deepEqual(result, { opened: true, line: 4 });
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor.document.uri.path.endsWith('/CLAUDE.md'));
    assert.equal(editor.selection.active.line, 3);
  });

  test('markdown and command links written into the ledger are shown as text, not run', async () => {
    const restore = await withLedger((data) => {
      data.entries[3].friction = 'See [this](command:workbench.action.terminal.new) and **bold**';
      return data;
    });
    try {
      const item = api.rules.getTreeItem(await entryNode('R-004'));
      assert.equal(item.label, 'See [this](command:workbench.action.terminal.new) and **bold**');
      assert.ok(!item.tooltip.value.includes('[this](command:'), item.tooltip.value);
      assert.ok(plain(item.tooltip).includes('R-004: See [this](command:workbench.action.terminal.new) and **bold**'), plain(item.tooltip));
      assert.equal(item.tooltip.isTrusted, undefined);
    } finally {
      await restore();
    }
  });

  test('a removed rule whose text is gone opens the file and says so', async () => {
    const result = await vscode.commands.executeCommand('retroLedger.openRule', await entryNode('R-002'));
    assert.deepEqual(result, { opened: true, line: null });
  });

  test('a rule naming a file outside the folder is not opened', async () => {
    const restore = await withLedger((data) => {
      data.entries[3].change.file = '../outside.md';
      return data;
    });
    try {
      const result = await vscode.commands.executeCommand('retroLedger.openRule', await entryNode('R-004'));
      assert.deepEqual(result, { opened: false });
    } finally {
      await restore();
    }
  });

  test('a file name shaped like a link reaches the notification as plain text', async () => {
    const hostile = '[Open rule](command:workbench.action.terminal.new)';
    const restore = await withLedger((data) => {
      data.entries[3].change.file = hostile;
      return data;
    });
    const shown = [];
    const original = vscode.window.showWarningMessage;
    vscode.window.showWarningMessage = (message, ...rest) => { shown.push(message); return Promise.resolve(undefined); };
    try {
      const result = await vscode.commands.executeCommand('retroLedger.openRule', await entryNode('R-004'));
      assert.deepEqual(result, { opened: false });
      assert.deepEqual(shown, ['Retro Ledger: (Open rule)(command:workbench.action.terminal.new) no longer exists.']);
    } finally {
      vscode.window.showWarningMessage = original;
      await restore();
    }
  });

  test('a rule file reached through a symbolic link is not opened', async function () {
    const fs = require('node:fs');
    const path = require('node:path');
    const root = folder().fsPath;
    try {
      fs.symlinkSync(path.join(root, 'CLAUDE.md'), path.join(root, 'linked.md'));
      fs.symlinkSync(root, path.join(root, 'linked-dir'), 'dir');
    } catch {
      this.skip(); // Windows without the right to create links
    }
    try {
      for (const file of ['linked.md', 'linked-dir/CLAUDE.md']) {
        const restore = await withLedger((data) => {
          data.entries[3].change.file = file;
          return data;
        });
        try {
          const result = await vscode.commands.executeCommand('retroLedger.openRule', await entryNode('R-004'));
          assert.deepEqual(result, { opened: false }, file);
        } finally {
          await restore();
        }
      }
    } finally {
      fs.rmSync(path.join(root, 'linked.md'), { force: true });
      fs.rmSync(path.join(root, 'linked-dir'), { force: true });
    }
  });

  test('when two refreshes overlap, only the later one updates the views', async () => {
    let fired = 0;
    const sub = api.store.onDidChange(() => { fired++; });
    try {
      const first = api.store.refresh();
      const second = api.store.refresh();
      await Promise.all([first, second]);
      assert.equal(fired, 1);
    } finally {
      sub.dispose();
    }
  });

  test('the History view lists the audit log newest first, after the totals', async () => {
    const nodes = await api.history.getChildren();
    assert.equal(nodes.length, 13);
    assert.equal(nodes[0].kind, 'totals');
    assert.equal(api.history.getTreeItem(nodes[0]).description, '4 corrections, 2 errors · ~131 tokens');
    assert.equal(api.history.getTreeItem(nodes[1]).label, 'R-002 removed');
    assert.equal(api.history.getTreeItem(nodes[12]).label, 'First setup');
  });

  test('the status bar counts the rules due for review', () => {
    const due = api.store.dueCount();
    assert.ok(due >= 2);
    assert.equal(api.statusBar.text, `$(history) ${due} due`);
  });

  test('changing the ledger on disk refreshes the views', async () => {
    const before = Object.fromEntries((await groupsOf()).map((g) => [g.id, g.items.length]));
    const restore = await withLedger((data) => {
      data.entries.find((e) => e.id === 'R-003').status = 'kept';
      return data;
    });
    try {
      const after = Object.fromEntries((await groupsOf()).map((g) => [g.id, g.items.length]));
      assert.equal(after.kept, before.kept + 1);
    } finally {
      await restore();
    }
    const back = Object.fromEntries((await groupsOf()).map((g) => [g.id, g.items.length]));
    assert.deepEqual(back, before);
  });

  test('a ledger from a newer version shows a warning instead of rules', async () => {
    const restore = await withLedger((data) => ({ ...data, version: 2 }));
    try {
      const nodes = await api.rules.getChildren();
      assert.equal(nodes.length, 1);
      assert.equal(nodes[0].kind, 'problem');
      assert.match(nodes[0].text, /Update this extension/);
    } finally {
      await restore();
    }
  });

  test('Copy Retro Prompt puts the prompt on the clipboard', async () => {
    await vscode.commands.executeCommand('retroLedger.copyPrompt');
    assert.equal(await vscode.env.clipboard.readText(), '/retro-ledger');
  });

  test('Run a Retro in Chat completes', async () => {
    // That it types the prompt without sending it is checked in test/privacy.test.js,
    // which requires isPartialQuery: true. Whether a chat model is installed
    // differs between machines, so this only checks that the command finishes.
    await vscode.commands.executeCommand('retroLedger.runRetro');
  });

  suite('before the first retro, with no ledger in the workspace', () => {
    let original;
    let saved;
    let asked;
    let answer;

    let savedAudit;

    setup(async () => {
      saved = await vscode.workspace.fs.readFile(ledgerUri());
      savedAudit = await vscode.workspace.fs.readFile(auditUri());
      await vscode.workspace.fs.delete(ledgerUri());
      await vscode.workspace.fs.delete(auditUri());
      await until(() => api.store.withLedger().length === 0 && api.store.withAudit().length === 0);
      asked = [];
      original = vscode.window.showInformationMessage;
      vscode.window.showInformationMessage = (message, ...rest) => {
        asked.push(message);
        return Promise.resolve(rest.length ? answer : undefined);
      };
      await vscode.env.clipboard.writeText('unchanged');
    });

    teardown(async () => {
      vscode.window.showInformationMessage = original;
      await vscode.workspace.fs.writeFile(ledgerUri(), saved);
      await vscode.workspace.fs.writeFile(auditUri(), savedAudit);
      await until(() => api.store.withLedger().length === 1 && api.store.withAudit().length === 1);
    });

    test('Run a Retro asks whether the skill is installed, and can copy its install command', async () => {
      answer = model.FIRST_RUN.install;
      await vscode.commands.executeCommand('retroLedger.runRetro');
      assert.deepEqual(asked, [model.notice('firstRun'), model.notice('installCopied')]);
      assert.equal(await vscode.env.clipboard.readText(), 'npx skills add thisnamespace/retro-ledger');
    });

    test('Copy Retro Prompt asks too, and copies the prompt when the user chooses Copy prompt', async () => {
      answer = model.FIRST_RUN.copy;
      await vscode.commands.executeCommand('retroLedger.copyPrompt');
      assert.deepEqual(asked, [model.notice('firstRun'), model.notice('copied')]);
      assert.equal(await vscode.env.clipboard.readText(), '/retro-ledger');
    });

    test('Copy prompt chosen from Run a Retro in Chat copies the prompt', async () => {
      answer = model.FIRST_RUN.copy;
      await vscode.commands.executeCommand('retroLedger.runRetro');
      assert.deepEqual(asked, [model.notice('firstRun'), model.notice('copied')]);
      assert.equal(await vscode.env.clipboard.readText(), '/retro-ledger');
    });

    test('dismissing the question does nothing', async () => {
      answer = undefined;
      await vscode.commands.executeCommand('retroLedger.copyPrompt');
      assert.deepEqual(asked, [model.notice('firstRun')]);
      assert.equal(await vscode.env.clipboard.readText(), 'unchanged');
    });
  });

  suite('with an audit log but no ledger', () => {
    let original;
    let saved;
    let asked;

    setup(async () => {
      saved = await vscode.workspace.fs.readFile(ledgerUri());
      await vscode.workspace.fs.delete(ledgerUri());
      await until(() => api.store.withLedger().length === 0 && api.store.withAudit().length === 1);
      asked = [];
      original = vscode.window.showInformationMessage;
      vscode.window.showInformationMessage = (message) => {
        asked.push(message);
        return Promise.resolve(undefined);
      };
      await vscode.env.clipboard.writeText('unchanged');
    });

    teardown(async () => {
      vscode.window.showInformationMessage = original;
      await vscode.workspace.fs.writeFile(ledgerUri(), saved);
      await until(() => api.store.withLedger().length === 1);
    });

    test('Copy Retro Prompt does not ask whether the skill is installed', async () => {
      await vscode.commands.executeCommand('retroLedger.copyPrompt');
      assert.deepEqual(asked, [model.notice('copied')]);
      assert.equal(await vscode.env.clipboard.readText(), '/retro-ledger');
    });

    test('Run a Retro in Chat does not ask either', async () => {
      await vscode.commands.executeCommand('retroLedger.runRetro');
      assert.equal(asked.includes(model.notice('firstRun')), false);
    });
  });
});
