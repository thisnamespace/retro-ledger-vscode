// Settings for `npm run test:vscode`, which downloads VS Code and runs
// test/integration inside it. The fixture workspace is copied to a temporary
// folder first, because some tests edit the ledger and put it back.
import { defineConfig } from '@vscode/test-cli';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-ledger-vscode-'));
fs.cpSync('test/fixtures/workspace', workspace, { recursive: true });

export default defineConfig({
  files: 'test/integration/**/*.test.js',
  workspaceFolder: workspace,
  version: 'stable',
  launchArgs: ['--disable-extensions'],
  mocha: { ui: 'tdd', timeout: 30000 },
});
