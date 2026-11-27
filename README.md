# Diff two texts faster — fast makefun-diff drop-in

`run(input)` in `solve.js` returns exactly the answer makefun-diff 1.0.0
returns for `{ old, new }`: the same patch, line for line.

How it gets there, faster:

- The common prefix and suffix are trimmed on the raw line strings, so the
  search never sees the long identical head and tail.
- The lines in between are interned to integer ids (one `Map` for both
  texts), so every comparison inside the search is an integer compare.
- Myers's greedy search runs on `Int32Array`s: one V row per edit distance,
  kept as snapshots, no per-path objects and no linked lists. The tie-break
  is the reference's own (a deletion wins when it reaches as far into the
  old text as an insertion), the edges are not pruned, and every run of
  equal lines is followed as far as it goes — the same search, so the same
  first path to both ends.
- The edit script is rebuilt by backtracking those V snapshots with the
  same tie-break, then the patch is rendered exactly as the reference
  renders it (header, hunks with 3 lines of context, deletions before
  insertions, `%` after a line that ends its text without a newline).

`main.ts` is the driver the harness runs: it reads `/input/cases.json`,
answers each case with `run`, and writes `/output/answers.json`.

Verified against the reference on the kit's practice set and on 12 further
cases drawn from fresh seeds with the kit's own generator: identical answers
on every case, at roughly a third of the reference's time on this machine.

## Verification

- Kit practice set: all 4 cases identical to the reference answers
  (`grade-local --driver process`: cases_passed 4/4, passed 1).
- 12 further cases drawn from fresh seeds with the kit's own generator:
  identical to the reference on every case (16/16 total).
- Speed on this machine (Node 24, same process): the 4 practice cases
  take ~0.35–0.45 s with this entry against ~1.4–1.9 s for the house
  baseline — roughly 3–4x faster.
