#!/usr/bin/env node
// check.mjs — this repo's own claims, checked against the repo.
//
// Every claim below can fail, and a failure says what it read and what it found instead. That is
// the whole point: the README is a shop window, and a window that no longer matches the shop is
// worse than a plain wall.
//
//   1. the version — the README and package.json carry the same one
//   2. the self-test — runs, passes, and has not lost checks
//   3. the bench — the mutations are caught, all of them
//   4. the first screen — the block is a live run's own output
//   5. the series — the second block is a live run's own output
//   6. the links — every local link in the README resolves
//   7. the languages — the four blocks the reach rule asks for are present
//
//   node check.mjs
// exit 0 all claims held · 1 one did not · 2 the repo is not where this expects it

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const readme = fs.readFileSync(path.join(here, 'README.md'), 'utf8').replace(/\r\n/g, '\n');

let failed = 0;
const note = (ok, line) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${line}`);
  if (!ok) failed++;
};

// an output block is compared with the platform's separators normalised: the tool prints its own
const norm = (text) => text.replace(/\r\n/g, '\n').replace(/\\/g, '/').trimEnd();

// ── 1 · the version: the README and package.json carry the same one ──────────────────────────
{
  const claimed = readme.match(/\*\*Version:\*\*\s*`([^`]+)`/);
  note(!!claimed && claimed[1] === pkg.version, `the version: the README says ${claimed ? claimed[1] : 'none'}, package.json says ${pkg.version}`);
}

// ── 2 · the self-test: runs, passes, and has not lost checks ─────────────────────────────────
{
  const floor = 24;
  let out = '';
  try {
    out = execFileSync(process.execPath, [path.join(here, 'receipts.mjs'), '--self-test'], { cwd: here, encoding: 'utf8' });
  } catch (e) {
    out = String(e.stdout ?? '') + String(e.stderr ?? '');
  }
  const m = out.match(/self-test: (\d+) checks, all passed/);
  note(!!m && Number(m[1]) >= floor, `the self-test: ${m ? `${m[1]} checks, all passed` : 'did not pass — see its own output'}`);
}

// ── 3 · the bench: the mutations are caught, all of them ─────────────────────────────────────
{
  let out = '';
  try {
    out = execFileSync(process.execPath, [path.join(here, 'bench', 'mutate.mjs')], { cwd: here, encoding: 'utf8' });
  } catch (e) {
    out = String(e.stdout ?? '') + String(e.stderr ?? '');
  }
  const m = out.match(/bench: (\d+) mutations · (\d+) caught · (\d+) missed/);
  const ok = !!m && Number(m[3]) === 0 && Number(m[2]) > 0;
  note(ok, `the bench: ${m ? `${m[1]} mutations, ${m[2]} caught, ${m[3]} missed` : 'did not finish — see its own output'}`);
}

// ── 4 · the first screen: the block is a live run's own output ───────────────────────────────
// ── 5 · the series: the second block is a live run's own output ──────────────────────────────
{
  const blocks = [...readme.matchAll(/```console\n([\s\S]*?)```/g)].map((m) => m[1]);
  const runs = [
    ['the first screen', ['--config', 'examples/two-sessions/receipts.config.json', '--session', 'examples/two-sessions/sessions/2026-12-03-planted.jsonl'], 'receipts.mjs — claims are not receipts'],
    ['the series', ['--config', 'examples/two-sessions/receipts.config.json', '--series'], 'receipts.mjs — the series (oldest first)'],
  ];
  runs.forEach(([label, args, opensWith], i) => {
    const pasted = blocks[i] ? blocks[i].replace(/^\$.*\n/, '') : null;
    let live = '';
    try {
      live = execFileSync(process.execPath, [path.join(here, 'receipts.mjs'), ...args], { cwd: here, encoding: 'utf8' });
    } catch (e) {
      live = String(e.stdout ?? '') + String(e.stderr ?? '');
    }
    const same = pasted !== null && pasted.startsWith(opensWith) && norm(live) === norm(pasted);
    note(same, `${label}: ${same ? "the pasted output is the command's own" : 'the pasted output and a live run disagree — reglue the block'}`);
  });
}

// ── 6 · the links: every local link in the README resolves ───────────────────────────────────
{
  const links = [...readme.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]).filter((h) => !/^https?:|^#|^mailto:/.test(h));
  const broken = links.filter((h) => !fs.existsSync(path.join(here, h.split('#')[0])));
  note(broken.length === 0, `the links: ${links.length} local link(s), ${broken.length} broken${broken.length ? ` — ${broken.join(', ')}` : ''}`);
}

// ── 7 · the languages: the four blocks the reach rule asks for are present ───────────────────
{
  const four = ['**EN**', '**zh-CN**', '**ja**', '**ko**'].filter((tag) => readme.includes(`- ${tag} —`));
  note(four.length === 4, `the languages: ${four.length} of 4 block(s) present${four.length < 4 ? ' — the reach rule asks for English, Chinese, Japanese, Korean' : ''}`);
}

console.log(failed === 0 ? `check: ${7} of ${7} claims held` : `check: ${failed} claim(s) did not hold`);
process.exit(failed === 0 ? 0 : 1);
