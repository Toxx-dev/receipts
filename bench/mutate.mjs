#!/usr/bin/env node
// bench/mutate.mjs — the self-test's own test.
//
// A self-test is only worth what it catches. This repo carries the specimen: a green self-test once
// sat on a broken tool, a one-line bug away from being caught. So the bench injects one plausible
// bug at a time into a COPY of the tool and checks that its `--self-test` goes red. A mutation whose
// target has moved is a STALE line and fails as loudly as a missed one — a bench that silently
// skips is the false green this file exists to catch.
//
// The bugs are all one edit to the shipped source: a boundary moved, a class dropped, a guard
// removed, a comparison inverted. Each has a fixture in the tool's own self-test that sits on the
// boundary it moves.
//
// One boundary belongs to the machine and not to the code: a case mismatch is only visible where
// paths are case-insensitive, so on a case-sensitive filesystem that mutation can neither be caught
// nor missed. The bench names it NOT APPLICABLE there rather than counting it — a capture it cannot
// see is not a capture, and a miss it cannot see is not a miss. CI runs both platforms, so the
// boundary is proved where it exists instead of assumed where it does not.
//
//   node bench/mutate.mjs
//
// exit 0 every mutation caught · 1 a mutation was missed, or its target moved in the source

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-mutate-'));

// The machine's own boundary, read once: a file written as `casecheck.tmp` and found again as
// `CASECHECK.TMP` means this filesystem ignores case, which is the only place a case mismatch
// can be shown to the tool.
const caseInsensitiveFs = (() => {
  const probe = path.join(dir, 'casecheck.tmp');
  fs.writeFileSync(probe, 'x');
  try { return fs.existsSync(path.join(dir, 'CASECHECK.TMP')); } finally { fs.rmSync(probe, { force: true }); }
})();

const mutations = [
  ['the count reader loses comma separators', String.raw`(\d[\d,]*)\s+(sections|numbered items)`, String.raw`(\d+)\s+(sections|numbered items)`],
  ['the entry reader loses comma separators', String.raw`(\\d[\\d,]*)\\b`, String.raw`(\\d+)\\b`],
  ['"numbered items" dropped from the count class', '(sections|numbered items)', '(sections)'],
  ['the role filter stops lowercasing', "String(e.role || '').toLowerCase()", "String(e.role || '')"],
  ['the section counter loses its space', '(body.match(/^## /gm)', '(body.match(/^##/gm)'],
  ['the starved test reads claims instead of text', 'if (!r.mine.length) {', 'if (!r.claims.length) {'],
  ['objectAt accepts any string', "const t = gitAt(r, ['cat-file', '-t', hash]);", "const t = 'commit';"],
  ['the note resolves to the first link, not the nearest', 'if (before.length) return before[before.length - 1];', 'if (before.length) return refs[0];'],
  ['the notes-root containment check removed', 'if (!p.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) continue;', 'if (false) continue;'],
  ['the case-exact check removed', 'if (!caseExact(path.dirname(p), path.basename(p))) continue;', 'if (false) continue;', 'case-insensitive-fs'],
  ['pushed settled by commit alone, not by origin', 'const ok = isCommit && onOrigin(cfg.origin.repo, hash);', 'const ok = isCommit;'],
  ['the BOM strip removed', "text = text.replace(/^\\uFEFF/, '');", 'text = text;'],
  ['the group-1 guard removed', 'if (!Number.isFinite(n)) die(', 'if (false) die('],
  ['the config shape guard removed', "if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) bad('the config must be a JSON object', cfg);", "if (false) bad('x', cfg);"],
];

let caught = 0, missed = 0, stale = 0, notApplicable = 0;
for (const [label, find, repl, needs] of mutations) {
  const source = fs.readFileSync(path.join(root, 'receipts.mjs'), 'utf8');
  const occurrences = source.split(find).length - 1;
  if (occurrences !== 1) {
    stale++;
    console.log(`STALE   ${label}\n        the target occurs ${occurrences} time(s) in the source, not once`);
    continue;
  }
  if (needs === 'case-insensitive-fs' && !caseInsensitiveFs) {
    notApplicable++;
    console.log(`N/A     ${label}\n        this filesystem is case-sensitive, so the boundary cannot show here — named, not counted`);
    continue;
  }
  const copy = path.join(dir, 'receipts.mjs');
  fs.writeFileSync(copy, source.replace(find, repl));
  let code = 0;
  try {
    execFileSync(process.execPath, [copy, '--self-test'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    code = typeof e.status === 'number' ? e.status : 1;
  }
  if (code) { caught++; console.log(`CAUGHT  ${label}`); }
  else { missed++; console.log(`MISSED  ${label}`); }
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\nbench: ${mutations.length} mutations · ${caught} caught · ${missed} missed · ${notApplicable} not applicable on this filesystem · ${stale} stale`);
process.exit(missed || stale ? 1 : 0);
