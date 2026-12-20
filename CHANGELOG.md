# Changelog

## Unreleased

- The README opens with a 12 second clip of the panel, and shows a still of it under What you see.

### Fixed

- Run a Retro in Chat and Copy Retro Prompt no longer ask whether the skill is installed once `.retro/audit.jsonl` has a readable entry. Before, they asked until a retro recorded a rule, which a first retro that proposes nothing never does.

### Changed

- The tooltip on the History totals line says the figures are read from `.retro/audit.jsonl` in the folder. It warns that a committed copy of that file did not come from your runs, and says to ask your agent for the skill's `log` command. The README says the same under History and Limits.
- The first-run question has three buttons that say what they do, and they do the same from either command: **Copy install command**, **Open chat** and **Copy prompt**. **Carry on** is gone. Its detail text says what the extension can and cannot see, and that `bunx` or `pnpm dlx` can replace `npx`.
- The empty Rules view says that a retro which recorded nothing shows in History, and that a rule appears once a proposal is accepted.
- The README's Install step no longer says to pick Copilot. It reports what `skills` 1.11.0 printed for `-a github-copilot` and `-a '*'`, and links VS Code's Agent Skills reference.

## 0.1.3

- Run a Retro in Chat and Copy Retro Prompt now ask whether the retro-ledger skill is installed when the workspace has no ledger yet. Before, the prompt went to an agent that might not have the skill, and the agent guessed. **Copy install command** copies `npx skills add thisnamespace/retro-ledger` for you to run in a terminal. **Carry on** runs the retro as before. The extension still runs nothing itself.
- The README's Install section shows the install command and says that Run a Retro in Chat uses Copilot, so the skill has to be installed for Copilot to work with that button. A new line covers an agent that doesn't recognise `/retro-ledger`, which is what a teammate sees after cloning a repository with a committed ledger.

## 0.1.2

- The listing's homepage link now goes to https://thisnamespace.com/retro-ledger, a page on the publisher's site about the skill and this extension, with install steps and links to both stores. The source is still linked from the listing as the repository.

## 0.1.1

- The empty panel now says the retro-ledger skill is installed separately and links to how to install it, before offering to run a retro.
- The Marketplace description and README say the same up front. The README's Install section lists both stores.

### Fixed

- A file name in the ledger could contain `[text](command:…)`, and VS Code turns that into a clickable link when it appears in a notification. Clicking it would run the command, even in Restricted Mode. Every notification is now built in one place, which shows square brackets as round ones, joins lines and shortens long values. Error messages get the same treatment, as they can include the file's path.
- Opening a rule no longer follows a symbolic link, which could point outside the workspace folder.
- When two refreshes overlapped, the older one could finish last and show older data. Only the latest now updates the views.
- `retroLedger.historyLimit` is kept between 10 and 5000 even if settings.json holds another value.
- Review dates in tooltips say they are UTC.

### Build

- Every GitHub Action is pinned to a commit. The publish workflow uses the same artifact action versions as the test workflow.
- The check that the test fixtures match the skill's output runs weekly and on pull requests that change the fixtures, rather than on every pull request.

## 0.1.0

First version.

- Rules view: every change the retro-ledger skill recorded, grouped by what needs doing, with its last verdict. Clicking one opens its file at the rule.
- History view: the skill's audit log, newest first, with totals of what was shared with the model.
- Status bar count of rules due for review.
- Commands to type the retro prompt into VS Code's chat, or copy it for another agent.
- Read-only. Runs in Restricted Mode and in virtual workspaces.
- Marketplace icon. Its source is `media/icon-marketplace.svg`.
