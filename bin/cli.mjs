#!/usr/bin/env node
// `npx devops-doesnt-lgtm`: serves the built app and the Azure DevOps proxy with plain Node, so Vite is only needed to develop.
import { exec } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createProxy, loadConfig, serveStatic } from '../server/proxy.mjs';

// %APPDATA% on Windows, else ~/.config (or $XDG_CONFIG_HOME).
const dir = join(process.env.APPDATA ?? process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'devops-doesnt-lgtm');
const envFile = join(dir, 'config.env');
const arg = process.argv[2];

if (arg && arg !== 'setup') {
  console.log(`Usage: devops-doesnt-lgtm [setup]

Starts the reviewer on http://localhost:4747 and opens it in your browser.
  setup   ask for your settings again (e.g. when your token expired)

Settings: ${envFile}
Docs: https://github.com/jwnelen/devops-doesnt-lgtm#readme`);
  process.exit(arg === '--help' || arg === '-h' ? 0 : 1);
}

async function setup() {
  let muted = false; // while typing the token, readline's echo goes nowhere
  const output = new Writable({ write: (chunk, _, done) => done(null, muted || process.stdout.write(chunk)) });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  console.log(`Your settings will be saved to ${envFile} (readable only by you).
Where to find each value: https://github.com/jwnelen/devops-doesnt-lgtm#finding-your-values\n`);
  const lines = [
    `ADO_ORG=${(await rl.question('Organization (the part after dev.azure.com/): ')).trim()}`,
    `ADO_PROJECT=${(await rl.question('Project name: ')).trim()}`,
  ];
  if (/^y/i.test(await rl.question('Sign in with the Azure CLI (az login) instead of a personal access token? [y/N] '))) {
    lines.push('ADO_AUTH=azcli');
  } else {
    process.stdout.write('Personal access token (input hidden): ');
    muted = true;
    lines.push(`ADO_PAT=${(await rl.question('')).trim()}`);
    muted = false;
    console.log();
  }
  rl.close();
  await mkdir(dir, { recursive: true });
  await writeFile(envFile, lines.join('\n') + '\n', { mode: 0o600 });
  console.log('Saved.\n');
}

if (arg === 'setup' || (!existsSync(envFile) && !process.env.ADO_ORG && process.stdin.isTTY)) await setup();

let config;
try {
  config = loadConfig(envFile);
} catch (e) {
  console.error(`${e.message}\nRun \`npx devops-doesnt-lgtm setup\` to enter them.`);
  process.exit(1);
}

const port = Number(process.env.PORT ?? 4747);
const url = `http://localhost:${port}`;
const proxy = createProxy(config, join(dir, 'state.json'));
const files = serveStatic(fileURLToPath(new URL('../dist/', import.meta.url)));

createServer((req, res) => proxy(req, res, () => files(req, res)))
  .on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use: is devops-doesnt-lgtm already running? Set PORT to use another.` : e.message);
    process.exit(1);
  })
  .listen(port, 'localhost', () => {
    console.log(`devops-doesnt-lgtm is running at ${url} (Ctrl+C to stop)\nSettings: ${envFile}`);
    const open = { darwin: 'open', win32: 'start ""' }[process.platform] ?? 'xdg-open';
    exec(`${open} ${url}`, () => {}); // no browser (e.g. over SSH) is fine: the URL is printed above
  });
