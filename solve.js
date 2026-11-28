// Fast drop-in for makefun-diff 1.0.0: same patch, byte for byte.
// Lines are interned to integer ids; the edit script is Myers's greedy search
// with the reference's tie-break (furthest into the old text, deletion on a
// tie, no move past either end, no diagonal pruned). The search runs in a
// small WebAssembly core over a diagonal band: a patience common-subsequence
// pass gives a valid upper bound on the edit distance, and diagonals that
// cannot reach the end within that bound are skipped. Skipping them changes
// no furthest-reach value on the diagonals that remain (a kept diagonal's
// predecessors are kept too), so the script is the reference's. If the banded
// search ever failed to reach the end, the plain JS search below (the same
// algorithm, unbanded) answers instead.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

const WASM_B64 = 'AGFzbQEAAAABDgFgCX9/f39/f39/fwF/AwIBAAUDAQABBxICBm1lbW9yeQIABW15ZXJzAAAK1QYB0gYBFX8gCEEBaiIWIBZsIAdKBEBBfw8LIAEgA2shCSABIANqIR1BACEKAkADQCAKIAhKBEBBfg8LIAkgCCAKa2shDEEAIAprIhYgDEoEQCAWIQwLIAkgCCAKa2ohDSAKIA1IBEAgCiENCyAMIApqQQFxBEAgDEEBaiEMCyAEIAwgHWpBAnRqIQ4gBSAKIApsIAwgCmpBAXVqQQJ0aiEPIAwhCwJAA0AgCyANSg0BIApFBEBBACEQBSALQQAgCmtKBH8gDkEEaygCAAVBfgshEiALIApIBH8gDkEEaigCAAVBfgshEyASQQBOIBIgAUhxBH8gEkEBagVBfgshFCATQQBOIBMgC0EBamsgA0hxBH8gEwVBfgshFSAUQX5GIBVBfkZxBEBBfiEQBSAUIBVOBH8gFAUgFQshEAsLIBBBfkYEQCAOQX42AgAgD0F+NgIABSAQIAtrIRECQANAIBAgAU4NASARIANODQEgACAQQQJ0aigCACACIBFBAnRqKAIARw0BIBBBAWohECARQQFqIREMAAsLIA4gEDYCACAPIBA2AgAgECABRiARIANGcQRAIAohFwwFCwsgC0ECaiELIA5BCGohDiAPQQRqIQ8MAAsLIApBAWohCgwACwsgASEQIAMhHEEAIRggFyEKAkADQCAKQQFIDQEgECAcayELIAUgCkEBayIWIBZsQQJ0aiEWIAtBACAKa0oEfyAWIAsgCmpBAmtBAXVBAnRqKAIABUF+CyESIAsgCkgEfyAWIAsgCmpBAXVBAnRqKAIABUF+CyETIBJBAE4gEiABSHEEfyASQQFqBUF+CyEUIBNBAE4gEyALQQFqayADSHEEfyATBUF+CyEVIBQgFU4EQCAUIRlBASEaBSAVIRlBAiEaCyAQIBlrIRsgG0EASgRAIAYgGEEDdGpBADYCACAGIBhBA3RqQQRqIBs2AgAgGEEBaiEYIBAgG2shECAcIBtrIRwLIAYgGEEDdGogGjYCACAGIBhBA3RqQQRqQQE2AgAgGEEBaiEYIBpBAUYEQCAQQQFrIRAFIBxBAWshHAsgCkEBayEKDAALCyAQQQBKBEAgBiAYQQN0akEANgIAIAYgGEEDdGpBBGogEDYCACAYQQFqIRgLIBgL';

let wasm = null;
try {
  const bytes = Uint8Array.from(atob(WASM_B64), (c) => c.charCodeAt(0));
  wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
} catch {
  wasm = null;
}

/** Intern one text into an Int32Array of line ids, sharing the id table.
 *  One pass: FNV-1a over the line's code units while scanning for '\n';
 *  open addressing; a candidate id is confirmed by exact slice equality. */
function intern(text, table, lines, out) {
  const len = text.length;
  const mask = table.length - 1;
  let count = 0;
  let start = 0;
  while (start < len) {
    let h = 2166136261;
    let i = start;
    while (i < len) {
      const c = text.charCodeAt(i);
      h = Math.imul(h ^ c, 16777619);
      i++;
      if (c === 10) break;
    }
    let slot = h & mask;
    for (;;) {
      const entry = table[slot];
      if (entry === 0) {
        const id = lines.length;
        lines.push(text.slice(start, i));
        table[slot] = id + 1;
        out[count++] = id;
        break;
      }
      const id = entry - 1;
      const line = lines[id];
      if (line.length === i - start && text.startsWith(line, start)) {
        out[count++] = id;
        break;
      }
      slot = (slot + 1) & mask;
    }
    start = i;
  }
  return count;
}

/** A valid upper bound on the edit distance of A[a0..a1) into B[b0..b1):
 *  N + M - 2 * (length of a common subsequence found by patience matching:
 *  common prefix/suffix per segment, unique-line anchors in order, exact
 *  LCS on tiny segments). Every counted match is a real matched pair and
 *  the pairs increase in both texts, so the bound never undershoots. */
function editDistanceBound(A, a0, a1, B, b0, b1, uniq) {
  let matched = 0;
  const ca = new Int32Array(uniq);
  const cb = new Int32Array(uniq);
  const bpos = new Int32Array(uniq);
  const seen = new Int32Array(uniq);
  const dpPrev = new Int32Array(1025);
  const dpCur = new Int32Array(1025);
  const stack = [a0, a1, b0, b1];
  while (stack.length > 0) {
    let sb1 = stack.pop();
    let sb0 = stack.pop();
    let sa1 = stack.pop();
    let sa0 = stack.pop();
    while (sa0 < sa1 && sb0 < sb1 && A[sa0] === B[sb0]) { sa0++; sb0++; matched++; }
    while (sa1 > sa0 && sb1 > sb0 && A[sa1 - 1] === B[sb1 - 1]) { sa1--; sb1--; matched++; }
    if (sa0 >= sa1 || sb0 >= sb1) continue;
    const na = sa1 - sa0;
    const nb = sb1 - sb0;
    if (na * nb <= 1024) {
      dpPrev.fill(0, 0, nb + 1);
      for (let i = 1; i <= na; i++) {
        const av = A[sa0 + i - 1];
        dpCur[0] = 0;
        for (let j = 1; j <= nb; j++) {
          dpCur[j] = av === B[sb0 + j - 1] ? dpPrev[j - 1] + 1 : (dpPrev[j] > dpCur[j - 1] ? dpPrev[j] : dpCur[j - 1]);
        }
        dpPrev.set(dpCur.subarray(0, nb + 1));
      }
      matched += dpPrev[nb];
      continue;
    }
    let seenN = 0;
    for (let i = sa0; i < sa1; i++) {
      const id = A[i];
      if (ca[id] === 0) seen[seenN++] = id;
      ca[id]++;
    }
    for (let j = sb0; j < sb1; j++) {
      const id = B[j];
      if (cb[id] === 0) {
        if (ca[id] === 0) seen[seenN++] = id;
        bpos[id] = j;
      }
      cb[id]++;
    }
    const seqA = [];
    const seqB = [];
    for (let i = sa0; i < sa1; i++) {
      const id = A[i];
      if (ca[id] === 1 && cb[id] === 1) { seqA.push(i); seqB.push(bpos[id]); }
    }
    for (let s = 0; s < seenN; s++) { ca[seen[s]] = 0; cb[seen[s]] = 0; }
    if (seqA.length === 0) continue;
    const tails = [];
    const tailIdx = [];
    const parent = new Int32Array(seqB.length).fill(-1);
    for (let i = 0; i < seqB.length; i++) {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tails[mid] < seqB[i]) lo = mid + 1;
        else hi = mid;
      }
      tails[lo] = seqB[i];
      tailIdx[lo] = i;
      parent[i] = lo > 0 ? tailIdx[lo - 1] : -1;
    }
    const anchors = [];
    for (let i = tailIdx[tailIdx.length - 1]; i !== -1; i = parent[i]) anchors.push(i);
    anchors.reverse();
    matched += anchors.length;
    let pa = sa0;
    let pb = sb0;
    for (const ai of anchors) {
      stack.push(pa, seqA[ai], pb, seqB[ai]);
      pa = seqA[ai] + 1;
      pb = seqB[ai] + 1;
    }
    stack.push(pa, sa1, pb, sb1);
  }
  return (a1 - a0) + (b1 - b0) - 2 * matched;
}

/** Edit runs of A[a0..a1) into B[b0..b1) via the wasm core; appends to kinds/counts. */
function editRunsWasm(A, a0, a1, B, b0, b1, kinds, counts, uniq) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0) { if (M > 0) { kinds.push(INSERT); counts.push(M); } return; }
  if (M === 0) { kinds.push(DELETE); counts.push(N); return; }
  let dub = editDistanceBound(A, a0, a1, B, b0, b1, uniq);
  const minDub = Math.abs(N - M);
  if (dub < minDub) dub = minDub;
  if (dub > N + M) dub = N + M;
  if (dub > 40000) { editRunsJs(A, a0, a1, B, b0, b1, kinds, counts); return; }
  const cap = (dub + 1) * (dub + 1);
  const mem = wasm.memory;
  const pa = 0;
  const pb = pa + 4 * N;
  const pv = pb + 4 * M + 64;
  const ptri = pv + 4 * (2 * (N + M) + 1) + 64;
  const pout = ptri + 4 * cap + 64;
  const need = pout + 16 * (N + M) + 64;
  const have = mem.buffer.byteLength;
  if (need > have) mem.grow(Math.ceil((need - have) / 65536));
  const i32 = new Int32Array(mem.buffer);
  i32.set(A.subarray(a0, a1), pa >> 2);
  i32.set(B.subarray(b0, b1), pb >> 2);
  const rc = wasm.myers(pa, N, pb, M, pv, ptri, pout, cap, dub);
  if (rc < 0) { editRunsJs(A, a0, a1, B, b0, b1, kinds, counts); return; }
  const view = new Int32Array(mem.buffer, pout, rc * 2);
  for (let i = rc - 1; i >= 0; i--) {
    const kind = view[i * 2];
    const count = view[i * 2 + 1];
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === kind) counts[last] += count;
    else { kinds.push(kind); counts.push(count); }
  }
}

/** The same search in JS (fallback). */
function editRunsJs(A, a0, a1, B, b0, b1, kinds, counts) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0) { if (M > 0) { kinds.push(INSERT); counts.push(M); } return; }
  if (M === 0) { kinds.push(DELETE); counts.push(N); return; }
  const maxD = N + M;
  const offset = maxD;
  const V = new Int32Array(2 * maxD + 1).fill(-2);
  let cap = 1 << 20;
  let choice = new Uint8Array(cap);
  let snake = new Int32Array(cap);
  let x = 0;
  while (x < N && x < M && A[a0 + x] === B[b0 + x]) x++;
  V[offset] = x;
  snake[0] = x;
  let D = 0;
  if (x < N || x < M) {
    outer:
    for (let d = 1; d <= maxD; d++) {
      const need = (d + 1) * (d + 1);
      if (need > cap) {
        while (cap < need) cap <<= 2;
        const nc = new Uint8Array(cap); nc.set(choice); choice = nc;
        const ns = new Int32Array(cap); ns.set(snake); snake = ns;
      }
      const base = d * d;
      for (let k = -d; k <= d; k += 2) {
        const vi = offset + k;
        const delPrev = V[vi - 1];
        const insPrev = V[vi + 1];
        const canDel = delPrev >= 0 && delPrev < N;
        const canIns = insPrev >= 0 && insPrev - (k + 1) < M;
        if (!canDel && !canIns) { V[vi] = -2; continue; }
        const delX = canDel ? delPrev + 1 : -2;
        const insX = canIns ? insPrev : -2;
        let cx;
        let ch;
        if (delX >= insX) { cx = delX; ch = DELETE; } else { cx = insX; ch = INSERT; }
        let y = cx - k;
        const sx = cx;
        while (cx < N && y < M && A[a0 + cx] === B[b0 + y]) { cx++; y++; }
        V[vi] = cx;
        const idx = base + ((k + d) >> 1);
        choice[idx] = ch;
        snake[idx] = cx - sx;
        if (cx === N && y === M) { D = d; break outer; }
      }
    }
  }
  const rk = [];
  const rc = [];
  let cx = N;
  let cy = M;
  for (let d = D; d >= 0; d--) {
    const k = cx - cy;
    const idx = d * d + ((k + d) >> 1);
    const s = snake[idx];
    if (s > 0) { rk.push(KEEP); rc.push(s); cx -= s; cy -= s; }
    if (d === 0) break;
    if (choice[idx] === DELETE) { rk.push(DELETE); rc.push(1); cx -= 1; }
    else { rk.push(INSERT); rc.push(1); cy -= 1; }
  }
  for (let i = rk.length - 1; i >= 0; i--) {
    const kind = rk[i];
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === kind) counts[last] += rc[i];
    else { kinds.push(kind); counts.push(rc[i]); }
  }
}

function writtenForm(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  let ea = 1;
  for (let i = input.old.indexOf('\n'); i !== -1; i = input.old.indexOf('\n', i + 1)) ea++;
  let eb = 1;
  for (let i = input.new.indexOf('\n'); i !== -1; i = input.new.indexOf('\n', i + 1)) eb++;
  let tableSize = 1024;
  while (tableSize < (ea + eb) * 2) tableSize <<= 1;
  const table = new Int32Array(tableSize);
  const lines = [];
  const aIds = new Int32Array(ea);
  const bIds = new Int32Array(eb);
  const n = intern(input.old, table, lines, aIds);
  const m = intern(input.new, table, lines, bIds);

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const kinds = [];
  const counts = [];
  if (prefix > 0) { kinds.push(KEEP); counts.push(prefix); }
  if (wasm !== null) editRunsWasm(aIds, prefix, n - suffix, bIds, prefix, m - suffix, kinds, counts, lines.length);
  else editRunsJs(aIds, prefix, n - suffix, bIds, prefix, m - suffix, kinds, counts);
  if (suffix > 0) {
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === KEEP) counts[last] += suffix;
    else { kinds.push(KEEP); counts.push(suffix); }
  }

  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const count = counts[i];
    if (kind === KEEP) { o += count; p += count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) { c.dels += count; o += count; deleted += count; }
    else { c.ins += count; p += count; inserted += count; }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const eqCache = new Array(lines.length);
  const delCache = new Array(lines.length);
  const insCache = new Array(lines.length);
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const id = aIds[at];
        out.push(eqCache[id] ?? (eqCache[id] = writtenForm('=', lines[id])));
      }
      for (let i = 0; i < c.dels; i++) {
        const id = aIds[c.o + i];
        out.push(delCache[id] ?? (delCache[id] = writtenForm('-', lines[id])));
      }
      for (let i = 0; i < c.ins; i++) {
        const id = bIds[c.p + i];
        out.push(insCache[id] ?? (insCache[id] = writtenForm('+', lines[id])));
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const id = aIds[at];
      out.push(eqCache[id] ?? (eqCache[id] = writtenForm('=', lines[id])));
    }
  }
  return out.join('');
}
