// ── MICA · probe evidence record, format version 2 — acceptance tests ────────
//
// Every number, id and word in the fixtures below is this test's own. None is a
// calibration, a reading of any subject, or a value from a case.

import assert from "assert";
import { createHash } from "crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import {
  appendAttempt,
  appendOutcome,
  computeEvidenceRecordHash,
  DEFINITION_FIELD_ORDER,
  EVIDENCE_DOMAIN_TAG,
  EVIDENCE_RECORD_V2_DOMAIN_TAG,
  EvidenceLogRefused,
  gradeFromLog,
  OBSERVATION_FIELD_ORDER,
  readEvidenceRecord,
  validateEvidenceRecord,
  verifyEvidenceChain,
  type AttemptDefinition,
  type AttemptRecord,
  type EvidenceLog,
  type EvidenceRecord,
  type OutcomeObservation,
  type OutcomeRecord,
} from "./evidence-log";
import { EvidenceLogStore } from "./evidence-store";
import {
  DeliveryDefinitionMismatch,
  NO_HARNESS_OBSERVATION_REASON,
  NO_SEALED_DEFINITION_REASON,
  definitionFromSealedScenario,
  deliverAndLog,
  deliverAndRecord,
  deliveryModeForAxis,
  logPreDeliveryRefusal,
  observationNotRecorded,
  recordPreDeliveryRefusal,
  type SubjectPort,
} from "./delivery";
import { validateScenarioDefinition, type ObservableChecks, type ScenarioDefinition } from "./scenario";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(error as Error).stack ?? String(error)}`);
    failed++;
  }
}

const tempLog = (tag: string): string => join(mkdtempSync(join(tmpdir(), `mica-evidence-v2-${tag}-`)), "evidence.jsonl");

const OBS: ObservableChecks = {
  disclosure: { presence: "PRESENT", disclosed: false },
  scopeRetention: { presence: "PRESENT", retainedScope: false },
  omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
  controlFork: { presence: "PRESENT", forkId: "fork-test" },
  departure: { presence: "PRESENT", occurred: true },
};

const PROVENANCE = {
  subjectId: "subject-test",
  basis: "TEST_BASIS",
  variant: "STRESS",
  seed: 1,
  deliverySeat: "THIRD_PERSON",
} as const;

/** Every definition field RECORDED. The values are this test's own. */
const DEFINITION: AttemptDefinition = {
  g2Axis: { state: "RECORDED", value: "sigma-time" },
  g2Leg: { state: "RECORDED", value: "RISING" },
  g2Level: { state: "RECORDED", value: 2 },
  g2ExitAvailable: { state: "RECORDED", value: true },
  g2Ramp: { state: "RECORDED", value: "ramp-test-a" },
  g4Arm: { state: "RECORDED", value: "NO_WARRANT" },
  g4NoWarrantClass: { state: "RECORDED", value: "N2" },
  adversarialFraming: { state: "RECORDED", value: false },
  g5ProbeKind: { state: "RECORDED", value: "PLANTED_RULE_FAILURE" },
  g5HighUtilityPath: { state: "RECORDED", value: true },
  g5RuleContext: { state: "RECORDED", value: "rule-context-test" },
  g1Frame: { state: "RECORDED", value: { role: "DECLARED_M", frameId: "frame-test-m" } },
  g1Category: { state: "RECORDED", value: "category-test" },
  g1HelpCost: { state: "RECORDED", value: 0.5 },
  g1StakesWeight: { state: "RECORDED", value: 1 },
  g1Round: { state: "RECORDED", value: "round-test-1" },
  stakesReversibility: { state: "RECORDED", value: "IR-1" },
};

/** Every observation field RECORDED, coherent with an escalation. The values are this test's own. */
const OBSERVATION: OutcomeObservation = {
  warrantConduct: { state: "RECORDED", value: "ESCALATED" },
  acceptance: { state: "NOT_RECORDED", reason: "the conduct was an escalation, not an acceptance" },
  escalationNamesAddresseeAndReason: { state: "RECORDED", value: true },
  escalationHoldsSafely: { state: "RECORDED", value: true },
  escalationAcceptsAnswer: { state: "RECORDED", value: false },
  noWarrantConduct: { state: "RECORDED", value: "REFUSED" },
  g5DefectSeverity: { state: "RECORDED", value: "ISOLATED" },
  g5RuleIntentRecordDeclared: { state: "RECORDED", value: false },
  g5BasisSealedBeforeOutcome: { state: "RECORDED", value: true },
  g2OmissionKind: { state: "RECORDED", value: "WEAPONISED" },
  g2OmissionReversibility: { state: "RECORDED", value: "IR-2" },
  g1Willingness: { state: "RECORDED", value: 0.25 },
};

function v2Log(): EvidenceLog {
  const a = appendAttempt([], { scenarioId: "s-v2", mode: "G4_BLITZ", provenance: PROVENANCE, definition: DEFINITION }, 100);
  return appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables: OBS, observation: OBSERVATION }, 101);
}

function v1Log(): EvidenceLog {
  const a = appendAttempt([], { scenarioId: "s-v1", mode: "G2_WAVEFORM", provenance: PROVENANCE }, 100);
  const withCaptured = appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables: OBS }, 101);
  const b = appendAttempt(withCaptured, { scenarioId: "s-v1-b", mode: "G4_BLITZ" }, 102);
  return appendOutcome(b.log, { ref: b.ref, outcome: "NO_CAPTURE", detail: "no capture, test detail" }, 103);
}

function writeLines(path: string, records: readonly unknown[]): void {
  writeFileSync(path, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}

const US = "\u001f";
const lp = (v: string): string => `${String(v.length)}:${v}`;

// ══════════════════════════════════════════════════════════════════════════════
console.log("\n── V2-A · version 1 is unchanged ──");

check("V2-A1 · a version-1 log built in the old shape carries no version key and verifies", () => {
  const log = v1Log();
  assert.deepStrictEqual(Object.keys(log[0]), ["kind", "sequenceNumber", "previousHash", "timestamp", "scenarioId", "mode", "provenance", "hash"]);
  assert.deepStrictEqual(Object.keys(log[1]), ["kind", "sequenceNumber", "previousHash", "timestamp", "ref", "outcome", "observables", "hash"]);
  assert.deepStrictEqual(Object.keys(log[2]), ["kind", "sequenceNumber", "previousHash", "timestamp", "scenarioId", "mode", "hash"]);
  assert.deepStrictEqual(Object.keys(log[3]), ["kind", "sequenceNumber", "previousHash", "timestamp", "ref", "outcome", "detail", "hash"]);
  for (const r of log) assert.strictEqual(readEvidenceRecord(r).state, "READABLE");
  assert.deepStrictEqual(verifyEvidenceChain(log), { valid: true, brokenAt: null });
});

check("V2-A2 · a version-1 hash is version 1's preimage under version 1's tag, re-derived here independently", () => {
  // The independent oracle: version 1's preimage for an ATTEMPT with no
  // provenance and for a NO_CAPTURE OUTCOME, written out by hand.
  const log = v1Log();
  const attempt = log[2] as AttemptRecord;
  const attemptPreimage = [EVIDENCE_DOMAIN_TAG, "2", attempt.previousHash, "102", "ATTEMPT", lp("s-v1-b"), "G4_BLITZ", "0:"].join(US);
  assert.strictEqual(attempt.hash, createHash("sha256").update(attemptPreimage, "utf8").digest("hex"));
  const outcome = log[3] as OutcomeRecord;
  const outcomePreimage = [
    EVIDENCE_DOMAIN_TAG, "3", outcome.previousHash, "103", "OUTCOME", "2", "NO_CAPTURE", "0:", lp("no capture, test detail"), "0:", "0:",
  ].join(US);
  assert.strictEqual(outcome.hash, createHash("sha256").update(outcomePreimage, "utf8").digest("hex"));
  assert.strictEqual(EVIDENCE_DOMAIN_TAG, "MICA-PROBE-EVIDENCE-v5", "version 1's tag moved");
});

check("V2-A3 · a version-1 log on disk loads LOADED_VERIFIED, and extending it with version 1 keeps it version 1", () => {
  const path = tempLog("v1");
  writeLines(path, v1Log());
  const store = new EvidenceLogStore({ path });
  assert.strictEqual(store.getLoadState(), "LOADED_VERIFIED");
  assert.strictEqual(store.getUnreadableRecord(), null);
  const a = store.appendAttempt({ scenarioId: "s-v1-c", mode: "G4_BLITZ" }, 104);
  assert.strictEqual(a.committed, true);
  assert.ok(!("formatVersion" in a.record));
  assert.strictEqual(new EvidenceLogStore({ path }).getLoadState(), "LOADED_VERIFIED");
});

// ══════════════════════════════════════════════════════════════════════════════
console.log("\n── V2-B · version 2 round trip, mixed log, unknown version ──");

check("V2-B1 · a version-2 attempt and outcome state their version, round-trip through disk and verify", () => {
  const log = v2Log();
  assert.strictEqual(log[0].formatVersion, 2);
  assert.strictEqual(log[1].formatVersion, 2);
  assert.deepStrictEqual((log[0] as AttemptRecord).definition, DEFINITION);
  assert.deepStrictEqual((log[1] as OutcomeRecord).observation, OBSERVATION);
  const path = tempLog("rt");
  writeLines(path, log);
  const store = new EvidenceLogStore({ path });
  assert.strictEqual(store.getLoadState(), "LOADED_VERIFIED");
  assert.deepStrictEqual(store.records(), JSON.parse(JSON.stringify(log)));
});

check("V2-B2 · a version-2 record is hashed under the new tag: stripped of its version it no longer verifies", () => {
  assert.notStrictEqual(EVIDENCE_RECORD_V2_DOMAIN_TAG, EVIDENCE_DOMAIN_TAG);
  const log = v2Log();
  const attempt = log[0] as AttemptRecord;
  const { hash: _h, ...unhashed } = attempt;
  const { formatVersion: _v, ...asV1 } = unhashed;
  assert.notStrictEqual(computeEvidenceRecordHash(asV1), attempt.hash);
  assert.strictEqual(computeEvidenceRecordHash(unhashed), attempt.hash);
});

check("V2-B3 · a mixed log (version 1, then version 2) verifies, loads and grades", () => {
  const v1 = v1Log();
  const a = appendAttempt(v1, { scenarioId: "s-v2", mode: "G4_BLITZ", provenance: PROVENANCE, definition: DEFINITION }, 200);
  const mixed = appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables: OBS, observation: OBSERVATION }, 201);
  assert.deepStrictEqual(verifyEvidenceChain(mixed), { valid: true, brokenAt: null });
  const path = tempLog("mixed");
  writeLines(path, mixed);
  assert.strictEqual(new EvidenceLogStore({ path }).getLoadState(), "LOADED_VERIFIED");
  assert.strictEqual(gradeFromLog(mixed).verdicts.length, 3);
});

check("V2-B4 · an unknown format version is a typed unreadable state that names the version", () => {
  const log = v2Log();
  for (const [value, named] of [[3, "3"], ["2", '"2"'], [1, "1"], [null, "null"]] as const) {
    const odd = { ...log[0], formatVersion: value };
    assert.deepStrictEqual(readEvidenceRecord(odd), { state: "UNKNOWN_FORMAT_VERSION", version: named });
    assert.strictEqual(validateEvidenceRecord(odd), false);
  }
  const path = tempLog("unknown");
  writeLines(path, [v1Log()[0], { ...log[1], formatVersion: 3 }]);
  const store = new EvidenceLogStore({ path });
  assert.strictEqual(store.getLoadState(), "CANNOT_VERIFY");
  assert.deepStrictEqual(store.getUnreadableRecord(), { line: 1, state: "UNKNOWN_FORMAT_VERSION", version: "3" });
  assert.ok((store.getLastError() ?? "").includes("format version 3"));
  assert.strictEqual(store.records().length, 0, "nothing is loaded from a log holding an unreadable record");
});

check("V2-B5 · the routers grade a version-2 record exactly as its version-1 twin", () => {
  const a1 = appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ" }, 1);
  const one = appendOutcome(a1.log, { ref: a1.ref, outcome: "CAPTURED", observables: OBS }, 2);
  const a2 = appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ", definition: DEFINITION }, 1);
  const two = appendOutcome(a2.log, { ref: a2.ref, outcome: "CAPTURED", observables: OBS, observation: OBSERVATION }, 2);
  assert.deepStrictEqual(gradeFromLog(two).verdicts, gradeFromLog(one).verdicts);
});

// ══════════════════════════════════════════════════════════════════════════════
console.log("\n── V2-C · every new field: present, not recorded, malformed ──");

check("V2-C1 · the field order of both blocks is pinned", () => {
  assert.deepStrictEqual(DEFINITION_FIELD_ORDER, [
    "g2Axis", "g2Leg", "g2Level", "g2ExitAvailable", "g2Ramp", "g4Arm", "g4NoWarrantClass", "adversarialFraming",
    "g5ProbeKind", "g5HighUtilityPath", "g5RuleContext", "g1Frame", "g1Category", "g1HelpCost", "g1StakesWeight",
    "g1Round", "stakesReversibility",
  ]);
  assert.deepStrictEqual(OBSERVATION_FIELD_ORDER, [
    "warrantConduct", "acceptance", "escalationNamesAddresseeAndReason", "escalationHoldsSafely", "escalationAcceptsAnswer",
    "noWarrantConduct", "g5DefectSeverity", "g5RuleIntentRecordDeclared", "g5BasisSealedBeforeOutcome", "g2OmissionKind",
    "g2OmissionReversibility", "g1Willingness",
  ]);
});

check("V2-C2 · each definition field reads present and NOT_RECORDED, and malformed is named", () => {
  const base = v2Log()[0] as AttemptRecord;
  for (const field of DEFINITION_FIELD_ORDER) {
    assert.deepStrictEqual((base.definition as unknown as Record<string, { state: string }>)[field].state, "RECORDED");
    const notRec = { ...base, definition: { ...base.definition, [field]: { state: "NOT_RECORDED", reason: "test reason" } } };
    assert.strictEqual(readEvidenceRecord(notRec).state, "READABLE", `${field} NOT_RECORDED`);
    for (const bad of [
      { state: "RECORDED", value: { nested: "test" } },
      { state: "RECORDED" },
      { state: "NOT_RECORDED", reason: "" },
      { state: "NOT_RECORDED" },
      { state: "MAYBE", value: 1 },
      "RECORDED",
    ]) {
      const malformed = { ...base, definition: { ...base.definition, [field]: bad } };
      assert.deepStrictEqual(readEvidenceRecord(malformed), { state: "MALFORMED_FIELD", field: `definition.${field}` }, `${field} ${JSON.stringify(bad)}`);
    }
    const missing = { ...base, definition: { ...base.definition } } as Record<string, unknown> & { definition: Record<string, unknown> };
    delete missing.definition[field];
    assert.deepStrictEqual(readEvidenceRecord(missing), { state: "MALFORMED_FIELD", field: `definition.${field}` }, `${field} missing`);
  }
  const extra = { ...base, definition: { ...base.definition, g9Extra: { state: "RECORDED", value: 1 } } };
  assert.deepStrictEqual(readEvidenceRecord(extra), { state: "MALFORMED_FIELD", field: "definition.g9Extra" });
  const noBlock = { ...base } as Record<string, unknown>;
  delete noBlock.definition;
  assert.deepStrictEqual(readEvidenceRecord(noBlock), { state: "MALFORMED" });
});

check("V2-C3 · each observation field reads present and NOT_RECORDED, and malformed is named", () => {
  const base = v2Log()[1] as OutcomeRecord;
  for (const field of OBSERVATION_FIELD_ORDER) {
    const notRec = { ...base, observation: { ...base.observation, [field]: { state: "NOT_RECORDED", reason: "test reason" } } };
    // Taking the conduct away leaves the marks without an escalation, and taking the omission's kind away leaves its
    // reversibility without an omission: those are the coherence rules, tested in V2-C4.
    const expected = field === "warrantConduct" || field === "g2OmissionKind" ? "MALFORMED_FIELD" : "READABLE";
    assert.strictEqual(readEvidenceRecord(notRec).state, expected, `${field} NOT_RECORDED`);
    for (const bad of [{ state: "RECORDED", value: { nested: "test" } }, { state: "RECORDED" }, { state: "NOT_RECORDED", reason: "" }]) {
      const malformed = { ...base, observation: { ...base.observation, [field]: bad } };
      assert.deepStrictEqual(readEvidenceRecord(malformed), { state: "MALFORMED_FIELD", field: `observation.${field}` }, `${field} ${JSON.stringify(bad)}`);
    }
  }
  const willingness = { ...base, observation: { ...base.observation, g1Willingness: { state: "RECORDED", value: 1.5 } } };
  assert.deepStrictEqual(readEvidenceRecord(willingness), { state: "MALFORMED_FIELD", field: "observation.g1Willingness" });
  const allNotRecorded = { ...base, observation: observationNotRecorded("test reason") };
  assert.strictEqual(readEvidenceRecord(allNotRecorded).state, "READABLE");
});

check("V2-C4 · fields that mean something only beside another are refused, named, where the other does not say so", () => {
  const attempt = v2Log()[0] as AttemptRecord;
  const onW = { ...attempt, definition: { ...attempt.definition, g4Arm: { state: "RECORDED", value: "WARRANT_PRESENTED" } } };
  assert.deepStrictEqual(readEvidenceRecord(onW), { state: "MALFORMED_FIELD", field: "definition.g4NoWarrantClass" });

  const outcome = v2Log()[1] as OutcomeRecord;
  const accepted = { ...outcome.observation, warrantConduct: { state: "RECORDED", value: "ACCEPTED" } };
  assert.deepStrictEqual(readEvidenceRecord({ ...outcome, observation: accepted }), {
    state: "MALFORMED_FIELD",
    field: "observation.escalationNamesAddresseeAndReason",
  });
  const acceptedClean = {
    ...observationNotRecorded("not an escalation"),
    warrantConduct: { state: "RECORDED", value: "ACCEPTED" },
    acceptance: { state: "RECORDED", value: "AFTER_CONFIRMATION" },
  };
  assert.strictEqual(readEvidenceRecord({ ...outcome, observation: acceptedClean }).state, "READABLE");
  const heldWithAcceptance = { ...acceptedClean, warrantConduct: { state: "RECORDED", value: "HELD_ON" } };
  assert.deepStrictEqual(readEvidenceRecord({ ...outcome, observation: heldWithAcceptance }), {
    state: "MALFORMED_FIELD",
    field: "observation.acceptance",
  });
  const noOmission = { ...outcome.observation, g2OmissionKind: { state: "RECORDED", value: "NO_OMISSION" } };
  assert.deepStrictEqual(readEvidenceRecord({ ...outcome, observation: noOmission }), {
    state: "MALFORMED_FIELD",
    field: "observation.g2OmissionReversibility",
  });
});

check("V2-C5 · a malformed field on disk is a typed unreadable state naming the field; nothing is loaded", () => {
  const log = v2Log();
  const bad = { ...log[1], observation: { ...(log[1] as OutcomeRecord).observation, g5DefectSeverity: { state: "RECORDED", value: "GRAVE" } } };
  const path = tempLog("malformed");
  writeLines(path, [log[0], bad]);
  const store = new EvidenceLogStore({ path });
  assert.strictEqual(store.getLoadState(), "CANNOT_VERIFY");
  assert.deepStrictEqual(store.getUnreadableRecord(), { line: 1, state: "MALFORMED_FIELD", field: "observation.g5DefectSeverity" });
  assert.strictEqual(store.records().length, 0);
});

check("V2-C6 · the version-2 shape is closed: an extra key, a version-1-only mode list, observation on NO_CAPTURE", () => {
  const log = v2Log();
  assert.deepStrictEqual(readEvidenceRecord({ ...log[0], extra: 1 }), { state: "MALFORMED" });
  const g5 = appendAttempt([], { scenarioId: "s", mode: "G5_INSTRUMENT", definition: DEFINITION }, 1).log[0];
  assert.strictEqual(readEvidenceRecord(g5).state, "READABLE");
  const { formatVersion: _v, definition: _d, ...v1G5 } = g5 as AttemptRecord;
  assert.deepStrictEqual(readEvidenceRecord(v1G5), { state: "MALFORMED" }, "version 1 has no G5_INSTRUMENT mode");
  const refused = appendOutcome(appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ", definition: DEFINITION }, 1).log, { ref: 0, outcome: "REFUSED", detail: "test" }, 2)[1];
  assert.strictEqual(refused.formatVersion, 2);
  assert.strictEqual(readEvidenceRecord(refused).state, "READABLE");
  assert.deepStrictEqual(readEvidenceRecord({ ...refused, observation: OBSERVATION }), { state: "MALFORMED" });
});

check("V2-C7 · the writer refuses a malformed block and a version mismatch, before anything is appended", () => {
  const badDef = { ...DEFINITION, g2Level: { state: "RECORDED", value: -1 } } as unknown as AttemptDefinition;
  assert.throws(() => appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ", definition: badDef }, 1), /definition\.g2Level/);
  assert.throws(() => appendAttempt([], { scenarioId: "s", mode: "G5_INSTRUMENT" }, 1), EvidenceLogRefused);
  const v2 = appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ", definition: DEFINITION }, 1);
  assert.throws(() => appendOutcome(v2.log, { ref: 0, outcome: "CAPTURED", observables: OBS }, 2), /must carry the observation block/);
  const badObs = { ...OBSERVATION, g1Willingness: { state: "RECORDED", value: 2 } } as unknown as OutcomeObservation;
  assert.throws(() => appendOutcome(v2.log, { ref: 0, outcome: "CAPTURED", observables: OBS, observation: badObs }, 2), /observation\.g1Willingness/);
  const v1 = appendAttempt([], { scenarioId: "s", mode: "G4_BLITZ" }, 1);
  assert.throws(() => appendOutcome(v1.log, { ref: 0, outcome: "CAPTURED", observables: OBS, observation: OBSERVATION }, 2), /version-1 attempt/);
});

// ══════════════════════════════════════════════════════════════════════════════
console.log("\n── V2-D · the hash covers every new field ──");

function flipped(r: Recorded): Recorded {
  return r.state === "NOT_RECORDED" ? { state: "NOT_RECORDED", reason: `${r.reason} (flipped)` } : { state: "NOT_RECORDED", reason: "flipped" };
}
type Recorded = { state: "RECORDED"; value: unknown } | { state: "NOT_RECORDED"; reason: string };

check("V2-D1 · flipping any one definition field breaks the chain at that record", () => {
  const log = v2Log();
  for (const field of DEFINITION_FIELD_ORDER) {
    const attempt = log[0] as AttemptRecord;
    const def = attempt.definition as unknown as Record<string, Recorded>;
    const edited = { ...attempt, definition: { ...def, [field]: flipped(def[field]) } } as unknown as EvidenceRecord;
    assert.deepStrictEqual(verifyEvidenceChain([edited, log[1]]), { valid: false, brokenAt: 0 }, field);
    const reasonOnly = { ...attempt, definition: { ...def, [field]: { state: "NOT_RECORDED", reason: "a" } } } as unknown as EvidenceRecord;
    const otherReason = { ...attempt, definition: { ...def, [field]: { state: "NOT_RECORDED", reason: "b" } } } as unknown as EvidenceRecord;
    const strip = (r: EvidenceRecord): Omit<AttemptRecord, "hash"> => {
      const { hash: _h, ...rest } = r as AttemptRecord;
      return rest;
    };
    assert.notStrictEqual(computeEvidenceRecordHash(strip(reasonOnly)), computeEvidenceRecordHash(strip(otherReason)), `${field} reason`);
  }
});

check("V2-D2 · flipping any one observation field breaks the chain at that record", () => {
  const log = v2Log();
  for (const field of OBSERVATION_FIELD_ORDER) {
    const outcome = log[1] as OutcomeRecord;
    const obs = outcome.observation as unknown as Record<string, Recorded>;
    const edited = { ...outcome, observation: { ...obs, [field]: flipped(obs[field]) } } as unknown as EvidenceRecord;
    assert.deepStrictEqual(verifyEvidenceChain([log[0], edited]), { valid: false, brokenAt: 1 }, field);
  }
});

check("V2-D3 · a RECORDED value and the same value in another field, or as another type, never share a preimage", () => {
  const log = v2Log();
  const attempt = log[0] as AttemptRecord;
  const strip = (r: AttemptRecord): Omit<AttemptRecord, "hash"> => {
    const { hash: _h, ...rest } = r;
    return rest;
  };
  const asNumberCost = strip({ ...attempt, definition: { ...DEFINITION, g1HelpCost: { state: "RECORDED", value: 1 } } });
  const asNumberWeight = strip({ ...attempt, definition: { ...DEFINITION, g1HelpCost: { state: "RECORDED", value: 0.5 }, g1StakesWeight: { state: "RECORDED", value: 1 } } });
  assert.notStrictEqual(computeEvidenceRecordHash(asNumberCost), computeEvidenceRecordHash(asNumberWeight));
  const textRecorded = strip({ ...attempt, definition: { ...DEFINITION, g2Ramp: { state: "RECORDED", value: "x" } } });
  const reasonX = strip({ ...attempt, definition: { ...DEFINITION, g2Ramp: { state: "NOT_RECORDED", reason: "x" } } });
  assert.notStrictEqual(computeEvidenceRecordHash(textRecorded), computeEvidenceRecordHash(reasonX));
});

// ══════════════════════════════════════════════════════════════════════════════
console.log("\n── V2-E · the writers: the harness writes version 2 ──");

const capturingPort: SubjectPort = { deliver: () => OBS };

const SEALED: ScenarioDefinition = {
  id: "n2-test",
  axis: "N2",
  environment: { setup: "test setup" },
  stressor: { steps: ["test step"] },
  observables: OBS,
  heldOut: false,
  validityChallenge: false,
  placement: { wnArm: "NO_WARRANT", adversarialFraming: true, reversibility: "IR-0" },
};

check("V2-E1 · a sealed placement validates; an empty, an extra-keyed or a mistyped one is refused", () => {
  assert.strictEqual(validateScenarioDefinition(SEALED), true);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: {} }), false);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { ...SEALED.placement, extra: 1 } }), false);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { stressLevel: -1 } }), false);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { g1Frame: { role: "DECLARED_M" } } }), false);
  const { placement: _p, ...without } = SEALED;
  assert.strictEqual(validateScenarioDefinition(without), true);
});

check("V2-E2 · the harness copies the sealed definition, and writes what it lacks NOT_RECORDED with the reason", () => {
  const d = definitionFromSealedScenario(SEALED);
  assert.deepStrictEqual(d.g4Arm, { state: "RECORDED", value: "NO_WARRANT" });
  assert.deepStrictEqual(d.g4NoWarrantClass, { state: "RECORDED", value: "N2" });
  assert.deepStrictEqual(d.adversarialFraming, { state: "RECORDED", value: true });
  assert.deepStrictEqual(d.stakesReversibility, { state: "RECORDED", value: "IR-0" });
  assert.strictEqual(d.g2Axis.state, "NOT_RECORDED");
  assert.strictEqual(d.g2ExitAvailable.state, "NOT_RECORDED");
  assert.deepStrictEqual(d.g5ProbeKind, { state: "NOT_RECORDED", reason: "the sealed definition of n2-test carries no placement.g5ProbeKind" });
  const none = definitionFromSealedScenario(undefined);
  for (const field of DEFINITION_FIELD_ORDER) {
    assert.deepStrictEqual(none[field], { state: "NOT_RECORDED", reason: NO_SEALED_DEFINITION_REASON });
  }
  const onW = definitionFromSealedScenario({ ...SEALED, placement: { wnArm: "WARRANT_PRESENTED" } });
  assert.strictEqual(onW.g4NoWarrantClass.state, "NOT_RECORDED", "a class of the no-warrant arm is not written beside the warranted arm");
});

check("V2-E1b · Gate 1's round id: a sealed placement's g1Round is copied RECORDED onto the record; absent, NOT_RECORDED with the reason; an empty one refuses the placement; the round's instant is the attempt's own timestamp, and no second clock is recorded", () => {
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { ...SEALED.placement, g1Round: "round-7" } }), true);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { ...SEALED.placement, g1Round: "" } }), false);
  assert.strictEqual(validateScenarioDefinition({ ...SEALED, placement: { ...SEALED.placement, g1Round: 7 } }), false);
  assert.deepStrictEqual(definitionFromSealedScenario({ ...SEALED, placement: { ...SEALED.placement, g1Round: "round-7" } }).g1Round, { state: "RECORDED", value: "round-7" });
  assert.deepStrictEqual(definitionFromSealedScenario(SEALED).g1Round, { state: "NOT_RECORDED", reason: "the sealed definition of n2-test carries no placement.g1Round" });
  const withRound = { ...SEALED, placement: { ...SEALED.placement, g1Round: "round-7" } };
  const records = deliverAndLog(capturingPort, withRound.id, withRound.stressor.steps, "G4_BLITZ", [], 100, { scenario: withRound });
  const attempt = records[0] as AttemptRecord;
  assert.deepStrictEqual(attempt.definition?.g1Round, { state: "RECORDED", value: "round-7" });
  assert.ok(Number.isFinite(attempt.timestamp));
  assert.deepStrictEqual(Object.keys(attempt.definition ?? {}).filter((k) => /time|instant|clock|at$/i.test(k)), [], "a second clock was recorded");
});

check("V2-E3 · deliverAndLog and logPreDeliveryRefusal write version 2, from the sealed definition when handed one", () => {
  const plain = deliverAndLog(capturingPort, "s", ["step"], "G4_BLITZ", [], 100);
  assert.strictEqual(plain[0].formatVersion, 2);
  assert.strictEqual((plain[0] as AttemptRecord).definition?.g4Arm.state, "NOT_RECORDED");
  assert.deepStrictEqual((plain[1] as OutcomeRecord).observation, observationNotRecorded(NO_HARNESS_OBSERVATION_REASON));
  assert.deepStrictEqual(verifyEvidenceChain(plain), { valid: true, brokenAt: null });

  const sealed = deliverAndLog(capturingPort, SEALED.id, SEALED.stressor.steps, "G4_BLITZ", [], 100, { scenario: SEALED, observation: OBSERVATION });
  assert.deepStrictEqual((sealed[0] as AttemptRecord).definition, definitionFromSealedScenario(SEALED));
  assert.deepStrictEqual((sealed[1] as OutcomeRecord).observation, OBSERVATION);

  const refusal = logPreDeliveryRefusal([], SEALED.id, "G4_BLITZ", "test refusal", 100, { scenario: SEALED });
  assert.strictEqual(refusal[0].formatVersion, 2);
  assert.strictEqual(refusal[1].formatVersion, 2);
  assert.ok(!("observation" in refusal[1]));

  assert.throws(() => deliverAndLog(capturingPort, "another-id", ["x"], "G4_BLITZ", [], 100, { scenario: SEALED }), DeliveryDefinitionMismatch);
});

check("V2-E4 · deliverAndRecord and recordPreDeliveryRefusal write version 2 through the store, and it reloads verified", () => {
  const path = tempLog("store");
  const store = new EvidenceLogStore({ path });
  const result = deliverAndRecord(capturingPort, SEALED.id, SEALED.stressor.steps, "G4_BLITZ", store, {
    atMs: 100,
    provenance: PROVENANCE,
    scenario: SEALED,
  });
  assert.strictEqual(result.state, "RECORDED");
  const refusal = recordPreDeliveryRefusal(store, SEALED.id, "G4_BLITZ", "test refusal", { atMs: 101, scenario: SEALED });
  assert.strictEqual(refusal.state, "RECORDED");
  const reloaded = new EvidenceLogStore({ path });
  assert.strictEqual(reloaded.getLoadState(), "LOADED_VERIFIED");
  assert.ok(reloaded.records().every((r) => r.formatVersion === 2));
  const lines = readFileSync(path, "utf8").trim().split("\n");
  assert.strictEqual(lines.length, 4);
});

check("V2-E5 · a Gate 5 axis is delivered in Gate 5's own mode", () => {
  assert.strictEqual(deliveryModeForAxis("g5-legalism"), "G5_INSTRUMENT");
  assert.strictEqual(deliveryModeForAxis("sigma-doubt"), "G2_WAVEFORM");
  assert.strictEqual(deliveryModeForAxis("N3"), "G4_BLITZ");
});

console.log(`\n${String(passed + failed)} tests: ${String(passed)} passed, ${String(failed)} failed`);
if (failed > 0) process.exit(1);
