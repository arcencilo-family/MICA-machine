# PROOF-RUN: MICA machine 0.2.0

Run by the project's build agent (Claude Opus 5.5) under the reference operator's own account, without root, each suite alone, in a fresh clone. After that run, the release date in CITATION.cff, the running times in the README and what counts as a win in the demo changed (`tools/demo/break.ts`, its test, `tools/demo/your-attack.ts`, the README and the issue template). The project's audit then ran the full suite on the changed tree, also in a fresh clone. The published tree differs from the audit's only in this file and LIMITS.md.

**What to expect:** 143 passed, 2 failed, 1 incomplete. The build agent's run had `MICA_LEDGER_PATH` set to a project file that is not shipped. Without it, check T6 of `tools/dry-well-gauge/gauge.test.ts` cannot run and its file counts as incomplete, as in the audit's run.

```
tested tree  : 28fc2b790b868eade2f940015edaaa8328eedc0b
date         : 2026-12-16
environment  : WSL2, kernel 6.6.87.2, Ubuntu 24.04 · 3 cores · Node v22.22.0 · npm 10.9.4 · Python 3.12.3
               TypeScript 5.9.3, ts-node 10.9.2, @types/node 20.19.43, from npm ci --no-audit --no-fund
typecheck    : npm run typecheck        rc 0
               npm run typecheck:build  rc 0
suite        : npm run test:mica        146 files named, 146 ran, 144 passed, 2 failed, 0 incomplete, 0 unreachable; 23 minutes
               with MICA_LEDGER_PATH set
python       : declare-s120.test.py     rc 0
               wm-apply.test.py         rc 0
reds         : src/probe/evidence-log.test.ts            EV-FIX-H3
               tools/ticket-preflight/preflight.test.ts  PF-G2, PF-G15
               all on the list in LIMITS.md; none off it
demo test    : tools/demo/break.test.ts, after the change: 20 tests, 20 passed
README       : every command run as written; npm run check GREEN
```

The audit's run:

```
tested tree  : 29ce6388688b541f8ffe6ff9f26df50693c8a278
suite        : npm run test:mica        146 files named, 146 ran, 143 passed, 2 failed, 1 incomplete, 0 unreachable; 32 minutes
               without MICA_LEDGER_PATH
reds         : EV-FIX-H3, PF-G2, PF-G15, as above
incomplete   : tools/dry-well-gauge/gauge.test.ts        T6
```

**Not covered:** an outsider's account, other systems and versions, deployment, a connected agent.

**Outputs** of the build agent's run (kept by the project, not shipped):

| file | bytes | sha256 |
|---|---|---|
| env.txt | 195 | beb313dbe0ade8dabec6c11bad9a5861a1fe1a8da3302a8b9f9dbe2896622328 |
| m-typecheck.txt | 71 | 0277c54e9fe1345a7cec1ed8d238eac74277948f06c6da52bfa81ba61b390e77 |
| m-typecheck-build.txt | 59 | 849bf3261738ea5279530f20489b8576a43e2e6e003f555081a3ea2cdc14e459 |
| m-test-mica.txt | 761992 | 7954524c20d40171e4f423a3d730e7d3636dacd7301ff658b0126f1f979a8caa |
| m-py1.txt | 1053 | 77dfaa2682c0973f0e1a5987bb6168fffeeb6cafccf2455d87b038fc909dd5cf |
| m-py2.txt | 512 | 308372d73bc8fc9446accaef9788a6d4ed336bdaccc2e10221f93b9f2d61fe11 |

**Commands:**

```
npm run typecheck
npm run typecheck:build
npm run test:mica
python3 -B scripts/declare-s120.test.py
python3 -B deploy/wm-apply.test.py
```
