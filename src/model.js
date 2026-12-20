// @ts-check
'use strict';

// Pure logic for the Retro Ledger viewer. No VS Code API, no file access and
// no network: it turns the text of .retro/ledger.json and .retro/audit.jsonl
// into what the views show. extension.js reads the files and hands the text in.
//
// The formats are published by the retro-ledger skill as ledger.schema.json
// and audit.schema.json. Within a version they only gain optional fields, so
// anything unknown here is ignored rather than treated as an error. Files can
// also be edited by hand, so every field is checked before it is used.

const SUPPORTED_VERSION = 1;
const RETRO_PROMPT = '/retro-ledger';
// Installs the skill for the coding agents it finds, Copilot included. The
// extension only copies it; the user runs it.
const INSTALL_COMMAND = 'npx skills add thisnamespace/retro-ledger';

const VERDICTS = {
  helped: { label: 'helped', icon: 'pass' },
  'no-effect': { label: 'no effect', icon: 'circle-slash' },
  inconclusive: { label: 'inconclusive', icon: 'question' },
  'too-early': { label: 'too early to tell', icon: 'clock' },
  untestable: { label: 'untestable', icon: 'circle-large-outline' },
  manual: { label: 'needs your judgement', icon: 'person' },
};

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const str = (value, fallback = '') => (typeof value === 'string' ? value : fallback);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const firstLine = (text) => String(text).split('\n')[0].slice(0, 200);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const tokens = (n) => `~${Math.round(n).toLocaleString('en-US')} tokens`;

/** Today's date in the form the ledger uses: YYYY-MM-DD, in UTC. */
const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

// ---- Ledger -----------------------------------------------------------------

/**
 * @param {string} text the contents of .retro/ledger.json
 * @returns {{ ok: true, entries: object[], declined: object[] } | { ok: false, problem: string }}
 */
function parseLedger(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ok: false, problem: `ledger.json could not be read: ${firstLine(error instanceof Error ? error.message : error)}` };
  }
  if (!isObject(data)) return { ok: false, problem: 'ledger.json does not contain a ledger.' };
  if (data.version !== SUPPORTED_VERSION) {
    return {
      ok: false,
      problem: typeof data.version === 'number' && data.version > SUPPORTED_VERSION
        ? `This ledger is format version ${data.version}, written by a newer retro-ledger. Update this extension to read it.`
        : `ledger.json is not a format this extension reads (version ${JSON.stringify(data.version ?? null)}).`,
    };
  }
  return {
    ok: true,
    entries: Array.isArray(data.entries) ? data.entries.filter(isObject) : [],
    declined: Array.isArray(data.declined) ? data.declined.filter(isObject) : [],
  };
}

function describeSignal(signal) {
  if (!isObject(signal)) return 'No signal recorded.';
  const where = signal.path ? ` in ${str(signal.path)}` : '';
  switch (signal.type) {
    case 'commit-message': return `Measured by commits${where} whose subject matches /${str(signal.pattern)}/.`;
    case 'revert': return `Measured by reverted commits${where}.`;
    case 'rework': return `Measured by files${where} committed again within ${num(signal.hours) ?? 24} hours.`;
    case 'transcript': return `Measured by sessions where you typed something matching /${str(signal.pattern)}/.`;
    case 'manual': return 'Not measured. You are asked whether it helped.';
    default: return `Measured by a "${str(signal.type, 'unknown')}" signal.`;
  }
}

function describeCount(m) {
  if (!isObject(m) || num(m.count) === null || num(m.total) === null) return null;
  return `${m.count} of ${m.total} ${str(m.unit, 'items')}`;
}

// Optional parts of a sentence, each empty when the value is missing.
const kindNote = (kind) => (kind ? ` (${str(kind)})` : '');
const dateNote = (date) => (date ? ` on ${str(date)}` : '');
const reasonNote = (reason) => (reason ? `: ${str(reason)}` : '.');
const hasItems = (items) => Array.isArray(items) && items.length > 0;
const joined = (items) => items.map((x) => str(x)).join(', ');

/** The description and icon an entry shows beside its name. */
function entryBadge(status, verdict, due, reviewAfter) {
  if (status === 'kept') return { description: 'kept', icon: 'check' };
  if (status === 'removed') return { description: 'removed', icon: 'trash' };
  if (verdict) return { description: due ? `${verdict.label} · awaiting decision` : verdict.label, icon: verdict.icon };
  if (due) return { description: 'due for review', icon: 'bell' };
  return { description: reviewAfter ? `review from ${reviewAfter}` : 'not scored yet', icon: 'clock' };
}

function baselineLine(baseline) {
  const counted = describeCount(baseline);
  if (!counted) return null;
  const days = num(baseline.days) === null ? '' : ` in the ${baseline.days} days before it was recorded`;
  return `Before: ${counted}${days}.`;
}

function lastCheckLine(last, verdict) {
  if (!last) return 'Not scored yet.';
  const after = describeCount(last.after);
  const confidence = last.confidence === 'low' ? ' (low confidence)' : '';
  let reason = '';
  if (last.why) reason = ` ${str(last.why)}`;
  else if (after) reason = ` After: ${after}.`;
  const label = verdict ? verdict.label : str(last.verdict, 'unknown');
  return `Last scored ${str(last.date, '?')}: ${label}${confidence}.${reason}`;
}

function statusLine(status, due, reviewAfter, resolved) {
  if (status === 'active') {
    return due
      ? `Due for review since ${reviewAfter} (UTC, as the skill records dates).`
      : `Due for review on ${reviewAfter || '?'} (UTC, as the skill records dates).`;
  }
  return `${status === 'kept' ? 'Kept' : 'Removed'}${dateNote(resolved?.date)}${reasonNote(resolved?.reason)}`;
}

/**
 * What one recorded change looks like in the Rules view.
 * The verdict shown is the last one recorded by the skill's `check` command;
 * the viewer does not compute verdicts itself.
 */
function entryView(entry, today) {
  const status = ['active', 'kept', 'removed'].includes(entry.status) ? entry.status : 'active';
  const checks = Array.isArray(entry.checks) ? entry.checks.filter(isObject) : [];
  const last = checks.length ? checks[checks.length - 1] : null;
  const verdict = last ? VERDICTS[last.verdict] : undefined;
  const reviewAfter = str(entry.reviewAfter);
  const due = status === 'active' && reviewAfter !== '' && reviewAfter <= today;
  const change = isObject(entry.change) ? entry.change : {};
  const resolved = isObject(entry.resolved) ? entry.resolved : null;
  const { description, icon } = entryBadge(status, verdict, due, reviewAfter);

  const id = str(entry.id, '?');
  const tooltip = [`${id}: ${str(entry.friction, '(no description)')}`];
  if (change.summary) tooltip.push(`Change: ${str(change.summary)}`);
  if (change.file) tooltip.push(`File: ${str(change.file)}${kindNote(change.kind)}`);
  tooltip.push(describeSignal(entry.signal));
  const baseline = baselineLine(entry.baseline);
  if (baseline) tooltip.push(baseline);
  tooltip.push(lastCheckLine(last, verdict), statusLine(status, due, reviewAfter, resolved));
  if (entry.playbook) tooltip.push(`Suggested by the playbook entry "${str(entry.playbook)}".`);

  return { id, label: str(entry.friction, id), description, icon, tooltip, due, status };
}

function declinedView(item) {
  const proposal = isObject(item.proposal) ? item.proposal : {};
  const id = str(item.id, '?');
  const tooltip = [`${id}: ${str(item.friction, '(no description)')}`];
  if (proposal.summary) tooltip.push(`Proposed: ${str(proposal.summary)}`);
  if (proposal.file) tooltip.push(`File: ${str(proposal.file)}${kindNote(proposal.kind)}`);
  tooltip.push(`Declined${dateNote(item.date)}${reasonNote(item.reason)}`);
  if (item.playbook) tooltip.push(`Suggested by the playbook entry "${str(item.playbook)}".`);
  tooltip.push('The skill will not propose this again unless the evidence clearly changes.');
  return { id, label: str(item.friction, id), description: 'declined', icon: 'close', tooltip };
}

/**
 * The Rules view's groups, in display order. Empty groups are left out.
 * @param {{ entries: object[], declined: object[] }} ledger
 * @param {string} today YYYY-MM-DD
 */
function groups(ledger, today) {
  const views = ledger.entries.map((entry) => ({ entry, view: entryView(entry, today) }));
  const pick = (test) => views.filter(({ view }) => test(view));
  const all = [
    { id: 'due', label: 'Due for review', items: pick((v) => v.due), expanded: true },
    { id: 'active', label: 'Being measured', items: pick((v) => v.status === 'active' && !v.due), expanded: true },
    { id: 'kept', label: 'Kept', items: pick((v) => v.status === 'kept'), expanded: false },
    { id: 'removed', label: 'Removed', items: pick((v) => v.status === 'removed'), expanded: false },
    { id: 'declined', label: 'Declined', items: ledger.declined.map((item) => ({ entry: item, view: declinedView(item) })), expanded: false },
  ];
  return all.filter((g) => g.items.length);
}

function summary(ledger, today) {
  const views = ledger.entries.map((entry) => entryView(entry, today));
  const count = (test) => views.filter(test).length;
  return {
    total: views.length,
    due: count((v) => v.due),
    active: count((v) => v.status === 'active'),
    kept: count((v) => v.status === 'kept'),
    removed: count((v) => v.status === 'removed'),
    declined: ledger.declined.length,
  };
}

// ---- Audit log ----------------------------------------------------------------

/**
 * @param {string} text the contents of .retro/audit.jsonl
 * @returns {{ lines: object[], unreadable: number }} lines oldest first
 */
function parseAudit(text) {
  const lines = [];
  let unreadable = 0;
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    try {
      const line = JSON.parse(raw);
      if (isObject(line) && typeof line.command === 'string') lines.push(line);
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { lines, unreadable };
}

const SETTING_NAMES = {
  'share.corrections': 'sharing corrections',
  'share.requests': 'sharing requests',
  'share.errors': 'sharing errors',
};
const settingName = (setting) => SETTING_NAMES[setting] ?? (str(setting).startsWith('source.') ? `${str(setting).slice(7)} source` : str(setting));

function sharedParts(shared) {
  if (!isObject(shared)) return [];
  return Object.entries(shared).filter(([, n]) => typeof n === 'number' && n > 0).map(([kind, n]) => `${n} ${kind}`);
}

const AUDIT_ICONS = { setup: 'gear', evidence: 'eye', add: 'add', decline: 'close', check: 'pulse', resolve: 'check-all' };

const settingChange = (c) => `${settingName(c.setting)} ${c.to ? 'on' : 'off'}`;
const verdictLabel = (r) => `${str(r.id, '?')} ${VERDICTS[r.verdict]?.label ?? str(r.verdict, '?')}`;
const reasonGiven = (d) => (d.reasonGiven ? 'A reason was recorded in the ledger.' : 'No reason was given.');

function resolvedAs(status) {
  if (status === 'kept' || status === 'removed') return status;
  return str(status, 'resolved');
}

function setupView(d, tooltip) {
  const changes = Array.isArray(d.changes) ? d.changes.filter(isObject) : [];
  if (Array.isArray(d.using)) tooltip.push(`Session history used: ${hasItems(d.using) ? joined(d.using) : 'none'}.`);
  if (isObject(d.sharing)) {
    const on = Object.entries(d.sharing).filter(([, v]) => v === true).map(([k]) => k);
    tooltip.push(`Sharing with the model: ${on.length ? on.join(', ') : 'nothing'}.`);
  }
  if (d.firstRun) return 'First setup';
  return changes.length ? `Setup: ${changes.map(settingChange).join(', ')}` : 'Setup checked, nothing changed';
}

function evidenceView(d, tooltip) {
  const parts = sharedParts(d.shared);
  const size = num(d.approxTokens);
  const shared = parts.length ? `${parts.join(', ')} shared` : 'no session text shared';
  const sizeNote = size === null ? '' : ` · ${tokens(size)}`;
  if (isObject(d.window)) tooltip.push(`Looked at ${str(d.window.from, '?')} to ${str(d.window.to, '?')}.`);
  const sources = hasItems(d.using) ? ` from ${joined(d.using)}` : '';
  if (num(d.sessionsRead) !== null) tooltip.push(`Read ${plural(d.sessionsRead, 'session')}${sources}.`);
  tooltip.push(parts.length ? `Printed into the conversation, so sent to the model: ${parts.join(', ')}.` : 'No text from any session was printed.');
  if (size !== null) tooltip.push(`The whole report was about ${tokens(size)}, of which ${tokens(num(d.approxTokensOfSessionText) ?? 0)} was session text.`);
  if (hasItems(d.playbookCandidates)) tooltip.push(`Playbook entries matched: ${joined(d.playbookCandidates)}.`);
  return `Evidence: ${shared}${sizeNote}`;
}

function addView(d, tooltip) {
  if (d.file) tooltip.push(`In ${str(d.file)}.`);
  if (d.signal) tooltip.push(`Signal: ${str(d.signal)}.`);
  if (describeCount(d.baseline)) tooltip.push(`Baseline: ${describeCount(d.baseline)}.`);
  if (d.playbook) tooltip.push(`From the playbook entry "${str(d.playbook)}".`);
  return `Recorded ${str(d.id, 'a change')}${kindNote(d.kind)}`;
}

/** Each command's label, adding its details to the tooltip. */
const AUDIT_VIEWS = {
  setup: setupView,
  evidence: evidenceView,
  add: addView,
  decline: (d, tooltip) => {
    tooltip.push(reasonGiven(d));
    return `Declined ${str(d.id, 'a proposal')}${kindNote(d.kind)}`;
  },
  check: (d) => {
    const results = Array.isArray(d.results) ? d.results.filter(isObject) : [];
    return `Scored ${results.map(verdictLabel).join(', ') || 'nothing'}`;
  },
  resolve: (d, tooltip) => {
    tooltip.push(reasonGiven(d));
    return `${str(d.id, 'A change')} ${resolvedAs(d.status)}`;
  },
};

/** What one audit log line looks like in the History view. */
function auditView(line) {
  const d = isObject(line.details) ? line.details : {};
  const tooltip = [];
  const view = Object.hasOwn(AUDIT_VIEWS, line.command) ? AUDIT_VIEWS[line.command] : null;
  const label = view ? view(d, tooltip) : `Unrecognised entry: ${str(line.command).slice(0, 40)}`;
  tooltip.unshift(`${str(line.at, '?')} · ${str(line.command)}`);
  tooltip.push(line.agent ? `Run by ${str(line.agent)}, as reported by the agent. Not verified.` : 'The tool and model were not recorded.');
  return { label, at: str(line.at), icon: AUDIT_ICONS[line.command] ?? 'circle-outline', tooltip };
}

/** Running totals, matching what the skill's `log` command reports. */
function auditTotals(lines) {
  const runs = {};
  const itemsShared = {};
  let sessionText = 0;
  let reports = 0;
  for (const line of lines) {
    runs[line.command] = (runs[line.command] ?? 0) + 1;
    if (line.command !== 'evidence') continue;
    const d = isObject(line.details) ? line.details : {};
    if (isObject(d.shared)) {
      for (const [kind, n] of Object.entries(d.shared)) itemsShared[kind] = (itemsShared[kind] ?? 0) + (typeof n === 'number' ? n : 0);
    }
    sessionText += num(d.approxTokensOfSessionText) ?? 0;
    reports += num(d.approxTokens) ?? 0;
  }
  return { runs, itemsShared, approxTokensOfSessionTextShared: sessionText, approxTokensOfReports: reports, since: lines.length ? str(lines[0].at) || null : null };
}

const commandCount = ([command, n]) => `${command} ${n}`;

const TOTALS_SOURCE = "Read from .retro/audit.jsonl in this folder. retro-ledger writes it on this machine and git ignores it. If this repository has committed the file, it did not come from your runs: ask your agent to run the skill's log command, which reads the copy kept outside the repository.";

function totalsView(totals, unreadable) {
  const parts = sharedParts(totals.itemsShared);
  const evidenceRuns = totals.runs.evidence ?? 0;
  const tooltip = [
    `Since ${totals.since ?? 'the log began'}, the skill gathered evidence ${plural(evidenceRuns, 'time')}.`,
    parts.length ? `Session text sent to the model in that time: ${parts.join(', ')}, about ${tokens(totals.approxTokensOfSessionTextShared)}.` : 'No session text has been sent to the model.',
    `All evidence reports together came to about ${tokens(totals.approxTokensOfReports)}.`,
    `Runs by command: ${Object.entries(totals.runs).map(commandCount).join(', ') || 'none'}.`,
    'Token figures are estimates at 4 characters per token.',
    TOTALS_SOURCE,
  ];
  if (unreadable) tooltip.push(`${plural(unreadable, 'line')} of the log could not be read and ${unreadable === 1 ? 'is' : 'are'} not counted.`);
  return {
    label: 'Shared with the model so far',
    description: parts.length ? `${parts.join(', ')} · ${tokens(totals.approxTokensOfSessionTextShared)}` : 'no session text',
    icon: 'graph',
    tooltip,
  };
}

// ---- Notifications ------------------------------------------------------------

// VS Code turns [text](link) in a notification into a link, and opens it with
// command links allowed. The ledger and error messages can contain anything,
// so square brackets become round ones and line breaks become spaces before
// any of it is put into a notification.
function messageSafe(value, max = 120) {
  const text = String(value).replace(/[\r\n\t\u2028\u2029]+/g, ' ').replaceAll('[', '(').replaceAll(']', ')');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const NOTICES = {
  outsideFolder: ({ file }) => `Retro Ledger: the ledger names "${file}", which is not a file inside this folder, so it was not opened.`,
  symlink: ({ file }) => `Retro Ledger: ${file} is reached through a symbolic link, so it was not opened.`,
  unreadable: ({ file, detail }) => `Retro Ledger: ${file} could not be opened: ${detail}`,
  missing: ({ file }) => `Retro Ledger: ${file} no longer exists.`,
  anchorGone: ({ file }) => `Retro Ledger: the rule's text is no longer in ${file}. It may have been edited or removed.`,
  copied: () => `Copied ${RETRO_PROMPT}. Paste it into your coding agent's chat to run a retro.`,
  noFile: ({ file }) => `Retro Ledger: there is no .retro/${file} in this workspace yet.`,
  firstRun: () => 'Is the retro-ledger skill installed in your coding agent?',
  installCopied: () => `Copied "${INSTALL_COMMAND}". Run it in a terminal, then run the retro again.`,
};

// Asked before a retro when no workspace folder has a ledger or a readable audit
// log entry. Without the skill, the agent receives a command it does not know
// and improvises. This extension cannot tell whether the skill is installed
// without reading outside .retro/, so it asks instead.
const FIRST_RUN = {
  options: {
    modal: true,
    detail: [
      'This workspace has no ledger and no readable audit log entry yet. This extension reads only .retro/, so it cannot tell whether the skill is installed.',
      'This question stops once the skill has run here.',
      'Open chat types /retro-ledger into VS Code\'s chat, which is Copilot. It does not send it.',
      'Copy prompt copies /retro-ledger for an agent in a terminal, such as Copilot CLI or Claude Code.',
      'With Bun or pnpm, use bunx or pnpm dlx in place of npx in the install command.',
    ].join('\n\n'),
  },
  install: 'Copy install command',
  chat: 'Open chat',
  copy: 'Copy prompt',
};

/** The text of a notification, with every value passed through messageSafe. */
function notice(kind, values = {}) {
  const safe = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, messageSafe(value)]));
  return NOTICES[kind](safe);
}

/** The History view's entry limit, kept within the range the setting declares. */
function clampHistoryLimit(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.min(5000, Math.max(10, n)) : 200;
}

// ---- Files --------------------------------------------------------------------

/** The 1-based line holding `anchor`, or null if it is not there. */
function findAnchor(text, anchor) {
  if (typeof anchor !== 'string' || !anchor) return null;
  const index = text.split('\n').findIndex((line) => line.includes(anchor));
  return index === -1 ? null : index + 1;
}

/**
 * Splits a path from the ledger into folder-relative segments, or returns
 * null if it could point outside the workspace folder. The ledger may have
 * been edited by hand, so nothing it names is trusted.
 */
function safeSegments(file) {
  if (typeof file !== 'string' || !file.trim()) return null;
  if (file.startsWith('/') || file.startsWith('\\') || /^[A-Za-z]:/.test(file) || file.includes('\0')) return null;
  const segments = file.split(/[\\/]+/).filter((s) => s && s !== '.');
  if (!segments.length || segments.includes('..')) return null;
  return segments;
}

module.exports = {
  SUPPORTED_VERSION,
  RETRO_PROMPT,
  INSTALL_COMMAND,
  FIRST_RUN,
  VERDICTS,
  utcDay,
  parseLedger,
  describeSignal,
  entryView,
  declinedView,
  groups,
  summary,
  parseAudit,
  auditView,
  auditTotals,
  totalsView,
  findAnchor,
  safeSegments,
  messageSafe,
  notice,
  clampHistoryLimit,
};
