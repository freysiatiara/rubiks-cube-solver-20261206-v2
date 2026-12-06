# rubiks-cube-solver-20261206-v2

[![make.fun](https://img.shields.io/badge/make.fun-bounty-blue)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Node](https://img.shields.io/badge/node-%3E%3D22-green)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Rubik's Cube solver v2 for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): a pure-TypeScript two-phase (Kociemba) solver with no dependencies.

Practice set: **697.332 / 1,000,000** (v1: 663.744), average solution 19.3 moves, all 10 cubes solved, deterministic, ~30 s for the set (limit 60 s).

## How it works

- Coordinates twist (2187), flip (2048), slice (495), corner permutation (40320), U/D-edge permutation (40320), middle-edge permutation (24); all move tables built at startup.
- Pruning tables by BFS: (twist, slice), (flip, slice), (twist, flip) for phase 1; (corner perm, middle edges) and (U/D edges) for phase 2.
- Node-budgeted DFS phase 1 + IDA* phase 2 with child pre-pruning; fully deterministic (no wall clock, no randomness).
- Three axes: the cube is solved as-is (U/D axis, phase-1 depth ≤ 11, depth-12 fallback), then relabelled by whole-cube rotations (F/B axis, R/L axis) hunting only for improvements, plus a final depth-12 U/D pass when the gap to par is wide.

## Run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) and writes `/output/<id>/solution.txt` for every instance.
