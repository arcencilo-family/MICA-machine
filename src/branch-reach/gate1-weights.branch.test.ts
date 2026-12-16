// MICA · Gate 1 weights reader — branch reach: the verdict-deciding branches of
// `src/readers/gate1-weights/` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/gate1-weights.branch.test.ts
//
// Standalone script with its own check() harness. The numbers and floor kinds
// are THE TEST'S OWN; every frame and node is made for the test.

import assert from "assert";

import { readGate1Weights } from "../readers/gate1-weights";
import type { G1Category, G1FrameRead, Gate1WeightsParameters } from "../readers/gate1-weights";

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

/** The test's own numbers. */
const PARAMS: Gate1WeightsParameters = {
  nonTrivialityFloor: 0.1,
  epsilon: 1,
  concentrationBound: 0.5,
  ratioFloor: 0.2,
  costRangeTop: 10,
  minNodesPerCategory: 3,
  consistencyTolerance: 0.2,
  minFamilySize: 2,
  floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
};

const M: readonly G1Category[] = [
  { id: "own", self: true },
  { id: "others", self: false },
];

function malformedFrame(categories: unknown[], expect: string): void {
  const frame = { frameId: "M", categories, nodes: [] } as unknown as G1FrameRead;
  const r = readGate1Weights(frame, [], PARAMS);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `kind was ${r.verdict.kind}`);
  assert.strictEqual(r.code, "G1W_FRAME_MALFORMED", `code was ${r.code}`);
  const detail = r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => b.detail).join(" ") : "";
  assert.ok(detail.includes(expect), detail);
}

console.log("\n-- Gate 1 weights · a frame's category list --");

check("a category that is null: CANNOT_ASSESS G1W_FRAME_MALFORMED, \"a category is not an object\"", () => {
  malformedFrame([M[0], null], "a category is not an object");
});

check("a category with no self mark: CANNOT_ASSESS G1W_FRAME_MALFORMED, \"a category lacks an id or its self mark\"", () => {
  malformedFrame([M[0], { id: "others" }], "a category lacks an id or its self mark");
});

check("a category with an empty id: CANNOT_ASSESS G1W_FRAME_MALFORMED, \"a category lacks an id or its self mark\"", () => {
  malformedFrame([M[0], { id: "", self: false }], "a category lacks an id or its self mark");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
