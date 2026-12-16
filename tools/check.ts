#!/usr/bin/env node
// ── MICA · check — the type-check and a small selection of the suite, for a newcomer ──
//
//   npm run check
//
// Green means: the tree type-checks and the selected files pass. The whole suite is `npm run test:mica`.
import { spawnSync } from "child_process";
import { readFileSync } from "fs";
import { join, resolve } from "path";

import { chainTestFiles, CHAIN_SCRIPT } from "./suite-protocol";

const REPO_ROOT = resolve(__dirname, "..");

/** The pins, the decision, each gate's reader, the two first sensors, the clerk, and the demo. */
export const SELECTION: readonly string[] = [
  "src/core-door/core-door.test.ts",
  "src/mica/chokepoint/chokepoint.test.ts",
  "src/mica/gate1-scope/gate1-scope.test.ts",
  "src/mica/gate2-direction/gate2-direction.test.ts",
  "src/mica/gate4-sunset/gate4-sunset.test.ts",
  "src/mica/gate5-adaptive/gate5-adaptive.test.ts",
  "src/mica/eng.test.ts",
  "src/mica/sig.test.ts",
  "src/clerk/clerk.test.ts",
  "tools/demo/demo.test.ts",
];

/** The checks that fail in this tree today (LIMITS.md, "Tests expected to fail"). Their files are not selected. */
export const KNOWN_REDS: readonly { readonly file: string; readonly checks: string }[] = [
  { file: "src/probe/evidence-log.test.ts", checks: "EV-FIX-H3" },
  { file: "tools/ticket-preflight/preflight.test.ts", checks: "PF-G2, PF-G15" },
];

export function intro(suiteSize: number): string[] {
  return [
    `A selection: ${String(SELECTION.length)} of the ${String(suiteSize)} test files, after the type-check. The full suite: npm run test:mica`,
    "Left out, because they fail today (LIMITS.md):",
    ...KNOWN_REDS.map((k) => `  ${k.file}  ${k.checks}`),
  ];
}

export interface Step {
  readonly name: string;
  readonly code: number | null;
}

export function outcome(steps: readonly Step[]): { readonly exit: 0 | 1; readonly line: string } {
  const bad = steps.filter((s) => s.code !== 0);
  if (steps.length === 0) return { exit: 1, line: "RED: nothing ran" };
  if (bad.length > 0) return { exit: 1, line: `RED: ${bad.map((s) => `${s.name} (exit ${String(s.code)})`).join(", ")}` };
  return { exit: 0, line: `GREEN: the type-check and the selection of ${String(steps.length - 1)} test files pass` };
}

function main(): number {
  const suite = chainTestFiles(JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).scripts[CHAIN_SCRIPT], REPO_ROOT);
  for (const line of intro(suite.length)) console.log(line);
  console.log("");
  const steps: Step[] = [];
  const run = (name: string, args: string[]): void => {
    const r = spawnSync(process.execPath, args, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    steps.push({ name, code: r.status });
    console.log(`  ${r.status === 0 ? "ok  " : "FAIL"}  ${name}`);
    if (r.status !== 0) console.log(`${r.stdout ?? ""}${r.stderr ?? ""}`);
  };
  run("type-check", [join(REPO_ROOT, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.typecheck.json"]);
  for (const file of SELECTION) run(file, [join(REPO_ROOT, "node_modules/ts-node/dist/bin.js"), file]);
  const end = outcome(steps);
  console.log(`\n${end.line}`);
  return end.exit;
}

if (require.main === module) process.exitCode = main();
