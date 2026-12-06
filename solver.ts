// Rubik's Cube two-phase solver (Kociemba), fresh implementation, no deps.
// Coordinates: twist(2187) flip(2048) slice(495) | cp(40320) epU(40320) epM(24).
// Pruning: pTS + pFS (phase 1), pCPEPM + pEPU (phase 2). Node-budgeted search,
// fully deterministic: no wall clock, no randomness. Written chunked, 2026-12-06.

// Six quarter turns U R F D L B, as cubie deltas (the competition's cube model:
// corner order URF UFL ULB UBR DFR DLF DBL DRB; edge order UR UF UL UB DR DF
// DL DB FR FL BL BR). newCp[to]=cp[m.cp[to]], newCo[to]=(co[m.cp[to]]+m.co[to])%3.
export const BASIC = [
  { cp: [3,0,1,2,4,5,6,7], co: [0,0,0,0,0,0,0,0],
    ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2],
    ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: [0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0],
    ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] },
  { cp: [0,1,2,3,5,6,7,4], co: [0,0,0,0,0,0,0,0],
    ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0],
    ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1],
    ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] },
];
export const NAMES = ['U','U2',"U'",'R','R2',"R'",'F','F2',"F'",'D','D2',"D'",'L','L2',"L'",'B','B2',"B'"];
export const G1 = [0,1,2,9,10,11,4,7,13,16];
export const SLICE_SOLVED = 494;

// Compose two cubie deltas a then b: (a*b).to = a.cp[b.cp[to]] style multiply:
// applying a, then b: cp'[to] = a.cp[b.cp[to]], co'[to]=(a.co[b.cp[to]]+b.co[to])%3.
function compC(a, b) {
  const cp = new Array(8); const co = new Array(8);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  return { cp, co };
}
function compE(a, b) {
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { ep, eo };
}
function comp(a, b) { const c = compC(a, b); const e = compE(a, b); return { cp: c.cp, co: c.co, ep: e.ep, eo: e.eo }; }
const IDENT = { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0],
  ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] };
// 18 moves: face*3+power, power 0 quarter, 1 half, 2 counter-quarter.
export const MOVES = [];
for (let f = 0; f < 6; f++) {
  let m = IDENT;
  for (let p = 0; p < 3; p++) { m = comp(m, BASIC[f]); MOVES.push(m); }
}

// ---- coordinate encode / decode ----
const FACT = [1,1,2,6,24,120,720,5040,40320];
function Cnk(n, k) {
  if (n < k || k < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
}
export function twistOf(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
export function twistToCo(t, co) {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
}
export function flipOf(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
export function flipToEo(f, eo) {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; f = (f / 2) | 0; s += eo[i]; }
  eo[11] = s % 2;
}
export function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return Cnk(pos[0], 1) + Cnk(pos[1], 2) + Cnk(pos[2], 3) + Cnk(pos[3], 4);
}
export function sliceToMid(s, mid) {
  // mid[i]=1 if slot i holds a middle edge; decode by greedy largest C(n,k).
  for (let i = 0; i < 12; i++) mid[i] = 0;
  let k = 4;
  for (let n = 11; n >= 0 && k > 0; n--) {
    if (Cnk(n, k) <= s) { s -= Cnk(n, k); mid[n] = 1; k--; }
  }
}

export function permToIdx(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
export function idxToPerm(idx, n, p) {
  const used = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    let c = (idx / f) | 0;
    idx -= c * f;
    for (let j = 0; j < n; j++) {
      if (used[j]) continue;
      if (c === 0) { p[i] = j; used[j] = 1; break; }
      c--;
    }
  }
}

// ---- facelet string -> cubie state (Kociemba order U R F D L B) ----
const CF = [[8,9,20],[6,18,38],[0,36,47],[2,45,11],[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
const EF = [[5,10],[7,19],[3,37],[1,46],[32,16],[28,25],[30,43],[34,52],[23,12],[21,41],[50,39],[48,14]];
const CC = ['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];
const EC = ['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];
const cmap = {}; const emap = {};
for (let j = 0; j < 8; j++) cmap[CC[j].split('').sort().join('')] = j;
for (let j = 0; j < 12; j++) emap[EC[j].split('').sort().join('')] = j;
export function fromFacelets(s) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const a = s[CF[i][0]]; const b = s[CF[i][1]]; const c = s[CF[i][2]];
    cp[i] = cmap[[a, b, c].sort().join('')];
    co[i] = (a === 'U' || a === 'D') ? 0 : (b === 'U' || b === 'D') ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]]; const b = s[EF[i][1]];
    ep[i] = emap[[a, b].sort().join('')];
    // Inverse of the kit's toFacelets: out[EF[i][eo[i]]] = EC[ep[i]][0].
    eo[i] = (a === EC[ep[i]][0]) ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// ---- coordinate move tables (built once at startup) ----
export let twistMove, flipMove, sliceMove, cpMove, epUMove, epMMove;
export function buildMoveTables() {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  cpMove = new Uint16Array(40320 * 18);
  epUMove = new Uint16Array(40320 * 18);
  epMMove = new Uint8Array(24 * 18);
  const co = new Array(8); const eo = new Array(12);
  const cp = new Array(8); const ep = new Array(12);
  const mid = new Array(12);
  for (let t = 0; t < 2187; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + ((co[mv.cp[i]] + mv.co[i]) % 3);
      twistMove[t * 18 + m] = nt;
    }
  }
  for (let f = 0; f < 2048; f++) {
    flipToEo(f, eo);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + ((eo[mv.ep[i]] + mv.eo[i]) % 2);
      flipMove[f * 18 + m] = nf;
    }
  }
  for (let s = 0; s < 495; s++) {
    sliceToMid(s, mid);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const pos = [];
      for (let to = 0; to < 12; to++) if (mid[mv.ep[to]]) pos.push(to);
      sliceMove[s * 18 + m] = Cnk(pos[0], 1) + Cnk(pos[1], 2) + Cnk(pos[2], 3) + Cnk(pos[3], 4);
    }
  }

  const cp2 = new Array(8); const eu = new Array(8); const eu2 = new Array(8); const em = new Array(4);
  for (let c = 0; c < 40320; c++) {
    idxToPerm(c, 8, cp);
    for (const m of G1) {
      const mv = MOVES[m];
      for (let to = 0; to < 8; to++) cp2[to] = cp[mv.cp[to]];
      cpMove[c * 18 + m] = permToIdx(cp2, 8);
    }
  }
  for (let e = 0; e < 40320; e++) {
    idxToPerm(e, 8, eu);
    for (const m of G1) {
      const mv = MOVES[m];
      for (let to = 0; to < 8; to++) eu2[to] = eu[mv.ep[to]];
      epUMove[e * 18 + m] = permToIdx(eu2, 8);
    }
  }
  for (let e = 0; e < 24; e++) {
    idxToPerm(e, 4, em);
    for (const m of G1) {
      const mv = MOVES[m];
      const nm = [0, 0, 0, 0];
      for (let to = 0; to < 4; to++) nm[to] = em[mv.ep[to + 8] - 8];
      epMMove[e * 18 + m] = permToIdx(nm, 4);
    }
  }
}

// ---- pruning tables (BFS distances, 255 = unreached) ----
export let pTS, pFS, pCPEPM, pEPU, pTF;
function bfs(n, moves, next, out, start) {
  out.fill(255);
  out[start] = 0;
  let head = 0; let tail = 1;
  const q = new Int32Array(n);
  q[0] = start;
  let done = 1;
  while (head < tail) {
    const s = q[head++];
    const d = out[s] + 1;
    for (const m of moves) {
      const ns = next(s, m);
      if (out[ns] === 255) {
        out[ns] = d;
        q[tail++] = ns;
        if (++done === n) return;
      }
    }
  }
}
export function buildPruning() {
  pTS = new Uint8Array(2187 * 495);
  bfs(2187 * 495, [...Array(18).keys()],
    (s, m) => twistMove[((s / 495) | 0) * 18 + m] * 495 + sliceMove[(s % 495) * 18 + m], pTS, SLICE_SOLVED);
  pFS = new Uint8Array(2048 * 495);
  bfs(2048 * 495, [...Array(18).keys()],
    (s, m) => flipMove[((s / 495) | 0) * 18 + m] * 495 + sliceMove[(s % 495) * 18 + m], pFS, SLICE_SOLVED);
  pCPEPM = new Uint8Array(40320 * 24);
  bfs(40320 * 24, G1,
    (s, m) => cpMove[((s / 24) | 0) * 18 + m] * 24 + epMMove[(s % 24) * 18 + m], pCPEPM, 0);
  pEPU = new Uint8Array(40320);
  bfs(40320, G1, (s, m) => epUMove[s * 18 + m], pEPU, 0);
  // (twist, flip) joint table: tightens phase-1 pruning a lot.
  pTF = new Uint8Array(2187 * 2048);
  pTF.fill(255);
  pTF[0] = 0;
  const q = new Int32Array(2187 * 2048);
  let head = 0; let tail = 1; let done = 1;
  q[0] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = pTF[s] + 1;
    const tw = (s / 2048) | 0; const fl = s % 2048;
    for (let m = 0; m < 18; m++) {
      const ns = twistMove[tw * 18 + m] * 2048 + flipMove[fl * 18 + m];
      if (pTF[ns] === 255) {
        pTF[ns] = d;
        q[tail++] = ns;
        if (++done === 2187 * 2048) { head = tail; break; }
      }
    }
  }
}

// ---- search (node-budgeted, deterministic) ----
export let NODE_BUDGET = 6000000;
export let nodes = 0;
export let dbgG1 = 0; export let dbgP2ok = 0;
export let n1 = 0; export let n2 = 0;
let p2leafStart = 0; let p2abort = false;
let LEAF_CAP = 3000;
export function setLeafCap(v) { LEAF_CAP = v; }
let stopOnImprove = false; let abortFlag = false;
export function setStopOnImprove(v) { stopOnImprove = v; }
let bestLen = 99;
let bestMoves = [];
const p1path = new Array(13);
const p2path = new Array(22);
const INV = [];
for (let m = 0; m < 18; m++) { const p = m % 3; INV.push(((m / 3) | 0) * 3 + (p === 1 ? 1 : 2 - p)); }
function isOpp(a, b) { return (a + 3) % 6 === b; }
let T = 0; let F = 0; let S = 0;
let CP = [0,1,2,3,4,5,6,7]; let CPb = [0,1,2,3,4,5,6,7];
let EP = [0,1,2,3,4,5,6,7,8,9,10,11]; let EPb = [0,1,2,3,4,5,6,7,8,9,10,11];
function applyArr(m) {
  const mv = MOVES[m];
  for (let i = 0; i < 8; i++) CPb[i] = CP[mv.cp[i]];
  const t = CP; CP = CPb; CPb = t;
  for (let i = 0; i < 12; i++) EPb[i] = EP[mv.ep[i]];
  const u = EP; EP = EPb; EPb = u;
}
function dfs2(cp, eu, em, depth, maxD, prevFace) {
  nodes++; n2++;
  if (p2abort) return -1;
  if (nodes - p2leafStart > LEAF_CAP) { p2abort = true; return -1; }
  if (cp === 0 && eu === 0 && em === 0) return depth;
  if (depth === maxD) return -1;
  const pr = pCPEPM[cp * 24 + em] > pEPU[eu] ? pCPEPM[cp * 24 + em] : pEPU[eu];
  if (depth + pr > maxD) return -1;
  for (const m of G1) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && isOpp(f, prevFace) && f < prevFace) continue;
    const cp2 = cpMove[cp * 18 + m]; const eu2 = epUMove[eu * 18 + m]; const em2 = epMMove[em * 18 + m];
    const pr2 = pCPEPM[cp2 * 24 + em2] > pEPU[eu2] ? pCPEPM[cp2 * 24 + em2] : pEPU[eu2];
    if (depth + 1 + pr2 > maxD) continue;
    p2path[depth] = m;
    const r = dfs2(cp2, eu2, em2, depth + 1, maxD, f);
    if (r >= 0) return r;
    if (nodes > NODE_BUDGET) return -1;
  }
  return -1;
}
function solvePhase2(cp0, eu0, em0, maxD2) {
  const lb = pCPEPM[cp0 * 24 + em0] > pEPU[eu0] ? pCPEPM[cp0 * 24 + em0] : pEPU[eu0];
  if (lb > maxD2) return null;
  p2leafStart = nodes; p2abort = false;
  for (let d = lb; d <= maxD2; d++) {
    if (nodes > NODE_BUDGET) return null;
    const r = dfs2(cp0, eu0, em0, 0, d, -1);
    if (r >= 0) return p2path.slice(0, r);
    if (p2abort) return null;
  }
  return null;
}

function dfs1(depth, maxD1, prevFace) {
  nodes++; n1++;
  if (nodes > NODE_BUDGET || abortFlag) return;
  if (T === 0 && F === 0 && S === SLICE_SOLVED) {
    dbgG1++;
    if (depth < bestLen) {
      const cpIdx = permToIdx(CP, 8);
      const euA = new Array(8); const emA = new Array(4);
      for (let i = 0; i < 8; i++) euA[i] = EP[i];
      for (let i = 0; i < 4; i++) emA[i] = EP[i + 8] - 8;
      const s2 = solvePhase2(cpIdx, permToIdx(euA, 8), permToIdx(emA, 4), bestLen - 1 - depth);
      if (s2) { dbgP2ok++; bestLen = depth + s2.length; bestMoves = p1path.slice(0, depth).concat(s2); if (stopOnImprove) abortFlag = true; }
    }
  }
  if (depth === maxD1) return;
  let pr = pTS[T * 495 + S];
  const pf = pFS[F * 495 + S]; if (pf > pr) pr = pf;
  const pt = pTF[T * 2048 + F]; if (pt > pr) pr = pt;
  if (depth + pr > maxD1) return;
  if (depth + pr >= bestLen) return;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && isOpp(f, prevFace) && f < prevFace) continue;
    const t2 = twistMove[T * 18 + m]; const f2 = flipMove[F * 18 + m]; const s2 = sliceMove[S * 18 + m];
    let pr2 = pTS[t2 * 495 + s2];
    const pf2 = pFS[f2 * 495 + s2]; if (pf2 > pr2) pr2 = pf2;
    const pt2 = pTF[t2 * 2048 + f2]; if (pt2 > pr2) pr2 = pt2;
    if (depth + 1 + pr2 > maxD1) continue;
    if (depth + 1 + pr2 >= bestLen) continue;
    const oT = T; const oF = F; const oS = S;
    T = t2; F = f2; S = s2;
    applyArr(m);
    p1path[depth] = m;
    dfs1(depth + 1, maxD1, f);
    applyArr(INV[m]);
    T = oT; F = oF; S = oS;
    if (nodes > NODE_BUDGET || abortFlag) return;
  }
}
export let MAXD1 = 12;
export function setMaxD1(v) { MAXD1 = v; }
export function solveCube(facelets, par, budget, seedLen, seedMoves) {
  const st = fromFacelets(facelets);
  T = twistOf(st.co); F = flipOf(st.eo); S = sliceOf(st.ep);
  CP = st.cp.slice(); EP = st.ep.slice();
  bestLen = seedLen || 99; bestMoves = seedMoves ? seedMoves.slice() : [];
  nodes = 0; NODE_BUDGET = budget; abortFlag = false;
  let lb1 = pTS[T * 495 + S];
  const pf0 = pFS[F * 495 + S]; if (pf0 > lb1) lb1 = pf0;
  const pt0 = pTF[T * 2048 + F]; if (pt0 > lb1) lb1 = pt0;
  for (let d1 = lb1; d1 <= MAXD1; d1++) {
    if (d1 >= bestLen) break;
    dfs1(0, d1, -1);
    if (bestLen <= par) break;
    if (nodes > NODE_BUDGET || abortFlag) break;
  }
  return bestMoves;
}
export function initTables() { buildMoveTables(); buildPruning(); }
