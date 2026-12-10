// Opens VS Code on a copy of the test workspace, with a fresh profile, and
// plays scripts/capture/tour.js so the screenshot workflow can record it.
// Writes the time the tour starts and the time of the still frame, in
// milliseconds since the epoch, to the file named in CAPTURE_MARKS.
import { runTests } from '@vscode/test-electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
// The folder name shows in the window, so give it a plain one.
const workspace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'retro-ledger-capture-')), 'my-project');
fs.cpSync(path.join(root, 'test/fixtures/workspace'), workspace, { recursive: true });

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-ledger-profile-'));
fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
fs.writeFileSync(
  path.join(profile, 'User/settings.json'),
  JSON.stringify(
    {
      'workbench.colorTheme': 'Default Dark Modern',
      'workbench.startupEditor': 'none',
      'workbench.tips.enabled': false,
      'workbench.secondarySideBar.defaultVisibility': 'hidden',
      'workbench.layoutControl.enabled': false,
      'window.newWindowDimensions': 'maximized',
      'window.commandCenter': false,
      'window.zoomLevel': 1,
      'chat.disableAIFeatures': true,
      'editor.minimap.enabled': false,
      'editor.fontSize': 14,
      'extensions.ignoreRecommendations': true,
      'telemetry.telemetryLevel': 'off',
      'update.mode': 'none',
      'git.enabled': false,
      'security.workspace.trust.enabled': false,
    },
    null,
    2,
  ),
);

await runTests({
  version: 'stable',
  extensionDevelopmentPath: root,
  extensionTestsPath: path.join(root, 'scripts/capture/tour.js'),
  launchArgs: [workspace, '--user-data-dir', profile, '--disable-extensions', '--locale=en-GB'],
  extensionTestsEnv: { LANG: 'en_GB.UTF-8', LC_ALL: 'en_GB.UTF-8', CAPTURE_MARKS: process.env.CAPTURE_MARKS ?? path.join(os.tmpdir(), 'capture-marks.json') },
});
