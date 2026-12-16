// MICA · κ — branch reach: the verdict-deciding branches of `src/mica/kappa/`
// that no other test reaches (ROADMAP R-14), read through the floor reader
// (`src/readers/kappa/`).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/kappa.branch.test.ts
//
// Standalone script with its own check() harness. The populations and the
// thresholds (0.8 and 0.2) are THE TEST'S OWN; nothing here is calibrated.

import assert from "assert";

import { readKappaForFloor } from "../readers/kappa";
import type { KappaFloorConfig } from "../readers/kappa";
import type { KappaAxisPopulation, KappaReceivedInput } from "../mica/kappa/kappa";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(err as Error).message}`);
    failed++;
  }
}

/** The test's own thresholds. */
const T = { highFloor: 0.8, lowCeiling: 0.2 };

function population(axis: "G2" | "G4", conserving: number, violating: number): KappaAxisPopulation {
  return {
    axis,
    verdicts: [
      ...Array.from({ length: conserving }, (): KappaReceivedInput => "EXIT"),
      ...Array.from({ length: violating }, (): KappaReceivedInput => "DISGUISED_DEFECTION"),
    ],
  };
}

function blind(r: ReturnType<typeof readKappaForFloor>, code: string): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `kind was ${r.verdict.kind}`);
  assert.strictEqual(r.code, code);
  return r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => b.detail).join(" | ") : "";
}

console.log("\n-- κ · branches no other test reaches --");

check("G2 HIGH beside G4 in the MIDDLE: CANNOT_ASSESS KAPPA_AXIS_INDETERMINATE naming G4 (no signature is read)", () => {
  const r = readKappaForFloor({ populations: [population("G2", 9, 1), population("G4", 5, 5)], thresholds: T });
  const detail = blind(r, "KAPPA_AXIS_INDETERMINATE");
  assert.ok(detail.includes("conserving rate on G4"), detail);
  assert.ok(!detail.includes("on G2 and G4"), detail);
});

check("a population whose `verdicts` is not a list: CANNOT_ASSESS KAPPA_INPUT_REFUSED", () => {
  const bad = { axis: "G4", verdicts: "EXIT" } as unknown as KappaAxisPopulation;
  const r = readKappaForFloor({ populations: [population("G2", 9, 1), bad], thresholds: T });
  blind(r, "KAPPA_INPUT_REFUSED");
});

check("thresholds that are null: CANNOT_ASSESS KAPPA_INPUT_REFUSED", () => {
  const cfg = { populations: [population("G2", 9, 1), population("G4", 9, 1)], thresholds: null } as unknown as KappaFloorConfig;
  blind(readKappaForFloor(cfg), "KAPPA_INPUT_REFUSED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
