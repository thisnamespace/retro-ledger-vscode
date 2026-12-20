// The steps the screenshot workflow records: open the panel, move down the
// Rules view with the keyboard, open a rule, then move to History. Each pause
// is long enough to read what changed.
const fs = require('node:fs');
const vscode = require('vscode');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = (command) => Promise.resolve(vscode.commands.executeCommand(command)).catch(() => undefined);

exports.run = async function () {
  // Each command runs after the one before it finishes, in order, because the workflow records them.
  for (const command of ['workbench.action.closeAuxiliaryBar', 'workbench.action.closePanel', 'notifications.clearAll', 'workbench.action.closeAllEditors']) {
    await run(command);
  }
  await run('workbench.view.extension.retroLedger');
  await pause(3000);
  // Wide enough that rule and history labels are not cut off.
  await run('retroLedger.rules.focus');
  for (let i = 0; i < 5; i++) {
    await run('workbench.action.increaseViewWidth');
    await run('workbench.action.increaseViewSize');
  }
  await pause(1500);
  await run('notifications.clearAll');

  const marks = { start: Date.now() };
  await pause(1500);

  await run('retroLedger.rules.focus');
  await run('list.focusFirst');
  await pause(900);
  for (let i = 0; i < 2; i++) {
    await run('list.focusDown');
    await pause(900);
  }
  await run('list.select');
  await pause(1500);
  marks.still = Date.now();
  await pause(1500);

  await run('retroLedger.history.focus');
  await run('list.focusFirst');
  await pause(900);
  for (let i = 0; i < 3; i++) {
    await run('list.focusDown');
    await pause(900);
  }
  await pause(1200);
  marks.end = Date.now();

  fs.writeFileSync(process.env.CAPTURE_MARKS, JSON.stringify(marks));
};
