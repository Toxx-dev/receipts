# The demo, in two minutes

Two sessions and one log. The first is a clean close; the second is the same shape with one false
claim planted in it — `Entry 9`, when the log's newest entry is `Entry 3` — and one point-in-time
claim (`the tree is clean`) that the tool reports and never counts.

```console
$ node receipts.mjs --config examples/two-sessions/receipts.config.json --session examples/two-sessions/sessions/2026-12-03-planted.jsonl
$ node receipts.mjs --config examples/two-sessions/receipts.config.json --series
```

Both are pasted with their real output in the README at the top of this repo, and `node check.mjs`
re-runs them and compares, so the blocks cannot drift.

Paths print in the platform's own separators — Linux shows `/`.
