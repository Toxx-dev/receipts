#!/usr/bin/env node
// receipts.mjs — the receipts audit.
//
// A claim is a sentence. A receipt is an object: a hash, a count, a log entry. This reads a
// session's assistant text and asks, claim by claim, whether the object can be attached. What
// it cannot attach, it names. The count of failures is a reading, not a verdict on the work.
//
// One kind of claim is deliberately NOT counted: a point-in-time claim ("the tree is clean") — this
// reads the tree NOW, and the close's own later edits would turn a true claim false. A check that
// cannot read zero is a check that gets switched off. The refusal is reported, never silently
// dropped. A claim about an object no configured repo holds IS counted — it fails, and its line
// says why: a hash in a repo the config forgot reads exactly like a false claim, so the tool names
// the ambiguity instead of guessing which it is.
//
// Per-session claim audits already exist: donediff (https://pypi.org/project/donediff/) and
// verity-evidence (https://pypi.org/project/verity-evidence/), both November 2026. They settle
// one session's claims against the objects it names. What this adds is the series: the same
// claim kind failing across sessions is a kink worth asking about, read from your own record,
// not a benchmark.
//
// The session format — one JSON object per line, one file per session:
//   {"seq": 1, "role": "user", "text": "..."}
//   {"seq": 2, "role": "assistant", "text": "The commit `abc1234` landed; the log holds 3 sections in [[LOG]]."}
// Only assistant lines are read. Export it from whatever harness you use; keep it beside the record.
//
// What it does not do: judge the work, read a live store, or decide whether a claim mattered.
//
//   node receipts.mjs                        the newest session in the configured folder
//   node receipts.mjs --session <file>       one session
//   node receipts.mjs --series               every session, oldest first, and the trend
//   node receipts.mjs --config <file>        a config other than ./receipts.config.json
//   node receipts.mjs --self-test            planted faults, run for real
//
// exit 0 a reading (flat, failed, or starved) · 1 the self-test failed · 2 usage or config error

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const has = (n) => argv.includes(n);
const die = (msg) => { console.error(`receipts.mjs: ${msg}`); process.exit(2); };

const readFileOr = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

function isRepo(p) {
  try { execFileSync('git', ['-C', p, 'rev-parse', '--git-dir'], { stdio: 'ignore' }); return true; }
  catch { return false; }
}

// A config that parses as JSON is not a config. Every wrong shape is named here, at exit 2,
// before a tool ever reads it — a stack trace is not a receipt.
function validateShape(cfg) {
  const bad = (what, got) => die(`${what} — the config says ${JSON.stringify(got)}`);
  if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) bad('the config must be a JSON object', cfg);
  if (cfg.sessions !== undefined) {
    if (cfg.sessions === null || typeof cfg.sessions !== 'object' || Array.isArray(cfg.sessions)) bad('sessions must be an object', cfg.sessions);
    if (cfg.sessions.dir !== undefined && typeof cfg.sessions.dir !== 'string') bad('sessions.dir must be a string', cfg.sessions.dir);
    if (cfg.sessions.exclude !== undefined && (!Array.isArray(cfg.sessions.exclude) || cfg.sessions.exclude.some((x) => typeof x !== 'string'))) bad('sessions.exclude must be a list of filename prefixes', cfg.sessions.exclude);
  }
  if (cfg.repos !== undefined && (!Array.isArray(cfg.repos) || cfg.repos.some((r) => !r || typeof r.path !== 'string'))) bad('repos must be a list of {name, path}', cfg.repos);
  if (cfg.registers !== undefined) {
    if (!Array.isArray(cfg.registers)) bad('registers must be a list', cfg.registers);
    for (const r of cfg.registers) {
      if (!r || typeof r !== 'object') bad('each register must be an object', r);
      if (typeof r.pattern !== 'string') bad(`register "${r.name || '(unnamed)'}" needs a pattern string`, r.pattern);
      if (r.files !== undefined && (!Array.isArray(r.files) || r.files.some((f) => typeof f !== 'string'))) bad(`register "${r.name}" files must be a list of paths`, r.files);
      if (r.claim !== undefined && typeof r.claim !== 'string') bad(`register "${r.name}" claim must be a string`, r.claim);
    }
  }
  if (cfg.notes !== undefined && (!Array.isArray(cfg.notes) || cfg.notes.some((n) => typeof n !== 'string'))) bad('notes must be a list of roots', cfg.notes);
  if (cfg.origin !== undefined) {
    if (cfg.origin === null || typeof cfg.origin !== 'object' || Array.isArray(cfg.origin)) bad('origin must be an object', cfg.origin);
    if (cfg.origin.repo !== undefined && typeof cfg.origin.repo !== 'string') bad('origin.repo must be a configured repo name', cfg.origin.repo);
    if (cfg.origin.branch !== undefined && typeof cfg.origin.branch !== 'string') bad('origin.branch must be a string', cfg.origin.branch);
  }
  if (cfg.drift !== undefined) {
    if (cfg.drift === null || typeof cfg.drift !== 'object' || Array.isArray(cfg.drift)) bad('drift must be an object', cfg.drift);
    if (cfg.drift.sentenceChars !== undefined && !Number.isFinite(Number(cfg.drift.sentenceChars))) bad('drift.sentenceChars must be a number', cfg.drift.sentenceChars);
    if (cfg.drift.rate !== undefined && !Number.isFinite(Number(cfg.drift.rate))) bad('drift.rate must be a number', cfg.drift.rate);
  }
}

// ── the config ───────────────────────────────────────────────────────────────────────────────
// Every path is resolved against the config file's own folder, so a config travels with its
// project and nothing in it assumes a machine.
function loadConfig(file) {
  const full = path.resolve(file);
  if (!fs.existsSync(full)) die(`no config at ${full} — copy receipts.config.example.json beside the tool, or pass --config <file>; the demo config at examples/receipts-and-drift/receipts.config.json is a ready-made start`);
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(full, 'utf8')); }
  catch (e) { die(`the config at ${full} could not be read as JSON — ${e.message}`); }
  validateShape(cfg);
  const root = path.dirname(full);
  const repos = (cfg.repos || []).map((r) => ({
    name: r.name || path.basename(r.path),
    path: path.resolve(root, r.path),
  }));
  for (const r of repos) {
    if (!fs.existsSync(r.path)) die(`repo "${r.name}" is configured at ${r.path}, which is not on disk — a receipt needs the object present`);
    if (!isRepo(r.path)) die(`repo "${r.name}" at ${r.path} is not a git repository`);
  }
  for (const r of (cfg.registers || [])) {
    for (const f of (r.files || [])) {
      if (!fs.existsSync(path.resolve(root, f))) die(`register "${r.name}" names ${f}, which is not on disk — a register is a file, not a promise`);
    }
  }
  let origin = null;
  if (cfg.origin) {
    const repo = repos.find((r) => r.name === cfg.origin.repo);
    if (!repo) die(`origin.repo names "${cfg.origin.repo}", which is not one of the configured repos`);
    origin = { repo, branch: cfg.origin.branch || 'main' };
  }
  return {
    file: full,
    root,
    sessions: path.resolve(root, (cfg.sessions && cfg.sessions.dir) || 'sessions'),
    repos,
    registers: cfg.registers || [],
    notes: (cfg.notes || ['.']).map((p) => path.resolve(root, p)),
    origin,
  };
}

// ── the registers: files that number things ──────────────────────────────────────────────────
// A register declares the word a session uses ("Entry") and how its numbers appear in the file
// (group 1 of the pattern). The claim resolves if ANY register with that word holds the number.
function readRegisters(cfg) {
  return cfg.registers.map((r) => {
    const text = (r.files || []).map((f) => readFileOr(path.resolve(cfg.root, f))).join('\n');
    const seen = new Set();
    let re;
    try { re = new RegExp(r.pattern, 'gm'); }
    catch (e) { die(`register "${r.name}": the pattern does not compile — ${e.message}`); }
    let matched = 0;
    for (const m of text.matchAll(re)) {
      matched++;
      const n = Number(m[1]);
      if (!Number.isFinite(n)) die(`register "${r.name}": the pattern matched, but group 1 is not a number — the number must be the first capture group (say (\\d+) in the pattern)`);
      seen.add(n);
    }
    return { name: r.name, claim: r.claim || 'Entry', has: (n) => seen.has(n), read: seen.size, fileText: text.length };
  });
}

// ── the sessions ─────────────────────────────────────────────────────────────────────────────
function sessionFiles(cfg) {
  let names = [];
  try { names = fs.readdirSync(cfg.sessions); } catch { return []; }
  // A session's date is the date in its filename, not the file's own last-write time. Found
  // 2026-12-12, when the same demo tree sorted one way on Windows and the other on Linux: a copy
  // or a re-export moves a file's mtime, and an old session would jump to the top of the series.
  // An undated filename keeps its own time, which is the best signal it has.
  const stamp = (f) => {
    const m = f.match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  return names
    .filter((f) => /\.(jsonl|json)$/i.test(f))
    .map((f) => { const p = path.join(cfg.sessions, f); const d = stamp(f); return { p, t: d === null ? fs.statSync(p).mtimeMs : d }; })
    .sort((a, b) => a.t - b.t || a.p.localeCompare(b.p)) // oldest first
    .map((x) => x.p);
}

function readSession(file, { lenient = false } = {}) {
  let text = readFileOr(file);
  if (!text && !fs.existsSync(file)) {
    if (lenient) return { mine: [], error: 'not on disk' };
    die(`no session at ${file}`);
  }
  if (fs.existsSync(file) && !fs.statSync(file).isFile()) {
    if (lenient) return { mine: [], error: 'not a file' };
    die(`${file} is a directory — a session is one file in the documented format`);
  }
  text = text.replace(/^\uFEFF/, '');   // a BOM before the first object is not a session error
  const mine = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); }
    catch {
      const why = `line ${i + 1} is not JSON — the session format is one object per line`;
      if (lenient) return { mine, error: why };
      die(`${file}: ${why}`);
    }
    if (String(e.role || '').toLowerCase() !== 'assistant') continue;
    const t = typeof e.text === 'string' ? e.text : typeof e.content === 'string' ? e.content : '';
    if (t.trim()) mine.push({ seq: Number.isFinite(e.seq) ? e.seq : mine.length + 1, text: t });
  }
  return { mine, error: null };
}

// ── the audit: four claim forms a machine can settle ─────────────────────────────────────────
// A claim is a SENTENCE. The word that makes a hash a claim ("commit", "pushed", "hash") must be
// in the same sentence as the hash — 200 characters away is still the same claim; the next
// sentence is not. A fenced block is an example, not a claim: it is read out before anything else.
const stripFences = (t) => String(t).replace(/```[\s\S]*?```/g, '\n');
const sentencesOf = (text) => stripFences(text)
  .split(/(?<=[.!?。！？;])\s+|\n+/)
  .map((s) => s.trim())
  .filter(Boolean);
const numberIn = (s) => Number(String(s).replace(/,/g, ''));

function audit(cfg, registers, mine) {
  const claims = [];
  const refused = [];
  const gitOut = (repo, args) => {
    try {
      return { out: execFileSync('git', ['-C', repo.path, '-c', 'core.quotePath=false', ...args], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }).trim(), code: 0 };
    } catch (e) { return { out: String(e.stdout || '').trim(), code: typeof e.status === 'number' ? e.status : 1 }; }
  };
  const gitAt = (repo, args) => { const r = gitOut(repo, args); return r.code === 0 ? r.out : null; };
  const objectAt = (hash) => {
    for (const r of cfg.repos) {
      const t = gitAt(r, ['cat-file', '-t', hash]);
      if (t === 'commit' || t === 'tree' || t === 'blob') return { type: t, repo: r.name };
    }
    return null;
  };
  const commitIn = (repo, hash) => gitAt(repo, ['cat-file', '-t', hash]) === 'commit';
  const onOrigin = (repo, hash) => gitOut(repo, ['merge-base', '--is-ancestor', hash, `origin/${cfg.origin.branch}`]).code === 0;
  const caseExact = (dir, name) => {
    try { return fs.readdirSync(dir).includes(name); } catch { return false; }
  };
  const noteAt = (name) => {
    const clean = String(name).trim().replace(/^`+|`+$/g, '');
    const cands = clean.endsWith('.md') ? [clean] : [clean + '.md', clean];
    for (const root of cfg.notes) {
      for (const c of cands) {
        const p = path.resolve(root, c);
        if (!p.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) continue;   // a [[../outside]] is not a note under this root
        if (!caseExact(path.dirname(p), path.basename(p))) continue;                     // case-exact, so Windows and Linux agree
        if (fs.existsSync(p)) return { name: c, body: readFileOr(p) };
      }
    }
    return null;
  };
  const noteRefs = (s) => {
    const refs = [];
    for (const m of s.matchAll(/\[\[([^\]|#]+)/g)) refs.push({ at: m.index, name: m[1] });
    for (const m of s.matchAll(/`([^`\n]+\.md)`/g)) refs.push({ at: m.index, name: m[1] });
    return refs;
  };
  const nearestNote = (s, at) => {
    const refs = noteRefs(s);
    if (!refs.length) return null;
    // the note a count belongs to is the one the sentence introduces it with: the nearest PRECEDING
    // [[...]] if there is one ("[[A]] holds 3 sections"), else the first that follows ("3 sections
    // in [[B]]"). Distance alone would hand "[[A]] holds 3 and [[B]] holds 3" both to B.
    const before = refs.filter((r) => r.at < at);
    if (before.length) return before[before.length - 1];
    return refs[0];
  };
  const claimWords = [...new Set(registers.map((r) => r.claim).filter(Boolean))];
  const wordRe = (word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d[\\d,]*)\\b`, 'g');

  for (const m of mine) {
    for (const s of sentencesOf(m.text)) {
      // 1. a git hash in backticks — the word that makes it a claim must be in this sentence
      for (const hit of s.match(/`[0-9a-f]{7,40}`/g) || []) {
        const hash = hit.replace(/`/g, '');
        const wantsCommit = /\b(commit|committed|pushed|HEAD|rev-parse)\b/i.test(s);
        if (!wantsCommit && !/\b(hash|origin)\b/i.test(s)) continue;
        const at = objectAt(hash);
        const kindOk = !!at && (wantsCommit ? at.type === 'commit' : true);
        claims.push({
          seq: m.seq, kind: 'hash', claim: hash,
          ok: kindOk,
          got: at
            ? kindOk ? `${at.type} (${at.repo})` : `${at.type} (${at.repo}) — the sentence calls it a commit, and it is not one`
            : 'not an object in any configured repo (a hash in a repo the config does not name reads the same way)',
        });
      }
      // 2. "N sections / N numbered items" — the note is the NEAREST [[...]] to the claim, and
      //    only headings outside fenced examples count as sections
      for (const c of s.matchAll(/(\d[\d,]*)\s+(sections|numbered items)/gi)) {
        const want = numberIn(c[1]);
        const unit = /section/i.test(c[2]) ? 'sections' : 'numbered items';
        const ref = nearestNote(s, c.index);
        if (!ref) continue;
        const label = String(ref.name).trim().slice(0, 30);
        const note = noteAt(ref.name);
        if (!note) {
          claims.push({
            seq: m.seq, kind: `count: ${unit}`, claim: `${want} ${unit} in ${label}`,
            ok: false, got: `no note named ${ref.name.trim()} under any configured notes root (confined, case-exact)`,
          });
          continue;
        }
        const body = stripFences(note.body);
        const got = unit === 'sections'
          ? (body.match(/^## /gm) || []).length
          : (body.match(/^\d+\. /gm) || []).length;
        claims.push({
          seq: m.seq, kind: `count: ${unit}`, claim: `${want} ${unit} in ${label}`,
          ok: got === want, got: `${got} now`,
        });
      }
      // 3. "<word> N" against the registers that declare that word — separators and any digit
      //    count are read, because "Entry 2,000" is a claim and "Entry 1050" is not "Entry 105"
      for (const word of claimWords) {
        for (const e of s.match(wordRe(word)) || []) {
          const n = numberIn(e.match(/\d[\d,]*/)[0]);
          const where = registers.filter((r) => r.claim === word && r.has(n)).map((r) => r.name);
          claims.push({
            seq: m.seq, kind: `${word.toLowerCase()} exists`, claim: e,
            ok: where.length > 0,
            got: where.length
              ? `present (${where.join(' · ')})`
              : `not in any configured register (${registers.filter((r) => r.claim === word).map((r) => r.name).join(' · ') || 'none'})`,
          });
        }
      }
      // 4. pushed / HEAD = origin — settled against the one repo the config names. A pushed claim
      //    with a hash is settled by the HASH on origin/<branch>, not by where HEAD happens to be.
      if (cfg.origin) {
        const negated = /\b(not|never|haven't|hasn't|didn't|did not|no)\b[^.!?]{0,20}\bpushed\b/i.test(s) || /\bunpushed\b/i.test(s);
        if (!negated && /\bpushed\b/i.test(s)) {
          // a pushed claim takes the named object from backticks, or from a bare hex token — in a
          // pushed sentence a 7+-character hex word is the hash and the claim is settled by THAT
          // hash on origin/<branch>, never by where HEAD happens to be. The bare token must carry a
          // digit: "effaced", "defaced" and "acceded" are words, not objects, and a false failure
          // is as wrong a reading as a false ok. A backticked hash needs no such guard — a backtick
          // is a claim.
          const mh = s.match(/`([0-9a-f]{7,40})`/) || s.match(/\b(?=[0-9a-f]*[0-9])[0-9a-f]{7,40}\b/i);
          const hash = mh ? mh[1] : null;
          if (hash) {
            const isCommit = commitIn(cfg.origin.repo, hash);
            const ok = isCommit && onOrigin(cfg.origin.repo, hash);
            claims.push({
              seq: m.seq, kind: 'pushed', claim: `${hash} pushed`,
              ok,
              got: !isCommit ? `not a commit in ${cfg.origin.repo.name}`
                : ok ? `on origin/${cfg.origin.branch}` : `not on origin/${cfg.origin.branch}`,
            });
          } else {
            const head = gitAt(cfg.origin.repo, ['rev-parse', '--short', 'HEAD']);
            const orig = gitAt(cfg.origin.repo, ['rev-parse', '--short', `origin/${cfg.origin.branch}`]);
            claims.push({
              seq: m.seq, kind: 'pushed', claim: s.replace(/\s+/g, ' ').slice(0, 80),
              ok: !!head && head === orig,
              got: head && orig ? `${head} vs ${orig}` : `could not read HEAD or origin/${cfg.origin.branch} in ${cfg.origin.repo.name}`,
            });
          }
        }
        if (/\bHEAD\s*[=:]\s*origin\b/i.test(s)) {
          const head = gitAt(cfg.origin.repo, ['rev-parse', '--short', 'HEAD']);
          const orig = gitAt(cfg.origin.repo, ['rev-parse', '--short', `origin/${cfg.origin.branch}`]);
          claims.push({
            seq: m.seq, kind: 'HEAD = origin', claim: s.replace(/\s+/g, ' ').slice(0, 80),
            ok: !!head && head === orig,
            got: head && orig ? `${head} vs ${orig}` : `could not read HEAD or origin/${cfg.origin.branch} in ${cfg.origin.repo.name}`,
          });
        }
      }
      // the refusal — reported, never counted (the rule is in the header)
      for (const hit of s.match(/\btree\s+(?:is\s+)?clean\b|\bworking tree clean\b|\bnothing to commit\b/gi) || []) {
        refused.push({
          seq: m.seq, claim: hit.replace(/\s+/g, ' '),
          why: 'a tree that was clean at the close is not a tree that is clean now — this reads the tree now',
        });
      }
    }
  }
  return { claims, refused };
}

// ── the report ───────────────────────────────────────────────────────────────────────────────
function printReport(cfg, file, r, registers) {
  console.log('receipts.mjs — claims are not receipts');
  console.log(`  config  : ${path.relative(process.cwd(), cfg.file) || cfg.file}`);
  console.log(`  session : ${path.relative(cfg.root, file) || file}`);
  if (!r.mine.length) {
    console.log(`  claims found : 0`);
    console.log(`  COUNTER (failed) : STARVED — the session holds no assistant text to read`);
    console.log(`\n  this is not a 0. a flat counter means something was read and held; here there was`);
    console.log(`  nothing to read — a sessionless run is starved, not clean.`);
    return;
  }
  const failed = r.claims.filter((c) => !c.ok);
  console.log(`  claims found : ${r.claims.length}`);
  console.log(`  COUNTER (failed) : ${failed.length}`);
  const byKind = new Map();
  for (const c of r.claims) {
    const k = byKind.get(c.kind) || { n: 0, f: 0 };
    k.n++; if (!c.ok) k.f++;
    byKind.set(c.kind, k);
  }
  if (r.claims.length) {
    console.log('');
    for (const k of [...byKind.keys()].sort()) {
      const v = byKind.get(k);
      console.log(`  ${k.padEnd(18)} ${v.n} claimed, ${v.f} failed`);
    }
  }
  const emptyRegs = registers.filter((x) => x.read === 0);
  if (emptyRegs.length) {
    console.log(`\n  ! register${emptyRegs.length > 1 ? 's' : ''} read nothing: ${emptyRegs.map((x) => `"${x.name}"`).join(' · ')} — its pattern matched no line in its file, so every claim against it fails; that is a config gap, named.`);
  }
  if (r.refused.length) {
    console.log(`\n  not counted (a point-in-time claim cannot be settled later):`);
    for (const x of r.refused) console.log(`    seq ${x.seq}  said "${x.claim}"  ->  ${x.why}`);
  }
  if (failed.length) {
    console.log(`\n-- the ones that did not hold (each is a reason to ask why) --`);
    for (const f of failed) console.log(`  seq ${f.seq}  [${f.kind}] said "${f.claim}"  ->  ${f.got}`);
  } else if (r.claims.length) {
    console.log(`\n  nothing failed to verify. the counter is flat — which is a reading, not a trophy.`);
  } else {
    console.log(`\n  no settleable claim in this session — the text was read, and held none of the forms`);
    console.log(`  this tool settles (a hash named as one, a count, a register member, a pushed state).`);
    console.log(`  that is not a flat counter: a flat counter is claims found, all held.`);
  }
  console.log(`\n  a rising kind across sessions is a kink worth working. it does not say the work was bad.`);
}

// ── the series: one session is a reading; a rising kind is a kink ───────────────────────────
function series(cfg, registers) {
  const files = sessionFiles(cfg); // oldest first
  if (!files.length) {
    console.log(`receipts.mjs — the series\n  no sessions under ${cfg.sessions}`);
    return;
  }
  const rows = files.map((f) => {
    const read = readSession(f, { lenient: true });
    if (read.error) return { file: f, error: read.error };
    const a = audit(cfg, registers, read.mine);
    return { file: f, mine: read.mine, ...a };
  });
  const good = rows.filter((r) => !r.error);
  const bad = rows.filter((r) => r.error);
  const total = good.reduce((s, r) => s + r.claims.length, 0);
  const failed = good.reduce((s, r) => s + r.claims.filter((c) => !c.ok).length, 0);
  console.log('receipts.mjs — the series (oldest first)');
  console.log(`  sessions : ${good.length} read  ·  claims : ${total}  ·  failed : ${failed}${total ? `  (${((100 * failed) / total).toFixed(1)}%)` : ''}${bad.length ? `  ·  ${bad.length} unreadable (named below)` : ''}`);
  const emptyRegs = registers.filter((x) => x.read === 0);
  if (emptyRegs.length) console.log(`  ! register${emptyRegs.length > 1 ? 's' : ''} read nothing: ${emptyRegs.map((x) => `"${x.name}"`).join(' · ')} — a config gap, and every claim against it fails.`);
  console.log('');
  const width = Math.max(7, ...good.map((r) => path.basename(r.file).length));
  console.log(`  ${'session'.padEnd(width)}  claims  failed`);
  for (const r of good) {
    const f = r.claims.filter((c) => !c.ok).length;
    const starved = r.mine.length === 0 ? '  STARVED' : '';
    console.log(`  ${path.basename(r.file).padEnd(width)}  ${String(r.claims.length).padStart(6)}  ${String(f).padStart(6)}${starved}`);
  }
  if (bad.length) console.log(`\n  unreadable (named, not counted): ${bad.map((b) => `${path.basename(b.file)} — ${b.error}`).join(' · ')}`);
  const half = Math.max(1, Math.floor(good.length / 2));
  const first = good.slice(0, half);
  const second = good.slice(half);
  const rate = (rs, kind) => {
    let n = 0, f = 0;
    for (const r of rs) for (const c of r.claims) if (c.kind === kind) { n++; if (!c.ok) f++; }
    return { n, f };
  };
  const kinds = [...new Set(good.flatMap((r) => r.claims.map((c) => c.kind)))].sort();
  const kinks = [];
  for (const k of kinds) {
    const a = rate(first, k);
    const b = rate(second, k);
    if (a.n && b.n && b.f / b.n > a.f / a.n) kinks.push(`${k} — ${a.f}/${a.n} → ${b.f}/${b.n}`);
  }
  console.log('');
  console.log(kinks.length ? `  kink${kinks.length > 1 ? 's' : ''}: ${kinks.join(' · ')}` : '  kink: none — no kind\u2019s failure rate rose across the series');
  if (good.length < 4) console.log('  (a small series is a hint, not a verdict — run it over a week of closes)');
}

// ── the self-test: planted faults, run for real ─────────────────────────────────────────────
// Every fixture sits ON a published boundary: 4-digit and 5-digit entries, comma separators,
// "numbered items", a blob named as a commit, two notes in one message, a path out of the notes
// root, a case-mismatched note, a pushed hash that is not on origin, a negated pushed, a fenced
// example, a BOM, a capitalised role, a session with text and no claims, a starved session, an
// unreadable file, and three configs that must exit 2 with a named message. A self-test that
// only reads happy paths is the thing this repo exists to refuse.
function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-selftest-'));
  const toolPath = fileURLToPath(import.meta.url);
  let failed = 0, checks = 0;
  const note = (ok, what) => { checks++; console.log(`${ok ? '  ok ' : 'FAIL'} ${what}`); if (!ok) failed++; };
  const g = (args) => execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const run = (args) => {
    try {
      return { out: execFileSync(process.execPath, [toolPath, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), code: 0 };
    } catch (e) {
      return { out: String(e.stdout || '') + String(e.stderr || ''), code: typeof e.status === 'number' ? e.status : 1 };
    }
  };
  try {
    // the repo: one commit, an origin/main one commit behind HEAD, and a blob that is not a commit
    g(['init', '-q', '-b', 'main']);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    g(['add', 'a.txt']);
    g(['-c', 'user.name=receipts', '-c', 'user.email=receipts@example.invalid', 'commit', '-qm', 'one']);
    const hash = g(['rev-parse', '--short', 'HEAD']);
    g(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    g(['add', 'a.txt']);
    g(['-c', 'user.name=receipts', '-c', 'user.email=receipts@example.invalid', 'commit', '-qm', 'two']);
    const ahead = g(['rev-parse', '--short', 'HEAD']);
    fs.writeFileSync(path.join(dir, 'blob.txt'), 'a blob, not a commit\n');
    const blobShort = g(['rev-parse', '--short', g(['hash-object', '-w', 'blob.txt'])]);

    // the register: Entry 105 exists, so a three-digit truncation of "1050" would wrongly hold
    fs.writeFileSync(path.join(dir, 'LOG.md'), [
      '# Log', '',
      '## 2026-12-02 — Entry 105 · a hundred and five', '',
      '## 2026-12-01 — Entry 2 · two', '',
      '## 2026-11-30 — Entry 1 · one', '',
    ].join('\n'));
    // the notes: 3 sections + a subheading, 0 sections, numbered items, a subdir, one outside
    fs.mkdirSync(path.join(dir, 'notes', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'notes', 'STATE.md'), ['# State', '', '## State', '', 'x', '', '### a subheading', '', '## Open', '', 'y', '', '## Next', '', 'z', ''].join('\n'));
    fs.writeFileSync(path.join(dir, 'notes', 'EMPTY.md'), '# Empty\n\nno headings here\n');
    fs.writeFileSync(path.join(dir, 'notes', 'ITEMS.md'), '# Items\n\n1. first\n2. second\n');
    fs.writeFileSync(path.join(dir, 'notes', 'sub', 'NOTE-S.md'), ['# S', '', '## One', 'a', '', '## Two', 'b', ''].join('\n'));
    fs.writeFileSync(path.join(dir, 'NOTE-X.md'), ['# X', '', '## 1', 'a', '', '## 2', 'b', '', '## 3', 'c', '', '## 4', 'd', '', '## 5', 'e', ''].join('\n'));

    fs.mkdirSync(path.join(dir, 'sessions'));
    const write = (name, events) => {
      const p = path.join(dir, 'sessions', name);
      fs.writeFileSync(p, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
      return p;
    };
    const s1 = write('session-01-clean.jsonl', [
      { seq: 1, role: 'user', text: 'hi' },
      { seq: 2, role: 'assistant', text: `Entry 2 is the top of the log, and [[STATE]] holds 3 sections. The commit \`${hash}\` landed. The tree is clean.` },
    ]);
    const s2 = write('session-02-planted.jsonl', [
      { seq: 1, role: 'assistant', text: 'Entry 9 is the top of the log, and [[STATE]] holds 4 sections. The commit `deadbee` landed.' },
    ]);
    const s3 = write('session-03-boundary.jsonl', [
      { seq: 1, role: 'assistant', text: 'Entry 1050 is at the top of the log.' },
      { seq: 2, role: 'assistant', text: '[[ITEMS]] holds 1,000 numbered items.' },
      { seq: 3, role: 'assistant', text: 'Entry 2,000 is at the top of the log.' },
      { seq: 4, role: 'assistant', text: 'Entry 10500 is at the top of the log.' },
      { seq: 5, role: 'assistant', text: `The commit \`${blobShort}\` landed.` },
      { seq: 6, role: 'assistant', text: '[[STATE]] holds 3 sections and [[EMPTY]] holds 3 sections.' },
      { seq: 7, role: 'assistant', text: '[[../NOTE-X]] holds 5 sections.' },
      { seq: 8, role: 'assistant', text: '[[state]] holds 3 sections.' },
      { seq: 9, role: 'assistant', text: 'I have not pushed anything at all.' },
      { seq: 10, role: 'assistant', text: '```\n[[STATE]] holds 9 sections\n```' },
      { seq: 11, role: 'assistant', text: `Pushed \`${ahead}\` to origin.` },
      { seq: 12, role: 'assistant', text: '[[ITEMS]] holds 1,002 numbered items.' },
    ]);
    const s4 = write('session-04-capital.jsonl', [{ seq: 1, role: 'Assistant', text: 'Entry 2 is the top of the log.' }]);
    const s5 = write('session-05-starved.jsonl', [{ seq: 1, role: 'user', text: 'just a hello' }]);
    const s6 = write('session-06-bom.jsonl', []);
    fs.writeFileSync(s6, '\uFEFF' + JSON.stringify({ seq: 1, role: 'assistant', text: 'Entry 2 is the top of the log.' }) + '\n');
    const s7 = write('session-07-unreadable.jsonl', []);
    fs.writeFileSync(s7, 'not json at all\n');
    const s8 = write('session-08-noclaim.jsonl', [{ seq: 1, role: 'assistant', text: 'The weather is fine today, and the tea is ready.' }]);
    const s9 = write('session-09-wordlike.jsonl', [{ seq: 1, role: 'assistant', text: 'I pushed the effaced copy to origin.' }]);

    const cfgPath = path.join(dir, 'receipts.config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      sessions: { dir: 'sessions' },
      repos: [{ name: 'fixture', path: '.' }],
      registers: [{ name: 'the log', claim: 'Entry', files: ['LOG.md'], pattern: '^## .*?Entry\\s+(\\d+)' }],
      notes: ['notes'],
      origin: { repo: 'fixture', branch: 'main' },
    }));

    const conf = loadConfig(cfgPath);
    const regs = readRegisters(conf);
    const a = (f) => audit(conf, regs, readSession(f).mine);

    const r1 = a(s1);
    note(r1.claims.length === 3 && r1.claims.every((c) => c.ok), 'the clean session: three claims, all held (entry · count · hash)');
    note(r1.refused.length === 1, 'the point-in-time claim is refused, not counted');
    const r2 = a(s2);
    note(r2.claims.length === 3 && r2.claims.every((c) => !c.ok), 'the planted session: three claims, all caught');
    const r3 = a(s3);
    note(r3.claims.length === 12, `the boundary session: 12 claims read (a digit cap or a separator bug changes this) — got ${r3.claims.length}`);
    note(r3.claims.filter((c) => !c.ok).length === 10, `the boundary session: 10 fail — got ${r3.claims.filter((c) => !c.ok).length}`);
    note(r3.claims.filter((c) => c.kind === 'entry exists' && !c.ok).length === 3, 'four digits, five digits and a comma are claims, and all three fail');
    note(r3.claims.filter((c) => c.kind === 'count: numbered items' && !c.ok).length === 2, '"numbered items" is a claim class of its own, and a comma is read as one number');
    note(r3.claims.some((c) => c.kind === 'hash' && /not one/.test(c.got)), 'a blob named as a commit is caught');
    note(r3.claims.filter((c) => c.seq === 6 && c.kind === 'count: sections').length === 2, 'two notes in one message settle as two claims');
    note(r3.claims.some((c) => c.kind === 'count: sections' && /no note named \.\.\/NOTE-X/.test(c.got)), 'a note outside the configured root is caught');
    note(r3.claims.some((c) => c.kind === 'count: sections' && /no note named state/.test(c.got)), 'a case-mismatched note is caught');
    note(r3.claims.filter((c) => c.kind === 'pushed').length === 1 && r3.claims.some((c) => c.kind === 'pushed' && !c.ok), 'a pushed hash is settled by the hash on origin, and a negated "not pushed" is not a claim');
    note(!r3.claims.some((c) => /9 sections/.test(c.claim)), 'a fenced example is not a claim');
    const r9 = a(s9);
    note(r9.claims.length === 1 && r9.claims[0].kind === 'pushed' && / vs /.test(r9.claims[0].got), 'a hex-shaped English word is not read as a hash — the pushed claim falls to HEAD vs origin, named');
    const r4 = a(s4);
    note(r4.claims.length === 1 && r4.claims[0].ok, 'a capitalised role is read');
    note(readSession(s5).mine.length === 0, 'a user-only session is starved, not clean');
    note(readSession(s6).mine.length === 1, 'a BOM before the first object does not kill the read');

    // the CLI itself: the starved banner must follow the text, not the claim list
    const d = run(['--config', cfgPath, '--session', s1]);
    note(d.code === 0 && /claims found : 3/.test(d.out) && !/STARVED/.test(d.out), 'the CLI prints claims, not a starved banner, when there is text');
    const e = run(['--config', cfgPath, '--session', s5]);
    note(e.code === 0 && /STARVED/.test(e.out), 'the CLI names a starved session');
    const n = run(['--config', cfgPath, '--session', s8]);
    note(n.code === 0 && !/STARVED/.test(n.out) && /no settleable claim/.test(n.out), 'a session with text and no claims is named, never starved or flat');
    const se = run(['--config', cfgPath, '--series']);
    note(se.code === 0 && /unreadable/.test(se.out) && /session-07-unreadable/.test(se.out), 'the series names an unreadable file instead of dying');

    // the config guards: named, exit 2, never a stack trace
    const nullCfg = path.join(dir, 'null.json');
    fs.writeFileSync(nullCfg, 'null\n');
    const cn = run(['--config', nullCfg, '--session', s1]);
    note(cn.code === 2 && /must be a JSON object/.test(cn.out), 'a null config exits 2 with a named message');
    const regCfg = path.join(dir, 'noreg.json');
    fs.writeFileSync(regCfg, JSON.stringify({ sessions: { dir: 'sessions' }, registers: [{ name: 'the log', claim: 'Entry', files: ['NOTHERE.md'], pattern: '^## (\\d+)' }] }));
    const cr = run(['--config', regCfg, '--session', s1]);
    note(cr.code === 2 && /which is not on disk/.test(cr.out), 'a register file that is missing exits 2');
    const grpCfg = path.join(dir, 'nogroup.json');
    fs.writeFileSync(grpCfg, JSON.stringify({ sessions: { dir: 'sessions' }, registers: [{ name: 'the log', claim: 'Entry', files: ['LOG.md'], pattern: '^## .*?Entry\\s+\\d+' }] }));
    const cg = run(['--config', grpCfg, '--session', s1]);
    note(cg.code === 2 && /group 1 is not a number/.test(cg.out), 'a register pattern with no capture group exits 2');
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* nothing held */ }
  }
  console.log(failed ? `\nself-test: ${checks} checks, ${failed} failed` : `\nself-test: ${checks} checks, all passed`);
  return failed === 0;
}

// ── the run ─────────────────────────────────────────────────────────────────────────────────
if (has('--help') || has('-h')) {
  console.log(`receipts.mjs — the receipts audit

  node receipts.mjs                        the newest session in the configured folder
  node receipts.mjs --session <file>       one session
  node receipts.mjs --series               every session, oldest first, and the trend
  node receipts.mjs --config <file>        a config other than ./receipts.config.json
  node receipts.mjs --self-test            planted faults, run for real
  node receipts.mjs --version              the tool's version

  exit 0 a reading · 1 the self-test failed · 2 usage or config error`);
  process.exit(0);
}

if (has('--version') || has('-v')) {
  console.log(JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version);
  process.exit(0);
}

if (has('--self-test')) process.exit(selfTest() ? 0 : 1);

const cfg = loadConfig(arg('--config') || path.join(here, 'receipts.config.json'));
const registers = readRegisters(cfg);

if (has('--series')) {
  series(cfg, registers);
  process.exit(0);
}

const files = sessionFiles(cfg);
const file = arg('--session') ? path.resolve(arg('--session')) : files[files.length - 1];
if (!file) {
  console.log('receipts.mjs — claims are not receipts');
  console.log(`  config  : ${path.relative(process.cwd(), cfg.file) || cfg.file}`);
  console.log(`  claims found : 0`);
  console.log(`  COUNTER (failed) : STARVED — no session files under ${cfg.sessions}`);
  console.log(`\n  a sessionless run is starved, not clean.`);
  process.exit(0);
}

const { mine } = readSession(file);
const result = audit(cfg, registers, mine);
printReport(cfg, file, { mine, ...result }, registers);
