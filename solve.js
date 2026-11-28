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

const WASM_B64 = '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AAQAIR0gEEEEav0ABAAhHiAQQQxq/QAEACEfIBBBFGr9AAQAISAgHSAf/Q0AAQIDCAkKCxAREhMYGRobISEgHiAg/Q0AAQIDCAkKCxAREhMYGRobISIgIf0MAQAAAAEAAAABAAAAAQAAAP2uAf0M/v////7////+/////v///yAhICj9Of1SISMgIv0M/v////7////+/////v///yAiICf9Of1SISQgIyAk/T8hJSAjICQgJf1SISYgJv0bACEpICb9GwEhKiAm/RsCISsgJv0bAyEsQQAhLSApQQBOBEAgACApQQJ0aigCACACICkgDUEAamtBAnRqKAIARgRAQQEhLQsLICpBAE4EQCAAICpBAnRqKAIAIAIgKiANQQJqa0ECdGooAgBGBEBBASEtCwsgK0EATgRAIAAgK0ECdGooAgAgAiArIA1BBGprQQJ0aigCAEYEQEEBIS0LCyAsQQBOBEAgACAsQQJ0aigCACACICwgDUEGamtBAnRqKAIARgRAQQEhLQsLIC1FBEAgECApQX4gKUEAThs2AgAgEEEIaiAqQX4gKkEAThs2AgAgEEEQaiArQX4gK0EAThs2AgAgEEEYaiAsQX4gLEEAThs2AgAgESAl/QwBAAAAAQAAAAEAAAABAAAA/U79CwQABSApQQBIBEAgEEEAakF+NgIABSApIRggACApQQJ0aiEbIAIgKSANQQBqa0ECdGohHAJAA0AgGygCACAcKAIARw0BIClBAWohKSAbQQRqIRsgHEEEaiEcDAALCyAQQQBqICk2AgAgEUEAaiApIBhrQQF0ICX9GwBBAXFyNgIACyAqQQBIBEAgEEEIakF+NgIABSAqIRggACAqQQJ0aiEbIAIgKiANQQJqa0ECdGohHAJAA0AgGygCACAcKAIARw0BICpBAWohKiAbQQRqIRsgHEEEaiEcDAALCyAQQQhqICo2AgAgEUEEaiAqIBhrQQF0ICX9GwFBAXFyNgIACyArQQBIBEAgEEEQakF+NgIABSArIRggACArQQJ0aiEbIAIgKyANQQRqa0ECdGohHAJAA0AgGygCACAcKAIARw0BICtBAWohKyAbQQRqIRsgHEEEaiEcDAALCyAQQRBqICs2AgAgEUEIaiArIBhrQQF0ICX9GwJBAXFyNgIACyAsQQBIBEAgEEEYakF+NgIABSAsIRggACAsQQJ0aiEbIAIgLCANQQZqa0ECdGohHAJAA0AgGygCACAcKAIARw0BICxBAWohLCAbQQRqIRsgHEEEaiEcDAALCyAQQRhqICw2AgAgEUEMaiAsIBhrQQF0ICX9GwNBAXFyNgIACwsgJ/0MCAAAAAgAAAAIAAAACAAAAP2uASEnIBBBIGohECARQRBqIREgDUEIaiENDAALCyAQQQRrKAIAIRIgEEEEaigCACETIAMgDWpBAWohGgJAA0AgDSAPSg0BIBJBAWpBfiASIAFIGyEUIBNBfiATIBpIGyEVIBRBAEggFUEASHEEQCAQQX42AgAFIBQgFU4hGSAUIBUgGRshFiAWIA1rIRcgFiEYIAAgFkECdGohGyACIBdBAnRqIRwCQANAIBsoAgAgHCgCAEcNASAWQQFqIRYgG0EEaiEbIBxBBGohHAwACwsgECAWNgIAIBEgFiAYa0EBdCAZcjYCAAsgEyESIBBBDGooAgAhEyAaQQJqIRogEEEIaiEQIBFBBGohESANQQJqIQ0MAAsLIAQgCiALakECdGooAgAgAUYEQCAMIS4MAgsgDEEBaiEMDAALCwsgLkEASARAQX8PCyABIRYgAyEXQQAhLyAuIQwCQANAIBYgF2shDSAMIAxsIA0gDGpBAXZqITAgBSAwQQJ0aigCACExIDFBAXYhMiAyQQBKBEAgBiAvQQN0akEANgIAIAYgL0EDdGpBBGogMjYCACAvQQFqIS8gFiAyayEWIBcgMmshFwsgDEUNASAxQQFxBEAgBiAvQQN0akEBNgIAIAYgL0EDdGpBBGpBATYCACAvQQFqIS8gFkEBayEWBSAGIC9BA3RqQQI2AgAgBiAvQQN0akEEakEBNgIAIC9BAWohLyAXQQFrIRcLIAxBAWshDAwACwsgLws=';

let wasm = null;
try {
  const bytes = Uint8Array.from(atob(WASM_B64), (c) => c.charCodeAt(0));
  wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
} catch {
  wasm = null;
}

/** Intern both texts with the wasm core: the texts go in as UTF-16LE bytes
 *  (Buffer preserves code units exactly), lines are hashed and confirmed
 *  by exact comparison in wasm, and each unique line's JS string is sliced
 *  back out of its own text. Returns { aIds, bIds, lines, terms, uniq, ctx }. */
function internWasm(oldText, newText) {
  const mem = wasm.memory;
  const lenA = oldText.length;
  const lenB = newText.length;
  const bytesA = Buffer.from(oldText, 'utf16le');
  const bytesB = Buffer.from(newText, 'utf16le');
  let tableEntries = 1024;
  while (tableEntries < (lenA + lenB) / 4) tableEntries <<= 1;
  for (;;) {
    const pTextA = 0;
    const pTextB = (2 * lenA + 7) & ~7;
    const pTable = (pTextB + 2 * lenB + 7) & ~7;
    const pLines = pTable + 4 * tableEntries;
    const pCount = pLines + 8 * tableEntries;
    const pOutA = (pCount + 11) & ~7;
    const pOutB = pOutA + 4 * (lenA + 1);
    const myersBase = (pOutB + 4 * (lenB + 1) + 7) & ~7;
    const have = mem.buffer.byteLength;
    if (myersBase > have) mem.grow(Math.ceil((myersBase - have) / 65536));
    const u8 = new Uint8Array(mem.buffer);
    u8.set(bytesA, pTextA);
    u8.set(bytesB, pTextB);
    const i32 = new Int32Array(mem.buffer);
    i32.fill(0, pTable >> 2, (pTable >> 2) + tableEntries);
    i32[pCount >> 2] = 0;
    const mask = tableEntries - 1;
    const n = wasm.intern(pTextA, lenA, pTable, mask, pLines, pOutA, pCount);
    if (n < 0) { tableEntries <<= 2; continue; }
    const countAfterA = i32[pCount >> 2];
    const m = wasm.intern(pTextB, lenB, pTable, mask, pLines, pOutB, pCount);
    if (m < 0) { tableEntries <<= 2; continue; }
    const uniq = i32[pCount >> 2];
    return {
      aIds: new Int32Array(mem.buffer, pOutA, n),
      bIds: new Int32Array(mem.buffer, pOutB, m),
      lines: new Array(uniq), terms: new Uint8Array(uniq), uniq,
      ctx: { pOutA, pOutB, n, m, myersBase, pLines, countAfterA, pTextA, pTextB },
    };
  }
}

/** JS fallback interning (no wasm): split + Map, id = pieceId * 2 + (unterminated ? 1 : 0). */
function internJs(oldText, newText) {
  const map = new Map();
  const pieces = [];
  const build = (text) => {
    const parts = text.split('\n');
    const last = parts.length - 1;
    const hasLast = parts[last] !== '';
    const out = new Int32Array(last + (hasLast ? 1 : 0));
    for (let i = 0; i < last; i++) {
      let pid = map.get(parts[i]);
      if (pid === undefined) { pid = pieces.length; pieces.push(parts[i]); map.set(parts[i], pid); }
      out[i] = pid * 2;
    }
    if (hasLast) {
      let pid = map.get(parts[last]);
      if (pid === undefined) { pid = pieces.length; pieces.push(parts[last]); map.set(parts[last], pid); }
      out[last] = pid * 2 + 1;
    }
    return out;
  };
  const aIds = build(oldText);
  const bIds = build(newText);
  const lines = new Array(pieces.length * 2);
  const terms = new Uint8Array(pieces.length * 2);
  for (let pid = 0; pid < pieces.length; pid++) {
    lines[pid * 2] = pieces[pid] + '\n';
    terms[pid * 2] = 1;
    lines[pid * 2 + 1] = pieces[pid];
  }
  return { aIds, bIds, lines, terms, uniq: pieces.length * 2, ctx: null };
}

/** Edit runs of A[a0..a1) into B[b0..b1) via the wasm core; appends to kinds/counts. */
function editRunsWasm(A, a0, a1, B, b0, b1, kinds, counts, uniq, ctx) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0) { if (M > 0) { kinds.push(INSERT); counts.push(M); } return; }
  if (M === 0) { kinds.push(DELETE); counts.push(N); return; }
  const mem = wasm.memory;
  const scratch = ctx.myersBase;
  const scratchEnd = scratch + 4 * (4 * uniq + 2050 + 6 * Math.max(N, M) + 4 * (N + M + 16));
  let have = mem.buffer.byteLength;
  if (scratchEnd > have) mem.grow(Math.ceil((scratchEnd - have) / 65536));
  let dub = wasm.bound(ctx.pOutA, a0, a1, ctx.pOutB, b0, b1, uniq, scratch);
  const minDub = Math.abs(N - M);
  if (dub < minDub) dub = minDub;
  if (dub > N + M) dub = N + M;
  if (dub > 40000) {
    editRunsJs(new Int32Array(mem.buffer, ctx.pOutA, ctx.n), a0, a1, new Int32Array(mem.buffer, ctx.pOutB, ctx.m), b0, b1, kinds, counts);
    return;
  }
  const cap = (dub + 1) * (dub + 1);
  const pa = scratchEnd;
  const pb = pa + 4 * (N + 1);
  const pv = pb + 4 * (M + 1);
  const ptri = pv + 4 * (2 * (N + M) + 1);
  const pout = ptri + 4 * cap;
  const need = pout + 16 * (N + M) + 64;
  have = mem.buffer.byteLength;
  if (need > have) mem.grow(Math.ceil((need - have) / 65536));
  const i32 = new Int32Array(mem.buffer);
  const A2 = new Int32Array(mem.buffer, ctx.pOutA, ctx.n);
  const B2 = new Int32Array(mem.buffer, ctx.pOutB, ctx.m);
  i32.set(A2.subarray(a0, a1), pa >> 2);
  i32[(pa >> 2) + N] = -1;
  i32.set(B2.subarray(b0, b1), pb >> 2);
  i32[(pb >> 2) + M] = -2;
  const rc = wasm.myers(pa, N, pb, M, pv, ptri, pout, cap, dub);
  if (rc < 0) { editRunsJs(A2, a0, a1, B2, b0, b1, kinds, counts); return; }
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

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const interned = wasm !== null && typeof Buffer !== 'undefined'
    ? internWasm(input.old, input.new)
    : internJs(input.old, input.new);
  let aIds = interned.aIds;
  let bIds = interned.bIds;
  const lines = interned.lines;
  const terms = interned.terms;
  const n = aIds.length;
  const m = bIds.length;

  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const kinds = [];
  const counts = [];
  if (prefix > 0) { kinds.push(KEEP); counts.push(prefix); }
  if (wasm !== null && interned.ctx !== null) editRunsWasm(aIds, prefix, n - suffix, bIds, prefix, m - suffix, kinds, counts, interned.uniq, interned.ctx);
  else editRunsJs(aIds, prefix, n - suffix, bIds, prefix, m - suffix, kinds, counts);
  if (suffix > 0) {
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === KEEP) counts[last] += suffix;
    else { kinds.push(KEEP); counts.push(suffix); }
  }

  let linesView = null;
  if (interned.ctx !== null) {
    aIds = new Int32Array(wasm.memory.buffer, interned.ctx.pOutA, n);
    bIds = new Int32Array(wasm.memory.buffer, interned.ctx.pOutB, m);
    linesView = new Int32Array(wasm.memory.buffer, interned.ctx.pLines, interned.uniq * 2);
  }
  const getLine = (id) => {
    let ln = lines[id];
    if (ln === undefined) {
      const absPtr = linesView[id * 2];
      const llen = linesView[id * 2 + 1];
      const fromA = id < interned.ctx.countAfterA;
      const src = fromA ? input.old : input.new;
      const start = (absPtr - (fromA ? interned.ctx.pTextA : interned.ctx.pTextB)) >> 1;
      ln = src.slice(start, start + llen);
      terms[id] = llen > 0 && src.charCodeAt(start + llen - 1) === 10 ? 1 : 0;
      lines[id] = ln;
    }
    return ln;
  };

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
        out.push('=', getLine(id)); if (terms[id] === 0) out.push('\n%\n');
      }
      for (let i = 0; i < c.dels; i++) {
        const id = aIds[c.o + i];
        out.push('-', getLine(id)); if (terms[id] === 0) out.push('\n%\n');
      }
      for (let i = 0; i < c.ins; i++) {
        const id = bIds[c.p + i];
        out.push('+', getLine(id)); if (terms[id] === 0) out.push('\n%\n');
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const id = aIds[at];
      out.push('=', getLine(id)); if (terms[id] === 0) out.push('\n%\n');
    }
  }
  return out.join('');
}
