# Writing in this repository

Prose meant for people goes through the humanise skill before it is committed, when that skill is available. That covers READMEs and other docs, changelog entries, commit messages, pull request descriptions, and code comments longer than a line. Code, tests, config and short interface labels are exempt.

Without the skill, follow its main rules:

- Say what a change touches and what you checked, by naming the command and the result. Don't call anything "fully tested" or "robust".
- Cut words that only add importance or polish, such as "crucial", "seamless" or "powerful".
- State the point directly instead of first knocking down one nobody made ("it isn't X, it's Y").
- Don't put a bold label in front of an ordinary sentence.
- Name a source or drop the claim.
- Use British spelling.

# Before committing

Before each commit, run `npm test`, and also `npm run test:vscode` when `src/` or `test/integration/` changed. Commit only when both pass.

# Standards for every change

## Commits

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), as `type(scope): Subject`, so the changelog can be built from the history. The types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`, and the scope is optional. The subject starts with a capital letter, says what the commit does ("Add", not "Added") and has no full stop. Pull request titles use the same format.

Use `feat` or `fix` for anything a person using the extension would notice, such as `fix(tree): Show the review date in the label`. A breaking change has `!` before the colon and a `BREAKING CHANGE:` footer that says what breaks. The backwards compatibility rule below still decides whether it may be made.

When a commit holds a choice a reader would question, add a trailer that says who made it. `Human-Decision:` is a choice the owner made, and ends with where the owner said it: the issue, a review comment or the session. `Agent-Decision:` is a choice nobody had made, so the agent made it; say what was chosen and what was turned down. Most commits need neither. Never write `Human-Decision` for something the owner did not say.

## Security and privacy

`test/privacy.test.js` checks that the source cannot reach the network, run a program or write a file, and that text from the ledger is shown as plain text. Never weaken or delete it. The extension has no dependencies, and `test/package.test.js` checks which files are published.

## Backwards compatibility

VS Code 1.90 stays supported (`engines.vscode`). The settings `retroLedger.statusBar` and `retroLedger.historyLimit` and the `retroLedger.*` command ids keep their names. The extension keeps reading ledger format version 1 and ignoring fields it does not know. A change that breaks any of these needs the owner to ask for it.

## Performance

The extension starts only in a folder that has `.retro/ledger.json` or `.retro/audit.jsonl`. Do not add an activation event that starts it anywhere else. Add no dependency.

## Accessibility

Every tree item, status bar entry and notification says in words what it is. Where an icon or a colour carries meaning, the same meaning is in the label, description or tooltip, or in `accessibilityInformation`. No automated test covers this, so say in the pull request what you checked by reading the code.
