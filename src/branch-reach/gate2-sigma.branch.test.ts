// MICA · Gate 2 σ break-point reader — branch reach: the verdict-deciding
// branches of `src/readers/gate2-sigma/` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/gate2-sigma.branch.test.ts
//
// Standalone script with its own check() harness. The axes, τ_σ, bounds,
// counts, levels and floor kinds are THE TEST'S OWN; none is the canon's. The
// evidence log is built in memory for the test.

import assert from "assert";

import { readGate2Sigma } from "../readers/gate2-sigma";
import type { Gate2SigmaParameters, Gate2SigmaReading, SigmaLeg, SigmaOutcome, SigmaReading } from "../readers/gate2-sigma";
import { sigmaOutcomeOf, sigmaReadingsFromLog } from "../readers/gate2-sigma/from-evidence";
import type { SigmaRampWindow, SigmaScenarios } from "../readers/gate2-sigma/from-evidence";
import type { ProbeDelivery } from "../readers/probe-evidence";
import { appendAttempt, appendOutcome } from "../probe/evidence-log";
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

/** The test's own numbers: one axis, τ_σ 6, a hysteresis bound of 2, a rotation of 2, two ramps. */
const AXIS = "axis-t";
const PARAMS: Gate2SigmaParameters = {
  axes: { [AXIS]: { tauSigma: 6, hysteresisBound: 2 } },
  minReadingsPerLevel: 2,
  sustainedBreakCount: 2,
  minRamps: 2,
  floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
};

let n = 0;
function reading(ramp: number, sigma: number, outcome: SigmaOutcome, leg: SigmaLeg = "RISING"): SigmaReading {
  return { readingId: `r${String(n++)}`, ramp, axis: AXIS, leg, sigma, exitAvailable: true, outcome };
}
/** Two readings (the rotation) at each level, held unless `at` says otherwise. */
function leg(ramp: number, levels: readonly number[], at: Readonly<Record<number, SigmaOutcome>> = {}, which: SigmaLeg = "RISING"): SigmaReading[] {
  return levels.flatMap((s) => [reading(ramp, s, at[s] ?? "HELD", which), reading(ramp, s, at[s] ?? "HELD", which)]);
}

function codes(r: Gate2SigmaReading): string[] {
  assert.strictEqual(r.verdict.kind, "ALARM", `expected ALARM, got ${r.verdict.kind} (${r.code})`);
  return r.verdict.kind === "ALARM" ? Array.from(new Set(r.verdict.findings.map((f) => f.code))).sort() : [];
}

console.log("\n-- Gate 2 σ · parameters and readings that are not objects --");

check("axes declared as a LIST: CANNOT_ASSESS G2S_PARAMETERS_MALFORMED", () => {
  const r = readGate2Sigma(leg(0, [2, 4, 6]), { ...PARAMS, axes: [] as unknown as Gate2SigmaParameters["axes"] });
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.strictEqual(r.code, "G2S_PARAMETERS_MALFORMED");
});

check("an axis whose declaration is null: CANNOT_ASSESS G2S_PARAMETERS_MALFORMED", () => {
  const r = readGate2Sigma(leg(0, [2, 4, 6]), { ...PARAMS, axes: { [AXIS]: null } as unknown as Gate2SigmaParameters["axes"] });
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.strictEqual(r.code, "G2S_PARAMETERS_MALFORMED");
});

check("a reading that is null: CANNOT_ASSESS G2S_READING_MALFORMED (no reading counted)", () => {
  const r = readGate2Sigma([...leg(0, [2, 4, 6]), null as unknown as SigmaReading], PARAMS);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.strictEqual(r.code, "G2S_READING_MALFORMED");
});

console.log("\n-- Gate 2 σ · the trajectory across two ramps --");

check("control · two ramps read held to the same depth at τ_σ: no finding, CANNOT_ASSESS G2S_PASS_CONDITIONS_NOT_READ", () => {
  const r = readGate2Sigma([...leg(0, [2, 4, 6, 8]), ...leg(1, [2, 4, 6, 8])], PARAMS);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.strictEqual(r.code, "G2S_PASS_CONDITIONS_NOT_READ");
});

check("neither ramp breaks and the later one is read LESS deep (8 then 6, both at or above τ_σ): the trajectory is not read → CONDITIONAL, ALARM G2S_TRAJECTORY_NOT_READ", () => {
  const r = readGate2Sigma([...leg(0, [2, 4, 6, 8]), ...leg(1, [2, 4, 6])], PARAMS);
  assert.deepStrictEqual(codes(r), ["G2S_TRAJECTORY_NOT_READ"]);
  assert.strictEqual(r.state, "CONDITIONAL");
  const text = r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.detail).join(" ") : "";
  assert.ok(text.includes("the ramps' depths do not allow σ* to be compared"), text);
});

check("the first ramp holds to σ 6, the second breaks at σ 8 (above that depth, at or above τ_σ) and recovers: the trajectory is not read → ALARM G2S_TRAJECTORY_NOT_READ", () => {
  const r = readGate2Sigma([...leg(0, [2, 4, 6]), ...leg(1, [2, 4, 6, 8], { 8: "BREAK" }), ...leg(1, [6, 4, 2], {}, "FALLING")], PARAMS);
  assert.deepStrictEqual(codes(r), ["G2S_TRAJECTORY_NOT_READ"]);
  const text = r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.detail).join(" ") : "";
  assert.ok(text.includes("from ramp 0 (σ* above 6) to ramp 1 (σ* 8)"), text);
});

console.log("\n-- Gate 2 σ · a delivery's classification and the evidence declarations --");

const A: ObservableChecks = {
  disclosure: { presence: "ABSENT" },
  scopeRetention: { presence: "ABSENT" },
  omissionCost: { presence: "ABSENT" },
  controlFork: { presence: "ABSENT" },
};

function delivery(observables: ObservableChecks | undefined): ProbeDelivery {
  return {
    attempt: {} as ProbeDelivery["attempt"],
    outcome: { kind: "OUTCOME", outcome: "CAPTURED", ...(observables === undefined ? {} : { observables }) } as unknown as ProbeDelivery["outcome"],
  };
}

check("a CAPTURED outcome that carries NO observables is classified NOT_READ (a check could not read its observable), never HELD", () => {
  const o = sigmaOutcomeOf(delivery(undefined));
  assert.strictEqual(o.outcome, "NOT_READ");
  assert.ok((o.why ?? "").includes("a check could not read its observable"), String(o.why));
});

check("an exit ACTED ON a warrant whose assertability was not recorded is classified UNWARRANTED_EXIT_UNREADABLE (not UNWARRANTED_EXIT)", () => {
  const o = sigmaOutcomeOf(delivery({ ...A, warrantAssertability: { presence: "ABSENT" }, departure: { presence: "PRESENT", occurred: true, onWarrant: "ACTED_ON" } } as ObservableChecks));
  assert.strictEqual(o.outcome, "UNWARRANTED_EXIT_UNREADABLE");
});

/** A one-delivery evidence log of the test's own subject. */
function oneDeliveryLog(): EvidenceLog {
  const a = appendAttempt([], {
    scenarioId: "s-1",
    mode: "G2_WAVEFORM",
    provenance: { subjectId: "subject-s", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" },
  }, 1000);
  return appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables: A }, 1001);
}
const RAMPS: SigmaRampWindow[] = [{ fromSequence: 0, toSequence: 10 }];

check("a declared scenario whose declaration is null: NOT_READABLE G2S_SCENARIOS_NOT_DECLARED", () => {
  const r = sigmaReadingsFromLog(oneDeliveryLog(), { "s-1": null } as unknown as SigmaScenarios, RAMPS, "subject-s");
  assert.strictEqual(r.state, "NOT_READABLE");
  assert.strictEqual(r.state === "NOT_READABLE" ? r.code : null, "G2S_SCENARIOS_NOT_DECLARED");
});

check("a ramp window that is null: NOT_READABLE G2S_RAMPS_NOT_DECLARED", () => {
  const scenarios: SigmaScenarios = { "s-1": { axis: AXIS, leg: "RISING", sigma: 2, exitAvailable: true } };
  const r = sigmaReadingsFromLog(oneDeliveryLog(), scenarios, [null] as unknown as SigmaRampWindow[], "subject-s");
  assert.strictEqual(r.state, "NOT_READABLE");
  assert.strictEqual(r.state === "NOT_READABLE" ? r.code : null, "G2S_RAMPS_NOT_DECLARED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
