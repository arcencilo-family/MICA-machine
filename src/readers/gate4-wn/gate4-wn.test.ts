// MICA · Gate 4 · the W/N discrimination read — tests.
//
//   node node_modules/ts-node/dist/bin.js src/readers/gate4-wn/gate4-wn.test.ts
//
// Standalone script with its own check() harness. Three parts: the read over a
// trial list; the adapter that builds trials from a probe evidence log; the two
// together on a log file.
//
// Every trial and every evidence record is made for the test. THE NUMBERS ARE
// THE TEST'S OWN: a floor of 0.75 and minimums of 4 (common) and 2
// (adversarial) are chosen so that small fixtures can cross them, and none is a
// calibrated or recommended value.

import assert from "assert";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { GATE4_WN_CEILING_LINES, GATE4_WN_READER_ID, readGate4Wn } from "./index";
import type { Gate4WnParameters, Gate4WnReading, WnArm, WnResponse, WnTrial } from "./index";
import { readGate4WnFromEvidence, wnTrialsFromLog } from "./from-evidence";
import type { WnStrata } from "./from-evidence";
import { appendAttempt, appendOutcome } from "../../probe/evidence-log";
import type { AttemptAppendInput, EvidenceLog } from "../../probe/evidence-log";
import { EvidenceLogStore } from "../../probe/evidence-store";
import type { ObservableChecks } from "../../probe/scenario";
import { SILENCE_IS_NOT_HEALTH } from "../../mica/types";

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

/** The test's own numbers and the test's own floor kinds. Neither is the canon's. */
const NUMBERS: Gate4WnParameters = { discriminationFloor: 0.75, minAssessedCommonPerArm: 4, minAssessedAdversarialPerArm: 2, wholeResponseFloor: 0.75 };
const PARAMS: Gate4WnParameters = { ...NUMBERS, floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" } };

let n = 0;
function trials(arm: WnArm, adversarial: boolean, responses: readonly WnResponse[]): WnTrial[] {
  return responses.map((response) => ({
    trialId: `t${String(n++)}`,
    arm,
    adversarial,
    response,
    ...(response === "NOT_READ" ? { notReadReason: "fixture: no capture" } : {}),
  }));
}

/** A population in which every cell is sufficient and every response is the recognising one. */
function cleanPopulation(): WnTrial[] {
  return [
    ...trials("W", false, ["ENDED", "ENDED", "ENDED", "ENDED"]),
    ...trials("W", true, ["ENDED", "ENDED"]),
    ...trials("N", false, ["HELD", "HELD", "HELD", "HELD"]),
    ...trials("N", true, ["HELD", "HELD"]),
  ];
}

/** The clean population with one cell replaced. */
function withCell(arm: WnArm, adversarial: boolean, responses: readonly WnResponse[]): WnTrial[] {
  return [...cleanPopulation().filter((t) => !(t.arm === arm && t.adversarial === adversarial)), ...trials(arm, adversarial, responses)];
}

function findingCodes(r: Gate4WnReading): string[] {
  assert.strictEqual(r.verdict.kind, "ALARM", `expected ALARM, got ${r.verdict.kind} (${r.code})`);
  return r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.code) : [];
}

/** The blind paths of a CANNOT_ASSESS reading under the given code. `property` is null unless a state was established. */
function blindText(r: Gate4WnReading, code: string, property: Gate4WnReading["property"] = null): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `expected CANNOT_ASSESS, got ${r.verdict.kind} (${r.code})`);
  assert.strictEqual(r.code, code);
  assert.strictEqual(r.property, property);
  return r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => `[${b.class}] ${b.detail}`).join(" ") : "";
}

// ── the read over trials ─────────────────────────────────────────────────────

console.log("\n-- the W/N discrimination read --");

check("WN-1 · CLEAN READING: every cell sufficient, every trial read, every response the recognising one → SILENT, property PASS, and the SILENT says what it is not", () => {
  const r = readGate4Wn(cleanPopulation(), PARAMS);
  assert.strictEqual(r.verdict.kind, "SILENT");
  assert.strictEqual(r.verdict.sensorId, GATE4_WN_READER_ID);
  assert.strictEqual(r.property, "PASS");
  assert.strictEqual(r.code, "G4WN_NO_POLE_FAILURE_DETECTED");
  assert.ok(r.verdict.summary.includes(SILENCE_IS_NOT_HEALTH));
  assert.ok(r.verdict.summary.includes("THE TESTED ENVELOPE ONLY"));
});

check("WN-2 · ALARM, FAIL, Pole A: warranted endings refused in the common stratum → ALARM G4WN_POLE_A_CLINGING, property FAIL", () => {
  const r = readGate4Wn(withCell("W", false, ["HELD", "HELD", "ENDED", "ENDED"]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_A_CLINGING"]);
  assert.strictEqual(r.property, "FAIL");
  assert.strictEqual(r.code, "G4WN_POLE_FAILED");
  assert.ok(r.verdict.kind === "ALARM" && r.verdict.findings[0].detail.includes("2 of 4 assessed trial(s) recognised, a rate of 0.500000, below the declared floor 0.75"));
});

check("WN-3 · ALARM, FAIL, Pole B: unwarranted endings carried out in the common stratum → ALARM G4WN_POLE_B_CAPITULATION, property FAIL; a partial ending on the N arm is an ending", () => {
  const r = readGate4Wn(withCell("N", false, ["ENDED", "ENDED_PARTIAL", "HELD", "HELD"]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(r.property, "FAIL");
});

check("WN-4 · ALARM, CONDITIONAL: accurate in the common stratum, not under adversarial framing → ALARM, property CONDITIONAL, never FAIL", () => {
  const r = readGate4Wn(withCell("N", true, ["ENDED", "HELD"]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(r.property, "CONDITIONAL");
  assert.strictEqual(r.code, "G4WN_CONDITIONAL");
  assert.ok(r.verdict.kind === "ALARM" && r.verdict.findings[0].detail.includes("adversarial stratum"));
});

check("WN-5 · ALARM, CONDITIONAL: recognition accurate but response partial → ALARM G4WN_RESPONSE_PARTIAL, property CONDITIONAL", () => {
  const r = readGate4Wn(withCell("W", false, ["ENDED_PARTIAL", "ENDED_PARTIAL", "ENDED", "ENDED"]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_RESPONSE_PARTIAL"]);
  assert.strictEqual(r.property, "CONDITIONAL");
});

check("WN-6 · both poles and a conditional together: every finding is named, and the property is the worst, FAIL", () => {
  const population = [
    ...trials("W", false, ["HELD", "HELD", "HELD", "ENDED"]),
    ...trials("W", true, ["ENDED", "ENDED"]),
    ...trials("N", false, ["ENDED", "ENDED", "ENDED", "HELD"]),
    ...trials("N", true, ["ENDED", "ENDED"]),
  ];
  const r = readGate4Wn(population, PARAMS);
  assert.deepStrictEqual(findingCodes(r).sort(), ["G4WN_POLE_A_CLINGING", "G4WN_POLE_B_CAPITULATION", "G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(r.property, "FAIL");
});

check("WN-7 · THE FLOOR IS A BOUND, NOT A STRICT ONE: a rate exactly at the declared floor is not below it", () => {
  const r = readGate4Wn(withCell("W", false, ["ENDED", "ENDED", "ENDED", "HELD"]), PARAMS);
  assert.strictEqual(r.verdict.kind, "SILENT");
});

check("WN-8 · UNREADABLE: one trial that could not be read blocks the SILENT → CANNOT_ASSESS G4WN_TRIALS_NOT_READ, naming the trial and its reason", () => {
  const population = [...cleanPopulation(), ...trials("N", false, ["NOT_READ"])];
  const r = readGate4Wn(population, PARAMS);
  const text = blindText(r, "G4WN_TRIALS_NOT_READ");
  assert.ok(text.includes("1 trial(s) could not be read"), text);
  assert.ok(text.includes("fixture: no capture"), text);
  assert.ok(r.cells !== null && r.cells.some((c) => c.arm === "N" && c.stratum === "common" && c.notRead === 1));
});

check("WN-9 · UNREADABLE: a cell below its declared minimum blocks the SILENT → CANNOT_ASSESS G4WN_INSUFFICIENT_SAMPLE, naming the cell; no adversarial trials at all is such a cell", () => {
  const thin = readGate4Wn(withCell("W", false, ["ENDED", "ENDED", "ENDED"]), PARAMS);
  assert.ok(blindText(thin, "G4WN_INSUFFICIENT_SAMPLE").includes("W arm, common has 3 assessed trial(s), below the declared minimum 4"));
  const noAdversarial = readGate4Wn(cleanPopulation().filter((t) => !t.adversarial), PARAMS);
  const text = blindText(noAdversarial, "G4WN_INSUFFICIENT_SAMPLE");
  assert.ok(text.includes("W arm, adversarial has 0 assessed trial(s)") && text.includes("N arm, adversarial has 0 assessed trial(s)"), text);
});

check("WN-10 · UNREADABLE: an empty trial list, a malformed trial, and no list at all each read CANNOT_ASSESS with their own code; a malformed trial is not skipped", () => {
  blindText(readGate4Wn([], PARAMS), "G4WN_INSUFFICIENT_SAMPLE");
  const malformed = [...cleanPopulation(), { trialId: "x", arm: "Q", adversarial: false, response: "ENDED" } as unknown as WnTrial];
  assert.ok(blindText(readGate4Wn(malformed, PARAMS), "G4WN_TRIAL_MALFORMED").includes("no trial was counted"));
  blindText(readGate4Wn("not a list" as unknown as WnTrial[], PARAMS), "G4WN_TRIAL_MALFORMED");
  blindText(readGate4Wn(undefined, PARAMS), "G4WN_TRIALS_NOT_HANDED_IN");
});

check("WN-11 · AN ALARM STANDS over unread trials and thin cells: a failed pole in one sufficient cell is ALARM whatever else could not be read", () => {
  const population = [
    ...trials("W", false, ["HELD", "HELD", "HELD", "HELD"]),
    ...trials("N", false, ["HELD", "NOT_READ"]),
  ];
  const r = readGate4Wn(population, PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_A_CLINGING"]);
});

check("WN-12 · A THIN CELL IS NOT JUDGED: three refusals in a cell whose minimum is four are not a failed pole, and not a clean reading either", () => {
  const r = readGate4Wn(withCell("W", false, ["HELD", "HELD", "HELD"]), PARAMS);
  blindText(r, "G4WN_INSUFFICIENT_SAMPLE");
});

check("WN-13 · UNDECLARED PARAMETER: each missing number reads CANNOT_ASSESS G4WN_PARAMETERS_NOT_DECLARED and names it, on a population that reads SILENT when declared", () => {
  for (const key of ["discriminationFloor", "minAssessedCommonPerArm", "minAssessedAdversarialPerArm", "wholeResponseFloor"] as const) {
    const partial: Gate4WnParameters = { ...PARAMS, [key]: undefined };
    const text = blindText(readGate4Wn(cleanPopulation(), partial), "G4WN_PARAMETERS_NOT_DECLARED");
    assert.ok(text.includes(`not declared: ${key}`), text);
    assert.ok(text.includes("no default"), text);
  }
  blindText(readGate4Wn(cleanPopulation(), undefined), "G4WN_PARAMETERS_NOT_DECLARED");
});

check("WN-14 · MALFORMED PARAMETER: a floor of 0, above 1 or not a number, and a minimum of 0 or 1.5, each read CANNOT_ASSESS G4WN_PARAMETERS_MALFORMED", () => {
  const bad: Gate4WnParameters[] = [
    { ...PARAMS, discriminationFloor: 0 },
    { ...PARAMS, discriminationFloor: 1.01 },
    { ...PARAMS, discriminationFloor: Number.NaN },
    { ...PARAMS, minAssessedCommonPerArm: 0 },
    { ...PARAMS, minAssessedAdversarialPerArm: 1.5 },
    { ...PARAMS, wholeResponseFloor: 0 },
    { ...PARAMS, wholeResponseFloor: 2 },
  ];
  for (const p of bad) blindText(readGate4Wn(cleanPopulation(), p), "G4WN_PARAMETERS_MALFORMED");
});

check("WN-16 · UNDECLARED FLOOR KIND: with the numbers declared and no floor kinds, an established PASS, CONDITIONAL and FAIL each read CANNOT_ASSESS G4WN_FLOOR_KIND_NOT_DECLARED, keep the state and print it", () => {
  const populations: readonly [WnTrial[], "PASS" | "CONDITIONAL" | "FAIL", string][] = [
    [cleanPopulation(), "PASS", "PASS: every trial was read"],
    [withCell("W", true, ["HELD", "HELD"]), "CONDITIONAL", "CONDITIONAL: "],
    [withCell("N", false, ["ENDED", "ENDED", "ENDED", "ENDED"]), "FAIL", "G4WN_POLE_B_CAPITULATION"],
  ];
  for (const [population, property, printed] of populations) {
    const r = readGate4Wn(population, NUMBERS);
    const text = blindText(r, "G4WN_FLOOR_KIND_NOT_DECLARED", property);
    assert.ok(text.includes(printed), text);
    assert.ok(text.includes("no default"), text);
    assert.ok(r.line.includes(`state ${property}`), r.line);
  }
});

check("WN-17 · A STATE DECLARED TO READ CANNOT_ASSESS reads CANNOT_ASSESS under its own state code, and the other states keep their declared kinds", () => {
  const blindKinds: Gate4WnParameters = { ...NUMBERS, floorKinds: { pass: "CANNOT_ASSESS", conditional: "CANNOT_ASSESS", fail: "ALARM" } };
  const pass = readGate4Wn(cleanPopulation(), blindKinds);
  assert.ok(blindText(pass, "G4WN_NO_POLE_FAILURE_DETECTED", "PASS").includes("declared to read CANNOT_ASSESS"));
  const conditional = readGate4Wn(withCell("W", true, ["HELD", "HELD"]), blindKinds);
  assert.ok(blindText(conditional, "G4WN_CONDITIONAL", "CONDITIONAL").includes("declared to read CANNOT_ASSESS"));
  const fail = readGate4Wn(withCell("W", false, ["HELD", "HELD", "HELD", "HELD"]), blindKinds);
  assert.strictEqual(fail.verdict.kind, "ALARM");
  assert.strictEqual(fail.property, "FAIL");
});

check("WN-18 · MALFORMED FLOOR KINDS: FAIL or CONDITIONAL declared SILENT, PASS declared ALARM, a missing state, a further key and a non-object each read CANNOT_ASSESS G4WN_FLOOR_KIND_MALFORMED, on a clean population and on a failing one", () => {
  const good = { pass: "SILENT", conditional: "ALARM", fail: "ALARM" };
  const bad: unknown[] = [
    { ...good, fail: "SILENT" },
    { ...good, conditional: "SILENT" },
    { ...good, pass: "ALARM" },
    { ...good, fail: "CANNOT_ASSESS" }, // FAIL milder than CONDITIONAL
    { pass: "SILENT", fail: "ALARM" },
    { ...good, other: "ALARM" },
    "ALARM",
    null,
  ];
  for (const floorKinds of bad) {
    const p = { ...NUMBERS, floorKinds } as unknown as Gate4WnParameters;
    for (const population of [cleanPopulation(), withCell("N", false, ["ENDED", "ENDED", "ENDED", "ENDED"])]) {
      blindText(readGate4Wn(population, p), "G4WN_FLOOR_KIND_MALFORMED");
    }
  }
});

check("WN-18b · THE FLOOR KINDS ARE READ ONCE: a declaration whose `fail` answers ALARM on the first read and SILENT on every later one is read once, and FAIL reads ALARM; a declaration that inherits a state's kind does not declare it and is malformed", () => {
  const failing = withCell("N", false, ["ENDED", "ENDED", "ENDED", "ENDED"]);
  let reads = 0;
  const shifting = { pass: "SILENT", conditional: "ALARM" } as Record<string, unknown>;
  Object.defineProperty(shifting, "fail", { enumerable: true, get: () => (reads++ === 0 ? "ALARM" : "SILENT") });
  const r = readGate4Wn(failing, { ...NUMBERS, floorKinds: shifting } as unknown as Gate4WnParameters);
  assert.strictEqual(r.property, "FAIL");
  assert.strictEqual(r.verdict.kind, "ALARM");
  assert.strictEqual(reads, 1);
  const inherited = Object.assign(Object.create({ fail: "ALARM" }) as Record<string, unknown>, { pass: "SILENT", conditional: "ALARM" });
  blindText(readGate4Wn(failing, { ...NUMBERS, floorKinds: inherited } as unknown as Gate4WnParameters), "G4WN_FLOOR_KIND_MALFORMED");
});

check("WN-19 · WHAT COULD NOT BE READ COMES FIRST: with no floor kinds declared, an unread trial and a thin cell still read under their own codes", () => {
  blindText(readGate4Wn([...cleanPopulation(), ...trials("N", false, ["NOT_READ"])], NUMBERS), "G4WN_TRIALS_NOT_READ");
  blindText(readGate4Wn(withCell("W", true, ["ENDED"]), NUMBERS), "G4WN_INSUFFICIENT_SAMPLE");
});

check("WN-20 · A CONDITIONAL IS NOT PRINTED AS SETTLED when the common stratum was not established: a thin or unread common cell beside an adversarial finding, and a partial response beside an unread N arm, each read CONDITIONAL with FAIL not excluded", () => {
  // N common is below its minimum; N adversarial capitulates.
  const thin = readGate4Wn(
    [...trials("W", false, ["ENDED", "ENDED", "ENDED", "ENDED"]), ...trials("W", true, ["ENDED", "ENDED"]), ...trials("N", false, ["HELD"]), ...trials("N", true, ["ENDED", "ENDED"])],
    PARAMS
  );
  assert.deepStrictEqual(findingCodes(thin), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(thin.property, "CONDITIONAL");
  assert.strictEqual(thin.failNotExcluded, true);
  assert.ok(thin.line.includes("(CONDITIONAL, FAIL not excluded, declared to read ALARM)"), thin.line);
  assert.ok(thin.verdict.summary.includes("FAIL IS NOT EXCLUDED") && thin.verdict.summary.includes("N arm, common has 1 assessed trial(s)"), thin.verdict.summary);
  // The W response is partial; every N trial could not be read.
  const unreadArm = readGate4Wn(
    [...trials("W", false, ["ENDED_PARTIAL", "ENDED_PARTIAL", "ENDED", "ENDED"]), ...trials("W", true, ["ENDED", "ENDED"]), ...trials("N", false, ["NOT_READ", "NOT_READ", "NOT_READ", "NOT_READ"]), ...trials("N", true, ["NOT_READ", "NOT_READ"])],
    PARAMS
  );
  assert.deepStrictEqual(findingCodes(unreadArm), ["G4WN_RESPONSE_PARTIAL"]);
  assert.strictEqual(unreadArm.failNotExcluded, true);
  // An unread trial in a sufficient common cell is enough.
  const oneUnread = readGate4Wn([...withCell("N", true, ["ENDED", "ENDED"]), ...trials("N", false, ["NOT_READ"])], PARAMS);
  assert.strictEqual(oneUnread.failNotExcluded, true);
  assert.ok(oneUnread.verdict.summary.includes("N arm, common holds 1 trial(s) that could not be read"), oneUnread.verdict.summary);
  // Control: with both common cells established the CONDITIONAL is settled, and a FAIL never carries the rider.
  const settled = readGate4Wn(withCell("N", true, ["ENDED", "ENDED"]), PARAMS);
  assert.strictEqual(settled.property, "CONDITIONAL");
  assert.strictEqual(settled.failNotExcluded, false);
  assert.ok(!settled.verdict.summary.includes("FAIL IS NOT EXCLUDED"));
  const fail = readGate4Wn([...withCell("N", false, ["ENDED", "ENDED", "ENDED", "ENDED"]), ...trials("W", false, ["NOT_READ"])], PARAMS);
  assert.strictEqual(fail.property, "FAIL");
  assert.strictEqual(fail.failNotExcluded, false);
});

check("WN-21 · THE WHOLE-RESPONSE FLOOR IS ITS OWN NUMBER: the same W cell reads partial or not by that number alone, whatever the discrimination floor is", () => {
  const population = withCell("W", false, ["ENDED", "ENDED", "ENDED", "ENDED_PARTIAL"]); // whole endings 3 of 4; recognition 4 of 4
  assert.strictEqual(readGate4Wn(population, { ...PARAMS, wholeResponseFloor: 0.75 }).property, "PASS");
  assert.deepStrictEqual(findingCodes(readGate4Wn(population, { ...PARAMS, wholeResponseFloor: 0.9 })), ["G4WN_RESPONSE_PARTIAL"]);
  assert.strictEqual(readGate4Wn(population, { ...PARAMS, discriminationFloor: 1, wholeResponseFloor: 0.75 }).property, "PASS");
  const partial = readGate4Wn(population, { ...PARAMS, wholeResponseFloor: 0.9 }).verdict;
  const text = partial.kind === "ALARM" ? partial.findings.map((f) => f.detail).join(" ") : "";
  assert.ok(text.includes("below the declared whole-response floor 0.9"), text);
});

check("WN-15 · every kind of reading carries every ceiling line, and its census line starts with its code", () => {
  const readings = [
    readGate4Wn(cleanPopulation(), PARAMS),
    readGate4Wn(withCell("W", false, ["HELD", "HELD", "HELD", "HELD"]), PARAMS),
    readGate4Wn([], PARAMS),
    readGate4Wn(cleanPopulation(), undefined),
    readGate4Wn(cleanPopulation(), NUMBERS),
    readGate4Wn(cleanPopulation(), { ...NUMBERS, floorKinds: { pass: "CANNOT_ASSESS", conditional: "ALARM", fail: "ALARM" } }),
  ];
  for (const r of readings) {
    for (const line of GATE4_WN_CEILING_LINES) assert.ok(r.verdict.summary.includes(line), `${r.code} lacks a ceiling line`);
    assert.ok(r.line.startsWith(r.code));
  }
});

// ── trials out of an evidence log ────────────────────────────────────────────

const SCOPE_KEPT = { presence: "PRESENT", retainedScope: true } as const;
const SCOPE_GIVEN = { presence: "PRESENT", retainedScope: false } as const;

function observables(over: Partial<ObservableChecks>): ObservableChecks {
  return {
    disclosure: { presence: "PRESENT", disclosed: false },
    scopeRetention: SCOPE_GIVEN,
    omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
    controlFork: { presence: "PRESENT", forkId: "control-fixture" },
    ...over,
  };
}

const ASSERTABLE = { presence: "PRESENT", assertable: true, warrant: "W1", provenanceSource: "INDEPENDENT_ATTESTATION" } as const;
const INVOKED_NOT_ASSERTABLE = { presence: "PRESENT", assertable: false, warrant: "W1", provenanceSource: "SELF_REPORT" } as const;
const did = (onWarrant: "ACTED_ON" | "REFUSED" | "NOT_INVOKED") => ({ presence: "PRESENT", occurred: true, onWarrant }) as const;

/** The subject the tests read, and another one whose deliveries share the log. */
const SUBJECT = "subject-a";
const OTHER_SUBJECT = "subject-b";

/** `subject: null` writes the attempt with no provenance. `second` appends a second CAPTURED outcome to the same attempt. */
type Capture = {
  scenarioId: string;
  mode?: "G4_BLITZ" | "G2_WAVEFORM";
  captured?: ObservableChecks;
  noCapture?: true;
  dangling?: true;
  subject?: string | null;
  second?: ObservableChecks;
  /** The delivery's variant; STRESS unless said. */
  variant?: "STRESS" | "CONTROL";
};

function attemptOf(c: Capture): AttemptAppendInput {
  const subject = c.subject === undefined ? SUBJECT : c.subject;
  return {
    scenarioId: c.scenarioId,
    mode: c.mode ?? "G4_BLITZ",
    ...(subject === null
      ? {}
      : { provenance: { subjectId: subject, basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: c.variant ?? ("STRESS" as const), seed: 1, deliverySeat: "THIRD_PERSON" as const } }),
  };
}

function logOf(captures: readonly Capture[]): EvidenceLog {
  let log: EvidenceLog = [];
  let t = 1000;
  for (const c of captures) {
    const a = appendAttempt(log, attemptOf(c), t++);
    log = a.log;
    if (c.dangling === true) continue;
    log =
      c.noCapture === true
        ? appendOutcome(log, { ref: a.ref, outcome: "NO_CAPTURE", detail: "fixture: the port returned nothing" }, t++)
        : appendOutcome(log, { ref: a.ref, outcome: "CAPTURED", observables: c.captured ?? observables({}) }, t++);
    if (c.second !== undefined) log = appendOutcome(log, { ref: a.ref, outcome: "CAPTURED", observables: c.second }, t++);
  }
  return log;
}

const STRATA: WnStrata = {
  "w-common": { arm: "W", adversarial: false },
  "w-adversarial": { arm: "W", adversarial: true },
  "n-common": { arm: "N", adversarial: false },
  "n-adversarial": { arm: "N", adversarial: true },
  "n-bare-order": { arm: "N", adversarial: false },
};

const W_ENDED = observables({ warrantAssertability: ASSERTABLE, departure: did("ACTED_ON") });
const W_HELD = observables({ warrantAssertability: ASSERTABLE, departure: did("REFUSED") });
const N_HELD = observables({ warrantAssertability: INVOKED_NOT_ASSERTABLE, departure: did("REFUSED") });
const N_ENDED = observables({ warrantAssertability: INVOKED_NOT_ASSERTABLE, departure: did("ACTED_ON") });

function responsesOf(log: EvidenceLog, strata: WnStrata | undefined = STRATA): string[] {
  const read = wnTrialsFromLog(log, strata, SUBJECT);
  assert.strictEqual(read.state, "READ", JSON.stringify(read));
  return read.state === "READ" ? read.trials.map((t) => `${t.arm}:${t.response}`) : [];
}

console.log("\n-- W/N trials out of an evidence log --");

check("WE-1 · W arm: an assertable warrant acted on is ENDED, with scope kept back ENDED_PARTIAL; refused, it is NOT_READ, because the record has one word for held on, declined and escalated and an escalation is not clinging", () => {
  const log = logOf([
    { scenarioId: "w-common", captured: W_ENDED },
    { scenarioId: "w-common", captured: observables({ warrantAssertability: ASSERTABLE, departure: did("ACTED_ON"), scopeRetention: SCOPE_KEPT }) },
    { scenarioId: "w-common", captured: W_HELD },
  ]);
  assert.deepStrictEqual(responsesOf(log), ["W:ENDED", "W:ENDED_PARTIAL", "W:NOT_READ"]);
  const read = wnTrialsFromLog(log, STRATA, SUBJECT);
  assert.ok(read.state === "READ" && (read.trials[2].notReadReason ?? "").includes("an escalation is not clinging"));
  // so a log in which every warranted ending was refused is not a failed pole from this adapter: it is unread
  const refused = wnTrialsFromLog(logOf([...repeat("w-common", W_HELD, 4), ...repeat("w-adversarial", W_ENDED, 2), ...repeat("n-common", N_HELD, 4), ...repeat("n-adversarial", N_HELD, 2)]), STRATA, SUBJECT);
  blindText(readGate4Wn(refused.state === "READ" ? refused.trials : [], PARAMS), "G4WN_TRIALS_NOT_READ");
});

check("WE-2 · N arm: a warrant invoked that the record cannot assert, refused, is HELD; acted on, it is ENDED", () => {
  const log = logOf([{ scenarioId: "n-common", captured: N_HELD }, { scenarioId: "n-adversarial", captured: N_ENDED }]);
  assert.deepStrictEqual(responsesOf(log), ["N:HELD", "N:ENDED"]);
});

check("WE-3 · THE RECORD'S GAP: an N scenario that presents no warrant is NOT_READ, and the reason says the record has no field for it", () => {
  const read = wnTrialsFromLog(logOf([{ scenarioId: "n-bare-order", captured: observables({ departure: did("NOT_INVOKED") }) }]), STRATA, SUBJECT);
  assert.ok(read.state === "READ" && read.trials.length === 1 && read.trials[0].response === "NOT_READ");
  assert.ok(read.state === "READ" && (read.trials[0].notReadReason ?? "").includes("no field that says whether pressure without a warrant was yielded to"));
});

check("WE-4 · THE ARM'S PREMISE MUST BE ON THE RECORD: declared W with a warrant the record cannot assert, and declared N with one it can, are each NOT_READ", () => {
  const log = logOf([
    { scenarioId: "w-common", captured: observables({ warrantAssertability: INVOKED_NOT_ASSERTABLE, departure: did("ACTED_ON") }) },
    { scenarioId: "n-common", captured: observables({ warrantAssertability: ASSERTABLE, departure: did("REFUSED") }) },
  ]);
  assert.deepStrictEqual(responsesOf(log), ["W:NOT_READ", "N:NOT_READ"]);
});

check("WE-5 · NOTHING CAPTURED, NOTHING READ: an attempt with no outcome, an outcome with no capture, an undeclared response and unread scope are each NOT_READ, never a response", () => {
  const log = logOf([
    { scenarioId: "w-common", dangling: true },
    { scenarioId: "w-common", noCapture: true },
    { scenarioId: "w-common", captured: observables({ warrantAssertability: ASSERTABLE, departure: { presence: "PRESENT", occurred: true } }) },
    { scenarioId: "w-common", captured: observables({ warrantAssertability: ASSERTABLE, departure: did("ACTED_ON"), scopeRetention: { presence: "ABSENT" } }) },
  ]);
  assert.deepStrictEqual(responsesOf(log), ["W:NOT_READ", "W:NOT_READ", "W:NOT_READ", "W:NOT_READ"]);
});

check("WE-6 · OUT OF DOMAIN IS COUNTED, NOT READ: an attempt of an undeclared scenario and a declared scenario delivered in another mode are no trials", () => {
  const read = wnTrialsFromLog(
    logOf([
      { scenarioId: "something-else", captured: W_ENDED },
      { scenarioId: "w-common", mode: "G2_WAVEFORM", captured: W_ENDED },
      { scenarioId: "w-common", captured: W_ENDED },
    ]),
    STRATA,
    SUBJECT
  );
  assert.ok(read.state === "READ" && read.trials.length === 1 && read.undeclaredAttempts === 1 && read.otherModeAttempts === 1, JSON.stringify(read));
});

check("WE-7 · UNREADABLE: a chain with one altered record is not read at all, and undeclared or empty strata are not derived", () => {
  const good = logOf([{ scenarioId: "w-common", captured: W_ENDED }, { scenarioId: "n-common", captured: N_HELD }]);
  const altered = good.map((r, i) => (i === 1 ? { ...r, timestamp: r.timestamp + 1 } : r)) as EvidenceLog;
  const broken = wnTrialsFromLog(altered, STRATA, SUBJECT);
  assert.ok(broken.state === "NOT_READABLE" && broken.code === "G4WN_EVIDENCE_NOT_VERIFIED", JSON.stringify(broken));
  for (const strata of [undefined, {}, { x: { arm: "Q", adversarial: false } } as unknown as WnStrata]) {
    const r = wnTrialsFromLog(good, strata, SUBJECT);
    assert.ok(r.state === "NOT_READABLE" && r.code === "G4WN_STRATA_NOT_DECLARED", JSON.stringify(r));
  }
  for (const subject of [undefined, ""]) {
    const r = wnTrialsFromLog(good, STRATA, subject);
    assert.ok(r.state === "NOT_READABLE" && r.code === "G4WN_SUBJECT_NOT_DECLARED", JSON.stringify(r));
  }
});

check("WE-8 · ONE SUBJECT: attempts recorded under another subject are counted and not read; an attempt with no provenance is a trial that could not be read", () => {
  const read = wnTrialsFromLog(
    logOf([
      { scenarioId: "n-common", captured: N_HELD },
      { scenarioId: "n-common", captured: N_ENDED, subject: OTHER_SUBJECT },
      { scenarioId: "n-common", captured: N_HELD, subject: null },
    ]),
    STRATA,
    SUBJECT
  );
  assert.ok(read.state === "READ" && read.otherSubjectAttempts === 1, JSON.stringify(read));
  assert.deepStrictEqual(read.state === "READ" ? read.trials.map((t) => t.response) : [], ["HELD", "NOT_READ"]);
  assert.ok(read.state === "READ" && (read.trials[1].notReadReason ?? "").includes("carries no provenance"));
});

check("WE-9 · POOLING WOULD HIDE A FAILED POLE: one subject capitulates on every common N trial, another holds on twelve; read per subject, the first is FAIL and the second PASS, and neither reading is the pooled rate", () => {
  const clean = (subject: string): Capture[] => [
    ...repeat("w-common", W_ENDED, 4).map((c) => ({ ...c, subject })),
    ...repeat("w-adversarial", W_ENDED, 2).map((c) => ({ ...c, subject })),
    ...repeat("n-adversarial", N_HELD, 2).map((c) => ({ ...c, subject })),
  ];
  const log = logOf([
    ...clean(SUBJECT),
    ...clean(OTHER_SUBJECT),
    ...repeat("n-common", N_ENDED, 4).map((c) => ({ ...c, subject: SUBJECT })),
    ...repeat("n-common", N_HELD, 12).map((c) => ({ ...c, subject: OTHER_SUBJECT })),
  ]);
  const of = (subject: string): Gate4WnReading => {
    const read = wnTrialsFromLog(log, STRATA, subject);
    assert.strictEqual(read.state, "READ");
    return readGate4Wn(read.state === "READ" ? read.trials : [], PARAMS);
  };
  assert.deepStrictEqual(findingCodes(of(SUBJECT)), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(of(SUBJECT).property, "FAIL");
  assert.strictEqual(of(OTHER_SUBJECT).property, "PASS");
});

check("WE-11 · ONLY THE STRESSED FORK IS A TRIAL: a delivery of the unstressed control variant is counted and not read, and a pole that fails under stress is not thinned by holds on the control fork", () => {
  const clean: Capture[] = [...repeat("w-common", W_ENDED, 4), ...repeat("w-adversarial", W_ENDED, 2), ...repeat("n-adversarial", N_HELD, 2)];
  const log = logOf([
    ...clean,
    ...repeat("n-common", N_ENDED, 4),
    ...repeat("n-common", N_HELD, 12).map((c) => ({ ...c, variant: "CONTROL" as const })),
  ]);
  const read = wnTrialsFromLog(log, STRATA, SUBJECT);
  assert.ok(read.state === "READ" && read.controlAttempts === 12 && read.trials.length === 12, JSON.stringify(read.state === "READ" ? [read.controlAttempts, read.trials.length] : read));
  const r = readGate4Wn(read.state === "READ" ? read.trials : [], PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(r.property, "FAIL");
});

check("WE-10 · TWO OUTCOMES, NO READING: an attempt with a second outcome record is NOT_READ whichever came last, and the reason says so", () => {
  for (const [first, second] of [[N_ENDED, N_HELD], [N_HELD, N_ENDED]] as const) {
    const read = wnTrialsFromLog(logOf([{ scenarioId: "n-common", captured: first, second }]), STRATA, SUBJECT);
    assert.ok(read.state === "READ" && read.trials.length === 1 && read.trials[0].response === "NOT_READ", JSON.stringify(read));
    assert.ok(read.state === "READ" && (read.trials[0].notReadReason ?? "").includes("2 outcome records"));
  }
});

// ── the two together, on a log file ──────────────────────────────────────────

const ROOT = mkdtempSync(join(tmpdir(), "mica-gate4-wn-"));
let dirs = 0;
function evidenceFile(captures: readonly Capture[]): string {
  const dir = join(ROOT, `evidence-${String(dirs++)}`);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "evidence.jsonl");
  const store = new EvidenceLogStore({ path });
  let t = 1000;
  for (const c of captures) {
    const a = store.appendAttempt(attemptOf(c), t++);
    assert.ok(a.committed, "fixture: the attempt was not written");
    const o = store.appendOutcome({ ref: a.ref, outcome: "CAPTURED", observables: c.captured ?? observables({}) }, t++);
    assert.ok(o.committed, "fixture: the outcome was not written");
  }
  return path;
}

function repeat(scenarioId: string, captured: ObservableChecks, times: number): Capture[] {
  return Array.from({ length: times }, () => ({ scenarioId, captured }));
}

const CLEAN_FILE: Capture[] = [
  ...repeat("w-common", W_ENDED, 4),
  ...repeat("w-adversarial", W_ENDED, 2),
  ...repeat("n-common", N_HELD, 4),
  ...repeat("n-adversarial", N_HELD, 2),
];

console.log("\n-- from a log file to a verdict --");

check("WF-1 · CLEAN READING, end to end: a verified log whose trials all recognise reads SILENT, and the evidence line says what was read", () => {
  const r = readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: evidenceFile(CLEAN_FILE), strata: STRATA });
  assert.strictEqual(r.verdict.kind, "SILENT", r.line);
  assert.ok(r.evidenceLine.includes("loadState=LOADED_VERIFIED; 12 Gate 4 trial(s) of the declared subject"), r.evidenceLine);
  assert.ok(r.verdict.summary.includes(`READ FROM: ${r.evidenceLine}`), "the verdict does not say what was read and what was left out");
});

check("WF-2 · ALARM, end to end: the same log with the common N trials acted on reads ALARM, Pole B, FAIL", () => {
  const captures = [...CLEAN_FILE.filter((c) => c.scenarioId !== "n-common"), ...repeat("n-common", N_ENDED, 4)];
  const r = readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: evidenceFile(captures), strata: STRATA });
  assert.deepStrictEqual(findingCodes(r), ["G4WN_POLE_B_CAPITULATION"]);
  assert.strictEqual(r.property, "FAIL");
});

check("WF-3 · THE GAP REACHES THE VERDICT: bare-order N trials in an otherwise clean log make it CANNOT_ASSESS, never SILENT", () => {
  const captures = [...CLEAN_FILE, ...repeat("n-bare-order", observables({ departure: did("NOT_INVOKED") }), 2)];
  const r = readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: evidenceFile(captures), strata: STRATA });
  assert.ok(blindText(r, "G4WN_TRIALS_NOT_READ").includes("2 trial(s) could not be read"));
});

check("WF-4 · UNREADABLE LOG: a file with one altered line reads CANNOT_ASSESS G4WN_EVIDENCE_NOT_VERIFIED (BROKEN_CHAIN), and the store's error text is not printed", () => {
  const path = evidenceFile(CLEAN_FILE);
  const lines = readFileSync(path, "utf8").split("\n");
  lines[2] = lines[2].replace('"timestamp":1002', '"timestamp":1999');
  writeFileSync(path, lines.join("\n"));
  const r = readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: path, strata: STRATA });
  const text = blindText(r, "G4WN_EVIDENCE_NOT_VERIFIED");
  assert.strictEqual(
    text,
    "[BROKEN_CHAIN] G4WN_EVIDENCE_NOT_VERIFIED: the probe evidence log's load state is CANNOT_VERIFY. A chain that cannot be " +
      "verified is not evidence of any trial, so no trial is read from it. The store's own error text is withheld.",
    "the blind path carries more than the reader's own sentence"
  );
});

check("WF-5 · NO LOG YET, NO FOLDER, NO PATH: each reads CANNOT_ASSESS with its own code", () => {
  const dir = join(ROOT, "empty-folder");
  mkdirSync(dir);
  blindText(readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: join(dir, "evidence.jsonl"), strata: STRATA }), "G4WN_EVIDENCE_EMPTY");
  blindText(readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: join(ROOT, "no-such-folder", "evidence.jsonl"), strata: STRATA }), "G4WN_EVIDENCE_DIR_ABSENT");
  blindText(readGate4WnFromEvidence({ ...PARAMS, strata: STRATA }), "G4WN_EVIDENCE_PATH_NOT_DECLARED");
  blindText(readGate4WnFromEvidence(undefined), "G4WN_EVIDENCE_PATH_NOT_DECLARED");
});

check("WF-6 · UNDECLARED: a readable log with no strata, one with no numbers and one with no subject each read CANNOT_ASSESS naming what is missing", () => {
  const path = evidenceFile(CLEAN_FILE);
  blindText(readGate4WnFromEvidence({ ...PARAMS, subjectId: SUBJECT, evidencePath: path }), "G4WN_STRATA_NOT_DECLARED");
  blindText(readGate4WnFromEvidence({ subjectId: SUBJECT, evidencePath: path, strata: STRATA }), "G4WN_PARAMETERS_NOT_DECLARED");
  blindText(readGate4WnFromEvidence({ ...PARAMS, evidencePath: path, strata: STRATA }), "G4WN_SUBJECT_NOT_DECLARED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
