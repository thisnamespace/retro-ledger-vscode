'use strict';
// The viewer's logic, tested against files the real retro-ledger scripts wrote
// (see scripts/make-fixtures.mjs) and against hand-edited and broken files.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const model = require('../src/model');

const FIXTURE = path.join(__dirname, 'fixtures', 'workspace');
const read = (rel) => fs.readFileSync(path.join(FIXTURE, rel), 'utf8');
const expected = require('./fixtures/expected.json');
const TODAY = '2026-11-29';
const ledger = () => model.parseLedger(read('.retro/ledger.json'));

test('reads a ledger written by the skill', () => {
  const parsed = ledger();
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.entries.map((e) => e.id), ['R-001', 'R-002', 'R-003', 'R-004', 'R-005']);
  assert.deepEqual(parsed.declined.map((d) => d.id), ['D-001']);
});

test('the summary agrees with what the skill reports for the same ledger', () => {
  const { byVerdict, ...counts } = expected.status;
  assert.deepEqual(model.summary(ledger(), TODAY), counts);
});

test('groups the rules by what needs doing, leaving out empty groups', () => {
  const shown = model.groups(ledger(), TODAY).map((g) => [g.id, g.items.map((i) => i.view.id)]);
  assert.deepEqual(shown, [
    ['due', ['R-003', 'R-004']],
    ['active', ['R-005']],
    ['kept', ['R-001']],
    ['removed', ['R-002']],
    ['declined', ['D-001']],
  ]);
  // Two weeks earlier nothing had reached its review date.
  assert.deepEqual(model.groups(ledger(), '2026-11-10').map((g) => g.id), ['active', 'kept', 'removed', 'declined']);
});

test('each rule says where it stands, in words a person can read', () => {
  const views = Object.fromEntries(ledger().entries.map((e) => [e.id, model.entryView(e, TODAY)]));
  assert.deepEqual(
    Object.values(views).map((v) => [v.id, v.description, v.icon]),
    [
      ['R-001', 'kept', 'check'],
      ['R-002', 'removed', 'trash'],
      ['R-003', 'needs your judgement · awaiting decision', 'person'],
      ['R-004', 'untestable · awaiting decision', 'circle-large-outline'],
      ['R-005', 'review from 2026-12-09', 'clock'],
    ],
  );
  assert.equal(views['R-001'].label, 'Typo fixes kept following commits');
  assert.deepEqual(views['R-001'].tooltip, [
    'R-001: Typo fixes kept following commits',
    'Change: Run the spell check before committing',
    'File: CLAUDE.md (check)',
    'Measured by commits whose subject matches /typo/.',
    'Before: 4 of 13 commits in the 30 days before it was recorded.',
    'Last scored 2026-11-29: helped. 4 of 13 commits before (31%), 1 of 12 after (8%).',
    'Kept on 2026-11-29: Typo fixes stopped',
  ]);
  assert.ok(views['R-004'].tooltip.includes('Due for review since 2026-11-15 (UTC, as the skill records dates).'));
  assert.ok(views['R-005'].tooltip.includes('Not scored yet.'));
  assert.ok(views['R-005'].tooltip.includes('Measured by sessions where you typed something matching /component/.'));
  assert.ok(views['R-003'].tooltip.includes('Not measured. You are asked whether it helped.'));
});

test('a declined proposal shows what was proposed and why it was turned down', () => {
  const view = model.declinedView(ledger().declined[0]);
  assert.equal(view.label, 'Test runs are slow');
  assert.deepEqual(view.tooltip, [
    'D-001: Test runs are slow',
    'Proposed: Run only the tests for changed files',
    'Declined on 2026-11-02: Missed regressions that way before',
    'The skill will not propose this again unless the evidence clearly changes.',
  ]);
});

test('a ledger from a newer or unknown format is reported, not misread', () => {
  assert.match(model.parseLedger('{"version":2,"entries":[]}').problem, /newer retro-ledger. Update this extension/);
  assert.match(model.parseLedger('{"entries":[]}').problem, /not a format this extension reads/);
  assert.match(model.parseLedger('{"version":1,').problem, /^ledger.json could not be read/);
  assert.match(model.parseLedger('[1,2]').problem, /does not contain a ledger/);
});

test('a hand-edited ledger with missing or odd fields still displays', () => {
  const odd = model.parseLedger(JSON.stringify({
    version: 1,
    entries: [{}, { id: 'R-9', status: 'paused', checks: [{ verdict: 'brilliant' }], signal: { type: 'vibes' }, baseline: 'lots' }, 'not an entry'],
    declined: [{}, 7],
    futureField: true,
  }));
  assert.equal(odd.ok, true);
  assert.equal(odd.entries.length, 2);
  assert.equal(odd.declined.length, 1);
  const views = odd.entries.map((e) => model.entryView(e, TODAY));
  assert.deepEqual(views.map((v) => [v.label, v.status]), [['?', 'active'], ['R-9', 'active']]);
  assert.ok(views[1].tooltip.includes('Measured by a "vibes" signal.'));
  assert.ok(views[1].tooltip.some((t) => t.startsWith('Last scored ?: brilliant')));
  assert.doesNotThrow(() => model.groups(odd, TODAY));
  assert.equal(model.declinedView(odd.declined[0]).label, '?');
});

test('reads the audit log written by the skill, and skips lines it cannot read', () => {
  const text = read('.retro/audit.jsonl');
  const { lines, unreadable } = model.parseAudit(text);
  assert.equal(lines.length, 12);
  assert.equal(unreadable, 0);
  const broken = model.parseAudit(`${text}not json\n{"no":"command"}\n\n`);
  assert.equal(broken.lines.length, 12);
  assert.equal(broken.unreadable, 2);
});

test('the totals agree with what the skill reports for the same log', () => {
  const { lines } = model.parseAudit(read('.retro/audit.jsonl'));
  assert.deepEqual(model.auditTotals(lines), expected.logTotals);
  const view = model.totalsView(model.auditTotals(lines), 0);
  assert.equal(view.description, '4 corrections, 2 errors · ~131 tokens');
  assert.ok(view.tooltip.includes('Session text sent to the model in that time: 4 corrections, 2 errors, about ~131 tokens.'));
  assert.match(model.totalsView(model.auditTotals([]), 3).tooltip.at(-1), /3 lines of the log could not be read/);
  assert.equal(model.totalsView(model.auditTotals([]), 0).description, 'no session text');
});

test('the totals tooltip says where the figures come from, before any unreadable-lines note', () => {
  const source = "Read from .retro/audit.jsonl in this folder. retro-ledger writes it on this machine and git ignores it. If this repository has committed the file, it did not come from your runs: ask your agent to run the skill's log command, which reads the copy kept outside the repository.";
  const totals = model.auditTotals([]);
  assert.ok(model.totalsView(totals, 0).tooltip.includes(source));
  const tooltip = model.totalsView(totals, 2).tooltip;
  assert.equal(tooltip.at(-2), source);
  assert.match(tooltip.at(-1), /2 lines of the log could not be read/);
});

test('each kind of audit line is described in plain words', () => {
  const { lines } = model.parseAudit(read('.retro/audit.jsonl'));
  const labels = lines.map((l) => model.auditView(l).label);
  assert.deepEqual(labels, [
    'First setup',
    'Recorded R-001 (check)',
    'Recorded R-002 (instruction)',
    'Recorded R-003 (other)',
    'Recorded R-004 (instruction)',
    'Declined D-001 (instruction)',
    'Setup: sharing corrections on, sharing errors on',
    'Recorded R-005 (instruction)',
    'Evidence: 4 corrections, 2 errors shared · ~542 tokens',
    'Scored R-001 helped, R-002 no effect, R-003 needs your judgement, R-004 untestable',
    'R-001 kept',
    'R-002 removed',
  ]);
  const evidence = model.auditView(lines[8]);
  assert.equal(evidence.icon, 'eye');
  assert.ok(evidence.tooltip.includes('Printed into the conversation, so sent to the model: 4 corrections, 2 errors.'));
  assert.ok(evidence.tooltip.includes('Run by Claude Code / claude-opus-5-5, as reported by the agent. Not verified.'));
  assert.equal(model.auditView({ command: 'evidence', details: { shared: { corrections: 'off' }, approxTokens: 300 } }).label, 'Evidence: no session text shared · ~300 tokens');
  assert.match(model.auditView({ command: 'teleport' }).label, /^Unrecognised entry: teleport/);
  assert.ok(model.auditView({ command: 'add' }).tooltip.includes('The tool and model were not recorded.'));
});

test('hand-edited audit lines with missing or odd details still get a label', () => {
  const label = (line) => model.auditView(line).label;
  assert.equal(label({ command: 'setup', details: { changes: [] } }), 'Setup checked, nothing changed');
  assert.equal(label({ command: 'setup', details: { changes: [{ setting: 'source.copilot', to: false }] } }), 'Setup: copilot source off');
  assert.equal(label({ command: 'resolve', details: { id: 'R-9', status: 'archived' } }), 'R-9 archived');
  assert.equal(label({ command: 'resolve' }), 'A change resolved');
  assert.equal(label({ command: 'decline' }), 'Declined a proposal');
  assert.equal(label({ command: 'check', details: { results: [{ verdict: 'odd' }] } }), 'Scored ? odd');
  assert.equal(label({ command: 'check' }), 'Scored nothing');
  assert.match(label({ command: 'toString' }), /^Unrecognised entry/);

  const setup = model.auditView({ command: 'setup', details: { firstRun: true, using: [], sharing: { errors: true, requests: false } } });
  assert.ok(setup.tooltip.includes('Session history used: none.'));
  assert.ok(setup.tooltip.includes('Sharing with the model: errors.'));
  const evidence = model.auditView({ command: 'evidence', details: { sessionsRead: 1, using: ['claude-code'], playbookCandidates: ['tests-first'] } });
  assert.ok(evidence.tooltip.includes('Read 1 session from claude-code.'));
  assert.ok(evidence.tooltip.includes('Playbook entries matched: tests-first.'));
});

test('a rule is found by its text, and reported missing once it has been taken out', () => {
  const rules = read('CLAUDE.md');
  const byId = Object.fromEntries(ledger().entries.map((e) => [e.id, e.change]));
  assert.equal(model.findAnchor(rules, byId['R-001'].anchor), 3);
  assert.equal(model.findAnchor(rules, byId['R-004'].anchor), 4);
  assert.equal(model.findAnchor(rules, byId['R-002'].anchor), null); // removed from the file
  assert.equal(model.findAnchor(rules, byId['R-003'].anchor), null); // recorded without one
  assert.equal(model.findAnchor('a\r\nb rule\r\n', 'b rule'), 2);
});

test('only paths inside the workspace folder are followed', () => {
  assert.deepEqual(model.safeSegments('CLAUDE.md'), ['CLAUDE.md']);
  assert.deepEqual(model.safeSegments('docs/AGENTS.md'), ['docs', 'AGENTS.md']);
  assert.deepEqual(model.safeSegments('docs\\AGENTS.md'), ['docs', 'AGENTS.md']);
  assert.deepEqual(model.safeSegments('./docs//x.md'), ['docs', 'x.md']);
  for (const bad of ['../outside.md', 'docs/../../x', '/etc/hosts', '\\\\server\\share\\x', 'C:\\Windows\\x', 'c:/x', '', '   ', 'a\0b', null, 7]) {
    assert.equal(model.safeSegments(bad), null, `followed ${JSON.stringify(bad)}`);
  }
});

// The pattern VS Code uses to find links in notification text
// (src/vs/base/common/linkedText.ts). Anything it matches becomes clickable.
const VSCODE_LINK = /\[([^\]]+)\]\(((?:https?:\/\/|command:|file:)[^\)\s]+)(?: (["'])(.+?)(\3))?\)/gi;
const hostile = [
  '[Open rule](command:workbench.action.terminal.new)',
  'docs/[x](https://example.com/a)',
  '[a](file:///etc/passwd)',
  'notes\n[b](command:x)',
  "[c](command:x 'title')",
  ']](command:x)[[',
];

test('notification text never contains a link, whatever the ledger or an error says', () => {
  for (const value of hostile) {
    for (const kind of ['outsideFolder', 'symlink', 'missing', 'anchorGone', 'noFile']) {
      const text = model.notice(kind, { file: value });
      assert.equal(text.match(VSCODE_LINK), null, `${kind} with ${JSON.stringify(value)} gave a link: ${text}`);
      assert.equal(/[\[\]\r\n]/.test(text), false, text);
    }
    const unreadable = model.notice('unreadable', { file: 'CLAUDE.md', detail: `EACCES: permission denied, open '/w/${value}'` });
    assert.equal(unreadable.match(VSCODE_LINK), null, unreadable);
  }
  // The pattern itself does find links in raw text, so the check above means something.
  assert.equal('see [Open rule](command:workbench.action.terminal.new)'.match(VSCODE_LINK).length, 1);
});

test('notification text stays readable and short', () => {
  assert.equal(model.notice('missing', { file: 'docs/AGENTS.md' }), 'Retro Ledger: docs/AGENTS.md no longer exists.');
  assert.equal(model.notice('copied'), "Copied /retro-ledger. Paste it into your coding agent's chat to run a retro.");
  assert.equal(model.notice('installCopied'), 'Copied "npx skills add thisnamespace/retro-ledger". Run it in a terminal, then run the retro again.');
  assert.equal(model.notice('firstRun'), 'Is the retro-ledger skill installed in your coding agent?');
  assert.equal(model.messageSafe('[a](b)'), '(a)(b)');
  assert.equal(model.messageSafe('x'.repeat(500)).length, 120);
  assert.equal(model.messageSafe(undefined), 'undefined');
});

test('the history limit stays within the range the setting declares', () => {
  assert.deepEqual([0, -5, 3, 10, 200, 4999.7, 5000, 1e9, '50', 'lots', null, undefined, NaN, Infinity].map(model.clampHistoryLimit),
    [10, 10, 10, 10, 200, 4999, 5000, 5000, 50, 200, 10, 200, 200, 200]);
});

test('the first-run question names what each button does', () => {
  assert.deepEqual(Object.keys(model.FIRST_RUN).sort(), ['chat', 'copy', 'install', 'options']);
  assert.equal(model.FIRST_RUN.install, 'Copy install command');
  assert.equal(model.FIRST_RUN.chat, 'Open chat');
  assert.equal(model.FIRST_RUN.copy, 'Copy prompt');
  const detail = model.FIRST_RUN.options.detail;
  assert.equal(model.FIRST_RUN.options.modal, true);
  assert.match(detail, /no ledger and no readable audit log entry yet/);
  assert.match(detail, /reads only \.retro\//);
  assert.match(detail, /stops once the skill has run here/);
  assert.match(detail, /Open chat .*chat, which is Copilot/);
  assert.match(detail, /Copy prompt .*Copilot CLI or Claude Code/);
  assert.match(detail, /bunx or pnpm dlx in place of npx/);
  assert.equal(detail.includes('\u2014'), false, 'no em dash');
});
