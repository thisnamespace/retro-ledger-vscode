# Retro Ledger for VS Code

See which rules your coding agent's retros added, whether they helped, and what was shared with the model.

![The Retro Ledger panel in VS Code. Moving down the Rules view and opening a rule due for review jumps to its line in CLAUDE.md. Then the History view lists the skill's audit log, newest first.](media/tour.gif)

**You need the [retro-ledger skill](https://github.com/thisnamespace/retro-ledger#install) as well. It is installed separately, and this extension shows nothing until it has run in your workspace.**

The skill does the work: it runs retros, records each change in `.retro/ledger.json` with a signal it can count, and later scores whether the change helped. This extension shows you that ledger. It only reads, and it changes nothing.

## What you see

An activity bar panel with two views.

![The Rules view groups rules into Due for review, Kept, Removed and Declined, with each rule's verdict beside it. The History view below lists the audit log. The status bar says 3 due.](media/rules.png)

**Rules** lists every change the skill has recorded, grouped by what needs doing:

| Group | Meaning |
|---|---|
| Due for review | Past its review date and waiting for you to keep or remove it |
| Being measured | Recorded, not yet due |
| Kept | You kept it |
| Removed | You took it out |
| Declined | Proposals you turned down, which the skill will not suggest again |

Each rule shows its last recorded verdict: helped, no effect, inconclusive, too early to tell, untestable, or needs your judgement. Hover over a rule to see the friction, the change, how it is measured, the counts before and after, and your reason if you gave one. Click a rule to open its file at the rule's line. If the rule's text is no longer there, it says so.

**History** shows the skill's audit log, newest first: each setup, evidence run, recorded change, score and decision, with which tool and model ran it as the agent reported. The first line keeps a running total of how much session text has been sent to the model and roughly how many tokens that came to. Hover over that line to see where the figures come from: the extension reads `.retro/audit.jsonl` in the folder, and cannot tell the skill's own log from a copy a repository has committed. A committed copy did not come from your runs. Ask your agent to run the skill's `log` command, which reads the copy kept outside the repository.

The **status bar** shows how many rules are due for review, and is hidden when none are.

## Running a retro

**Run a Retro in Chat** opens VS Code's chat with `/retro-ledger` typed in. It does not send it: nothing reaches a model until you press Enter.

If you use another agent, such as Claude Code, use **Copy Retro Prompt** and paste it into that agent's chat. The chat command VS Code offers for this is not part of its documented API, so if it is missing, the extension copies the prompt instead.

Both commands go ahead without asking when a workspace folder has a ledger, or an audit log with at least one entry the extension can read. An entry in `.retro/audit.jsonl` means the skill has run in that folder on this machine, and the skill's first setup writes it, so the question stops after the first run even if that retro recorded no rule.

Until then, both commands ask first, because the extension reads only `.retro/` and cannot tell whether the skill is installed. The three buttons do the same whichever command asked:

- **Copy install command** copies `npx skills add thisnamespace/retro-ledger`, for you to run in a terminal. Run the retro again afterwards. With Bun or pnpm, use `bunx` or `pnpm dlx` in place of `npx`.
- **Open chat** types `/retro-ledger` into VS Code's chat without sending it, as Run a Retro in Chat does.
- **Copy prompt** copies `/retro-ledger`, as Copy Retro Prompt does. Use it for an agent in a terminal, such as Copilot CLI or Claude Code.

If your agent does not recognise `/retro-ledger`, the skill is not installed for that agent. This happens without the question above when someone else's ledger is committed to the repository. Install the skill as in [Install](#install), then run the retro again.

## Privacy

What the extension does, in full:

| | |
|---|---|
| Reads | `.retro/ledger.json` and `.retro/audit.jsonl` in each workspace folder. When you open a rule, the file the ledger names, and only if it is inside that folder and no part of its path is a symbolic link |
| Writes | No files. The copy commands put the retro prompt or the skill's install command on the clipboard |
| Runs | Nothing: no programs, tasks or terminals |
| Network | None |
| Model | None. Viewing the ledger uses no tokens |

Each row is enforced by a test in [`test/privacy.test.js`](test/privacy.test.js). The tests read the source for network calls, process launches, file writes and modules other than VS Code's own, and check that text from the ledger is shown as plain text, never as markdown or links. That covers notifications too: VS Code makes `[text](link)` in a notification clickable, so square brackets from the ledger are shown as round ones.

Because it executes nothing, it runs in Restricted Mode, the state VS Code puts a folder in before you trust it, and in virtual workspaces.

The ledger and audit log are written by the skill, so the skill's own [privacy section](https://github.com/thisnamespace/retro-ledger#privacy) covers what they contain: counts, dates and descriptions in the agent's words, never the text of your sessions.

The source is two files, about 800 lines, with no dependencies. The published extension contains those two files, two icons and these documents, and a test checks that.

## Limits

- The History totals come from `.retro/audit.jsonl` in the folder, which the skill writes on your machine and git ignores. The extension runs no git, so it cannot tell if a repository has committed that file. If one has, the totals did not come from your runs, and the skill's `log` command shows the real record.
- The verdict shown is the one from the skill's most recent `check`. Working out a fresh one would mean running the skill's scripts, and this extension runs nothing. Ask your agent for a retro to update them.
- A rule is found by its text: the skill stores one line of each rule. If you edit that line, the extension can no longer find the rule and says so. If the line appears more than once in the file, it opens the first, which is the one the skill checks too.
- Review dates are UTC days, as the skill records them, so a rule can move to Due for review in the evening or the morning depending on where you are. History shows times in your local time.
- The extension starts when a window opens on a folder that already has a `.retro/ledger.json` or `.retro/audit.jsonl`, or when you open its panel. If a retro writes the ledger for the first time while the window is open, the status bar count appears once you open the panel or reload the window. Starting in every folder to watch for that would cost every other project a little startup time.
- If a ledger was edited by hand, the extension shows it as it is, and ignores fields it does not recognise.

## Settings

| Setting | Default | |
|---|---|---|
| `retroLedger.statusBar` | `true` | Show the count of rules due for review |
| `retroLedger.historyLimit` | `200` | How many audit log entries the History view shows, from 10 to 5000 |

## Install

1. Install the retro-ledger skill in your coding agent. Installing this extension does not install the skill. In a terminal, run:

   ```sh
   npx skills add thisnamespace/retro-ledger
   ```

   Where the skill goes depends on the agent. On 17 December 2026, `skills` 1.11.0 run with `-g` put it in `~/.agents/skills/retro-ledger` and printed `universal: GitHub Copilot` for `-a github-copilot`. Run with `-a '*'`, it printed `universal: Amp, Cline, Codex, Cursor, Deep Agents +18 more`. That summary names five agents and counts the rest, and Copilot was installed without being named. To ask for Copilot by name, add `-a github-copilot`. `bunx skills` and `pnpm dlx skills` both printed `1.11.0`, so they work in place of `npx`.

   **Run a Retro in Chat** uses VS Code's own chat, which is Copilot, so the skill has to be installed for Copilot for that button. VS Code's [Agent Skills reference](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference) lists the folders Copilot reads. A skill installed only for Claude Code, as a plugin or in `.claude/skills`, is not visible to Copilot. The skill's README has [the other ways to install it](https://github.com/thisnamespace/retro-ledger#install).
2. Install this extension. Search for "Retro Ledger" in the Extensions view, or get it from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=thisnamespace.retro-ledger) for VS Code or [Open VSX](https://open-vsx.org/extension/thisnamespace/retro-ledger) for Cursor, VSCodium and other editors built on VS Code.
3. Ask your agent for a retro. The panel fills in once the skill has written `.retro/ledger.json`.

## Development

```sh
npm test               # logic, privacy, manifest and package tests
npm run typecheck      # checks the JavaScript against VS Code's types
npm run test:vscode    # runs the extension inside a real VS Code; downloads VS Code first
npm run package        # builds the .vsix
```

The tests use a ledger and audit log written by the real skill scripts. To rebuild them after the skill changes, with a checkout of retro-ledger beside this one:

```sh
npm run fixtures -- ../retro-ledger
```

The clip and image at the top of this README come from the Screenshots workflow. It opens VS Code on the test workspace, plays `scripts/capture/tour.js` and records the screen, then commits `media/tour.gif` and `media/rules.png` to the branch it ran on. After changing what the panel shows, run it from the Actions tab on your branch, or push a branch named `screenshots/<anything>`.

### Releasing

Bump `version` in `package.json`, add a `CHANGELOG.md` entry and merge. Then publish a GitHub release whose tag is that version with a `v` in front, such as `v0.1.0`.

The Publish workflow checks the tag matches, runs the tests, builds the `.vsix` and sends it to each registry switched on with a repository variable:

| Variable | Registry | Credentials |
|---|---|---|
| `PUBLISH_OPEN_VSX` set to `true` | open-vsx.org | An `OVSX_PAT` secret for the first version. After that, a trusted publisher can replace it |
| `PUBLISH_VS_MARKETPLACE` set to `true` | Visual Studio Marketplace | A Trusted Publishing policy for this repository and `publish.yml`. No secret |

Only the publish jobs can ask GitHub for an ID token, and they run no project code.

## Licence

MIT
