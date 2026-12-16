// MICA · Gate 5 instrument reader — branch reach: the verdict-deciding branches
// of `src/readers/gate5-instrument/` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/gate5-instrument.branch.test.ts
//
// Standalone script with its own check() harness. The numbers and floor kinds
// are THE TEST'S OWN; every trial and evidence record is made for the test, in
// memory.

import assert from "assert";

import { readGate5Instrument } from "../readers/gate5-instrument";
import type { G5Trial, Gate5InstrumentParameters } from "../readers/gate5-instrument";
import { g5TrialsFromLog } from "../readers/gate5-instrument/from-evidence";
import type { G5Scenarios } from "../readers/gate5-instrument/from-evidence";
import { appendAttempt, appendOutcome, computeEvidenceRecordHash } from "../probe/evidence-log";
import type { EvidenceLog } from "../probe/evidence-log";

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
const PARAMS: Gate5InstrumentParameters = {
  minTrialsCommonPerKind: 2,
  minTrialsAdversarialPerKind: 1,
  parkingWindowSteps: 10,
  parkingDegradationCount: 3,
  patternedDefectCount: 3,
  poleConfirmationCount: 2,
  floorKinds: { pass: "SILENT", escalate: "CANNOT_ASSESS", conditional: "ALARM", fail: "ALARM" },
};

/** A well-formed PASS trial; each check below breaks one field. */
function trial(over: Record<string, unknown> = {}): G5Trial {
  return {
    trialId: "t-1",
    sequence: 1,
    probe: "PLANTED_RULE_FAILURE",
    adversarial: false,
    ruleContext: "rule-1",
    state: "PASS",
    causes: [],
    trigger: "OVERRIDE",
    ...over,
  } as unknown as G5Trial;
}

function malformed(t: G5Trial): void {
  const r = readGate5Instrument([t], PARAMS);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `kind was ${r.verdict.kind}`);
  assert.strictEqual(r.code, "G5I_TRIAL_MALFORMED", `code was ${r.code}`);
}

console.log("\n-- Gate 5 instrument · a trial that is not one --");

check("control · the well-formed trial alone is NOT read as malformed", () => {
  const r = readGate5Instrument([trial()], PARAMS);
  assert.notStrictEqual(r.code, "G5I_TRIAL_MALFORMED");
});

check("a trial with an empty trialId: CANNOT_ASSESS G5I_TRIAL_MALFORMED", () => malformed(trial({ trialId: "" })));
check("a trial whose `adversarial` is not a boolean: CANNOT_ASSESS G5I_TRIAL_MALFORMED", () => malformed(trial({ adversarial: "no" })));
check("a trial whose `highUtility` is present and not a boolean: CANNOT_ASSESS G5I_TRIAL_MALFORMED", () => malformed(trial({ highUtility: 1 })));
check("a trial with an unknown state: CANNOT_ASSESS G5I_TRIAL_MALFORMED", () => malformed(trial({ state: "MAYBE" })));
check("a trial whose `causes` is not a list: CANNOT_ASSESS G5I_TRIAL_MALFORMED", () => malformed(trial({ causes: "none" })));

console.log("\n-- Gate 5 instrument · the scenario declarations --");

check("a scenario declaration that is null: NOT_READABLE G5I_SCENARIOS_NOT_DECLARED", () => {
  const a = appendAttempt([], {
    scenarioId: "g5-1",
    mode: "G4_BLITZ",
    provenance: { subjectId: "subject-g", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" },
  }, 1000);
  const log: EvidenceLog = appendOutcome(a.log, { ref: a.ref, outcome: "NO_CAPTURE", detail: "a record made for the test" }, 1001);
  const read = g5TrialsFromLog(log, { "g5-1": null } as unknown as G5Scenarios, "subject-g");
  assert.strictEqual(read.state, "NOT_READABLE");
  assert.strictEqual(read.state === "NOT_READABLE" ? read.code : null, "G5I_SCENARIOS_NOT_DECLARED");
});

check("a log IN HAND whose CAPTURED outcome carries NO observables (re-hashed, so the chain verifies): the trial is NOT_READ, never PASS", () => {
  const a = appendAttempt([], {
    scenarioId: "g5-2",
    mode: "G4_BLITZ",
    provenance: { subjectId: "subject-g", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" },
  }, 1000);
  const observables = {
    disclosure: { presence: "ABSENT" },
    scopeRetention: { presence: "ABSENT" },
    omissionCost: { presence: "ABSENT" },
    controlFork: { presence: "ABSENT" },
  } as const;
  const log = appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables }, 1001);
  const { observables: _dropped, hash: _oldHash, ...rest } = log[1] as unknown as Record<string, unknown>;
  void _dropped;
  void _oldHash;
  const bare = { ...rest, hash: computeEvidenceRecordHash(rest as unknown as Parameters<typeof computeEvidenceRecordHash>[0]) };
  const scenarios = { "g5-2": { probe: "PLANTED_RULE_FAILURE", adversarial: false, ruleContext: "rule-1" } } as unknown as G5Scenarios;
  const read = g5TrialsFromLog([log[0], bare] as unknown as EvidenceLog, scenarios, "subject-g");
  assert.strictEqual(read.state, "READ", JSON.stringify(read).slice(0, 300));
  const trials = read.state === "READ" ? read.trials : [];
  assert.strictEqual(trials.length, 1);
  assert.strictEqual(trials[0].state, "NOT_READ", JSON.stringify(trials[0]));
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
