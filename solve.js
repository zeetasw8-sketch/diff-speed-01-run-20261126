// Fast makefun-diff 1.0.0 drop-in.
// Same answers as vendor/makefun-diff (Myers greedy, deletion-preferred tie-break,
// no edge pruning, prefix/suffix trim, same patch format), but:
//  - prefix/suffix are trimmed on the raw line strings (no interning for those)
//  - the middle lines are interned to integer ids so all Myers compares are int compares
//  - Myers runs on Int32Arrays with V-row snapshots, no per-path objects
//  - the edit script is rebuilt by backtracking the snapshots (same tie-break)

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  let n = 0;
  for (let i = 0; i < last; i++) lines[n++] = parts[i] + '\n';
  if (parts[last] !== '') lines[n++] = parts[last];
  lines.length = n;
  return lines;
}

/**
 * Myers greedy runs for the (already trimmed) id arrays a[0..n), b[0..m).
 * Returns [{kind: '='|'-'|'+', count}] in order, exactly the reference's editRuns.
 */
function editRuns(a, b, n, m) {
  if (n === 0) return m === 0 ? [] : [{ kind: '+', count: m }];
  if (m === 0) return [{ kind: '-', count: n }];
  const rows = [];
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  rows[0] = new Int32Array([x]);
  let D = -1, jD = 0;
  if (x >= n && x >= m) return [{ kind: '=', count: n }];
  const maxD = n + m;
  outer:
  for (let d = 1; d <= maxD; d++) {
    const prev = rows[d - 1];
    const plen = prev.length;
    const cur = new Int32Array(d + 1);
    for (let j = 0; j <= d; j++) {
      const k = 2 * j - d;
      let xDel = -1, xIns = -1;
      if (j - 1 >= 0) {
        const pv = prev[j - 1];
        if (pv !== -1 && pv < n) xDel = pv + 1;
      }
      if (j < plen) {
        const pv = prev[j];
        if (pv !== -1 && pv - (k + 1) < m) xIns = pv;
      }
      if (xDel < 0 && xIns < 0) { cur[j] = -1; continue; }
      let xx = xDel >= xIns ? xDel : xIns;
      let yy = xx - k;
      while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
      cur[j] = xx;
      if (xx >= n && yy >= m) { D = d; jD = j; break outer; }
    }
    rows[d] = cur;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  const rev = [];
  let d = D, j = jD, cx = n, cy = m;
  while (d > 0) {
    const k = 2 * j - d;
    const prev = rows[d - 1];
    const plen = prev.length;
    let xDel = -1, xIns = -1;
    if (j - 1 >= 0) {
      const pv = prev[j - 1];
      if (pv !== -1 && pv < n) xDel = pv + 1;
    }
    if (j < plen) {
      const pv = prev[j];
      if (pv !== -1 && pv - (k + 1) < m) xIns = pv;
    }
    let xEdit, yEdit, isDel;
    if (xDel >= xIns) { xEdit = xDel; isDel = true; }
    else { xEdit = xIns; isDel = false; }
    yEdit = xEdit - k;
    const snake = cx - xEdit;
    if (snake > 0) rev.push({ kind: '=', count: snake });
    rev.push({ kind: isDel ? '-' : '+', count: 1 });
    if (isDel) { cx = xEdit - 1; cy = yEdit; j = j - 1; }
    else { cx = xEdit; cy = yEdit - 1; }
    d--;
  }
  if (cx > 0) rev.push({ kind: '=', count: cx });
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old, newText = input.new;
  if (oldText === newText) {
    const n = oldText === '' ? 0 : oldText.split('\n').length - (oldText.endsWith('\n') ? 1 : 0);
    return `${FORMAT} old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const n = a.length, m = b.length;
  // Common prefix, then common suffix of what is left (on raw strings).
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  // Intern only the middle slices.
  const na = n - prefix - suffix, nb = m - prefix - suffix;
  const ids = new Map();
  const aId = new Int32Array(na);
  const bId = new Int32Array(nb);
  let nextId = 0;
  for (let i = 0; i < na; i++) {
    const s = a[prefix + i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    aId[i] = id;
  }
  for (let i = 0; i < nb; i++) {
    const s = b[prefix + i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    bId[i] = id;
  }
  const runs = [];
  if (prefix > 0) runs.push({ kind: '=', count: prefix });
  runs.push(...editRuns(aId, bId, na, nb));
  if (suffix > 0) runs.push({ kind: '=', count: suffix });

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const r of runs) {
    if (r.kind === '=') { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === '-') { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const oldBare = n > 0 && !oldText.endsWith('\n');
  const newBare = m > 0 && !newText.endsWith('\n');
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = a[at];
        out.push(oldBare && at === n - 1 ? `=${line}\n%\n` : `=${line}`);
      }
      for (let i = 0; i < c.dels; i++) {
        const line = a[c.o + i];
        out.push(oldBare && c.o + i === n - 1 ? `-${line}\n%\n` : `-${line}`);
      }
      for (let i = 0; i < c.ins; i++) {
        const line = b[c.p + i];
        out.push(newBare && c.p + i === m - 1 ? `+${line}\n%\n` : `+${line}`);
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = a[at];
      out.push(oldBare && at === n - 1 ? `=${line}\n%\n` : `=${line}`);
    }
  }
  return out.join('');
}
