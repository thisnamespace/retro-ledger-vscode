// @ts-check
'use strict';

// Retro Ledger for VS Code: a read-only view of what the retro-ledger skill
// has recorded in a workspace.
//
// What this extension does, in full (test/privacy.test.js enforces it):
//   reads     .retro/ledger.json and .retro/audit.jsonl in each workspace
//             folder, and, when you open a rule, the file the ledger names,
//             which must be inside that folder.
//   writes    nothing.
//   runs      nothing: no programs, no tasks, no terminals.
//   network   none.
//   model     none. Viewing the ledger costs no tokens. "Run a retro" only
//             types a prompt into the chat box; you decide whether to send it.
//             Before the first retro it can copy the skill's install command,
//             which you run yourself.

const vscode = require('vscode');
const model = require('./model');

const decoder = new TextDecoder();

/** The file's text, or null if it does not exist. Other errors are thrown. */
async function readText(uri) {
  try {
    return decoder.decode(await vscode.workspace.fs.readFile(uri));
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return null;
    throw error;
  }
}

const reason = (error) => String(error instanceof Error ? error.message : error).split('\n')[0].slice(0, 200);

/** Ledger and audit log for one workspace folder. */
async function loadFolder(folder) {
  const retro = vscode.Uri.joinPath(folder.uri, '.retro');
  const state = { folder, ledger: null, audit: null };
  try {
    const text = await readText(vscode.Uri.joinPath(retro, 'ledger.json'));
    if (text !== null) state.ledger = model.parseLedger(text);
  } catch (error) {
    state.ledger = { ok: false, problem: `ledger.json could not be opened: ${reason(error)}` };
  }
  try {
    const text = await readText(vscode.Uri.joinPath(retro, 'audit.jsonl'));
    if (text !== null) state.audit = model.parseAudit(text);
  } catch {
    state.audit = { lines: [], unreadable: 1 };
  }
  return state;
}

/** Holds what was last read from disk and tells the views when it changes. */
class Store {
  constructor() {
    /** @type {Array<{ folder: vscode.WorkspaceFolder, ledger: any, audit: any }>} */
    this.folders = [];
    this.today = model.utcDay();
    this.emitter = new vscode.EventEmitter();
    this.onDidChange = this.emitter.event;
    this.loading = Promise.resolve();
    this.generation = 0;
  }

  refresh() {
    // Two refreshes can overlap, for example a click on Refresh during a
    // file-watcher refresh. Only the most recent one may replace the data.
    const generation = ++this.generation;
    this.loading = (async () => {
      const today = model.utcDay();
      const folders = await Promise.all((vscode.workspace.workspaceFolders ?? []).map(loadFolder));
      if (generation !== this.generation) return;
      this.today = today;
      this.folders = folders;
      this.emitter.fire(undefined);
    })();
    return this.loading;
  }

  withLedger() { return this.folders.filter((f) => f.ledger); }
  withAudit() { return this.folders.filter((f) => f.audit); }

  dueCount() {
    return this.withLedger().reduce((n, f) => n + (f.ledger.ok ? model.summary(f.ledger, this.today).due : 0), 0);
  }
}

/** Tooltip text from the ledger is shown as plain text, never as markdown or links. */
function plainTooltip(lines) {
  const tip = new vscode.MarkdownString();
  lines.forEach((line, i) => {
    if (i) tip.appendText('\n\n');
    tip.appendText(line);
  });
  return tip;
}

/**
 * @param {string} label
 * @param {{ description?: string, icon?: string, tooltip?: string[], collapsible?: vscode.TreeItemCollapsibleState, command?: vscode.Command, contextValue?: string }} [options]
 */
function item(label, { description, icon, tooltip, collapsible = vscode.TreeItemCollapsibleState.None, command, contextValue } = {}) {
  const treeItem = new vscode.TreeItem(label, collapsible);
  if (description !== undefined) treeItem.description = description;
  if (icon) treeItem.iconPath = new vscode.ThemeIcon(icon);
  if (tooltip) treeItem.tooltip = plainTooltip(tooltip);
  if (command) treeItem.command = command;
  if (contextValue) treeItem.contextValue = contextValue;
  return treeItem;
}

const folderNode = (state) => ({ kind: 'folder', state });

/**
 * What the two tree views share: each redraws when the store changes, and
 * shows one folder's contents directly or a node for each of several.
 */
class FolderTreeProvider {
  constructor(store) {
    this.store = store;
    this.emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.emitter.event;
    store.onDidChange(() => this.emitter.fire(undefined));
  }

  /** @param {any[]} folders */
  roots(folders) {
    if (folders.length > 1) return folders.map(folderNode);
    return folders.length ? this.folderChildren(folders[0]) : [];
  }

  /**
   * @param {any} _state
   * @returns {any[]}
   */
  folderChildren(_state) {
    return [];
  }
}

class RulesProvider extends FolderTreeProvider {
  getChildren(node) {
    if (!node) {
      return this.roots(this.store.withLedger());
    }
    if (node.kind === 'folder') return this.folderChildren(node.state);
    if (node.kind === 'group') return node.group.items.map(({ entry, view }) => ({ kind: node.group.id === 'declined' ? 'declined' : 'entry', entry, view, state: node.state }));
    return [];
  }

  folderChildren(state) {
    if (!state.ledger.ok) return [{ kind: 'problem', text: state.ledger.problem }];
    return model.groups(state.ledger, this.store.today).map((group) => ({ kind: 'group', group, state }));
  }

  getTreeItem(node) {
    const { Collapsed, Expanded } = vscode.TreeItemCollapsibleState;
    switch (node.kind) {
      case 'folder':
        return item(node.state.folder.name, { icon: 'root-folder', collapsible: Expanded });
      case 'group':
        return item(node.group.label, { description: String(node.group.items.length), collapsible: node.group.expanded ? Expanded : Collapsed });
      case 'problem':
        return item(node.text, { icon: 'warning', tooltip: [node.text] });
      case 'declined':
        return item(node.view.label, { description: node.view.description, icon: node.view.icon, tooltip: node.view.tooltip, contextValue: 'declined' });
      default:
        return item(node.view.label, {
          description: node.view.description,
          icon: node.view.icon,
          tooltip: node.view.tooltip,
          contextValue: 'entry',
          command: { command: 'retroLedger.openRule', title: 'Open rule', arguments: [node] },
        });
    }
  }
}

class HistoryProvider extends FolderTreeProvider {
  limit() {
    return model.clampHistoryLimit(vscode.workspace.getConfiguration('retroLedger').get('historyLimit', 200));
  }

  getChildren(node) {
    if (!node) {
      return this.roots(this.store.withAudit());
    }
    return node.kind === 'folder' ? this.folderChildren(node.state) : [];
  }

  folderChildren(state) {
    const { lines, unreadable } = state.audit;
    const newestFirst = [...lines].reverse();
    const shown = newestFirst.slice(0, this.limit());
    /** @type {any[]} */
    const nodes = [{ kind: 'totals', view: model.totalsView(model.auditTotals(lines), unreadable) }, ...shown.map((line) => ({ kind: 'line', view: model.auditView(line) }))];
    if (newestFirst.length > shown.length) nodes.push({ kind: 'more', text: `${newestFirst.length - shown.length} older entries not shown` });
    return nodes;
  }

  getTreeItem(node) {
    if (node.kind === 'folder') return item(node.state.folder.name, { icon: 'root-folder', collapsible: vscode.TreeItemCollapsibleState.Expanded });
    if (node.kind === 'more') return item(node.text, { icon: 'ellipsis', tooltip: [node.text, 'Raise retroLedger.historyLimit to see more, or open the audit log.'] });
    const at = node.view.at ? new Date(node.view.at) : null;
    const when = at && !Number.isNaN(+at) ? at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : undefined;
    return item(node.view.label, { description: node.kind === 'totals' ? node.view.description : when, icon: node.view.icon, tooltip: node.view.tooltip });
  }
}

/**
 * Whether the path, or any folder on the way to it, is a symbolic link. A
 * link could point outside the workspace folder, so such files are not read.
 * A path that does not exist yet is not a link.
 */
async function throughSymlink(folderUri, segments) {
  for (let i = 1; i <= segments.length; i++) {
    let stat;
    try {
      stat = await vscode.workspace.fs.stat(vscode.Uri.joinPath(folderUri, ...segments.slice(0, i)));
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return false;
      throw error;
    }
    if ((stat.type & vscode.FileType.SymbolicLink) !== 0) return true;
  }
  return false;
}

/** Opens the file a rule lives in, at the rule's line when its text is still there. */
async function openRule(node) {
  if (node?.kind !== 'entry') return { opened: false };
  const change = node.entry.change && typeof node.entry.change === 'object' ? node.entry.change : {};
  const segments = model.safeSegments(change.file);
  if (!segments) {
    vscode.window.showWarningMessage(model.notice('outsideFolder', { file: change.file }));
    return { opened: false };
  }
  const uri = vscode.Uri.joinPath(node.state.folder.uri, ...segments);
  let text;
  try {
    if (await throughSymlink(node.state.folder.uri, segments)) {
      vscode.window.showWarningMessage(model.notice('symlink', { file: change.file }));
      return { opened: false };
    }
    text = await readText(uri);
  } catch (error) {
    vscode.window.showWarningMessage(model.notice('unreadable', { file: change.file, detail: reason(error) }));
    return { opened: false };
  }
  if (text === null) {
    vscode.window.showWarningMessage(model.notice('missing', { file: change.file }));
    return { opened: false };
  }
  const line = model.findAnchor(text, change.anchor);
  const editor = await vscode.window.showTextDocument(uri, { preview: true });
  if (line) {
    const position = new vscode.Position(line - 1, 0);
    editor.selection = new vscode.Selection(position, position);
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
  } else if (change.anchor) {
    vscode.window.showInformationMessage(model.notice('anchorGone', { file: change.file }));
  }
  return { opened: true, line };
}

async function copyPrompt() {
  await vscode.env.clipboard.writeText(model.RETRO_PROMPT);
  vscode.window.showInformationMessage(model.notice('copied'));
}

/** Whether the skill has run in a workspace folder: a ledger, or an audit log with a readable entry. */
function skillHasRun(store) {
  return store.withLedger().length > 0 || store.withAudit().some((f) => f.audit.lines.length > 0);
}

/**
 * Carries out `own` when the skill has run in this workspace. Otherwise asks
 * what to do, because the extension cannot see whether the skill is installed.
 * Whichever command asked, the choice decides: copy the install command, type
 * the prompt into chat, or copy the prompt. A dismissed question does nothing.
 */
async function retroOrAsk(store, own) {
  await store.loading;
  if (skillHasRun(store)) {
    await own();
    return;
  }
  const choice = await vscode.window.showInformationMessage(model.notice('firstRun'), model.FIRST_RUN.options, model.FIRST_RUN.install, model.FIRST_RUN.chat, model.FIRST_RUN.copy);
  if (choice === model.FIRST_RUN.install) {
    await vscode.env.clipboard.writeText(model.INSTALL_COMMAND);
    vscode.window.showInformationMessage(model.notice('installCopied'));
  } else if (choice === model.FIRST_RUN.chat) {
    await runRetro();
  } else if (choice === model.FIRST_RUN.copy) {
    await copyPrompt();
  }
}

/** Types the prompt into VS Code's chat box without sending it. */
async function runRetro() {
  try {
    await vscode.commands.executeCommand('workbench.action.chat.open', { query: `${model.RETRO_PROMPT} `, isPartialQuery: true });
  } catch {
    await copyPrompt();
  }
}

async function pickFolder(states, file) {
  if (!states.length) {
    vscode.window.showInformationMessage(model.notice('noFile', { file }));
    return undefined;
  }
  if (states.length === 1) return states[0];
  /** @type {Array<vscode.QuickPickItem & { state: any }>} */
  const choices = states.map((s) => ({ label: s.folder.name, state: s }));
  const picked = await vscode.window.showQuickPick(choices, { placeHolder: `Which folder's ${file}?` });
  return picked?.state;
}

function activate(context) {
  const store = new Store();
  const rules = new RulesProvider(store);
  const history = new HistoryProvider(store);
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  statusBar.command = 'retroLedger.rules.focus';
  statusBar.name = 'Retro Ledger';

  const updateStatusBar = () => {
    const due = store.dueCount();
    const enabled = vscode.workspace.getConfiguration('retroLedger').get('statusBar', true);
    statusBar.text = `$(history) ${due} due`;
    const dueText = due === 1 ? '1 rule is' : `${due} rules are`;
    statusBar.tooltip = `Retro Ledger: ${dueText} due for review. Click to see ${due === 1 ? 'it' : 'them'}.`;
    if (enabled && due > 0) statusBar.show(); else statusBar.hide();
  };
  store.onDidChange(updateStatusBar);

  let timer;
  const refreshSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => store.refresh(), 250);
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/.retro/{ledger.json,audit.jsonl}');
  const openFile = (states, file) => async () => {
    const state = await pickFolder(states(), file);
    if (state) await vscode.window.showTextDocument(vscode.Uri.joinPath(state.folder.uri, '.retro', file), { preview: true });
  };

  context.subscriptions.push(
    statusBar,
    watcher,
    watcher.onDidCreate(refreshSoon),
    watcher.onDidChange(refreshSoon),
    watcher.onDidDelete(refreshSoon),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshSoon),
    // "Due" depends on today's date, so look again when the window comes back.
    vscode.window.onDidChangeWindowState((state) => { if (state.focused && store.today !== model.utcDay()) refreshSoon(); }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('retroLedger')) { updateStatusBar(); history.emitter.fire(undefined); }
    }),
    vscode.window.createTreeView('retroLedger.rules', { treeDataProvider: rules, showCollapseAll: true }),
    vscode.window.createTreeView('retroLedger.history', { treeDataProvider: history }),
    vscode.commands.registerCommand('retroLedger.refresh', () => store.refresh()),
    vscode.commands.registerCommand('retroLedger.openRule', openRule),
    vscode.commands.registerCommand('retroLedger.runRetro', () => retroOrAsk(store, runRetro)),
    vscode.commands.registerCommand('retroLedger.copyPrompt', () => retroOrAsk(store, copyPrompt)),
    vscode.commands.registerCommand('retroLedger.openLedger', openFile(() => store.withLedger(), 'ledger.json')),
    vscode.commands.registerCommand('retroLedger.openAuditLog', openFile(() => store.withAudit(), 'audit.jsonl')),
    { dispose: () => clearTimeout(timer) },
  );

  void store.refresh();
  // Returned for the extension's own integration tests. Not a public API.
  return { store, rules, history, statusBar };
}

function deactivate() {
  // Nothing to do: VS Code disposes what activate() put in context.subscriptions.
}

module.exports = { activate, deactivate };
