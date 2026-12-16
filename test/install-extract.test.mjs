// install.sh: when TAK Server's WAR hasn't been extracted yet, run
// setup-for-extracted-war.sh before touching the manifest. Runs install.sh from a copy
// in a temp dir against a fake /opt/tak tree; the setup script is a stub. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REL = 'plugins/takvv-video-viewer/webtak-video-viewer.plugin.js';

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'takvv-install-'));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'install.sh'), path.join(repo, 'install.sh'));
  fs.writeFileSync(path.join(repo, 'dist', 'webtak-video-viewer.plugin.js'), '/* bundle */\n');
  // Saved config, so the installer never prompts.
  fs.writeFileSync(path.join(repo, '.takvv-deploy.env'), "TAKVV_HOST='restreamer.example.org'\n");
  const tak = path.join(root, 'opt', 'tak');
  fs.mkdirSync(tak, { recursive: true });
  return { root, repo, tak, extract: path.join(tak, 'extract'), webtak: path.join(tak, 'extract', 'webtak') };
}

// Stub for TAK Server's script: records that it ran, then creates extract/webtak + manifest.
function writeSetupStub(dir, { fail = false } = {}) {
  const p = path.join(dir, 'setup-for-extracted-war.sh');
  fs.writeFileSync(p, `#!/usr/bin/env bash
set -e
echo ran > "$(pwd)/setup.ran"
${fail ? 'exit 3' : 'mkdir -p extract/webtak && echo \'{"plugins": []}\' > extract/webtak/webtak-manifest.json'}
`);
  return p;
}

function run(sb, args = [], env = {}) {
  return spawnSync('bash', [path.join(sb.repo, 'install.sh'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WEBTAK_DIR: sb.webtak, ...env },
  });
}

const manifest = (sb) => JSON.parse(fs.readFileSync(path.join(sb.webtak, 'webtak-manifest.json'), 'utf8'));

test('missing extract dir: runs setup-for-extracted-war.sh, then installs', () => {
  const sb = sandbox();
  writeSetupStub(sb.tak);
  const r = run(sb);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(sb.tak, 'setup.ran')), 'setup script ran from the TAK dir');
  assert.deepEqual(manifest(sb).plugins, [REL]);
  assert.ok(fs.existsSync(path.join(sb.webtak, REL)));
});

test('finds the setup script under utils/ too', () => {
  const sb = sandbox();
  fs.mkdirSync(path.join(sb.tak, 'utils'));
  // The utils/ copy runs from utils/, so create the tree relative to the TAK dir.
  fs.writeFileSync(path.join(sb.tak, 'utils', 'setup-for-extracted-war.sh'),
    'mkdir -p ../extract/webtak && echo \'{"plugins": []}\' > ../extract/webtak/webtak-manifest.json\n');
  const r = run(sb);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(manifest(sb).plugins, [REL]);
});

test('missing extract dir and no setup script: stops with a clear error', () => {
  const sb = sandbox();
  const r = run(sb);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /setup-for-extracted-war\.sh not found/);
  assert.ok(!fs.existsSync(sb.extract));
});

test('setup script failing stops the install', () => {
  const sb = sandbox();
  writeSetupStub(sb.tak, { fail: true });
  const r = run(sb);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /failed/);
  assert.ok(!fs.existsSync(sb.extract));
});

test('SETUP_EXTRACTED_WAR overrides the script location', () => {
  const sb = sandbox();
  const elsewhere = path.join(sb.root, 'elsewhere');
  fs.mkdirSync(elsewhere);
  // Runs from its own dir, so point it at the fake TAK tree explicitly.
  fs.writeFileSync(path.join(elsewhere, 'setup-for-extracted-war.sh'),
    `mkdir -p "${sb.webtak}" && echo '{"plugins": []}' > "${sb.webtak}/webtak-manifest.json"\n`);
  const r = run(sb, [], { SETUP_EXTRACTED_WAR: path.join(elsewhere, 'setup-for-extracted-war.sh') });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(manifest(sb).plugins, [REL]);
});

test('extract dir already present: setup script is not run', () => {
  const sb = sandbox();
  writeSetupStub(sb.tak);
  fs.mkdirSync(sb.webtak, { recursive: true });
  fs.writeFileSync(path.join(sb.webtak, 'webtak-manifest.json'), '{"plugins": ["other.js"]}');
  const r = run(sb);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(path.join(sb.tak, 'setup.ran')));
  assert.deepEqual(manifest(sb).plugins, ['other.js', REL]);
});

test('--remove never runs the setup script', () => {
  const sb = sandbox();
  writeSetupStub(sb.tak);
  const r = run(sb, ['--remove']);
  assert.notEqual(r.status, 0);            // nothing installed, so no manifest to edit
  assert.ok(!fs.existsSync(path.join(sb.tak, 'setup.ran')));
});
