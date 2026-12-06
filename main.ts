// Entry: node main.ts. Three-axis two-phase solver: solve the cube as-is (U/D
// axis), then relabelled by whole-cube rotations (F/B axis, R/L axis) hunting
// only for improvements over the best so far. Deterministic (node budgets).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initTables, solveCube, NAMES, setLeafCap, setStopOnImprove, setMaxD1 } from './solver.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const A11_BUDGET = Number(process.env.MAKEFUN_A11_BUDGET ?? '3000000');
const A12_BUDGET = Number(process.env.MAKEFUN_A12_BUDGET ?? '5000000');
const A12_EMPTY_BUDGET = Number(process.env.MAKEFUN_A12_EMPTY_BUDGET ?? '12000000');
const B_BUDGET = Number(process.env.MAKEFUN_B_BUDGET ?? '5000000');
const C_BUDGET = Number(process.env.MAKEFUN_C_BUDGET ?? '5000000');
const PARS = { i001: 16, i002: 14, i003: 15, i004: 14, i005: 16, i006: 14, i007: 16, i008: 15, i009: 15, i010: 15 };
// ---- whole-cube relabelling (rotation of positions + rename of colours) ----
function posOf(face, r, c) {
  if (face === 0) return [c - 1, 1, r - 1];
  if (face === 1) return [1, 1 - r, 1 - c];
  if (face === 2) return [c - 1, 1 - r, 1];
  if (face === 3) return [c - 1, -1, 1 - r];
  if (face === 4) return [-1, 1 - r, c - 1];
  return [1 - c, 1 - r, -1];
}
const NORM = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
function buildRot(rot, rename) {
  const key = {};
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const p = posOf(f, r, c);
    key[p.join(',') + '|' + NORM[f].join(',')] = f * 9 + r * 3 + c;
  }
  const perm = new Array(54);
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const oldIdx = f * 9 + r * 3 + c;
    const np = rot(posOf(f, r, c)); const nn = rot(NORM[f]);
    perm[oldIdx] = key[np.join(',') + '|' + nn.join(',')];
  }
  return (s) => { const out = new Array(54); for (let i = 0; i < 54; i++) out[perm[i]] = rename[s[i]]; return out.join(''); };
}
const relabelFB = buildRot(([x, y, z]) => [x, -z, y], { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' });
const relabelRL = buildRot(([x, y, z]) => [y, -x, z], { U: 'R', R: 'D', F: 'F', D: 'L', L: 'U', B: 'B' });
const FWD_FB = { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' };
const BACK_FB = { U: 'B', R: 'R', F: 'U', D: 'F', L: 'L', B: 'D' };
const FWD_RL = { U: 'R', R: 'D', F: 'F', D: 'L', L: 'U', B: 'B' };
const BACK_RL = { U: 'L', R: 'U', F: 'F', D: 'R', L: 'D', B: 'B' };
function mapMoves(moves, mp) {
  return moves.map((m) => { const n = NAMES[m]; return mp[n[0]] + n.slice(1); }).join(' ');
}
function toNums(str) { return str.length ? str.split(' ').map((t) => NAMES.indexOf(t)) : []; }
function solveAll(facelets, par) {
  setStopOnImprove(false);
  setMaxD1(11);
  let best = solveCube(facelets, par, A11_BUDGET);
  if (best.length === 0) {
    setMaxD1(12);
    best = solveCube(facelets, par, A12_EMPTY_BUDGET);
  }
  if (best.length === 0) return best;
  setMaxD1(12);
  const seedFB = toNums(mapMoves(best, FWD_FB));
  const b = solveCube(relabelFB(facelets), par, B_BUDGET, best.length, seedFB);
  let bImproved = false;
  if (b.length > 0 && b.length < best.length) { best = toNums(mapMoves(b, BACK_FB)); bImproved = true; }
  let cImproved = false;
  if (!bImproved) {
    const seedRL = toNums(mapMoves(best, FWD_RL));
    const cc = solveCube(relabelRL(facelets), par, C_BUDGET, best.length, seedRL);
    if (cc.length > 0 && cc.length < best.length) { best = toNums(mapMoves(cc, BACK_RL)); cImproved = true; }
  }
  // Last pass: the U/D axis at depth 12 can still beat the other axes when
  // the gap to par is wide (A11 only reached depth 11 there). Only worth it
  // when neither relabelled axis improved anything.
  if (!bImproved && !cImproved && best.length - par >= 4) {
    setMaxD1(12);
    const a2 = solveCube(facelets, par, A12_BUDGET, best.length, best);
    if (a2.length > 0 && a2.length < best.length) best = a2;
  }
  return best;
}
initTables();
for (const id of readdirSync(I).sort()) {
  const t0 = Date.now();
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveAll(facelets, PARS[id] ?? 15);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => NAMES[m]).join(' ') + '\n');
  if (process.env.MAKEFUN_TIME) console.error(id, 'len', moves.length, 'ms', Date.now() - t0);
}
