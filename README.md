# Receipts

Which of a session's claims could not be backed — and is that number rising?

*A **claim** is a sentence. A **receipt** is an object: a hash, a count, a log entry, a pushed state. This reads an agent session's own text and asks, claim by claim, whether the object can be attached. What it cannot attach, it names. The count of failures is a reading, not a verdict on the work.*

**Version:** `0.1.0`

[![ci](https://github.com/Toxx-dev/receipts/actions/workflows/ci.yml/badge.svg)](https://github.com/Toxx-dev/receipts/actions/workflows/ci.yml)

## The first screen

Two demo sessions ship in this repo — one clean close, one with a false claim planted in it. From a clone, with nothing installed:

```console
$ node receipts.mjs --config examples/two-sessions/receipts.config.json --session examples/two-sessions/sessions/2026-12-03-planted.jsonl
receipts.mjs — claims are not receipts
  config  : examples\two-sessions\receipts.config.json
  session : sessions\2026-12-03-planted.jsonl
  claims found : 2
  COUNTER (failed) : 1

  count: sections    1 claimed, 0 failed
  entry exists       1 claimed, 1 failed

-- the ones that did not hold (each is a reason to ask why) --
  seq 2  [entry exists] said "Entry 9"  ->  not in any configured register (the log)

  a rising kind across sessions is a kink worth working. it does not say the work was bad.
```

The planted session claims `Entry 9`; the log's newest entry is `Entry 3`, so the claim names nothing and the line says which register was asked. The other claim — `[[STATE]] holds 3 sections` — holds.

The second session is the same tool reading a clean close, where the one point-in-time claim (*"the tree is clean"*) is reported and never counted. Read both together and you get the thing this tool is for — the series:

```console
$ node receipts.mjs --config examples/two-sessions/receipts.config.json --series
receipts.mjs — the series (oldest first)
  sessions : 2 read  ·  claims : 4  ·  failed : 1  (25.0%)

  session                   claims  failed
  2026-12-02-flat.jsonl          2       0
  2026-12-03-planted.jsonl       2       1

  kink: entry exists — 0/1 → 1/1
  (a small series is a hint, not a verdict — run it over a week of closes)
```

Paths print in the platform's own separators — Linux shows `/`. `node check.mjs` compares both blocks above to a live run, so they cannot drift.

## What it reads

- **A session export** — one JSON object per line, one file per session: `{"seq": 2, "role": "assistant", "text": "…"}`. Only assistant lines are read.
- **A config** that declares where the objects live: the repositories a hash may live in, the files that number things, the roots a `[[note]]` resolves against, and the repo whose pushed state is settled.
- **A register** — a file that numbers things, with the word the session uses and a pattern whose first group is the number.

## The reads

| command | what it answers |
| --- | --- |
| `receipts --session <file>` | one session: every claim, settled or failed |
| `receipts --series` | every session, oldest first, and the trend across them |
| `receipts` | the newest session in `sessions.dir` |
| `receipts --self-test` | its own planted faults, run for real |

## Install

Two ways in, both run before they were written here.

```console
# from a clone
git clone https://github.com/Toxx-dev/receipts.git
cd receipts
node receipts.mjs --help

# or installed, as `receipts`
npm install -g github:Toxx-dev/receipts
receipts --help
```

The package ships the CLI and the config example, not `examples/` — an installed user points `--config` at their own file.

## The config

Copy `receipts.config.example.json` beside your project and point it at yours. Every path resolves against the config file's own folder.

| key | what it means |
| --- | --- |
| `sessions.dir` | the folder of JSONL session exports |
| `sessions.exclude` | filename prefixes to leave out — a rig that fishes for repeats on purpose |
| `repos` | every git repository a hash claim may live in, by name and path |
| `registers` | files that number things: `name`, the `claim` word the session uses, `files`, and the `pattern` whose first group is the number |
| `notes` | the roots a `[[note]]` resolves against |
| `origin` | the repo whose pushed state is settled, and its branch |

## Exit codes

| code | when |
| --- | --- |
| `0` | a reading — flat or not. A failure is a reading, never an error |
| `2` | a usage or config error, as a sentence rather than a stack trace |
| `1` | only `--self-test`, when its planted faults stop being caught |

A finding is a report. If you want CI to gate on one, build that from the reading yourself — the tool will not decide for you what a failure rate should block.

## What it does not do

- **It does not judge the work.** A failed claim is a sentence that could not be backed; whether it mattered is not readable from here.
- **It does not read a live store.** It reads an export in the documented format — bringing your own export is the whole interface.
- **It does not count a point-in-time claim.** *"The tree is clean"* is reported and never counted, because this reads the tree now and the close's own later edits would turn a true claim false. A check that cannot read zero is a check that gets switched off.
- **It does not know your intent.** A claim about an object no configured repo holds fails, and its line says why: a hash in a repo the config forgot reads exactly like a false claim, so it names the ambiguity instead of guessing which it is.

## The road, and where we left it

We read what the field had first. [donediff](https://pypi.org/project/donediff/) and [verity-evidence](https://pypi.org/project/verity-evidence/), both November 2026, settle one session's claims against the objects it names — a real answer to a real question, and the reason this tool's claim is narrower than it could have been.

The question we kept coming back to was different: **the same kind of claim failing across twenty sessions is a different fact from one failing today.** A single session tells you a sentence went unbacked; the series tells you whether that sentence keeps going unbacked, which is the difference between a bad day and a habit. We could not find a route that reads the series off your own record, so we built it. Not because it is new — because it was the way to get what we wanted.

If a shipped tool does this, the honest answer is that this repo narrows again, or folds into a per-session auditor as its missing half. That would be a true sentence too, and it goes here.

**Where it comes from:** this is the public build of a check the guide it grew in teaches — [Cross-Session Context Keepsake](https://github.com/Toxx-dev/cross-session-keepsake) is the method, and this is one of its checks with the guide's own paths shaken off. The guide stays live; this repo is the release. `0.1.0` is the number the set ships at.

## Languages

- **EN** — Which of a session's claims could not be backed — and is that number rising? Reads an agent session's own text, settles each claim against the object it names, and reports the failures as a count and a trend across sessions.
- **zh-CN** — 一次会话里哪些声明无法被证实，这个数字是否在上升？读取智能体会话自身的文本，逐条核对声明所指的对象，并把未能证实的部分作为计数与跨会话趋势报告出来。
- **ja** — セッションの主張のうち、どれが裏づけを持てなかったのか。その数は増えているのか。エージェントのセッションのテキストを読み、主張が指す対象と一つずつ突き合わせ、裏づけの取れなかったものを件数とセッションをまたぐ傾向として報告します。
- **ko** — 세션의 주장 가운데 무엇이 근거를 갖지 못했는지, 그 수가 늘고 있는지. 에이전트 세션의 텍스트를 읽고 주장이 가리키는 대상과 하나씩 대조해, 근거를 대지 못한 것을 건수와 세션 간 추세로 보고합니다.

The English is the claim; the other three are summaries, kept short on purpose — each read back into English by a reader who did not see the source, and corrected where it drifted.

## Tests

```console
$ node receipts.mjs --self-test
...
self-test: 24 checks, all passed

$ node bench/mutate.mjs
bench: 14 mutations · 14 caught · 0 missed · 0 not applicable · 0 stale

$ node check.mjs
check: 7 of 7 claims held
```

A self-test is only worth what it catches, so the bench injects one plausible bug at a time into a copy of the tool and fails if the self-test still passes. The line above is Windows, where all fourteen can show; on a case-sensitive filesystem it reads `13 caught · 0 missed · 1 not applicable`, because one of the fourteen is the filesystem's own boundary — a case mismatch is only visible where paths ignore case — so the bench names it *not applicable* there rather than counting a capture it cannot see, and CI runs both platforms so it is caught where it can be shown.

## Credits

Built in a house that writes its closes down, where a claim without its output is not a claim yet. The neighbours above taught it what the question was not.

## License

MIT — see [LICENSE](LICENSE).
