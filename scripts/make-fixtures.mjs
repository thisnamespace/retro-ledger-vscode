// Builds test/fixtures/workspace by running the real retro-ledger scripts, so
// the viewer is tested against files the skill actually writes, not files
// written by hand to look like them.
//
//   node scripts/make-fixtures.mjs /path/to/retro-ledger
//
// It uses retro-ledger's own test helpers: a scripted git history and fake
// session history in a temporary folder. Only the .retro/ files and
// CLAUDE.md are copied out. Dates are fixed, so the output is the same on
// every run.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const skillRepo = path.resolve(process.argv[2] ?? '');
if (!fs.existsSync(path.join(skillRepo, 'skills', 'retro-ledger', 'scripts', 'ledger.mjs'))) {
  console.error('Usage: node scripts/make-fixtures.mjs /path/to/retro-ledger');
  process.exit(2);
}
const load = (rel) => import(pathToFileURL(path.join(skillRepo, rel)).href);
const ledger = await load('skills/retro-ledger/scripts/ledger.mjs');
const h = await load('test/helpers.mjs');

const repo = h.history();
const home = h.copilotHome(repo, h.claudeHome(repo));
const ctx = { ...h.ctxFor(repo, home), agent: 'Claude Code / claude-opus-5-5' };
const rules = [
  '# Rules',
  '',
  '- Run the spell check before committing.',
  '- Keep each commit to one feature.',
  '- Look in src/ui before building a component.',
  '- Reuse the existing form inputs.',
  '',
].join('\n');
fs.writeFileSync(path.join(repo, 'CLAUDE.md'), rules);
const rule = { file: 'CLAUDE.md' };

ledger.setup(ctx, h.at('2026-11-01'));
ledger.add(ctx, h.at('2026-11-01'), { ...rule, friction: 'Typo fixes kept following commits', summary: 'Run the spell check before committing', anchor: 'Run the spell check', kind: 'check', signal: 'commit-message', pattern: 'typo' });
ledger.add(ctx, h.at('2026-11-01'), { ...rule, friction: 'Commits mixed several features', summary: 'Keep each commit to one feature', anchor: 'Keep each commit to one feature', kind: 'instruction', signal: 'commit-message', pattern: '^feat' });
ledger.add(ctx, h.at('2026-11-01'), { ...rule, friction: 'Unclear who owns the release notes', summary: 'Ask before editing the changelog', kind: 'other', signal: 'manual' });
ledger.add(ctx, h.at('2026-11-01'), { ...rule, friction: 'Agent rebuilt a component that already existed', summary: 'Look in src/ui first', anchor: 'Look in src/ui', kind: 'instruction', signal: 'commit-message', pattern: 'kubernetes' });
ledger.decline(ctx, h.at('2026-11-02'), { friction: 'Test runs are slow', summary: 'Run only the tests for changed files', kind: 'instruction', reason: 'Missed regressions that way before' });
ledger.setup(ctx, h.at('2026-11-20'), { share: 'corrections,errors' });
ledger.add(ctx, h.at('2026-11-25'), { ...rule, friction: 'Forms were built from scratch', summary: 'Reuse the existing form inputs', anchor: 'Reuse the existing form inputs', kind: 'instruction', signal: 'transcript', pattern: 'component' });
ledger.evidence(ctx, h.at('2026-11-01'), h.at('2026-11-29'));
ledger.check(ctx, h.at('2026-11-29'));
ledger.resolve(ctx, 'R-001', 'kept', { today: h.at('2026-11-29'), reason: 'Typo fixes stopped' });
// The rule was taken out of the file before it was marked removed.
fs.writeFileSync(path.join(repo, 'CLAUDE.md'), rules.replace('- Keep each commit to one feature.\n', ''));
ledger.resolve(ctx, 'R-002', 'removed', { today: h.at('2026-11-29'), reason: 'Made no difference' });

const out = fileURLToPath(new URL('../test/fixtures/workspace/', import.meta.url));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, '.retro'), { recursive: true });
for (const file of ['ledger.json', 'audit.jsonl']) fs.copyFileSync(path.join(repo, '.retro', file), path.join(out, '.retro', file));
fs.copyFileSync(path.join(repo, 'CLAUDE.md'), path.join(out, 'CLAUDE.md'));

// What the skill itself reports for this ledger, for the viewer's tests to compare against.
const expected = {
  generatedFrom: 'retro-ledger',
  status: ledger.status(ctx, h.at('2026-11-29')).summary,
  logTotals: ledger.log(ctx).totals,
};
fs.writeFileSync(fileURLToPath(new URL('../test/fixtures/expected.json', import.meta.url)), JSON.stringify(expected, null, 2) + '\n');
console.log(`Wrote ${out}`);
