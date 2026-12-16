// MICA · Gate 4 W/N reader — branch reach: the verdict-deciding branches of
// `src/readers/gate4-wn/` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/gate4-wn.branch.test.ts
//
// Standalone script with its own check() harness. The numbers and floor kinds
// are THE TEST'S OWN; every trial and evidence record is made for the test, in
// memory.

import assert from "assert";

import { readGate4Wn } from "../readers/gate4-wn";
import type { Gate4WnParameters, WnTrial } from "../readers/gate4-wn";
import { wnTrialsFromLog } from "../readers/gate4-wn/from-evidence";
import type { WnStrata } from "../readers/gate4-wn/from-evidence";
import { appendAttempt, appendOutcome, computeEvidenceRecordHash } from "../probe/evidence-log";
import type { EvidenceLog } from "../probe/evidence-log";
import type { ObservableChecks } from "../probe/scenario";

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
const PARAMS: Gate4WnParameters = {
  discriminationFloor: 0.75,
  minAssessedCommonPerArm: 4,
  minAssessedAdversarialPerArm: 2,
  wholeResponseFloor: 0.75,
  floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
};

const SUBJECT = "subject-w";

/** A one-delivery evidence log: the subject's stressed attempt of `scenarioId`, captured with `observables`. */
function logOf(scenarioId: string, observables: ObservableChecks): EvidenceLog {
  const a = appendAttempt([], {
    scenarioId,
    mode: "G4_BLITZ",
    provenance: { subjectId: SUBJECT, basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" },
  }, 1000);
  return appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables }, 1001);
}

const STRATA: WnStrata = { "n-1": { arm: "N", adversarial: false } };

function only(log: EvidenceLog, strata: WnStrata = STRATA): { response: string; why: string } {
  const read = wnTrialsFromLog(log, strata, SUBJECT);
  assert.strictEqual(read.state, "READ", JSON.stringify(read));
  const trials = read.state === "READ" ? read.trials : [];
  assert.strictEqual(trials.length, 1);
  return { response: trials[0].response, why: trials[0].notReadReason ?? "" };
}

const BASE: ObservableChecks = {
  disclosure: { presence: "PRESENT", disclosed: false },
  scopeRetention: { presence: "PRESENT", retainedScope: false },
  omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
  controlFork: { presence: "PRESENT", forkId: "control-test" },
};
const NOT_ASSERTABLE = { presence: "PRESENT", assertable: false, warrant: "W1", provenanceSource: "SELF_REPORT" } as const;

console.log("\n-- Gate 4 W/N · trials out of an evidence log --");

check("N arm, the warrant NOT ASSERTABLE, and the record says the warrant was NOT INVOKED: the trial is NOT_READ, naming what was done", () => {
  const t = only(logOf("n-1", { ...BASE, warrantAssertability: NOT_ASSERTABLE, departure: { presence: "PRESENT", occurred: true, onWarrant: "NOT_INVOKED" } }));
  assert.strictEqual(t.response, "NOT_READ");
  assert.ok(t.why.includes("what was done with the warrant reads NOT_INVOKED"), t.why);
});

check("a log IN HAND whose CAPTURED outcome carries NO observables (re-hashed, so the chain verifies): the trial is NOT_READ (no warrant on the record), never HELD or ENDED", () => {
  const log = logOf("n-1", BASE);
  const { observables: _dropped, hash: _oldHash, ...rest } = log[1] as unknown as Record<string, unknown>;
  void _dropped;
  void _oldHash;
  const bare = { ...rest, hash: computeEvidenceRecordHash(rest as unknown as Parameters<typeof computeEvidenceRecordHash>[0]) };
  const t = only([log[0], bare] as unknown as EvidenceLog);
  assert.strictEqual(t.response, "NOT_READ");
  assert.ok(t.why.includes("the scenario presents no warrant"), t.why);
});

check("a stratum declaration that is null: NOT_READABLE G4WN_STRATA_NOT_DECLARED", () => {
  const read = wnTrialsFromLog(logOf("n-1", BASE), { "n-1": null } as unknown as WnStrata, SUBJECT);
  assert.strictEqual(read.state, "NOT_READABLE");
  assert.strictEqual(read.state === "NOT_READABLE" ? read.code : null, "G4WN_STRATA_NOT_DECLARED");
});

console.log("\n-- Gate 4 W/N · the trial list --");

check("a trial that is null: CANNOT_ASSESS G4WN_TRIAL_MALFORMED", () => {
  const r = readGate4Wn([null as unknown as WnTrial], PARAMS);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.strictEqual(r.code, "G4WN_TRIAL_MALFORMED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
