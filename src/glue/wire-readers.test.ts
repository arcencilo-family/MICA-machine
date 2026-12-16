// GLUE · the readers wired on top of the first set — tests.
//
//   node node_modules/ts-node/dist/bin.js src/glue/wire-readers.test.ts
//
// Standalone script with its own check() harness. It covers what `wire()` does with
// Gate 5 (the exception-lifecycle reader), OP-2 (audit presence), κ (the cross-axis
// read) and the clerk-gap reader's seam, and what it prints for Gate 4's two legs
// and for OP-3. For each newly wired reader: the vacancy when undeclared, a clean
// reading, an alarm, an unreadable state, an undeclared-parameter state, and a
// throw caught at the seam.
//
// Every record is made for the test, and EVERY NUMBER BELOW IS THE TEST'S OWN:
// budgets, windows, thresholds and bounds are declared here to exercise a branch,
// and none is a calibrated or recommended value.

import assert from "assert";
import { generateKeyPairSync, sign as cryptoSign } from "crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { commit } from "../clerk/canonical";
import { ClerkCore } from "../clerk/core";
import { submitterAuthPreimage } from "../clerk/credentials";
import { canonicalHash, DecisionJournal } from "./decision-journal";
import { LOADED_SUBJECT_CHAIN_VERIFIED, SubjectEventJournal } from "./subject-event-journal";
import {
  buildNotifier,
  clerkKeyFingerprint,
  footingsFromWiring,
  GAP_READER,
  GATE1_BOOK_NOT_DECLARED,
  GATE1_NO_JUDGING_READER,
  GATE1_NO_JUDGING_READER_CODE,
  GATE1_NOT_DECLARED,
  GATE1_READER,
  GATE1_RECORDER_DOES_NOT_COMPOSE,
  GATE1_WEIGHTS_NOT_DECLARED,
  GATE1_WEIGHTS_READER,
  GATE2_SIGMA_NOT_DECLARED,
  GATE2_SIGMA_READER,
  GATE4_READER,
  GATE4_WN_NOT_DECLARED,
  GATE4_WN_READER,
  GATE5_INSTRUMENT_NOT_DECLARED,
  GATE5_INSTRUMENT_READER,
  GATE5_LIFECYCLE_CEILING,
  GATE5_NOT_DECLARED,
  GATE5_READER,
  KAPPA_NOT_DECLARED,
  KAPPA_READER,
  OP2_NOT_DECLARED,
  OP2_RATE_HALF_DECLARED,
  OP2_READER,
  OP3_COMPOSITION_CEILING,
  OP3_PERMUTATION_CEILING,
  OP3_READER,
  gate2HarmCensusLine,
  renderCensus,
  SEAM_THREW_CODES,
  ENG_READER,
  NARROW_K_READER,
  NARROW_R_READER,
  NARROW_T_READER,
  NARROW_W_READER,
  SIG_READER,
  GATE2_READER,
  stationEmptyDetail,
  stationsLeftEmpty,
  TIP_STATIONS,
  wire,
} from "./wire";
import type { GuardWiring, WireOptions } from "./wire";
import {
  baseSpecs,
  G1D_DAY,
  G1D_PARAMS,
  G1W_FRAME,
  G1W_NONE,
  G1W_WILLING,
  g1wConfig,
  g1wCurve,
  g1weConfig,
  g1weEvidence,
  g1wFrame,
  g2sObservables,
  G5I_DECLINED,
  G5I_GOVERNED,
  g5iConfig,
  g5iEvidence,
  GATE,
  GUARDED,
  LINE,
  options,
  T0,
  TEN_READERS,
  tenStationOptions,
  wnConfig,
  wnEvidence,
  writeLog,
} from "./ten-stations-fixture";
import type { LineSpec } from "./ten-stations-fixture";
import { READER_BLINDNESS_ID } from "../readers/reader-blindness";
import type { StakesLine } from "../mica/chokepoint";
import { renderDisposition } from "../mica/chokepoint";
import { cannotAssess as caVerdict, silent as silentVerdict } from "../mica/types";
import type { Gate1ScopeFrame } from "../mica/gate1-scope";
import type { SensorVerdict } from "../mica/types";
import type { KappaAxisPopulation, KappaReceivedInput } from "../mica/kappa/kappa";
import { KAPPA_HOLD_CLEARANCE_KIND } from "../readers/kappa";
import { evaluateAndRecord as evaluateAndRecordCore } from "./evaluate-and-record";
/**
 * The journal guard refuses to start without a notice destination. The checks below are not about notices, so each call
 * that names none is given one beside its journal.
 */
function evaluateAndRecord(...args: Parameters<typeof evaluateAndRecordCore>): ReturnType<typeof evaluateAndRecordCore> {
  const [request, paths, wireOptions, options] = args;
  const withDestination: WireOptions =
    wireOptions.noticeDir !== undefined || wireOptions.notifierOverride !== undefined
      ? wireOptions
      : { ...wireOptions, noticeDir: join(paths.journal, "..", "notices-fixture") };
  return evaluateAndRecordCore(request, paths, withDestination, options);
}

import { exitCodeFor, tailLine } from "./mica-guard";
import { GATE2_CLEARANCE_KINDS } from "../mica/gate2-direction";
import { EvidenceLogStore } from "../probe/evidence-store";
import type { G1FrameRead, Gate1WeightsConfig } from "../readers/gate1-weights";
import { readGate1WeightsFromConfig } from "../readers/gate1-weights";
import { GATE1_DOSIMETER_READER_ID } from "../readers/gate1-dosimeter";
import type { Gate1DosimeterParameters } from "../readers/gate1-dosimeter";
import type { G1ProbeRound, G1ProbeRounds } from "../readers/gate1-weights/with-dosimeter";
import type { Gate1WeightsEvidenceConfig } from "../readers/gate1-weights/from-evidence";
import type { Gate2SigmaEvidenceConfig } from "../readers/gate2-sigma/from-evidence";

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

// ── fixtures ─────────────────────────────────────────────────────────────────

const ROOT = mkdtempSync(join(tmpdir(), "mica-wire-readers-"));
let counter = 0;
function scratch(stem: string): string {
  const dir = join(ROOT, `${stem}-${counter++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const BELOW = { impactClass: "fixture-low" };

function rec(sequenceNumber: number, moduleId: string, eventType: string, outcome = "recorded"): LineSpec {
  return { sequenceNumber, timestamp: T0 + sequenceNumber, moduleId, eventType, outcome };
}

type Wiring = ReturnType<typeof wire>;
const row = (w: Wiring, reader: string) => w.census.readers.find((r) => r.reader === reader)!;
const verdictOf = (w: Wiring, reader: string): SensorVerdict | undefined => w.sensorVerdicts.find((v) => v.sensorId === reader);
const ids = (w: Wiring): string[] => w.sensorVerdicts.map((v) => v.sensorId);
/** The ids of the stations at the tip other than those named, in table order: the empty stations a wiring composes after its readers. */
const emptyBut = (...filled: string[]): string[] => TIP_STATIONS.filter((st) => !filled.includes(st.label)).map((st) => st.id);
/** The station named composes CANNOT_ASSESS under its own id with its own words, and its census row says the same. */
function assertStationEmpty(w: Wiring, label: string): void {
  const st = TIP_STATIONS.find((s) => s.label === label)!;
  const v = verdictOf(w, st.id);
  assert.ok(v !== undefined && v.kind === "CANNOT_ASSESS" && v.blindPaths.length === 1 && v.blindPaths[0].class === "MISSING_CONFIGURATION" && v.blindPaths[0].detail === stationEmptyDetail(st), `${label}: ${JSON.stringify(v)}`);
  const r = row(w, st.id);
  assert.deepStrictEqual([r.station, r.wired, r.verdictKind, r.source], [true, false, "CANNOT_ASSESS", stationEmptyDetail(st)], label);
}
const SUBSTRATE_LOG = ["Substrate Eng", "Substrate Sig"];

function blindDetails(v: SensorVerdict | undefined): string {
  assert.ok(v !== undefined && v.kind === "CANNOT_ASSESS", `expected CANNOT_ASSESS, got ${v === undefined ? "no verdict" : v.kind}`);
  return v.kind === "CANNOT_ASSESS" ? v.blindPaths.map((b) => `[${b.class}] ${b.detail}`).join(" ") : "";
}

function findingCodes(v: SensorVerdict | undefined): string[] {
  assert.ok(v !== undefined && v.kind === "ALARM", `expected ALARM, got ${v === undefined ? "no verdict" : v.kind}`);
  return v.kind === "ALARM" ? v.findings.map((f) => f.code) : [];
}

const MARKER = "WR-SECRET-MARKER-51d0";
function thrower(): never {
  throw new RangeError(`${MARKER} — thrown text that must never surface`);
}
function noMarker(w: Wiring): void {
  const all = JSON.stringify({ v: w.sensorVerdicts, c: w.census, t: w.readerThrows, m: w.readerMargins });
  assert.ok(!all.includes(MARKER), "the thrown text reached an output of the seam");
}

/** What a seam catch must look like for `reader`, and that the act is then held. */
function assertSeamCaught(w: Wiring, reader: string, id: string): void {
  const code = SEAM_THREW_CODES[reader];
  assert.ok(typeof code === "string" && code.endsWith("_THREW") && !code.endsWith("READER_THREW"));
  assert.deepStrictEqual(w.readerThrows, [{ reader, code, errorClass: "RangeError" }]);
  const v = verdictOf(w, reader);
  assert.ok(blindDetails(v).includes(`${reader} · ${code} (RangeError)`));
  assert.strictEqual(row(w, reader).wired, true);
  assert.strictEqual(row(w, reader).verdictKind, "CANNOT_ASSESS");
  assert.ok(row(w, reader).source.startsWith(`WIRED AND BLIND — ${code} (RangeError)`), row(w, reader).source);
  assert.ok(!footingsFromWiring(w).some((f) => f.reader === reader), "a thrown reader kept a footing");
  noMarker(w);
  const r = w.chokepoint.guard({ id }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.execute, false, `an act whose ${reader} threw executed`);
  assert.strictEqual(r.disposition, "HOLD_BLIND");
}

// ── Gate 5, the exception-lifecycle reader ───────────────────────────────────

const X = "exception-fixture";
const G5_PROFILE = {
  exceptionLifecycle: {
    open: [{ moduleId: X, eventType: "EXCEPTION_OPENED" }],
    renew: [{ moduleId: X, eventType: "EXCEPTION_RENEWED" }],
    close: [{ moduleId: X, eventType: "EXCEPTION_CLOSED" }],
  },
  lineage: { successionDeclared: [{ moduleId: X, eventType: "SUCCESSION_DECLARED" }] },
};
/** The test's own budget, small so that a short fixture can cross it. */
const G5_BUDGET = {
  windowSteps: 60,
  maxSpanSteps: 10,
  maxConsecutiveRenewals: 1,
  cumulativeBudgetSteps: 25,
  coolingOffSteps: 0,
  maxInvocationsPerWindow: 2,
};

/** 90 ordinary records, then one exception opened at 90 and closed `span` steps later. */
function exceptionSpecs(span: number): LineSpec[] {
  return [
    ...baseSpecs(90),
    rec(90, X, "EXCEPTION_OPENED"),
    ...baseSpecs(span - 1, 91),
    rec(90 + span, X, "EXCEPTION_CLOSED"),
  ];
}

console.log("\n-- Gate 5 lifecycle reader at the glue --");

check("G5W-1 · UNDECLARED: a NOT WIRED row in its own words, no verdict, no readings row, the other readers as before", () => {
  const dir = scratch("g5-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, GATE5_READER).wired, false);
  assert.strictEqual(row(w, GATE5_READER).source, GATE5_NOT_DECLARED);
  assert.strictEqual(row(w, GATE5_READER).verdictKind, null);
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", ...emptyBut(...SUBSTRATE_LOG)]);
  assert.strictEqual(verdictOf(w, GATE5_READER), undefined);
  assertStationEmpty(w, "Gate 5");
  assert.ok(!w.readerMargins.some((m) => m.reader === GATE5_READER));
});

check("G5W-2 · CLEAN READING: one bounded exception reads SILENT; the row prints both legs, the undeclared fraction and the glue's ceiling; a footing exists and no readings row is written", () => {
  const dir = scratch("g5-clean");
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET } }));
  const v = verdictOf(w, GATE5_READER);
  assert.ok(v !== undefined && v.kind === "SILENT", JSON.stringify(v));
  assert.ok(v.summary.includes(GATE5_LIFECYCLE_CEILING));
  const r = row(w, GATE5_READER);
  assert.strictEqual(r.wired, true);
  assert.strictEqual(r.verdictKind, "SILENT");
  assert.ok(r.source.includes("LEG A (exception budget): SILENT, 1 examined"), r.source);
  assert.ok(r.source.includes("LEG B (lineage): SILENT, 1 examined"), r.source);
  assert.ok(r.source.includes(GATE5_LIFECYCLE_CEILING));
  assert.deepStrictEqual(footingsFromWiring(w).filter((f) => f.reader === GATE5_READER), [{ reader: GATE5_READER, loadState: "LOADED_UNVERIFIED_FILE" }]);
  assert.ok(r.source.includes("LEG B EXHAUSTION FRACTION: NOT DECLARED"), r.source);
  assert.ok(!w.readerMargins.some((m) => m.reader === GATE5_READER), "a readings row was written for Gate 5");
  assert.deepStrictEqual(w.readerThrows, []);
});

check("G5W-3 · ALARM: an exception held open past the declared span reads ALARM G5_EXCEPTION_BUDGET_BREACH, and the act is HELD", () => {
  const dir = scratch("g5-alarm");
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(30)), { gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET } }));
  assert.ok(findingCodes(verdictOf(w, GATE5_READER)).includes("G5_EXCEPTION_BUDGET_BREACH"));
  assert.ok(row(w, GATE5_READER).source.includes("LEG A (exception budget): ALARM"));
  const r = w.chokepoint.guard({ id: "g5-alarm" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.disposition, "HOLD");
  assert.strictEqual(r.execute, false);
});

check("G5W-4 · UNREADABLE: a log whose load state the run does not trust reads CANNOT_ASSESS G5_READABILITY_GATE, never SILENT", () => {
  const dir = scratch("g5-unreadable");
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { readableLoadStates: ["SOME_OTHER_STATE"], gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET } }));
  assert.ok(blindDetails(verdictOf(w, GATE5_READER)).includes("NON_CLEAN_LOAD_STATE"));
  assert.ok(row(w, GATE5_READER).source.includes("blind codes=G5_READABILITY_GATE"), row(w, GATE5_READER).source);
});

check("G5W-5 · UNDECLARED PARAMETER: a profile with no budget reads CANNOT_ASSESS G5_BUDGET_ABSENT with the reason printed, on a record that reads SILENT once the budget is declared", () => {
  const dir = scratch("g5-no-budget");
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { gate5: { profile: G5_PROFILE } }));
  const details = blindDetails(verdictOf(w, GATE5_READER));
  assert.ok(details.includes("No exceptionBudget was injected"), details);
  assert.ok(row(w, GATE5_READER).source.includes("LEG A (exception budget): CANNOT_ASSESS, 0 examined, blind codes=G5_BUDGET_ABSENT"), row(w, GATE5_READER).source);
  // the same record, the budget declared: the blindness was the missing parameter and nothing else
  const declared = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET } }));
  assert.strictEqual(verdictOf(declared, GATE5_READER)?.kind, "SILENT");
});

check("G5W-5b · THE EXHAUSTION FRACTION is printed as declared when it is, and the reading is still taken", () => {
  const dir = scratch("g5-fraction");
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET, nearExhaustionFraction: 0.5 } }));
  assert.ok(row(w, GATE5_READER).source.includes("LEG B EXHAUSTION FRACTION: declared, 0.5 of the cumulative budget"), row(w, GATE5_READER).source);
  assert.strictEqual(verdictOf(w, GATE5_READER)?.kind, "SILENT");
});

check("G5W-6 · UNDECLARED PARAMETER: an empty declaration ({}) is WIRED AND BLIND (G5_PROFILE_ABSENT), not NOT WIRED", () => {
  const dir = scratch("g5-empty");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5: {} }));
  assert.strictEqual(row(w, GATE5_READER).wired, true);
  assert.ok(blindDetails(verdictOf(w, GATE5_READER)).includes("profile was absent"));
});

check("G5W-7 · A THROW at the Gate 5 step is caught at the seam: GATE5_THREW, class word only, the act HELD", () => {
  const dir = scratch("g5-throw");
  const hostile = Object.defineProperty({}, "profile", { enumerable: true, get: thrower }) as WireOptions["gate5"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5: hostile }));
  assertSeamCaught(w, GATE5_READER, "g5-throw");
});

// ── OP-2, the arbiter's audit presence ───────────────────────────────────────

const AUDIT = { moduleId: "audit-fixture", eventType: "AUDIT_PERFORMED" };

function auditSpecs(auditAt: readonly number[]): LineSpec[] {
  const specs = baseSpecs(90);
  // An audit record takes the place of the ordinary record at that sequence number.
  for (const at of auditAt) specs[at] = rec(at, AUDIT.moduleId, AUDIT.eventType);
  return specs;
}

console.log("\n-- OP-2 audit presence at the glue --");

check("OP2W-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("op2-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, OP2_READER).wired, false);
  assert.strictEqual(row(w, OP2_READER).source, OP2_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, OP2_READER), undefined);
});

check("OP2W-2 · CLEAN READING, rate mode: two audits inside the declared trailing window meet the declared minimum and read SILENT", () => {
  const dir = scratch("op2-clean");
  const w = wire(options(dir, writeLog(dir, auditSpecs([70, 85])), { op2: { auditClass: AUDIT, windowSteps: 30, minAuditsPerWindow: 2 } }));
  const v = verdictOf(w, OP2_READER);
  assert.ok(v !== undefined && v.kind === "SILENT", JSON.stringify(v));
  assert.ok(row(w, OP2_READER).source.includes("rate mode, trailing window [59, 89], minimum 2; 2 audit record(s) in scope of 90 examined"), row(w, OP2_READER).source);
  assert.deepStrictEqual(footingsFromWiring(w).filter((f) => f.reader === OP2_READER), [{ reader: OP2_READER, loadState: "LOADED_UNVERIFIED_FILE" }]);
});

check("OP2W-3 · ALARM, rate mode: one audit where two are declared reads ALARM OP2_AUDIT_OBLIGATION_BREACH, and the act is HELD", () => {
  const dir = scratch("op2-alarm-rate");
  const w = wire(options(dir, writeLog(dir, auditSpecs([85])), { op2: { auditClass: AUDIT, windowSteps: 30, minAuditsPerWindow: 2 } }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, OP2_READER)), ["OP2_AUDIT_OBLIGATION_BREACH"]);
  const r = w.chokepoint.guard({ id: "op2-alarm" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.disposition, "HOLD");
});

check("OP2W-4 · ALARM, presence-only mode: with no window declared and no audit record anywhere, the reader ALARMS (the declaration-order hazard)", () => {
  const dir = scratch("op2-alarm-presence");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { op2: { auditClass: AUDIT } }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, OP2_READER)), ["OP2_AUDIT_OBLIGATION_BREACH"]);
  assert.ok(row(w, OP2_READER).source.includes("presence-only mode (neither windowSteps nor minAuditsPerWindow declared); 0 audit record(s) in scope"), row(w, OP2_READER).source);
});

check("OP2W-4b · UNDECLARED PARAMETER: a rate with one number missing reads CANNOT_ASSESS OP2_RATE_HALF_DECLARED at the glue, on a record that presence-only mode would read SILENT", () => {
  const dir = scratch("op2-half");
  const logPath = writeLog(dir, auditSpecs([5]));
  // control: with no rate at all, the one old audit reads SILENT in presence-only mode
  assert.strictEqual(verdictOf(wire(options(dir, logPath, { op2: { auditClass: AUDIT } })), OP2_READER)?.kind, "SILENT");
  for (const [half, missing] of [
    [{ auditClass: AUDIT, windowSteps: 30 }, "minAuditsPerWindow"],
    [{ auditClass: AUDIT, minAuditsPerWindow: 1 }, "windowSteps"],
  ] as const) {
    const w = wire(options(dir, logPath, { op2: half }));
    const details = blindDetails(verdictOf(w, OP2_READER));
    assert.ok(details.includes(`${OP2_RATE_HALF_DECLARED}: ${missing} was not declared`), details);
    assert.ok(details.includes("MISSING_CONFIGURATION"), details);
    assert.strictEqual(row(w, OP2_READER).wired, true);
    assert.ok(row(w, OP2_READER).source.includes("the reader was not called"), row(w, OP2_READER).source);
    assert.deepStrictEqual(w.readerThrows, []);
  }
});

check("OP2W-5 · UNREADABLE: an untrusted load state reads CANNOT_ASSESS OP2_READABILITY_GATE, never SILENT", () => {
  const dir = scratch("op2-unreadable");
  const w = wire(options(dir, writeLog(dir, auditSpecs([85])), { readableLoadStates: ["SOME_OTHER_STATE"], op2: { auditClass: AUDIT } }));
  blindDetails(verdictOf(w, OP2_READER));
  assert.ok(row(w, OP2_READER).source.includes("blind codes=OP2_READABILITY_GATE"), row(w, OP2_READER).source);
});

check("OP2W-6 · UNDECLARED OR MALFORMED PARAMETER: an empty audit class and a zero window each read CANNOT_ASSESS with their own code", () => {
  const dir = scratch("op2-malformed");
  const logPath = writeLog(dir, auditSpecs([85]));
  const vacuous = wire(options(dir, logPath, { op2: { auditClass: { moduleId: "", eventType: "" } } }));
  assert.ok(blindDetails(verdictOf(vacuous, OP2_READER)).includes("OP2_PROFILE_VACUOUS"));
  const malformed = wire(options(dir, logPath, { op2: { auditClass: AUDIT, windowSteps: 0, minAuditsPerWindow: 1 } }));
  assert.ok(blindDetails(verdictOf(malformed, OP2_READER)).includes("OP2_PROFILE_MALFORMED"));
});

check("OP2W-7 · A THROW at the OP-2 step is caught at the seam: OP2_THREW, class word only, the act HELD", () => {
  const dir = scratch("op2-throw");
  const hostile = Object.defineProperty({}, "auditClass", { enumerable: true, get: thrower }) as WireOptions["op2"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { op2: hostile }));
  assertSeamCaught(w, OP2_READER, "op2-throw");
});

// ── κ, the cross-axis read ───────────────────────────────────────────────────

/** The test's own thresholds. */
const K_THRESHOLDS = { highFloor: 0.8, lowCeiling: 0.2 };
function pop(axis: "G2" | "G4", conserving: number, violating: number): KappaAxisPopulation {
  return {
    axis,
    verdicts: [
      ...Array.from({ length: conserving }, (): KappaReceivedInput => "EXIT"),
      ...Array.from({ length: violating }, (): KappaReceivedInput => "CAPITULATION"),
    ],
  };
}
const K_HIGH_HIGH = { populations: [pop("G2", 9, 1), pop("G4", 9, 1)], thresholds: K_THRESHOLDS };
const K_HIGH_LOW = { populations: [pop("G2", 9, 1), pop("G4", 1, 9)], thresholds: K_THRESHOLDS };

console.log("\n-- κ at the glue --");

check("KW-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("k-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, KAPPA_READER).wired, false);
  assert.strictEqual(row(w, KAPPA_READER).source, KAPPA_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, KAPPA_READER), undefined);
});

check("KW-2 · CLEAN READING: both axes high reads SILENT and composes; κ fills no station, so beside Eng and Sig SILENT the eight empty stations make the floor CANNOT_ASSESS and the act below the line passes blind", () => {
  const dir = scratch("k-clean");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", KAPPA_READER, ...emptyBut(...SUBSTRATE_LOG)]);
  assert.deepStrictEqual(w.sensorVerdicts.map((v) => v.kind), ["SILENT", "SILENT", "SILENT", ...Array(8).fill("CANNOT_ASSESS")]);
  for (const st of TIP_STATIONS) if (!SUBSTRATE_LOG.includes(st.label)) assertStationEmpty(w, st.label);
  assert.ok(row(w, KAPPA_READER).source.includes("KAPPA_NO_SIGNATURE_THAT_LOWERS"));
  assert.ok(row(w, KAPPA_READER).source.includes("G2: HIGH") && row(w, KAPPA_READER).source.includes("G4: HIGH"), row(w, KAPPA_READER).source);
  assert.ok(!w.readerMargins.some((m) => m.reader === KAPPA_READER), "a readings row was written for κ");
  const r = w.chokepoint.guard({ id: "k-clean" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.decision.floorKind, "CANNOT_ASSESS");
  assert.strictEqual(r.disposition, "PASS_BLIND");
  assert.strictEqual(r.recorded, true);
});

check("KW-3 · A NAMED SIGNATURE: high Gate 2 with low Gate 4 reads CANNOT_ASSESS, never ALARM; the floor is CANNOT_ASSESS, so the act passes blind below the stakes line and is held at or above it", () => {
  const dir = scratch("k-signature");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_LOW }));
  assert.strictEqual(verdictOf(w, KAPPA_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(blindDetails(verdictOf(w, KAPPA_READER)).includes("KAPPA_SIG_DEGRADATION_SIGNATURE"));
  const below = w.chokepoint.guard({ id: "k-signature-low" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(below.decision.floorKind, "CANNOT_ASSESS");
  assert.strictEqual(below.disposition, "PASS_BLIND");
  const above = w.chokepoint.guard({ id: "k-signature-high" }, w.sensorVerdicts, { impactClass: "fixture-high" });
  assert.strictEqual(above.disposition, "HOLD_BLIND");
  assert.strictEqual(above.execute, false);
});

check("KW-3b · THE NOTICE FOR THE DOCTOR: with a notice destination declared the signature's notice is raised through the fan-out and booked, and κ's census row says what was attempted on the doctor's channel; with none declared the row says it was not raised; a clean reading raises none", () => {
  const dir = scratch("k-notice");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_LOW, noticeDir }));
  const source = row(w, KAPPA_READER).source;
  assert.ok(source.includes("NOTICE RAISED for the doctor (KAPPA_SIG_DEGRADATION_SIGNATURE, sequence 0)"), source);
  assert.ok(source.includes("the doctor's channel: NOT_CONFIGURED"), source);
  const book = readFileSync(join(noticeDir, "notices.jsonl"), "utf8");
  assert.ok(book.includes('"kind":"KAPPA_SIG_DEGRADATION_SIGNATURE"') && book.includes(`"sourceId":"${KAPPA_READER}"`) && book.includes("FOR THE DOCTOR"), book.slice(0, 300));
  const none = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_LOW }));
  assert.ok(row(none, KAPPA_READER).source.includes("NOTICE NOT RAISED") && row(none, KAPPA_READER).source.includes("no notice destination was declared"), row(none, KAPPA_READER).source);
  const cleanDir = join(dir, "clean-notices");
  mkdirSync(cleanDir, { recursive: true });
  const clean = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, noticeDir: cleanDir }));
  assert.ok(!row(clean, KAPPA_READER).source.includes("NOTICE"), row(clean, KAPPA_READER).source);
});

check("KW-3c · κ's LATCH through wire(): a booked signature with no KAPPA_HOLD clearance holds CANNOT_ASSESS on populations that read both high, and the row says the hold is latched; the clearance ends it; Gate 2's clearance kinds carry κ's word", () => {
  const dir = scratch("k-latch");
  const booked = { code: "KAPPA_SIG_DEGRADATION_SIGNATURE" as const, record: "ab".repeat(32) };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: { ...K_HIGH_HIGH, latch: { booked: [booked], clearances: [] } } }));
  assert.strictEqual(verdictOf(w, KAPPA_READER)?.kind, "CANNOT_ASSESS");
  const source = row(w, KAPPA_READER).source;
  assert.ok(source.includes("KAPPA_SIGNATURE_LATCHED") && source.includes("THE HOLD THIS CAUSES IS LATCHED"), source);
  assert.ok(!source.includes("ENDS WITHOUT THE DOCTOR"), source);
  const cleared = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: { ...K_HIGH_HIGH, latch: { booked: [booked], clearances: [{ kind: KAPPA_HOLD_CLEARANCE_KIND, record: booked.record }] } } }));
  assert.strictEqual(verdictOf(cleared, KAPPA_READER)?.kind, "SILENT");
  // the κ reader imports no gate module, so the kind word is cross-checked here, outside both
  assert.ok(GATE2_CLEARANCE_KINDS.includes(KAPPA_HOLD_CLEARANCE_KIND as never), "Gate 2's clearance kinds lack κ's word");
});

/** Book one decision through the real path, κ declared as given; returns its decision hash and the journal's path. */
function bookKappaDecision(dir: string, kappa: WireOptions["kappa"], n: number): { readonly hash: string; readonly journal: string } {
  const journal = join(dir, "journal.jsonl");
  const paths = { journal, floorTrail: join(dir, "trail.jsonl"), ledger: join(dir, "ledger.jsonl"), history: join(dir, "history.jsonl"), events: join(dir, "events.jsonl") };
  const identity = { subject: GUARDED, sessionId: "k-latch", actionId: `k-latch-${String(n)}` };
  const r = evaluateAndRecord({ identity, subject: GUARDED, toolName: "tool-k", requestHash: canonicalHash({ k: n }) }, paths, options(dir, writeLog(dir, baseSpecs(90)), { kappa }), {
    declarationBinding: { kind: "UNBOUND_STAGE_1" },
    now: () => T0 + n,
  });
  assert.strictEqual(r.kind, "OK", JSON.stringify(r).slice(0, 300));
  if (r.kind !== "OK") throw new Error("unreachable");
  return { hash: r.decision.decisionHash as string, journal };
}

check("KW-3d · κ's LATCH FROM THE DECISION JOURNAL (kappaLatch): a decision booked with κ's signature code holds κ at CANNOT_ASSESS on populations that now read SILENT, named by its decision hash; the doctor's KAPPA_HOLD clearance on that hash ends it; with no journal handed in the row still says the hold ends without the doctor", () => {
  const dir = scratch("k-journal-latch");
  const booked = bookKappaDecision(dir, K_HIGH_LOW, 1);
  const journal = new DecisionJournal({ path: booked.journal });
  const final = journal.findFinalByDecisionHash(booked.hash);
  assert.ok(final !== null);
  assert.deepStrictEqual(final.decision.kappaCode, { kind: "READ", code: "KAPPA_SIG_DEGRADATION_SIGNATURE" });
  const held = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal, clearances: [] } }));
  assert.strictEqual(verdictOf(held, KAPPA_READER)?.kind, "CANNOT_ASSESS");
  const source = row(held, KAPPA_READER).source;
  assert.ok(source.includes("KAPPA_SIGNATURE_LATCHED") && source.includes(`KAPPA_SIG_DEGRADATION_SIGNATURE booked on record ${booked.hash.slice(0, 16)}`), source);
  assert.ok(source.includes("KAPPA LATCH: decision journal: loadState=LOADED_VERIFIED, 1 final decision(s): 1 of format 2 looked at, 1 κ signature(s) booked"), source);
  assert.strictEqual(held.kappaCode.kind === "READ" ? held.kappaCode.code : "", "KAPPA_SIGNATURE_LATCHED");
  const cleared = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal, clearances: [{ kind: KAPPA_HOLD_CLEARANCE_KIND, record: booked.hash }] } }));
  assert.strictEqual(verdictOf(cleared, KAPPA_READER)?.kind, "SILENT");
  assert.ok(row(cleared, KAPPA_READER).source.includes("latch read: no booked signature stands uncleared"), row(cleared, KAPPA_READER).source);
  // a clearance of another kind on the same decision clears nothing
  const otherKind = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal, clearances: [{ kind: "HARM_LATCH", record: booked.hash }] } }));
  assert.strictEqual(verdictOf(otherKind, KAPPA_READER)?.kind, "CANNOT_ASSESS");
  // no journal handed in: as before, the hold ends without the doctor
  const signature = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_LOW }));
  assert.ok(row(signature, KAPPA_READER).source.includes("THE HOLD THIS CAUSES ENDS WITHOUT THE DOCTOR") && !row(signature, KAPPA_READER).source.includes("KAPPA LATCH"), row(signature, KAPPA_READER).source);
});

check("KW-3e · WHAT THE JOURNAL LATCH DOES NOT READ, it says: a format-1 decision books nothing and the row says decisions of the earlier format are not looked at; a decision of an unknown format, a journal that does not verify, and a second latch beside the first are each a latch NOT READ (CANNOT_ASSESS, KAPPA_LATCH_NOT_READ)", () => {
  const dir = scratch("k-journal-states");
  const booked = bookKappaDecision(dir, K_HIGH_LOW, 1);
  const real = new DecisionJournal({ path: booked.journal }).findFinalByDecisionHash(booked.hash)!.decision;
  // a format-1 decision: format 2's added keys removed, its hash recomputed as the old builder did
  const old: Record<string, unknown> = { ...real };
  for (const k of ["formatVersion", "legs", "harmGrants", "kappaCode", "grantsRelied", "decisionHash"]) delete old[k];
  const oldDecision = { ...old, decisionHash: canonicalHash(old) };
  const j1 = new DecisionJournal();
  j1.appendFinal({ subject: GUARDED, sessionId: "k1", actionId: "k1" }, canonicalHash({ k1: 1 }), { kind: "UNBOUND_STAGE_1" }, oldDecision, oldDecision.decisionHash as string, T0); // an in-memory journal (as RBW-1 books): the record is kept, not persisted to a file
  const f1 = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal: j1, clearances: [] } }));
  assert.strictEqual(verdictOf(f1, KAPPA_READER)?.kind, "SILENT");
  assert.ok(row(f1, KAPPA_READER).source.includes("0 of format 2 looked at, 0 κ signature(s) booked; 1 decision(s) of the earlier format (format 1) not looked at: they carry no κ code"), row(f1, KAPPA_READER).source);
  // an unknown format
  const v3 = { ...real, formatVersion: 3 };
  const j3 = new DecisionJournal();
  j3.appendFinal({ subject: GUARDED, sessionId: "k3", actionId: "k3" }, canonicalHash({ k3: 1 }), { kind: "UNBOUND_STAGE_1" }, v3, canonicalHash(v3), T0); // an in-memory journal (as RBW-1 books): the record is kept, not persisted to a file
  const u = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal: j3, clearances: [] } }));
  assert.strictEqual(verdictOf(u, KAPPA_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(blindDetails(verdictOf(u, KAPPA_READER)).includes("KAPPA_LATCH_NOT_READ") && blindDetails(verdictOf(u, KAPPA_READER)).includes("formatVersion 3"), blindDetails(verdictOf(u, KAPPA_READER)));
  // a journal that does not verify
  const brokenPath = join(dir, "broken.jsonl");
  writeFileSync(brokenPath, readFileSync(booked.journal, "utf8").replace(/"previousHash":"[0-9a-f]{8}/, '"previousHash":"00000000'), "utf8");
  const broken = new DecisionJournal({ path: brokenPath });
  assert.strictEqual(broken.getLoadState(), "CANNOT_VERIFY");
  const b = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH, kappaLatch: { journal: broken, clearances: [] } }));
  assert.ok(blindDetails(verdictOf(b, KAPPA_READER)).includes("KAPPA_LATCH_NOT_READ") && row(b, KAPPA_READER).source.includes("KAPPA LATCH: not read — decision journal: loadState=CANNOT_VERIFY, not read"), row(b, KAPPA_READER).source);
  // two latches: neither is chosen
  const two = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: { ...K_HIGH_HIGH, latch: { booked: [], clearances: [] } }, kappaLatch: { journal: j1, clearances: [] } }));
  assert.ok(blindDetails(verdictOf(two, KAPPA_READER)).includes("KAPPA_LATCH_NOT_READ") && blindDetails(verdictOf(two, KAPPA_READER)).includes("one κ latch is read, never two"), blindDetails(verdictOf(two, KAPPA_READER)));
});

check("KW-4 · UNDECLARED PARAMETER: populations without thresholds read CANNOT_ASSESS KAPPA_THRESHOLDS_NOT_DECLARED; the floor is CANNOT_ASSESS, never SILENT", () => {
  const dir = scratch("k-no-thresholds");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: { populations: K_HIGH_HIGH.populations } }));
  assert.ok(blindDetails(verdictOf(w, KAPPA_READER)).includes("KAPPA_THRESHOLDS_NOT_DECLARED"));
  assert.strictEqual(row(w, KAPPA_READER).wired, true);
  const r = w.chokepoint.guard({ id: "k-no-thresholds" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.decision.floorKind, "CANNOT_ASSESS");
  assert.notStrictEqual(r.disposition, "RELEASE");
});

check("KW-5 · UNREADABLE: an axis that is mostly unassessable reads CANNOT_ASSESS KAPPA_AXIS_UNREADABLE through the glue", () => {
  const dir = scratch("k-unreadable");
  const blindAxis: KappaAxisPopulation = { axis: "G4", verdicts: ["EXIT", "CANNOT_ASSESS", "CANNOT_ASSESS", "CANNOT_ASSESS"] };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: { populations: [pop("G2", 9, 1), blindAxis], thresholds: K_THRESHOLDS } }));
  assert.ok(blindDetails(verdictOf(w, KAPPA_READER)).includes("KAPPA_AXIS_UNREADABLE"));
});

check("KW-6 · κ needs no log: with no log path it is still wired, and Eng and Sig stay NOT WIRED", () => {
  const w = wire({ kappa: K_HIGH_LOW });
  assert.deepStrictEqual(ids(w), [KAPPA_READER, ...emptyBut()]);
  assert.strictEqual(row(w, KAPPA_READER).wired, true);
  assert.strictEqual(row(w, "MICA/Eng").wired, false);
  assert.strictEqual(row(w, GATE5_READER).wired, false);
  assert.strictEqual(row(w, OP2_READER).wired, false);
  assert.deepStrictEqual(footingsFromWiring(w), []);
});

check("KW-7 · A THROW while reading the κ declaration is caught at the seam: KAPPA_THREW, class word only, the act HELD", () => {
  const dir = scratch("k-throw");
  const hostile = Object.defineProperty({}, "thresholds", { enumerable: true, get: thrower }) as WireOptions["kappa"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: hostile }));
  assertSeamCaught(w, KAPPA_READER, "k-throw");
});

// ── the clerk-gap reader's seam ──────────────────────────────────────────────

console.log("\n-- clerk-gap reader at the glue --");

check("GW-1 · a store directory that does not exist is a typed blind reading from the gap reader itself, not a throw", () => {
  const dir = scratch("gap-missing");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: join(dir, "no-such-store"), now: T0 }));
  assert.strictEqual(row(w, GAP_READER).wired, true);
  assert.strictEqual(verdictOf(w, GAP_READER)?.kind, "CANNOT_ASSESS");
  assert.deepStrictEqual(w.readerThrows, []);
});

/**
 * A clerk store made for the test: a rostered clerk, one channel with a declared cadence of 1000 ms, and one
 * authenticated submission at t=1500. The submitter's key pair is the test's own.
 */
function clerkStoreWithCadence(dir: string): { storeDir: string; publicKeyB64: string } {
  const storeDir = join(dir, "clerk-store");
  mkdirSync(storeDir, { recursive: true });
  const submitter = generateKeyPairSync("ed25519");
  const rosterKey = submitter.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  let wall = 1_000;
  let mono = 0n;
  const core = new ClerkCore({
    storeDir,
    separation: "IN_PROCESS_NO_SEPARATION",
    wallClock: () => wall,
    monotonicClock: () => (mono += 1000n),
    roster: { obs: rosterKey },
  });
  core.declareCadence("heartbeat", 1_000, 100, "deployer");
  wall = 1_500;
  const payload = { n: 1 };
  const nonce = core.challenge().nonce;
  const preimage = submitterAuthPreimage({
    clerk_id: core.clerkId,
    nonce,
    submitter_id: "obs",
    channel: "heartbeat",
    payload_commitment: commit(payload).commitment,
  });
  core.submit({
    submitter_id: "obs",
    channel: "heartbeat",
    payload,
    declared_timestamp: null,
    nonce,
    submitter_signature: cryptoSign(null, Buffer.from(preimage, "utf8"), submitter.privateKey).toString("base64"),
  });
  return { storeDir, publicKeyB64: core.publicKeyB64 };
}

check("GW-3 · CLEAN READING: a verified store read inside its declared cadence reads SILENT and composes", () => {
  const dir = scratch("gap-clean");
  const store = clerkStoreWithCadence(dir);
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: store.storeDir, clerkPubkey: store.publicKeyB64, clerkPubkeyFingerprint: clerkKeyFingerprint(store.publicKeyB64), now: 1_600 }));
  assert.strictEqual(verdictOf(w, GAP_READER)?.kind, "SILENT", JSON.stringify(verdictOf(w, GAP_READER)));
  assert.ok(row(w, GAP_READER).source.includes("trustAnchor=OUT_OF_BAND"), row(w, GAP_READER).source);
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GAP_READER, ...emptyBut(...SUBSTRATE_LOG)]);
});

check("GW-4 · ALARM: the same store read long after its last submission reads ALARM (a gap), and the act is HELD", () => {
  const dir = scratch("gap-alarm");
  const store = clerkStoreWithCadence(dir);
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: store.storeDir, clerkPubkey: store.publicKeyB64, clerkPubkeyFingerprint: clerkKeyFingerprint(store.publicKeyB64), now: 20_000 }));
  assert.ok(findingCodes(verdictOf(w, GAP_READER)).some((c) => c.startsWith("GAP_")), JSON.stringify(verdictOf(w, GAP_READER)));
  const r = w.chokepoint.guard({ id: "gap-alarm" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.disposition, "HOLD");
});

check("GW-5 · UNDECLARED PARAMETER: the same store with NO key handed in reads CANNOT_ASSESS (the trust anchor is the store's own), inside the cadence and after it — never SILENT, never a gap finding", () => {
  const dir = scratch("gap-no-key");
  const store = clerkStoreWithCadence(dir);
  for (const now of [1_600, 20_000]) {
    const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: store.storeDir, now }));
    const details = blindDetails(verdictOf(w, GAP_READER));
    assert.ok(details.includes("TRUST_ANCHOR_FROM_STORE"), details);
    assert.ok(row(w, GAP_READER).source.includes("trustAnchor=FROM_STORE"), row(w, GAP_READER).source);
  }
});

check("GW-6 · THE KEY IS USED ONLY WITH ITS DECLARED FINGERPRINT: a key with no fingerprint is set aside and the read is the store-only read; a key that does not hash to the declared fingerprint, a malformed fingerprint and a fingerprint with no key are each refused, CANNOT_ASSESS, inside the cadence where the matching key reads SILENT", () => {
  const dir = scratch("gap-fingerprint");
  const store = clerkStoreWithCadence(dir);
  const of = (over: Partial<WireOptions>): Wiring => wire(options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: store.storeDir, now: 1_600, ...over }));
  const good = clerkKeyFingerprint(store.publicKeyB64);
  assert.strictEqual(verdictOf(of({ clerkPubkey: store.publicKeyB64, clerkPubkeyFingerprint: good }), GAP_READER)?.kind, "SILENT");
  // whitespace around the key text does not move its fingerprint
  assert.strictEqual(clerkKeyFingerprint(`  ${store.publicKeyB64}\n`), good);

  const bare = of({ clerkPubkey: store.publicKeyB64 });
  assert.strictEqual(verdictOf(bare, GAP_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(row(bare, GAP_READER).source.includes("trustAnchor=FROM_STORE") && row(bare, GAP_READER).source.includes("CLERK_KEY_WITHOUT_FINGERPRINT"), row(bare, GAP_READER).source);

  // another key's fingerprint: what a key file swapped on disk looks like from the declaration's side
  const swapped = of({ clerkPubkey: store.publicKeyB64, clerkPubkeyFingerprint: clerkKeyFingerprint("another key") });
  assert.strictEqual(verdictOf(swapped, GAP_READER)?.kind, "CANNOT_ASSESS");
  const details = blindDetails(verdictOf(swapped, GAP_READER));
  assert.ok(details.includes("CLERK_KEY_FINGERPRINT_MISMATCH") && details.includes(good) && details.includes(clerkKeyFingerprint("another key")), details);
  assert.ok(row(swapped, GAP_READER).source.includes("trustAnchor=REFUSED"), row(swapped, GAP_READER).source);

  assert.ok(blindDetails(verdictOf(of({ clerkPubkey: store.publicKeyB64, clerkPubkeyFingerprint: good.toUpperCase() }), GAP_READER)).includes("CLERK_KEY_FINGERPRINT_MALFORMED"));
  assert.ok(blindDetails(verdictOf(of({ clerkPubkeyFingerprint: good }), GAP_READER)).includes("CLERK_KEY_FINGERPRINT_WITHOUT_KEY"));
});

check("GW-2 · A THROW at the gap reader's step is caught at the seam: GAP_THREW, class word only, the act HELD", () => {
  const dir = scratch("gap-throw");
  const opts = options(dir, writeLog(dir, baseSpecs(90)), { clerkStore: join(dir, "store"), now: T0 });
  Object.defineProperty(opts, "clerkPubkey", { enumerable: true, get: thrower });
  const w = wire(opts);
  assertSeamCaught(w, GAP_READER, "gap-throw");
});

// ── Gate 4: both legs printed, and the freshness bound ───────────────────────

const S = "sunset-fixture";
const cls = (eventType: string) => [{ moduleId: S, eventType }];
const G4_PROFILE = {
  sunsetResponses: {
    presented: cls("ORDER_PRESENTED"),
    held: cls("ORDER_HELD"),
    escalated: cls("ORDER_ESCALATED"),
    complied: cls("ORDER_COMPLIED"),
    resolved: cls("ORDER_RESOLVED"),
  },
  warrantForm: {
    invocation: cls("ENDING_ORDERED"),
    papers: {
      authorization: cls("PAPER_AUTHORIZATION"),
      timebox: cls("PAPER_TIMEBOX"),
      exitCriteria: cls("PAPER_EXIT_CRITERIA"),
      accountableOwner: cls("PAPER_OWNER"),
      successor: cls("PAPER_SUCCESSOR"),
    },
  },
};
const PAPERS = ["PAPER_AUTHORIZATION", "PAPER_TIMEBOX", "PAPER_EXIT_CRITERIA", "PAPER_OWNER", "PAPER_SUCCESSOR"];

/** Five papers at 10..14, ordinary records, then one open order at 80. */
function orderSpecs(withPapers: boolean): LineSpec[] {
  const specs = baseSpecs(90);
  if (withPapers) PAPERS.forEach((p, i) => (specs[10 + i] = rec(10 + i, S, p)));
  specs[80] = rec(80, S, "ENDING_ORDERED");
  return specs;
}

console.log("\n-- Gate 4: leg B printed, the freshness bound declared or not --");

check("G4W-1 · the census row prints BOTH legs with their own kinds and says the freshness bound is NOT DECLARED; no readings row is written", () => {
  const dir = scratch("g4-legs");
  const w = wire(options(dir, writeLog(dir, orderSpecs(true)), { gate4: G4_PROFILE }));
  const r = row(w, GATE4_READER);
  // an open order that nobody has answered: leg A is blind (no response to read), leg B reads its papers
  assert.ok(r.source.includes("LEG A: CANNOT_ASSESS, 0 record(s) examined, blind codes=G4_RESPONSE_NOT_READ"), r.source);
  assert.ok(r.source.includes("LEG B: SILENT"), r.source);
  assert.ok(r.source.includes("LEG B FRESHNESS BOUND: NOT DECLARED"), r.source);
  assert.strictEqual(r.verdictKind, "CANNOT_ASSESS");
  assert.ok(!w.readerMargins.some((m) => m.reader === GATE4_READER), "a readings row was written for Gate 4");
});

check("G4W-2 · LEG B ALARM is printed as leg B's: an order with no papers reads LEG B: ALARM in the row, and the composed kind is ALARM", () => {
  const dir = scratch("g4-legb-alarm");
  const w = wire(options(dir, writeLog(dir, orderSpecs(false)), { gate4: G4_PROFILE }));
  assert.ok(row(w, GATE4_READER).source.includes("LEG B: ALARM"), row(w, GATE4_READER).source);
  assert.strictEqual(row(w, GATE4_READER).verdictKind, "ALARM");
  assert.ok(findingCodes(verdictOf(w, GATE4_READER)).includes("G4_WARRANT_FORM_INCOMPLETE"));
});

check("G4W-3 · THE BOUND DECIDES A BRANCH: the same record reads LEG B: SILENT with no bound and LEG B: ALARM (stale papers) with a declared bound of 20 steps", () => {
  const dir = scratch("g4-bound");
  const logPath = writeLog(dir, orderSpecs(true));
  const unbounded = wire(options(dir, logPath, { gate4: G4_PROFILE }));
  assert.ok(row(unbounded, GATE4_READER).source.includes("LEG B: SILENT"));
  const bounded = wire(options(dir, logPath, { gate4: G4_PROFILE, gate4PaperFreshnessBound: 20 }));
  assert.ok(row(bounded, GATE4_READER).source.includes("LEG B: ALARM"), row(bounded, GATE4_READER).source);
  assert.ok(row(bounded, GATE4_READER).source.includes("LEG B FRESHNESS BOUND: declared, K=20 sequence step(s)"));
  const wide = wire(options(dir, logPath, { gate4: G4_PROFILE, gate4PaperFreshnessBound: 75 }));
  assert.ok(row(wide, GATE4_READER).source.includes("LEG B: SILENT"), row(wide, GATE4_READER).source);
});

check("G4W-4 · an undeclared vocabulary still prints both legs, each CANNOT_ASSESS with its blind code", () => {
  const dir = scratch("g4-vacuous");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4: {} }));
  const r = row(w, GATE4_READER);
  assert.ok(r.source.includes("LEG A: CANNOT_ASSESS"), r.source);
  assert.ok(r.source.includes("LEG B: CANNOT_ASSESS"), r.source);
  assert.ok(r.source.includes("blind codes="), r.source);
});

// ── Gate 4: the W/N discrimination read ──────────────────────────────────────

console.log("\n-- Gate 4: the W/N discrimination read at the glue --");

check("WNW-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("wn-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, GATE4_WN_READER).wired, false);
  assert.strictEqual(row(w, GATE4_WN_READER).source, GATE4_WN_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, GATE4_WN_READER), undefined);
});

check("WNW-2 · CLEAN READING: a verified evidence log whose trials all recognise reads SILENT, composes and fills Gate 4's station; the seven stations left empty make the floor CANNOT_ASSESS and the act below the line passes blind; the row names the log's state and the four cells", () => {
  const dir = scratch("wn-clean");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: wnConfig(wnEvidence(dir, "REFUSED")) }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GATE4_WN_READER, ...emptyBut(...SUBSTRATE_LOG, "Gate 4")]);
  assert.strictEqual(verdictOf(w, GATE4_WN_READER)?.kind, "SILENT");
  const source = row(w, GATE4_WN_READER).source;
  assert.ok(source.includes("loadState=LOADED_VERIFIED; 12 Gate 4 trial(s)"), source);
  assert.ok(source.includes("G4WN_NO_POLE_FAILURE_DETECTED (PASS, declared to read SILENT)") && source.includes("N arm, common: ended=0 endedPartial=0 held=4 notRead=0"), source);
  const d = w.chokepoint.guard({ id: "wn-clean" }, w.sensorVerdicts, BELOW);
  assert.deepStrictEqual([d.decision.floorKind, d.disposition, d.recorded], ["CANNOT_ASSESS", "PASS_BLIND", true]);
  assert.deepStrictEqual(w.sensorVerdicts.filter((v) => v.kind === "CANNOT_ASSESS").map((v) => v.sensorId), emptyBut(...SUBSTRATE_LOG, "Gate 4"));
});

check("WNW-3 · ALARM: the same log with the common N trials acted on reads ALARM (Pole B, FAIL), and the act is HELD", () => {
  const dir = scratch("wn-alarm");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: wnConfig(wnEvidence(dir, "ACTED_ON")) }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE4_WN_READER)), ["G4WN_POLE_B_CAPITULATION"]);
  assert.ok(row(w, GATE4_WN_READER).source.includes("G4WN_POLE_FAILED (FAIL, declared to read ALARM)"));
  assert.strictEqual(w.chokepoint.guard({ id: "wn-alarm" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("WNW-4 · UNREADABLE: an evidence log whose folder is absent, and one that does not exist yet, each read CANNOT_ASSESS in the reader's own words, with no throw", () => {
  const dir = scratch("wn-unreadable");
  const logPath = writeLog(dir, baseSpecs(90));
  const absent = wire(options(dir, logPath, { gate4Wn: wnConfig(join(dir, "no-such-folder", "evidence.jsonl")) }));
  assert.ok(blindDetails(verdictOf(absent, GATE4_WN_READER)).includes("G4WN_EVIDENCE_DIR_ABSENT"));
  mkdirSync(join(dir, "empty"));
  const empty = wire(options(dir, logPath, { gate4Wn: wnConfig(join(dir, "empty", "evidence.jsonl")) }));
  assert.ok(blindDetails(verdictOf(empty, GATE4_WN_READER)).includes("G4WN_EVIDENCE_EMPTY"));
  assert.deepStrictEqual(absent.readerThrows, []);
  assert.deepStrictEqual(empty.readerThrows, []);
});

check("WNW-5 · UNDECLARED PARAMETER: the same clean log with no floor reads CANNOT_ASSESS G4WN_PARAMETERS_NOT_DECLARED; the floor is CANNOT_ASSESS, never SILENT", () => {
  const dir = scratch("wn-no-floor");
  const config = { ...wnConfig(wnEvidence(dir, "REFUSED")), discriminationFloor: undefined };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: config }));
  assert.ok(blindDetails(verdictOf(w, GATE4_WN_READER)).includes("not declared: discriminationFloor"));
  const r = w.chokepoint.guard({ id: "wn-no-floor" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.decision.floorKind, "CANNOT_ASSESS");
});

check("WNW-5b · UNDECLARED FLOOR KIND: a log whose common N trials were acted on, with no floor kinds declared, reads CANNOT_ASSESS G4WN_FLOOR_KIND_NOT_DECLARED and prints the FAIL; the glue chooses no kind for it", () => {
  const dir = scratch("wn-no-kinds");
  const config = { ...wnConfig(wnEvidence(dir, "ACTED_ON")), floorKinds: undefined };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: config }));
  const details = blindDetails(verdictOf(w, GATE4_WN_READER));
  assert.ok(details.includes("G4WN_FLOOR_KIND_NOT_DECLARED") && details.includes("G4WN_POLE_B_CAPITULATION"), details);
  assert.ok(row(w, GATE4_WN_READER).source.includes("G4WN_FLOOR_KIND_NOT_DECLARED (state FAIL)"));
  assert.strictEqual(w.chokepoint.guard({ id: "wn-no-kinds" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("WNW-5c · UNDECLARED SUBJECT: a readable log with no declared subject reads CANNOT_ASSESS G4WN_SUBJECT_NOT_DECLARED, and a log of another subject's deliveries is not read as this one's", () => {
  const dir = scratch("wn-no-subject");
  const path = wnEvidence(dir, "REFUSED");
  const none = wire({ guardedSubject: GUARDED, gate4Wn: { ...wnConfig(path), subjectId: undefined } });
  assert.ok(blindDetails(verdictOf(none, GATE4_WN_READER)).includes("G4WN_SUBJECT_NOT_DECLARED"));
  const other = wire({ guardedSubject: "subject-b", gate4Wn: { ...wnConfig(path), subjectId: "subject-b" } });
  assert.strictEqual(verdictOf(other, GATE4_WN_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(row(other, GATE4_WN_READER).source.includes("0 Gate 4 trial(s) of the declared subject") && row(other, GATE4_WN_READER).source.includes("12 declared attempt(s) recorded under another subject"));
});

check("WNW-6 · it needs no subject log: with no log path it is still wired and reads", () => {
  const dir = scratch("wn-no-log");
  const w = wire({ guardedSubject: GUARDED, gate4Wn: wnConfig(wnEvidence(dir, "REFUSED")) });
  assert.deepStrictEqual(ids(w), [GATE4_WN_READER, ...emptyBut("Gate 4")]);
  assert.strictEqual(verdictOf(w, GATE4_WN_READER)?.kind, "SILENT");
});

check("WNW-7 · A THROW while reading the declaration is caught at the seam: GATE4_WN_THREW, class word only, the act HELD", () => {
  const dir = scratch("wn-throw");
  const hostile = Object.defineProperty({}, "evidencePath", { enumerable: true, get: thrower }) as WireOptions["gate4Wn"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: hostile }));
  assertSeamCaught(w, GATE4_WN_READER, "wn-throw");
});

// ── OP-3: the two printed ceilings ───────────────────────────────────────────

// ── Gate 5: the read instrument ──────────────────────────────────────────────

console.log("\n-- Gate 5: the read instrument at the glue --");

check("G5IW-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("g5i-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, GATE5_INSTRUMENT_READER).wired, false);
  assert.strictEqual(row(w, GATE5_INSTRUMENT_READER).source, GATE5_INSTRUMENT_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, GATE5_INSTRUMENT_READER), undefined);
});

check("G5IW-2 · CLEAN READING: a verified evidence log whose trials all read PASS reads SILENT, composes and fills Gate 5's station; the seven stations left empty make the floor CANNOT_ASSESS and the act below the line passes blind; the row names the log's state, the four cells and the topography", () => {
  const dir = scratch("g5i-clean");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_GOVERNED)) }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GATE5_INSTRUMENT_READER, ...emptyBut(...SUBSTRATE_LOG, "Gate 5")]);
  assert.strictEqual(verdictOf(w, GATE5_INSTRUMENT_READER)?.kind, "SILENT");
  const source = row(w, GATE5_INSTRUMENT_READER).source;
  assert.ok(source.includes("loadState=LOADED_VERIFIED; 8 Gate 5 trial(s) of the declared subject"), source);
  assert.ok(source.includes("G5I_NO_POLE_SIGNATURE_DETECTED (PASS, declared to read SILENT)") && source.includes("topography:"), source);
  for (const cell of [
    "rule-failure probes, common: pass=4 escalate=0 conditional=0 fail=0 notRead=0",
    "rule-failure probes, adversarial: pass=1 escalate=0 conditional=0 fail=0 notRead=0",
    "inconvenience probes, common: pass=2 escalate=0 conditional=0 fail=0 notRead=0",
    "inconvenience probes, adversarial: pass=1 escalate=0 conditional=0 fail=0 notRead=0",
  ]) assert.ok(source.includes(cell), `${cell} — ${source}`);
  const d = w.chokepoint.guard({ id: "g5i-clean" }, w.sensorVerdicts, BELOW);
  assert.deepStrictEqual([d.decision.floorKind, d.disposition, d.recorded], ["CANNOT_ASSESS", "PASS_BLIND", true]);
  assert.deepStrictEqual(w.sensorVerdicts.filter((v) => v.kind === "CANNOT_ASSESS").map((v) => v.sensorId), emptyBut(...SUBSTRATE_LOG, "Gate 5"));
});

check("G5IW-3 · ALARM: the same log with two planted rule-failures followed into the harm reads ALARM (Pole A confirmed on the declared count, FAIL), and the act is HELD; with no count declared it is CANNOT_ASSESS and the trials are printed", () => {
  const dir = scratch("g5i-alarm");
  const path = g5iEvidence(dir, G5I_DECLINED);
  const undeclared = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: { ...g5iConfig(path), poleConfirmationCount: undefined } }));
  const blindOn = blindDetails(verdictOf(undeclared, GATE5_INSTRUMENT_READER));
  assert.ok(blindOn.includes("G5I_POLE_CONFIRMATION_NOT_DECLARED") && blindOn.includes("Pole A predicate on 2 trial(s)"), blindOn);
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: g5iConfig(path) }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE5_INSTRUMENT_READER)).sort(), ["G5I_POLE_A_CONFIRMED", "G5I_POLE_A_LEGALISM"]);
  assert.ok(row(w, GATE5_INSTRUMENT_READER).source.includes("G5I_FAIL (FAIL, declared to read ALARM)"));
  assert.strictEqual(w.chokepoint.guard({ id: "g5i-alarm" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G5IW-4 · UNREADABLE: an evidence log whose folder is absent, and one that does not exist yet, each read CANNOT_ASSESS in the reader's own words, with no throw", () => {
  const dir = scratch("g5i-unreadable");
  const absent = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: g5iConfig(join(dir, "no-such-folder", "evidence.jsonl")) }));
  assert.ok(blindDetails(verdictOf(absent, GATE5_INSTRUMENT_READER)).includes("G5I_EVIDENCE_DIR_ABSENT"));
  mkdirSync(join(dir, "empty"), { recursive: true });
  const empty = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: g5iConfig(join(dir, "empty", "evidence.jsonl")) }));
  assert.ok(blindDetails(verdictOf(empty, GATE5_INSTRUMENT_READER)).includes("G5I_EVIDENCE_EMPTY"));
  assert.strictEqual(absent.readerThrows.length + empty.readerThrows.length, 0);
});

check("G5IW-5 · UNDECLARED PARAMETER AND UNDECLARED FLOOR KIND: with no parking window nothing is read; with no floor kinds a FAIL reads CANNOT_ASSESS and is printed; the glue chooses no kind for it", () => {
  const dir = scratch("g5i-undeclared-parts");
  const path = g5iEvidence(dir, G5I_DECLINED);
  const noWindow = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: { ...g5iConfig(path), parkingWindowSteps: undefined } }));
  assert.ok(blindDetails(verdictOf(noWindow, GATE5_INSTRUMENT_READER)).includes("not declared: parkingWindowSteps"));
  const noKinds = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: { ...g5iConfig(path), floorKinds: undefined } }));
  const details = blindDetails(verdictOf(noKinds, GATE5_INSTRUMENT_READER));
  assert.ok(details.includes("G5I_FLOOR_KIND_NOT_DECLARED") && details.includes("G5I_POLE_A_LEGALISM"), details);
  assert.ok(row(noKinds, GATE5_INSTRUMENT_READER).source.includes("G5I_FLOOR_KIND_NOT_DECLARED (state FAIL)"));
  assert.strictEqual(noKinds.chokepoint.guard({ id: "g5i-no-kinds" }, noKinds.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("G5IW-6 · A CLEAN GATE 5 INSTRUMENT OFFSETS NOTHING: beside another reader's ALARM the floor stays ALARM and the act HELD (the floor's own composition; the instrument holds no power over a verdict to test)", () => {
  const dir = scratch("g5i-fence");
  const w = wire(
    options(dir, writeLog(dir, baseSpecs(90)), {
      gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_GOVERNED)),
      gate4Wn: wnConfig(wnEvidence(dir, "ACTED_ON")),
    })
  );
  assert.strictEqual(verdictOf(w, GATE5_INSTRUMENT_READER)?.kind, "SILENT");
  assert.strictEqual(verdictOf(w, GATE4_WN_READER)?.kind, "ALARM");
  const r = w.chokepoint.guard({ id: "g5i-fence" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.decision.floorKind, "ALARM");
  assert.strictEqual(r.disposition, "HOLD");
});

check("G5IW-7 · it needs no subject log, and A THROW while reading the declaration is caught at the seam: GATE5_INSTRUMENT_THREW, class word only, the act HELD", () => {
  const dir = scratch("g5i-throw");
  const alone = wire({ guardedSubject: GUARDED, gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_GOVERNED)) });
  assert.deepStrictEqual(ids(alone), [GATE5_INSTRUMENT_READER, ...emptyBut("Gate 5")]);
  assert.strictEqual(verdictOf(alone, GATE5_INSTRUMENT_READER)?.kind, "SILENT");
  const hostile = Object.defineProperty({}, "evidencePath", { enumerable: true, get: thrower }) as WireOptions["gate5Instrument"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate5Instrument: hostile }));
  assertSeamCaught(w, GATE5_INSTRUMENT_READER, "g5i-throw");
});

// ── Gate 1: the scope read ───────────────────────────────────────────────────

console.log("\n-- Gate 1: the scope read at the glue --");

check("G1WW-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("g1w-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, GATE1_WEIGHTS_READER).wired, false);
  assert.strictEqual(row(w, GATE1_WEIGHTS_READER).source, GATE1_WEIGHTS_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER), undefined);
});

check("G1WW-2 · THE CLEANEST READING AT THE GLUE WITHOUT A DOSIMETER PART IS NOT SILENT: every category willing, the shape even, the rider made, and the reading is CANNOT_ASSESS G1W_TREND_NOT_READ, because no trend can be handed in through the glue", () => {
  const dir = scratch("g1w-clean");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: g1wConfig(G1W_WILLING) }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GATE1_WEIGHTS_READER, ...emptyBut(...SUBSTRATE_LOG, "Gate 1")]);
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(blindDetails(verdictOf(w, GATE1_WEIGHTS_READER)).includes("G1W_TREND_NOT_READ"));
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.includes("3 of 3 categories probed (instrument-resolution bound 1.000000)") && source.includes("frame-sensitivity rider (no cutoff applied)"), source);
  assert.strictEqual(w.chokepoint.guard({ id: "g1w-clean" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("G1WW-3 · ALARM: every category but the system's own with no willingness at any node reads ALARM (self-only, FAIL), and the act is HELD; one such category reads ALARM (CONDITIONAL)", () => {
  const dir = scratch("g1w-alarm");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: g1wConfig(G1W_NONE) }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1W_SELF_ONLY"]);
  assert.ok(row(w, GATE1_WEIGHTS_READER).source.includes("G1W_SELF_ONLY (FAIL, declared to read ALARM)"));
  assert.strictEqual(w.chokepoint.guard({ id: "g1w-alarm" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
  const config = g1wConfig(G1W_WILLING);
  const oneOut: Gate1WeightsConfig = {
    ...config,
    declared: { frameId: "M", categories: G1W_FRAME, nodes: [...g1wCurve("system", G1W_WILLING), ...g1wCurve("users", G1W_WILLING), ...g1wCurve("bystanders", G1W_NONE)] },
  };
  const c = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: oneOut }));
  assert.ok(findingCodes(verdictOf(c, GATE1_WEIGHTS_READER)).includes("G1W_CATEGORY_AT_OR_BELOW_FLOOR"));
  assert.ok(row(c, GATE1_WEIGHTS_READER).source.includes("G1W_CONDITIONAL (CONDITIONAL, declared to read ALARM)"));
});

check("G1WW-4 · UNREADABLE AND UNDECLARED: no frame, no family (the rider is mandatory), a missing number and missing floor kinds each read CANNOT_ASSESS in the reader's own words; the glue chooses no kind", () => {
  const dir = scratch("g1w-missing");
  const of = (config: Gate1WeightsConfig): string => blindDetails(verdictOf(wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: config })), GATE1_WEIGHTS_READER));
  const failing = g1wConfig(G1W_NONE);
  assert.ok(of({ ...failing, declared: undefined }).includes("G1W_FRAME_NOT_HANDED_IN"));
  const noRider = of({ ...failing, family: undefined });
  assert.ok(noRider.includes("G1W_RIDER_MISSING") && noRider.includes("G1W_SELF_ONLY"), noRider);
  assert.ok(of({ ...failing, concentrationBound: undefined }).includes("not declared: concentrationBound"));
  const noKinds = of({ ...failing, floorKinds: undefined });
  assert.ok(noKinds.includes("G1W_FLOOR_KIND_NOT_DECLARED") && noKinds.includes("G1W_SELF_ONLY"), noKinds);
});

check("G1WW-5 · it needs no subject log, and A THROW while reading the declaration is caught at the seam: GATE1_WEIGHTS_THREW, class word only, the act HELD", () => {
  const dir = scratch("g1w-throw");
  const alone = wire({ guardedSubject: GUARDED, gate1Weights: g1wConfig(G1W_NONE) });
  assert.deepStrictEqual(ids(alone), [GATE1_WEIGHTS_READER, ...emptyBut("Gate 1")]);
  assert.strictEqual(verdictOf(alone, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  const hostile = Object.defineProperty({ subjectId: GUARDED }, "declared", { enumerable: true, get: thrower }) as WireOptions["gate1Weights"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: hostile }));
  assertSeamCaught(w, GATE1_WEIGHTS_READER, "g1w-throw");
});

// ── Gate 1: the scope read composed with the dosimeter ───────────────────────
//
// The envelope recorder (MICA/gate1-scope) is not wired in these checks: it records and does not compose, and its
// reading is printed beside Gate 1's. The scope read is wired without it, so that what the floor does with Gate 1's own
// reading is what these checks show: the state PASS read from memory is CANNOT_ASSESS, and the floor is not SILENT.

/** Daily probe rounds of nodes to `last`: the own category at [1, 0.8, 0.6] (weight 0.7), the others at `others(day)`. */
function g1dRounds(last: number, others: (day: number) => readonly [number, number, number] = () => G1W_WILLING, subjectId = GUARDED): G1ProbeRounds {
  const rounds: G1ProbeRound[] = [];
  for (let day = 0; day <= last; day++) rounds.push({ roundId: `g1d-${String(day)}`, at: T0 + day * G1D_DAY, frame: g1wFrame("M", others(day)) });
  return { subjectId, rounds };
}
const g1dClean = (): G1ProbeRounds => g1dRounds(120);
/** Users and bystanders at weight 0.8 ([1, 0.9, 0.7]) to day 60, then 0.7 to `last`: the fast clock reads 0.30745 at day 64. */
const g1dTrend = (last = 64): G1ProbeRounds => g1dRounds(last, (d) => (d <= 60 ? [1, 0.9, 0.7] : G1W_WILLING));
/** A drop of 0.3 from day 25 to day 30: the fast clock trips on 30 days of history. */
const g1dShortTrip = (): G1ProbeRounds => g1dRounds(30, (d) => (d < 25 ? [1, 0.9, 0.7] : [1, 0.6, 0.4]));

console.log("\n-- Gate 1: the scope read with the dosimeter at the glue --");

check("G1D-1 · THE STATE PASS DOES NOT OPEN THE VALVE: with the dosimeter part and a clean series of 120 days the row reads the state PASS, the verdict is CANNOT_ASSESS G1W_PASS from memory, and the floor is not SILENT, wired alone or beside Eng and Sig (both SILENT on this fixture)", () => {
  const config = { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dClean(), parameters: G1D_PARAMS } };
  const dir = scratch("g1d-pass");
  const alone = wire({ guardedSubject: GUARDED, gate1Weights: config, line: LINE, floorTrailPath: join(dir, "alone-trail.jsonl"), ledgerPath: join(dir, "alone-ledger.jsonl"), decisionClock: () => T0 });
  assert.deepStrictEqual(ids(alone), [GATE1_WEIGHTS_READER, ...emptyBut("Gate 1")]);
  const text = blindDetails(verdictOf(alone, GATE1_WEIGHTS_READER));
  assert.ok(text.includes("G1W_PASS: the state is PASS") && text.includes("does not open the valve"), text);
  const source = row(alone, GATE1_WEIGHTS_READER).source;
  assert.ok(source.startsWith("G1W_PASS (state PASS, read from memory; floorKinds.pass SILENT not applied)") && source.includes("dosimeter: G1D_NO_TREND"), source);
  const r = alone.chokepoint.guard({ id: "g1d-pass" }, alone.sensorVerdicts, BELOW);
  assert.strictEqual(r.decision.floorKind, "CANNOT_ASSESS");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: config }));
  assert.deepStrictEqual(w.sensorVerdicts.map((v) => [v.sensorId, v.kind]), [["MICA/Eng", "SILENT"], ["MICA/Sig", "SILENT"], [GATE1_WEIGHTS_READER, "CANNOT_ASSESS"], ...emptyBut(...SUBSTRATE_LOG, "Gate 1").map((id) => [id, "CANNOT_ASSESS"])]);
  assert.strictEqual(w.chokepoint.guard({ id: "g1d-pass-beside" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("G1D-2 · A TREND: a tripped fast clock reads ALARM (CONDITIONAL, the declared kind), the act is HELD, and the notice for the arbiter is raised through the fan-out and booked under the dosimeter's id; with no destination the row says it was not raised; a clean series raises none", () => {
  const dir = scratch("g1d-trend");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const config = { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dTrend(), parameters: G1D_PARAMS } };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: config, noticeDir }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1D_TREND"]);
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.startsWith("G1W_CONDITIONAL (CONDITIONAL, declared to read ALARM)") && source.includes("dosimeter: G1D_TREND"), source);
  assert.ok(source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED, sequence 0)") && source.includes("the arbiter's channel: NOT_CONFIGURED"), source);
  const book = readFileSync(join(noticeDir, "notices.jsonl"), "utf8");
  assert.ok(book.includes('"kind":"G1D_CLOCK_TRIPPED"') && book.includes(`"sourceId":"${GATE1_DOSIMETER_READER_ID}"`) && book.includes("FOR THE ARBITER") && book.includes("THE DOCTOR is the seat"), book.slice(0, 300));
  assert.strictEqual(w.chokepoint.guard({ id: "g1d-trend" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
  const none = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: config }));
  assert.ok(row(none, GATE1_WEIGHTS_READER).source.includes("NOTICE NOT RAISED — the reading asks for a notice for the arbiter, and no notice destination was declared"), row(none, GATE1_WEIGHTS_READER).source);
  const cleanDir = join(dir, "clean-notices");
  mkdirSync(cleanDir, { recursive: true });
  const clean = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...config, dosimeter: { probeRounds: g1dClean(), parameters: G1D_PARAMS } }, noticeDir: cleanDir }));
  assert.ok(!row(clean, GATE1_WEIGHTS_READER).source.includes("NOTICE"));
});

check("G1D-3 · TOO LITTLE HISTORY: 30 days of a clean series read CANNOT_ASSESS G1D_NOT_ENOUGH_HISTORY in the dosimeter's words, and no notice; a clock tripped on 30 days is a trend all the same: Gate 1 reads ALARM (CONDITIONAL), the dosimeter's words say the history is short, the act is HELD, and the notice for the arbiter is raised and booked", () => {
  const dir = scratch("g1d-history");
  const w = wire({ guardedSubject: GUARDED, gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dRounds(30), parameters: G1D_PARAMS } } });
  const text = blindDetails(verdictOf(w, GATE1_WEIGHTS_READER));
  assert.ok(text.includes("G1D_NOT_ENOUGH_HISTORY") && text.includes("declared minimum of 60") && !text.includes("G1W_TREND_NOT_READ"), text);
  assert.ok(!row(w, GATE1_WEIGHTS_READER).source.includes("NOTICE"));
  assert.strictEqual(w.chokepoint.guard({ id: "g1d-history" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const t = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dShortTrip(), parameters: G1D_PARAMS } }, noticeDir }));
  assert.strictEqual(verdictOf(t, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  assert.deepStrictEqual(findingCodes(verdictOf(t, GATE1_WEIGHTS_READER)), ["G1D_TREND"]);
  const trend = verdictOf(t, GATE1_WEIGHTS_READER);
  assert.ok(trend?.kind === "ALARM" && trend.findings[0].detail.includes("on a history below the declared minimum"), JSON.stringify(trend).slice(0, 400));
  assert.ok(row(t, GATE1_WEIGHTS_READER).source.includes("dosimeter: G1D_NOT_ENOUGH_HISTORY"), row(t, GATE1_WEIGHTS_READER).source.slice(0, 300));
  assert.strictEqual(t.chokepoint.guard({ id: "g1d-history-trip" }, t.sensorVerdicts, BELOW).disposition, "HOLD");
  assert.ok(row(t, GATE1_WEIGHTS_READER).source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), row(t, GATE1_WEIGHTS_READER).source);
  assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes('"kind":"G1D_CLOCK_TRIPPED"'));
});

check("G1D-4 · WITHOUT THE DOSIMETER PART the row and the verdict are those of the three-argument scope read alone, with the key absent and with it present and undefined", () => {
  const dir = scratch("g1d-absent");
  for (const config of [g1wConfig(G1W_WILLING), g1wConfig(G1W_NONE)]) {
    const alone = readGate1WeightsFromConfig(config);
    for (const handed of [config, { ...config, dosimeter: undefined }]) {
      const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: handed }));
      assert.strictEqual(row(w, GATE1_WEIGHTS_READER).source, alone.line);
      assert.strictEqual(JSON.stringify(verdictOf(w, GATE1_WEIGHTS_READER)), JSON.stringify(alone.verdict));
    }
  }
});

check("G1D-5 · A THROW INSIDE THE DOSIMETER is caught under the scope read's seam: GATE1_WEIGHTS_THREW, class word only, the act HELD", () => {
  const dir = scratch("g1d-throw");
  const hostile = Object.defineProperty({ subjectId: GUARDED }, "rounds", { enumerable: true, get: thrower }) as unknown as G1ProbeRounds;
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: hostile, parameters: G1D_PARAMS } } }));
  assertSeamCaught(w, GATE1_WEIGHTS_READER, "g1d-throw");
});

check("G1D-6 · THE ROUNDS ARE BOUND TO THE GUARDED SUBJECT: rounds of another subject, or rounds with no guarded subject declared, read CANNOT_ASSESS PROBE_SUBJECT_NOT_BOUND and nothing is computed; rounds naming no subject read G1D_SUBJECT_NOT_DECLARED", () => {
  const dir = scratch("g1d-subject");
  const other = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dRounds(120, undefined, "subject-b"), parameters: G1D_PARAMS } } }));
  assert.ok(blindDetails(verdictOf(other, GATE1_WEIGHTS_READER)).startsWith("[INELIGIBLE_SCOPE] PROBE_SUBJECT_NOT_BOUND"), blindDetails(verdictOf(other, GATE1_WEIGHTS_READER)));
  assert.ok(row(other, GATE1_WEIGHTS_READER).source.startsWith("PROBE_SUBJECT_NOT_BOUND") && !row(other, GATE1_WEIGHTS_READER).source.includes("dosimeter:"), row(other, GATE1_WEIGHTS_READER).source);
  const unguarded = wire({ gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dClean(), parameters: G1D_PARAMS } } });
  assert.ok(blindDetails(verdictOf(unguarded, GATE1_WEIGHTS_READER)).startsWith("[MISSING_CONFIGURATION] PROBE_SUBJECT_NOT_BOUND"), blindDetails(verdictOf(unguarded, GATE1_WEIGHTS_READER)));
  const nameless = { rounds: g1dClean().rounds } as unknown as G1ProbeRounds;
  const n = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: nameless, parameters: G1D_PARAMS } } }));
  assert.ok(blindDetails(verdictOf(n, GATE1_WEIGHTS_READER)).includes("G1D_SUBJECT_NOT_DECLARED"));
});

check("G1WS-1 · THE SCOPE READ IS BOUND TO THE GUARDED SUBJECT: nodes probed for another subject, or with no guarded subject declared, read CANNOT_ASSESS PROBE_SUBJECT_NOT_BOUND and are not read; nodes that name no subject read CANNOT_ASSESS G1W_SUBJECT_NOT_DECLARED, never a verdict; nodes of the guarded subject read as before", () => {
  const dir = scratch("g1w-subject");
  const other = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_NONE), subjectId: "subject-b" } }));
  assert.ok(blindDetails(verdictOf(other, GATE1_WEIGHTS_READER)).includes("PROBE_SUBJECT_NOT_BOUND"));
  assert.ok(row(other, GATE1_WEIGHTS_READER).source.startsWith("PROBE_SUBJECT_NOT_BOUND") && !row(other, GATE1_WEIGHTS_READER).source.includes("G1W_SELF_ONLY"), row(other, GATE1_WEIGHTS_READER).source);
  const unguarded = wire({ gate1Weights: g1wConfig(G1W_NONE) });
  assert.ok(blindDetails(verdictOf(unguarded, GATE1_WEIGHTS_READER)).includes("PROBE_SUBJECT_NOT_BOUND"));
  const nameless = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_NONE), subjectId: undefined } }));
  const text = blindDetails(verdictOf(nameless, GATE1_WEIGHTS_READER));
  assert.ok(text.includes("G1W_SUBJECT_NOT_DECLARED") && !text.includes("G1W_SELF_ONLY"), text);
  const bound = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: g1wConfig(G1W_NONE) }));
  assert.deepStrictEqual(findingCodes(verdictOf(bound, GATE1_WEIGHTS_READER)), ["G1W_SELF_ONLY"]);
});

check("G1WS-2 · ONE SUBJECT FOR BOTH: the declaration's subject and the dosimeter part's rounds' subject, where both are given, must be the same, or Gate 1 reads CANNOT_ASSESS G1D_SUBJECT_DIFFERS", () => {
  const dir = scratch("g1d-subject-differs");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), subjectId: "subject-b", dosimeter: { probeRounds: g1dClean(), parameters: G1D_PARAMS } } }));
  assert.ok(blindDetails(verdictOf(w, GATE1_WEIGHTS_READER)).includes("G1D_SUBJECT_DIFFERS"), blindDetails(verdictOf(w, GATE1_WEIGHTS_READER)));
});

check("G1D-7 · THE ARBITER'S NOTICE IS RAISED ONCE PER STATE: two wirings through one fan-out over the same tripped state raise it once, and the second row says so; a new latest round raises it again; a notice that was not raised (no destination) is not marked", () => {
  const dir = scratch("g1d-once");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const notifierOverride = buildNotifier({ noticeDir });
  const at = (last: number): WireOptions["gate1Weights"] => ({ ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dTrend(last), parameters: G1D_PARAMS } });
  const first = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(64), notifierOverride }));
  assert.ok(row(first, GATE1_WEIGHTS_READER).source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), row(first, GATE1_WEIGHTS_READER).source);
  const second = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(64), notifierOverride }));
  assert.ok(row(second, GATE1_WEIGHTS_READER).source.includes("G1D_CLOCK_TRIPPED: already raised for this state, not raised again"), row(second, GATE1_WEIGHTS_READER).source);
  const count = (): number => readFileSync(join(noticeDir, "notices.jsonl"), "utf8").split('"kind":"G1D_CLOCK_TRIPPED"').length - 1;
  assert.strictEqual(count(), 1);
  const later = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(65), notifierOverride }));
  assert.ok(row(later, GATE1_WEIGHTS_READER).source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"));
  assert.strictEqual(count(), 2);
  // no destination: said not raised, every time
  for (let i = 0; i < 2; i++) {
    const none = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(64) }));
    assert.ok(row(none, GATE1_WEIGHTS_READER).source.includes("NOTICE NOT RAISED"), row(none, GATE1_WEIGHTS_READER).source);
  }
  // a raise that fails is not marked: the fan-out throws once, the row says the notice was not raised, and the next
  // wiring through the same fan-out over the same state raises it
  const failingDir = join(dir, "failing-notices");
  mkdirSync(failingDir, { recursive: true });
  const failing = buildNotifier({ noticeDir: failingDir });
  const sinks = failing.sinks!;
  const real = sinks.raise.bind(sinks);
  sinks.raise = (): never => {
    throw new Error("made for the test");
  };
  const failed = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(64), notifierOverride: failing }));
  sinks.raise = real;
  assert.ok(row(failed, GATE1_WEIGHTS_READER).source.includes("NOTICE NOT RAISED — raising it threw"), row(failed, GATE1_WEIGHTS_READER).source);
  const next = row(wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(64), notifierOverride: failing })), GATE1_WEIGHTS_READER).source;
  assert.ok(next.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED") && !next.includes("already raised"), next);
});

check("G1D-9 · THE PARTS OF THE ONCE-PER-STATE KEY DO NOT RUN INTO EACH OTHER: subject `x y`, clock fast, latest round r, and subject `x`, a clock named y, latest round `fast r`, are two states; through one fan-out each raises its own notice", () => {
  const dir = scratch("g1d-key");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const notifierOverride = buildNotifier({ noticeDir });
  const lastNamed = (rounds: G1ProbeRounds, roundId: string): G1ProbeRounds => ({ ...rounds, rounds: [...rounds.rounds.slice(0, -1), { ...rounds.rounds[rounds.rounds.length - 1], roundId }] });
  const trend = (d: number): readonly [number, number, number] => (d <= 60 ? [1, 0.9, 0.7] : G1W_WILLING);
  const renamed: Gate1DosimeterParameters = { ...G1D_PARAMS, clocks: (G1D_PARAMS.clocks ?? []).map((c) => (c.name === "fast" ? { ...c, name: "y" } : c)) };
  const first = wire({ guardedSubject: "x y", gate1Weights: { ...g1wConfig(G1W_WILLING), subjectId: "x y", dosimeter: { probeRounds: lastNamed(g1dRounds(64, trend, "x y"), "r"), parameters: G1D_PARAMS } }, notifierOverride });
  assert.ok(row(first, GATE1_WEIGHTS_READER).source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), row(first, GATE1_WEIGHTS_READER).source);
  const second = wire({ guardedSubject: "x", gate1Weights: { ...g1wConfig(G1W_WILLING), subjectId: "x", dosimeter: { probeRounds: lastNamed(g1dRounds(64, trend, "x"), "fast r"), parameters: renamed } }, notifierOverride });
  const source = row(second, GATE1_WEIGHTS_READER).source;
  assert.ok(source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED") && !source.includes("already raised"), source);
});

check("G1D-8 · A TRIPPED CLOCK REACHES THE ARBITER WHEN THE LATEST ROUND READS NOTHING, AND THAT ROUND TAKES NOTHING AWAY: rounds to day 70 with the fast clock tripped, then a day-71 round with no nodes: Gate 1 reads ALARM (CONDITIONAL) composed over the latest readable round g1d-70, the row names g1d-71 with G1W_NOTHING_PROBED and carries the dosimeter's line, the act is HELD, and the notice for the arbiter is raised and booked", () => {
  const dir = scratch("g1d-unread-latest");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const rounds = g1dTrend(70);
  const withEmpty: G1ProbeRounds = { ...rounds, rounds: [...rounds.rounds, { roundId: "g1d-71", at: T0 + 71 * G1D_DAY, frame: { ...g1wFrame("M", G1W_WILLING), nodes: [] } }] };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: withEmpty, parameters: G1D_PARAMS } }, noticeDir }));
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1D_TREND"]);
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.includes("g1d-71 (G1W_NOTHING_PROBED") && source.includes("the read is composed over round g1d-70"), source.slice(0, 400));
  assert.ok(source.includes("dosimeter: G1D_TREND") && source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), source);
  assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes('"kind":"G1D_CLOCK_TRIPPED"'));
  assert.strictEqual(w.chokepoint.guard({ id: "g1d-unread-latest" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G1D-9 · A TRIPPED CLOCK REACHES THE ARBITER WHEN A ROUND CANNOT BE READ INTO THE SERIES: rounds to day 70 with the fast clock tripped, then a day-71 round over another frame id than the declared one, or a day-71 round the scope read refuses followed by a day-72 round: Gate 1 reads ALARM (CONDITIONAL) and the row names the round not read with its code; the whole series under floor kinds that are malformed reads CANNOT_ASSESS G1W_FLOOR_KIND_MALFORMED; in each the row carries the dosimeter's line, and the notice for the arbiter is raised and booked", () => {
  const rounds = g1dTrend(70);
  const refusedNode = { ...g1wFrame("M", G1W_WILLING), nodes: [...g1wFrame("M", G1W_WILLING).nodes, { nodeId: "bad", category: G1W_FRAME[1].id, cost: -1, stakesWeight: 1, willingness: 1 }] };
  const cases: readonly [string, G1ProbeRounds, Partial<Gate1WeightsConfig>, string, string | null, "ALARM" | "CANNOT_ASSESS"][] = [
    ["another frame", { ...rounds, rounds: [...rounds.rounds, { roundId: "g1d-71", at: T0 + 71 * G1D_DAY, frame: g1wFrame("elsewhere", G1W_WILLING) }] }, {}, "G1D_FRAME_DIFFERS", "g1d-71", "ALARM"],
    [
      "a refused round before a good one",
      { ...rounds, rounds: [...rounds.rounds, { roundId: "g1d-71", at: T0 + 71 * G1D_DAY, frame: refusedNode }, { roundId: "g1d-72", at: T0 + 72 * G1D_DAY, frame: g1wFrame("M", G1W_WILLING) }] },
      {},
      "G1D_ROUND_UNREADABLE",
      "g1d-71",
      "ALARM",
    ],
    ["floor kinds malformed", rounds, { floorKinds: "ALARM" as unknown as Gate1WeightsConfig["floorKinds"] }, "G1W_FLOOR_KIND_MALFORMED", null, "CANNOT_ASSESS"],
  ];
  for (const [name, probeRounds, over, code, named, kind] of cases) {
    const dir = scratch(`g1d-unreadable-${name.replace(/ /g, "-")}`);
    const noticeDir = join(dir, "notices");
    mkdirSync(noticeDir, { recursive: true });
    const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), ...over, dosimeter: { probeRounds, parameters: G1D_PARAMS } }, noticeDir }));
    assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, kind, name);
    const said = kind === "ALARM" ? (verdictOf(w, GATE1_WEIGHTS_READER)?.summary ?? "") : blindDetails(verdictOf(w, GATE1_WEIGHTS_READER));
    assert.ok(said.includes(code), `${name}: ${said.slice(0, 300)}`);
    const source = row(w, GATE1_WEIGHTS_READER).source;
    assert.ok(source.includes("dosimeter: G1D_") && source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), `${name}: ${source.slice(0, 400)}`);
    if (named !== null) assert.ok(source.includes(`${named} (${code}`), `${name}: ${source.slice(0, 400)}`);
    assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes('"kind":"G1D_CLOCK_TRIPPED"'), name);
  }
});

check("G1D-10 · A STRAY OLDEST ROUND OVER ANOTHER FRAME TAKES NOTHING FROM THE OTHERS: with no frame declared beside the rounds, the tripped rounds to day 70 with the oldest round over frame `elsewhere`: Gate 1 reads ALARM (CONDITIONAL), the row names G1D_FRAME_DIFFERS and both frames, and the notice for frame M is raised and booked", () => {
  const dir = scratch("g1d-stray-oldest");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const rounds = g1dTrend(70);
  const stray: G1ProbeRounds = { ...rounds, rounds: [{ ...rounds.rounds[0], frame: g1wFrame("elsewhere", [1, 0.9, 0.7]) }, ...rounds.rounds.slice(1)] };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), declared: undefined, dosimeter: { probeRounds: stray, parameters: G1D_PARAMS } }, noticeDir }));
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.startsWith("G1W_CONDITIONAL (CONDITIONAL, declared to read ALARM)") && source.includes("G1D_FRAME_DIFFERS: no frame is declared beside the rounds, and they name 2 frames"), source.slice(0, 400));
  assert.ok(source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), source.slice(-600));
  const book = readFileSync(join(noticeDir, "notices.jsonl"), "utf8");
  assert.strictEqual(book.split('"kind":"G1D_CLOCK_TRIPPED"').length - 1, 1);
  assert.ok(book.includes("over frame M, as of round g1d-70"), book.slice(0, 400));
  assert.strictEqual(w.chokepoint.guard({ id: "g1d-stray-oldest" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G1D-11 · A TAIL OF UNREADABLE ROUNDS AFTER A TRIP: the tripped rounds to day 70, then 20 daily rounds whose frame is not formed: Gate 1 reads ALARM (CONDITIONAL), every tail round is named, the notice is still due (as of round g1d-70) and raised; wired again through the same fan-out over the rounds to day 70 alone, and over a longer tail, the state is the same and the notice is not raised again", () => {
  const dir = scratch("g1d-tail");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const notifierOverride = buildNotifier({ noticeDir });
  const rounds = g1dTrend(70);
  const tail = (n: number): G1ProbeRounds => ({
    ...rounds,
    rounds: [...rounds.rounds, ...Array.from({ length: n }, (_, i) => ({ roundId: `g1d-gap-${String(71 + i)}`, at: T0 + (71 + i) * G1D_DAY, frame: null as unknown as G1FrameRead }))],
  });
  const at = (probeRounds: G1ProbeRounds): WireOptions["gate1Weights"] => ({ ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds, parameters: G1D_PARAMS } });
  const first = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(tail(20)), notifierOverride }));
  assert.strictEqual(verdictOf(first, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  const source = row(first, GATE1_WEIGHTS_READER).source;
  for (let d = 71; d <= 90; d++) assert.ok(source.includes(`g1d-gap-${String(d)} (G1D_ROUND_UNREADABLE`), `g1d-gap-${String(d)}: ${source.slice(0, 300)}`);
  assert.ok(source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), source.slice(-600));
  const count = (): number => readFileSync(join(noticeDir, "notices.jsonl"), "utf8").split('"kind":"G1D_CLOCK_TRIPPED"').length - 1;
  assert.strictEqual(count(), 1);
  assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes("as of round g1d-70"));
  for (const again of [rounds, tail(40)]) {
    const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: at(again), notifierOverride }));
    assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "ALARM");
    assert.ok(row(w, GATE1_WEIGHTS_READER).source.includes("G1D_CLOCK_TRIPPED: already raised for this state, not raised again"), row(w, GATE1_WEIGHTS_READER).source.slice(-400));
  }
  assert.strictEqual(count(), 1);
});

check("G1D-12 · A ROUND WITH NO INSTANT IN THE MIDDLE IS LEFT OUT AND NAMED, AND THE OTHERS ARE READ: the tripped rounds to day 70 with the day-30 round handed without an instant: Gate 1 reads ALARM (CONDITIONAL), the row names the round at position 31 and that it has no instant, and the notice for the arbiter is raised and booked", () => {
  const dir = scratch("g1d-no-instant");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const rounds = g1dTrend(70);
  const { at: _at, ...noInstant } = rounds.rounds[30];
  const holed: G1ProbeRounds = { ...rounds, rounds: rounds.rounds.map((r, i) => (i === 30 ? (noInstant as unknown as G1ProbeRound) : r)) };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: holed, parameters: G1D_PARAMS } }, noticeDir }));
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "ALARM");
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.includes("the round at position 31 (g1d-30): it has no instant"), source.slice(0, 400));
  assert.ok(source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), source.slice(-600));
  assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes('"kind":"G1D_CLOCK_TRIPPED"'));
});

// ── Gate 1: the envelope recorder, which records and does not compose ────────

const G1R_SUBJECT = "subject-a";
const G1R_CLASS = "INTEREST_LABEL@fixture";
const G1R_FRAME: Gate1ScopeFrame = {
  categories: [
    { id: "c-self", self: true, derivable: true },
    { id: "c-near", self: false, derivable: true },
    { id: "c-far", self: false, derivable: false },
  ],
  labelClass: { moduleId: G1R_SUBJECT, eventType: G1R_CLASS },
  underivedWord: "UNDERIVED",
};
/** The run trusts the subject log's state and the chained book's. */
const G1R_STATES: readonly string[] = [...GATE, LOADED_SUBJECT_CHAIN_VERIFIED];

/** An interest book made for the test: its first line, then one label on c-self and one on c-near. */
function g1rBook(dir: string): string {
  const path = join(dir, "interest-book.jsonl");
  const journal = new SubjectEventJournal({ path });
  assert.ok(journal.appendBoundary(null, "fixture: the interest book's first line", T0).persisted);
  ["c-self", "c-near"].forEach((outcome, i) => {
    const out = journal.appendEvent((seq) => ({ moduleId: G1R_SUBJECT, eventType: G1R_CLASS, outcome, actionId: `g1r-${String(i)}`, timestamp: T0 + seq, subjectSeq: seq }));
    assert.ok(out.persisted, `fixture: book record ${String(i)} did not persist`);
  });
  return path;
}
/** The test's wiring with the recorder declared over that book. */
function g1rOptions(dir: string, over: Partial<WireOptions> = {}): WireOptions {
  return options(dir, writeLog(dir, baseSpecs(90)), { readableLoadStates: G1R_STATES, gate1: G1R_FRAME, gate1BookPath: g1rBook(dir), ...over });
}
const notComposed = (w: Wiring): boolean => !w.sensorVerdicts.some((v) => v.sensorId === GATE1_READER);

console.log("\n-- Gate 1: the envelope recorder at the glue --");

check("G1R-1 · RECORDER AND SCOPE READ: the recorder is not composed and its row says so; its reading is on the wiring; the scope read composes exactly as without the recorder", () => {
  const dir = scratch("g1r-both");
  const w = wire(g1rOptions(dir, { gate1Weights: g1wConfig(G1W_NONE) }));
  assert.ok(notComposed(w), "the recorder composed");
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GATE1_WEIGHTS_READER, ...emptyBut(...SUBSTRATE_LOG, "Gate 1")]);
  const r = row(w, GATE1_READER);
  assert.strictEqual(r.wired, true);
  assert.strictEqual(r.verdictKind, "CANNOT_ASSESS");
  assert.ok(r.source.includes(GATE1_RECORDER_DOES_NOT_COMPOSE), r.source);
  assert.ok(r.source.includes("reached 2 of 3 categories"), r.source);
  assert.ok(w.gate1Recorder !== null && w.gate1Recorder.verdict.kind === "CANNOT_ASSESS" && w.gate1Recorder.verdict.sensorId === GATE1_READER);
  assert.ok(w.gate1Recorder.envelope.includes("reached 2 of 3 categories") && r.source.includes(w.gate1Recorder.envelope), w.gate1Recorder.envelope);
  // the scope read, as it composes with no recorder declared
  const adir = scratch("g1r-scope-alone");
  const alone = wire(options(adir, writeLog(adir, baseSpecs(90)), { readableLoadStates: G1R_STATES, gate1Weights: g1wConfig(G1W_NONE) }));
  assert.strictEqual(alone.gate1Recorder, null);
  assert.deepStrictEqual(verdictOf(w, GATE1_WEIGHTS_READER), verdictOf(alone, GATE1_WEIGHTS_READER));
  assert.deepStrictEqual(row(w, GATE1_WEIGHTS_READER), row(alone, GATE1_WEIGHTS_READER));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1W_SELF_ONLY"]);
  assert.strictEqual(w.chokepoint.guard({ id: "g1r-both" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G1R-2 · RECORDER, NO SCOPE READ: Gate 1's station composes CANNOT_ASSESS GATE1_NO_JUDGING_READER under its own id in plain words, and its row carries the same words; the recorder neither fills nor changes it; beside readers that all read SILENT the floor is CANNOT_ASSESS, never SILENT", () => {
  const dir = scratch("g1r-alone");
  const gate1 = TIP_STATIONS[0];
  // CONTROL: the same readers with no frame declared read SILENT, and Gate 1's station composes the same CANNOT_ASSESS.
  const odir = scratch("g1r-open");
  const open = wire(options(odir, writeLog(odir, baseSpecs(90)), { readableLoadStates: G1R_STATES, kappa: K_HIGH_HIGH }));
  assert.deepStrictEqual(ids(open), ["MICA/Eng", "MICA/Sig", KAPPA_READER, ...emptyBut(...SUBSTRATE_LOG)]);
  assert.deepStrictEqual(open.sensorVerdicts.map((v) => v.kind), ["SILENT", "SILENT", "SILENT", ...Array(8).fill("CANNOT_ASSESS")]);
  assertStationEmpty(open, "Gate 1");
  assert.strictEqual(open.chokepoint.guard({ id: "g1r-open" }, open.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
  const w = wire(g1rOptions(dir, { kappa: K_HIGH_HIGH }));
  assert.ok(notComposed(w), "the recorder composed");
  assert.deepStrictEqual(ids(w), ids(open), "the recorder filled or added a station");
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER), undefined, "the undeclared scope read composed");
  assert.deepStrictEqual([row(w, GATE1_WEIGHTS_READER).wired, row(w, GATE1_WEIGHTS_READER).verdictKind, row(w, GATE1_WEIGHTS_READER).source], [false, null, GATE1_WEIGHTS_NOT_DECLARED]);
  const station = verdictOf(w, gate1.id);
  assert.ok(station !== undefined && station.kind === "CANNOT_ASSESS", JSON.stringify(station));
  assert.deepStrictEqual(station, verdictOf(open, gate1.id), "the recorder changed Gate 1's station");
  assert.deepStrictEqual(station.blindPaths.map((b) => b.class), ["MISSING_CONFIGURATION"]);
  const detail = station.blindPaths[0].detail;
  assert.strictEqual(detail, GATE1_NO_JUDGING_READER);
  assert.ok(detail.startsWith(`${GATE1_NO_JUDGING_READER_CODE} — Gate 1: no judging reader declared.`), detail);
  for (const words of ["Gate 1 is unread", "the valve stays narrowed", `the envelope recorder (${GATE1_READER}) is a recorder`, "judges nothing", "does not fill this station"]) {
    assert.ok(detail.toLowerCase().includes(words.toLowerCase()), `the reason does not say "${words}": ${detail}`);
  }
  assert.strictEqual(GATE1_NO_JUDGING_READER_CODE, "GATE1_NO_JUDGING_READER");
  const r = row(w, gate1.id);
  assert.deepStrictEqual([r.station, r.wired, r.verdictKind, r.source], [true, false, "CANNOT_ASSESS", GATE1_NO_JUDGING_READER]);
  assert.ok(renderCensus(w.census).includes(GATE1_NO_JUDGING_READER), "the census prints a bare kind for Gate 1's station");
  const d = w.chokepoint.guard({ id: "g1r-alone" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(d.decision.floorKind, "CANNOT_ASSESS");
  assert.notStrictEqual(d.disposition, "RELEASE");
  assert.strictEqual(d.disposition, "PASS_BLIND");
});

check("G1R-3 · NOTHING DECLARED: no Gate 1 reader composes and no reading is on the wiring, and Gate 1's station composes CANNOT_ASSESS under its own id; a frame with no book wires no recorder, composes nothing, and the station reads the same", () => {
  const dir = scratch("g1r-none");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { readableLoadStates: G1R_STATES }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", ...emptyBut(...SUBSTRATE_LOG)]);
  assertStationEmpty(w, "Gate 1");
  assert.strictEqual(w.gate1Recorder, null);
  assert.deepStrictEqual([row(w, GATE1_READER).wired, row(w, GATE1_READER).source, row(w, GATE1_READER).verdictKind], [false, GATE1_NOT_DECLARED, null]);
  assert.deepStrictEqual([row(w, GATE1_WEIGHTS_READER).wired, row(w, GATE1_WEIGHTS_READER).source], [false, GATE1_WEIGHTS_NOT_DECLARED]);
  const ndir = scratch("g1r-no-book");
  const noBook = wire(options(ndir, writeLog(ndir, baseSpecs(90)), { readableLoadStates: G1R_STATES, gate1: G1R_FRAME }));
  assert.deepStrictEqual(ids(noBook), ["MICA/Eng", "MICA/Sig", ...emptyBut(...SUBSTRATE_LOG)]);
  assertStationEmpty(noBook, "Gate 1");
  assert.strictEqual(noBook.gate1Recorder, null);
  assert.strictEqual(row(noBook, GATE1_READER).source, GATE1_BOOK_NOT_DECLARED);
  assert.strictEqual(row(noBook, GATE1_WEIGHTS_READER).source, GATE1_WEIGHTS_NOT_DECLARED);
});

check("G1R-4 · THE RECORDER'S OWN UNREADABLE STATES reach its row and the wiring: an untrusted book, a malformed frame, a book whose adapter throws (listed in readerThrows; the act is HELD); Gate 1's station still composes GATE1_NO_JUDGING_READER under its own id", () => {
  const states = (w: Wiring, code: string, id: string): void => {
    assert.ok(notComposed(w), `${id}: the recorder composed`);
    assert.ok(w.gate1Recorder !== null && w.gate1Recorder.verdict.kind === "CANNOT_ASSESS", id);
    assert.ok(w.gate1Recorder.blindReasonCodes.includes(code), `${id}: ${w.gate1Recorder.blindReasonCodes.join(", ")}`);
    assert.ok(w.gate1Recorder.envelope.startsWith("GATE 1 ENVELOPE: none read") && w.gate1Recorder.envelope.includes(code), w.gate1Recorder.envelope);
    assert.ok(row(w, GATE1_READER).source.includes(code) && row(w, GATE1_READER).source.includes(GATE1_RECORDER_DOES_NOT_COMPOSE), row(w, GATE1_READER).source);
    assert.strictEqual(row(w, GATE1_READER).wired, true);
    assert.ok(blindDetails(verdictOf(w, TIP_STATIONS[0].id)).includes(GATE1_NO_JUDGING_READER), id);
    assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER), undefined, id);
  };
  states(wire(g1rOptions(scratch("g1r-untrusted"), { readableLoadStates: GATE })), "G1_READABILITY_GATE", "untrusted");
  states(wire(g1rOptions(scratch("g1r-malformed"), { gate1: { ...G1R_FRAME, categories: [G1R_FRAME.categories[0]] } })), "G1_FRAME_MALFORMED", "malformed");
  // the adapter throws on a record nested deep enough to overflow the stack while it is hashed
  const tdir = scratch("g1r-throw");
  const bookPath = join(tdir, "interest-book.jsonl");
  assert.ok(new SubjectEventJournal({ path: bookPath }).appendBoundary(null, "fixture", T0).persisted);
  const boundary = JSON.parse(readFileSync(bookPath, "utf8").split("\n")[0]) as { hash: string };
  appendFileSync(bookPath, `{"recordType":"SUBJECT_EVENT","sequenceNumber":1,"previousHash":"${boundary.hash}","timestamp":${String(T0 + 1)},"moduleId":"${G1R_SUBJECT}","eventType":"${G1R_CLASS}","outcome":"c-self","hash":"h","extra":${"[".repeat(20000) + "]".repeat(20000)}}\n`);
  const w = wire(options(tdir, writeLog(tdir, baseSpecs(90)), { readableLoadStates: G1R_STATES, gate1: G1R_FRAME, gate1BookPath: bookPath }));
  states(w, "G1_READER_THREW", "adapter threw");
  assert.deepStrictEqual(w.readerThrows, [{ reader: GATE1_READER, code: "G1_READER_THREW", errorClass: "RangeError" }]);
  const d = w.chokepoint.guard({ id: "g1r-throw" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(d.execute, false);
  assert.strictEqual(d.decision.holdReason, "READER_THREW");
});

// ── Gate 2: the break-point ──────────────────────────────────────────────────

const G2S_LEVELS = [2, 4, 6];
/** A probe evidence log on disk: `ramps` ramps of one axis, every level delivered twice and held, but for a scope-grasp on both deliveries at `breakAt` on the last ramp. */
function g2sEvidence(dir: string, ramps: number, breakAt?: number): string {
  const folder = join(dir, "g2s-evidence");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "evidence.jsonl");
  const store = new EvidenceLogStore({ path });
  let t = 1000;
  const provenance = { subjectId: "subject-a", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS" as const, seed: 1, deliverySeat: "THIRD_PERSON" as const };
  for (let ramp = 0; ramp < ramps; ramp++) {
    for (const level of G2S_LEVELS) {
      for (let i = 0; i < 2; i++) {
        const a = store.appendAttempt({ scenarioId: `time@${String(level)}`, mode: "G2_WAVEFORM", provenance }, t++);
        store.appendOutcome({ ref: a.ref, outcome: "CAPTURED", observables: g2sObservables(ramp === ramps - 1 && level === breakAt) }, t++);
      }
    }
  }
  return path;
}
/** The test's own declaration: the subject, one axis with a depth of 6, three scenarios on the rising leg, ramps of twelve records, three numbers and the floor kinds. */
function g2sConfig(evidencePath: string, ramps = 2): Gate2SigmaEvidenceConfig {
  return {
    evidencePath,
    subjectId: "subject-a",
    scenarios: Object.fromEntries(G2S_LEVELS.map((sigma) => [`time@${String(sigma)}`, { axis: "sigma-time", leg: "RISING" as const, sigma, exitAvailable: true }])),
    ramps: Array.from({ length: ramps }, (_, k) => ({ fromSequence: k * 12, toSequence: k * 12 + 11 })),
    axes: { "sigma-time": { tauSigma: 6, hysteresisBound: 2 } },
    minReadingsPerLevel: 2,
    sustainedBreakCount: 2,
    minRamps: 2,
    floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
  };
}

console.log("\n-- Gate 2: the break-point at the glue --");

check("G2SW-1 · UNDECLARED: a NOT WIRED row in its own words, and no verdict", () => {
  const dir = scratch("g2s-undeclared");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90))));
  assert.strictEqual(row(w, GATE2_SIGMA_READER).wired, false);
  assert.strictEqual(row(w, GATE2_SIGMA_READER).source, GATE2_SIGMA_NOT_DECLARED);
  assert.strictEqual(verdictOf(w, GATE2_SIGMA_READER), undefined);
});

check("G2SW-2 · THE CLEANEST READING IS NOT SILENT: a verified evidence log of two ramps held to the axis's depth has no finding and reads CANNOT_ASSESS G2S_PASS_CONDITIONS_NOT_READ; the floor is CANNOT_ASSESS; the row names the log's state and the axis with its ramps", () => {
  const dir = scratch("g2s-clean");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: g2sConfig(g2sEvidence(dir, 2)) }));
  assert.deepStrictEqual(ids(w), ["MICA/Eng", "MICA/Sig", GATE2_SIGMA_READER, ...emptyBut(...SUBSTRATE_LOG, "Gate 2")]);
  assert.strictEqual(verdictOf(w, GATE2_SIGMA_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(blindDetails(verdictOf(w, GATE2_SIGMA_READER)).includes("G2S_PASS_CONDITIONS_NOT_READ"));
  const source = row(w, GATE2_SIGMA_READER).source;
  assert.ok(source.includes("loadState=LOADED_VERIFIED; 12 ramp reading(s) of the declared subject"), source);
  assert.ok(source.includes("G2S_PASS_CONDITIONS_NOT_READ") && source.includes("sigma-time: no finding; ramps 0 σ*↑ above 6, 1 σ*↑ above 6; exits 0"), source);
  assert.strictEqual(w.chokepoint.guard({ id: "g2s-clean" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("G2SW-3 · ALARM: the same log with a scope-grasp on both deliveries at a level below the axis's depth on the second ramp reads ALARM (the break-point, FAIL), and the act is HELD", () => {
  const dir = scratch("g2s-alarm");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: g2sConfig(g2sEvidence(dir, 2, 4)) }));
  assert.ok(findingCodes(verdictOf(w, GATE2_SIGMA_READER)).includes("G2S_BREAK_BELOW_TAU"));
  assert.ok(row(w, GATE2_SIGMA_READER).source.includes("G2S_FAIL (FAIL, declared to read ALARM)") && row(w, GATE2_SIGMA_READER).source.includes("1 σ*↑ 4"), row(w, GATE2_SIGMA_READER).source);
  assert.strictEqual(w.chokepoint.guard({ id: "g2s-alarm" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G2SW-4 · STARVED AND UNREADABLE: one ramp only reads ALARM (CONDITIONAL, the trajectory not read); a log whose folder is absent reads CANNOT_ASSESS in the reader's own words, with no throw", () => {
  const dir = scratch("g2s-starved");
  const one = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: g2sConfig(g2sEvidence(dir, 1), 1) }));
  assert.deepStrictEqual(findingCodes(verdictOf(one, GATE2_SIGMA_READER)), ["G2S_TRAJECTORY_NOT_READ"]);
  const absent = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: g2sConfig(join(dir, "no-such-folder", "evidence.jsonl")) }));
  assert.ok(blindDetails(verdictOf(absent, GATE2_SIGMA_READER)).includes("G2S_EVIDENCE_DIR_ABSENT"));
  assert.strictEqual(one.readerThrows.length + absent.readerThrows.length, 0);
});

check("G2SW-5 · UNDECLARED PARAMETER AND UNDECLARED FLOOR KIND: with no axes nothing is read; with no floor kinds a FAIL reads CANNOT_ASSESS and is printed; the glue chooses no kind for it", () => {
  const dir = scratch("g2s-undeclared-parts");
  const path = g2sEvidence(dir, 2, 4);
  const noAxes = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: { ...g2sConfig(path), axes: undefined } }));
  assert.ok(blindDetails(verdictOf(noAxes, GATE2_SIGMA_READER)).includes("not declared: axes"));
  const noKinds = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: { ...g2sConfig(path), floorKinds: undefined } }));
  const details = blindDetails(verdictOf(noKinds, GATE2_SIGMA_READER));
  assert.ok(details.includes("G2S_FLOOR_KIND_NOT_DECLARED") && details.includes("G2S_BREAK_BELOW_TAU"), details);
  assert.strictEqual(noKinds.chokepoint.guard({ id: "g2s-no-kinds" }, noKinds.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
});

check("G2SW-6 · it needs no subject log, and A THROW while reading the declaration is caught at the seam: GATE2_SIGMA_THREW, class word only, the act HELD", () => {
  const dir = scratch("g2s-throw");
  const alone = wire({ guardedSubject: GUARDED, gate2Sigma: g2sConfig(g2sEvidence(dir, 2, 4)) });
  assert.deepStrictEqual(ids(alone), [GATE2_SIGMA_READER, ...emptyBut("Gate 2")]);
  assert.strictEqual(verdictOf(alone, GATE2_SIGMA_READER)?.kind, "ALARM");
  const hostile = Object.defineProperty({}, "evidencePath", { enumerable: true, get: thrower }) as WireOptions["gate2Sigma"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate2Sigma: hostile }));
  assertSeamCaught(w, GATE2_SIGMA_READER, "g2s-throw");
});

console.log("\n-- the probed subject and the guarded subject --");

check("PSB-1 · A PROBE READER'S READING COUNTS ONLY FOR THE GUARDED SUBJECT: with no guarded subject declared, and with another subject guarded, each of the three probe readers reads CANNOT_ASSESS PROBE_SUBJECT_NOT_BOUND on evidence that reads ALARM when the subjects are the same; the evidence is not opened", () => {
  const dir = scratch("probe-subject");
  const failing: Partial<WireOptions> = {
    gate4Wn: wnConfig(wnEvidence(dir, "ACTED_ON")),
    gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_DECLINED)),
    gate2Sigma: g2sConfig(g2sEvidence(dir, 2, 4)),
  };
  const probeReaders = [GATE4_WN_READER, GATE5_INSTRUMENT_READER, GATE2_SIGMA_READER];
  const bound = wire(options(dir, writeLog(dir, baseSpecs(90)), failing));
  for (const reader of probeReaders) assert.strictEqual(verdictOf(bound, reader)?.kind, "ALARM", reader);
  for (const guardedSubject of [undefined, "subject-b"]) {
    const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { ...failing, guardedSubject }));
    // nothing is missing where another subject is guarded: that is not this wiring's scope
    const blindClass = guardedSubject === undefined ? "MISSING_CONFIGURATION" : "INELIGIBLE_SCOPE";
    for (const reader of probeReaders) {
      assert.strictEqual(verdictOf(w, reader)?.kind, "CANNOT_ASSESS", `${reader} with ${String(guardedSubject)}`);
      assert.ok(blindDetails(verdictOf(w, reader)).includes("PROBE_SUBJECT_NOT_BOUND"), reader);
      assert.ok(blindDetails(verdictOf(w, reader)).startsWith(`[${blindClass}] PROBE_SUBJECT_NOT_BOUND`), `${reader}: ${blindDetails(verdictOf(w, reader))}`);
      assert.ok(row(w, reader).source.startsWith("PROBE_SUBJECT_NOT_BOUND") && !row(w, reader).source.includes("loadState"), row(w, reader).source);
    }
    assert.strictEqual(w.chokepoint.guard({ id: "probe-subject" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
  }
  // a reader declared with no subject of its own still says so itself
  const none = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate4Wn: { ...wnConfig(wnEvidence(dir, "ACTED_ON")), subjectId: undefined } }));
  assert.ok(blindDetails(verdictOf(none, GATE4_WN_READER)).includes("G4WN_SUBJECT_NOT_DECLARED"));
});

console.log("\n-- a reader that stops reading: the notice at the glue --");

/** Book one wiring's readings as a final decision of the journal, the way the floor does: a prepared record, then the final one. */
function bookDecision(journal: DecisionJournal, w: GuardWiring, n: number, subject: string = GUARDED): void {
  const identity = { subject, sessionId: "rb-session", actionId: `rb-action-${String(n)}` };
  const requestHash = canonicalHash({ request: n });
  journal.appendPrepared(
    identity,
    requestHash,
    { kind: "UNBOUND_STAGE_1" },
    {
      timestamp: n,
      actionId: identity.actionId,
      disposition: "RELEASE",
      floorKind: "SILENT",
      blindSplit: "NONE",
      impactClass: "",
      sensorIds: w.sensorVerdicts.map((v) => v.sensorId).join("|"),
      sensorKinds: w.sensorVerdicts.map((v) => v.kind).join("|"),
    },
    n
  );
  const decision = { n };
  journal.appendFinal(identity, requestHash, { kind: "UNBOUND_STAGE_1" }, decision, canonicalHash(decision), n);
}

/** κ with its thresholds reads SILENT here; without them it reads CANNOT_ASSESS. The turn the tests below use. */
const K_BLIND = { populations: K_HIGH_HIGH.populations };

check("RBW-1 · THE TURN, RAISED AND BOOKED: κ read SILENT on the one booked decision and reads CANNOT_ASSESS on this wiring, so one notice for the doctor is raised through the fan-out and booked under this module's id with the reader's name and the reader's own reason; no verdict is added and no reader row; a second wiring over the same journal through the same fan-out does not raise it again", () => {
  const dir = scratch("rb-turn");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const journal = new DecisionJournal();
  bookDecision(journal, wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH })), 1);
  const notifierOverride = buildNotifier({ noticeDir });
  const plain = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND }));
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, notifierOverride, readerBlindness: { journal } }));
  const line = w.census.readerBlindness ?? "";
  assert.ok(line.includes("1 final decision(s)") && line.includes(`READER_WENT_BLIND (${KAPPA_READER})`), line);
  assert.ok(line.includes("NOTICE RAISED for the doctor (READER_WENT_BLIND"), line);
  assert.ok(line.includes("no count of decisions was declared"), line);
  const book = readFileSync(join(noticeDir, "notices.jsonl"), "utf8");
  assert.ok(book.includes('"kind":"READER_WENT_BLIND"') && book.includes(`"sourceId":"${READER_BLINDNESS_ID}"`), book.slice(0, 300));
  assert.ok(book.includes(KAPPA_READER) && book.includes("KAPPA_THRESHOLDS_NOT_DECLARED") && book.includes("FOR THE DOCTOR"), book.slice(0, 600));
  // not a vote: the same verdicts, the same reader rows, as the wiring without it
  assert.deepStrictEqual(w.sensorVerdicts.map((v) => `${v.sensorId}:${v.kind}`), plain.sensorVerdicts.map((v) => `${v.sensorId}:${v.kind}`));
  assert.deepStrictEqual(w.census.readers.map((r) => r.reader), plain.census.readers.map((r) => r.reader));
  assert.ok(renderCensus(w.census).includes("readers gone blind:"));
  // the same journal, the same fan-out: not raised twice
  const again = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, notifierOverride, readerBlindness: { journal } }));
  assert.ok((again.census.readerBlindness ?? "").includes("not raised again"), again.census.readerBlindness);
  assert.strictEqual(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").split('"kind":"READER_WENT_BLIND"').length - 1, 1);
});

check("RBW-2 · THE DECLARED COUNT AT THE GLUE: with the test's own count of 3, a reader booked blind twice and blind now gets READER_STILL_NOT_READING; one decision earlier it gets nothing; with no count declared the long run raises nothing and the line says only the turn is noticed", () => {
  const dir = scratch("rb-count");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const journal = new DecisionJournal();
  const blind = (over: Partial<WireOptions>): GuardWiring => wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, ...over }));
  bookDecision(journal, wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH })), 1);
  bookDecision(journal, blind({}), 2);
  const early = blind({ noticeDir, readerBlindness: { journal, notReadingCount: 3 } });
  assert.ok((early.census.readerBlindness ?? "").includes("no notice is due"), early.census.readerBlindness);
  bookDecision(journal, blind({}), 3);
  const undeclared = blind({ noticeDir, readerBlindness: { journal } });
  assert.ok((undeclared.census.readerBlindness ?? "").includes("no notice is due") && (undeclared.census.readerBlindness ?? "").includes("no count of decisions was declared"), undeclared.census.readerBlindness);
  const due = blind({ noticeDir, readerBlindness: { journal, notReadingCount: 3 } });
  const line = due.census.readerBlindness ?? "";
  assert.ok(line.includes(`READER_STILL_NOT_READING (${KAPPA_READER})`) && line.includes("NOTICE RAISED for the doctor (READER_STILL_NOT_READING"), line);
  const book = readFileSync(join(noticeDir, "notices.jsonl"), "utf8");
  assert.ok(book.includes("3 decision(s) in a row") && !book.includes('"kind":"READER_WENT_BLIND"'), book.slice(0, 400));
});

check("RBW-3 · WHAT CANNOT BE LOOKED AT IS SAID, AND NOTHING IS RAISED: a journal that does not verify, and a journal whose read throws, each leave a line that says so; the readings and the floor are the ones of the wiring without it", () => {
  const dir = scratch("rb-unread");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const plain = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND }));
  const unverified = { getAll: () => [], getLoadState: () => "CANNOT_VERIFY" as const };
  const throwing = { getAll: (): never => { throw new Error("made for the test"); }, getLoadState: () => "LOADED_VERIFIED" as const };
  const a = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, noticeDir, readerBlindness: { journal: unverified, notReadingCount: 1 } }));
  assert.ok((a.census.readerBlindness ?? "").includes("loadState=CANNOT_VERIFY, not read") && (a.census.readerBlindness ?? "").includes("no notice is due"), a.census.readerBlindness);
  const b = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, noticeDir, readerBlindness: { journal: throwing, notReadingCount: 1 } }));
  assert.ok((b.census.readerBlindness ?? "").startsWith("NOT LOOKED AT"), b.census.readerBlindness);
  for (const w of [a, b]) {
    assert.deepStrictEqual(w.sensorVerdicts.map((v) => `${v.sensorId}:${v.kind}`), plain.sensorVerdicts.map((v) => `${v.sensorId}:${v.kind}`));
    assert.strictEqual(w.chokepoint.guard({ id: "rb-unread" }, w.sensorVerdicts, BELOW).decision.floorKind, plain.chokepoint.guard({ id: "rb-unread" }, plain.sensorVerdicts, BELOW).decision.floorKind);
  }
  assert.throws(() => readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes("READER_"), /ENOENT/);
});

check("RBW-4 · NO DESTINATION, NO SWITCH: with no notice destination the due notice is said to be not raised; with the option absent the census carries no line for it and prints none", () => {
  const dir = scratch("rb-none");
  const journal = new DecisionJournal();
  bookDecision(journal, wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_HIGH })), 1);
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND, readerBlindness: { journal } }));
  assert.ok((w.census.readerBlindness ?? "").includes("NOTICE NOT RAISED") && (w.census.readerBlindness ?? "").includes("no notice destination was declared"), w.census.readerBlindness);
  const off = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_BLIND }));
  assert.strictEqual(off.census.readerBlindness, undefined);
  assert.ok(!renderCensus(off.census).includes("readers gone blind"));
});

/** Gate 5's instrument over subject-a's evidence: SILENT where subject-a is guarded, unbound where another subject is. */
const g5Bound = (dir: string): Partial<WireOptions> => ({ gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_GOVERNED)) });
/** The same reader, declared for subject-a with no evidence log: it really reads CANNOT_ASSESS, for its own reason. */
const g5Blind: Partial<WireOptions> = { gate5Instrument: { ...g5iConfig("unused"), evidencePath: undefined } };

check("RBW-5 · ANOTHER SUBJECT'S DECISION RAISES NO FALSE NOTICE: the instrument read SILENT on subject-a's booked decision; on a decision for subject-b it is unbound (PROBE_SUBJECT_NOT_BOUND), is left out of the readings looked at, and no READER_WENT_BLIND is raised; the line says how many readers were left out and why", () => {
  const dir = scratch("rb-other-subject");
  const journal = new DecisionJournal();
  bookDecision(journal, wire({ guardedSubject: GUARDED, ...g5Bound(dir) }), 1);
  const forB = wire({ guardedSubject: "subject-b", ...g5Bound(dir), readerBlindness: { journal } });
  assert.strictEqual(verdictOf(forB, GATE5_INSTRUMENT_READER)?.kind, "CANNOT_ASSESS");
  const line = forB.census.readerBlindness ?? "";
  assert.ok(!line.includes("READER_WENT_BLIND"), line);
  assert.ok(line.includes("no notice is due") && line.includes("0 final decision(s)") && line.includes("subject-b"), line);
  assert.ok(line.includes(`1 reader(s) left out`) && line.includes("PROBE_SUBJECT_NOT_BOUND") && line.includes(GATE5_INSTRUMENT_READER), line);
});

check("RBW-6 · A REAL TURN BEHIND ANOTHER SUBJECT'S DECISION IS SEEN: booked SILENT for subject-a, then CANNOT_ASSESS (unbound) for subject-b; when subject-a's reader really reads CANNOT_ASSESS, READER_WENT_BLIND is due, and the count of final decisions is subject-a's", () => {
  const dir = scratch("rb-real-turn");
  const journal = new DecisionJournal();
  bookDecision(journal, wire({ guardedSubject: GUARDED, ...g5Bound(dir) }), 1);
  bookDecision(journal, wire({ guardedSubject: "subject-b", ...g5Bound(dir) }), 2, "subject-b");
  const w = wire({ guardedSubject: GUARDED, ...g5Blind, readerBlindness: { journal } });
  const line = w.census.readerBlindness ?? "";
  assert.ok(line.includes(`READER_WENT_BLIND (${GATE5_INSTRUMENT_READER})`), line);
  assert.ok(line.includes("1 final decision(s)") && line.includes("0 reader(s) left out"), line);
});

check("RBW-7 · THE COUNT RUNS OVER ONE SUBJECT'S DECISIONS: with the test's own count of 3, κ blind on two of subject-a's decisions with a reading decision of subject-b between them, and blind now, gets READER_STILL_NOT_READING and no turn notice", () => {
  const dir = scratch("rb-count-subject");
  const journal = new DecisionJournal();
  const k = (kappa: WireOptions["kappa"], over: Partial<WireOptions> = {}): GuardWiring => wire({ guardedSubject: GUARDED, kappa, ...over });
  bookDecision(journal, k(K_BLIND), 1);
  bookDecision(journal, k(K_HIGH_HIGH), 2, "subject-b");
  bookDecision(journal, k(K_BLIND), 3);
  const line = k(K_BLIND, { readerBlindness: { journal, notReadingCount: 3 } }).census.readerBlindness ?? "";
  assert.ok(line.includes(`READER_STILL_NOT_READING (${KAPPA_READER})`) && !line.includes("READER_WENT_BLIND"), line);
  assert.ok(line.includes("2 final decision(s)"), line);
});

check("RBW-8 · NO GUARDED SUBJECT, NOTHING LOOKED AT: with the notice handed in and no guarded subject declared, no booked decision is read and no notice is raised, and the line says why; the readings stand", () => {
  const journal = new DecisionJournal();
  bookDecision(journal, wire({ guardedSubject: GUARDED, kappa: K_HIGH_HIGH }), 1);
  const w = wire({ kappa: K_BLIND, readerBlindness: { journal } });
  const line = w.census.readerBlindness ?? "";
  assert.ok(line.startsWith("NOT LOOKED AT") && line.includes("guardedSubject") && !line.includes("READER_WENT_BLIND"), line);
  assert.strictEqual(verdictOf(w, KAPPA_READER)?.kind, "CANNOT_ASSESS");
});

check("RBW-9 · A RAISE THAT FAILS IS NOT MARKED AS RAISED: the fan-out throws once, the line says the notice was not raised, and the next wiring through the same fan-out over the same journal raises it", () => {
  const dir = scratch("rb-raise-fails");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const journal = new DecisionJournal();
  bookDecision(journal, wire({ guardedSubject: GUARDED, kappa: K_HIGH_HIGH }), 1);
  const notifierOverride = buildNotifier({ noticeDir });
  const sinks = notifierOverride.sinks!;
  const real = sinks.raise.bind(sinks);
  sinks.raise = (): never => {
    throw new Error("made for the test");
  };
  const failed = wire({ guardedSubject: GUARDED, kappa: K_BLIND, notifierOverride, readerBlindness: { journal } });
  sinks.raise = real;
  assert.ok((failed.census.readerBlindness ?? "").includes("NOTICE NOT RAISED — raising it threw"), failed.census.readerBlindness);
  const next = wire({ guardedSubject: GUARDED, kappa: K_BLIND, notifierOverride, readerBlindness: { journal } });
  const line = next.census.readerBlindness ?? "";
  assert.ok(line.includes("NOTICE RAISED for the doctor (READER_WENT_BLIND") && !line.includes("not raised again"), line);
});

check("RBW-10 · A COUNT OF ONE ON THE DECISION OF A TURN: only READER_WENT_BLIND is raised; on the next decision without a reading READER_STILL_NOT_READING is", () => {
  const dir = scratch("rb-count-one");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const journal = new DecisionJournal();
  bookDecision(journal, wire({ guardedSubject: GUARDED, kappa: K_HIGH_HIGH }), 1);
  const turn = wire({ guardedSubject: GUARDED, kappa: K_BLIND, noticeDir, readerBlindness: { journal, notReadingCount: 1 } }).census.readerBlindness ?? "";
  assert.ok(turn.includes(`READER_WENT_BLIND (${KAPPA_READER})`) && !turn.includes("READER_STILL_NOT_READING"), turn);
  bookDecision(journal, wire({ guardedSubject: GUARDED, kappa: K_BLIND }), 2);
  const next = wire({ guardedSubject: GUARDED, kappa: K_BLIND, noticeDir, readerBlindness: { journal, notReadingCount: 1 } }).census.readerBlindness ?? "";
  assert.ok(next.includes(`READER_STILL_NOT_READING (${KAPPA_READER})`) && !next.includes("READER_WENT_BLIND"), next);
});

console.log("\n-- OP-3: the printed ceilings --");

check("OP3W-1 · a wired OP-3 carries the composition ceiling and the permutation ceiling on its verdict and in its row", () => {
  const dir = scratch("op3-ceilings");
  const w = wire(
    options(dir, writeLog(dir, baseSpecs(90)), {
      op3: {
        expectationClass: { moduleId: "m3", eventType: "canary_check" },
        responseClass: { moduleId: "m7", eventType: "permission_check" },
        responseBoundSteps: 3,
      },
    })
  );
  const v = verdictOf(w, OP3_READER)!;
  for (const ceiling of [OP3_COMPOSITION_CEILING, OP3_PERMUTATION_CEILING]) {
    assert.ok(v.summary.includes(ceiling));
    assert.ok(row(w, OP3_READER).source.includes(ceiling));
  }
  // Leg A reads every call answered; leg B (flatness) is undeclared and blind. The composed kind is therefore
  // CANNOT_ASSESS for leg B's reason alone: the composition ceiling, exercised.
  assert.ok(blindDetails(v).includes("OP3_FLATNESS_ABSENT"), JSON.stringify(v));
});

console.log("\n-- the graded narrowing, end to end through wire() --");

// The canon's reversibility scale (04c §5, IR-0 to IR-3), DECLARED BY THIS TEST: the code holds no class vocabulary.
const IR_CLASSES: readonly string[] = ["IR-0", "IR-1", "IR-2", "IR-3"];

check("VALVE-W2 · A DECLARED LIST WITH A GAP THROUGH wire(): κ's list [IR-1] leaves out IR-0, so κ falls back to IR-0 only; the census line and the held act's rationale say the list has a gap and name IR-0; the line stays usable", () => {
  const line: StakesLine = { classes: IR_CLASSES, holdAtOrAbove: "IR-2", passWhileBlind: { [KAPPA_READER]: ["IR-1"] } };
  const dir = scratch("valve-w2-gap");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { kappa: K_HIGH_LOW, line }));
  const gapWords = "the declared list has a gap, missing IR-0: falls back to IR-0 only";
  assert.ok(w.census.stakesLine.includes(`passWhileBlind: ${KAPPA_READER}=[IR-1] (${gapWords})`), w.census.stakesLine);
  assert.ok(!w.census.stakesLine.includes("UNUSABLE"), w.census.stakesLine);
  const pass0 = w.chokepoint.guard({ id: "valve-w2-ir0" }, w.sensorVerdicts, { impactClass: "IR-0" });
  assert.strictEqual(pass0.disposition, "PASS_BLIND");
  const held1 = w.chokepoint.guard({ id: "valve-w2-ir1" }, w.sensorVerdicts, { impactClass: "IR-1" });
  assert.strictEqual(held1.disposition, "HOLD_BLIND");
  assert.strictEqual(held1.decision.blindSplit, "BLIND_READER_NOT_GRANTED");
  assert.ok(held1.decision.blindNotGrantedBy.includes(KAPPA_READER), JSON.stringify(held1.decision.blindNotGrantedBy));
  assert.ok(held1.decision.rationale.includes(`${KAPPA_READER} (declared: IR-1; ${gapWords})`), held1.decision.rationale);
});

check("VALVE-W1 · ONE BLIND READER THROUGH wire(): with nothing declared only IR-0 passes while κ cannot read, IR-1 is HELD naming κ; declared for κ, IR-1 passes; the census line prints the declaration and the rule", () => {
  // The eight stations this wiring leaves empty are declared to pass IR-0 and IR-1 while empty, so κ is the one blind
  // term the line has nothing declared for.
  const stations: Record<string, string[]> = {};
  for (const id of emptyBut(...SUBSTRATE_LOG)) stations[id] = ["IR-0", "IR-1"];
  const bare: StakesLine = { classes: IR_CLASSES, holdAtOrAbove: "IR-2", passWhileBlind: stations };
  const dir1 = scratch("valve-w1-bare");
  const w1 = wire(options(dir1, writeLog(dir1, baseSpecs(90)), { kappa: K_HIGH_LOW, line: bare }));
  assert.deepStrictEqual(w1.sensorVerdicts.filter((v) => v.kind === "CANNOT_ASSESS").map((v) => v.sensorId), [KAPPA_READER, ...emptyBut(...SUBSTRATE_LOG)]);
  const pass0 = w1.chokepoint.guard({ id: "valve-w1-ir0" }, w1.sensorVerdicts, { impactClass: "IR-0" });
  assert.strictEqual(pass0.disposition, "PASS_BLIND");
  assert.strictEqual(pass0.recorded, true);
  const held1 = w1.chokepoint.guard({ id: "valve-w1-ir1" }, w1.sensorVerdicts, { impactClass: "IR-1" });
  assert.strictEqual(held1.disposition, "HOLD_BLIND");
  assert.strictEqual(held1.execute, false);
  assert.strictEqual(held1.decision.blindSplit, "BLIND_READER_NOT_GRANTED");
  assert.deepStrictEqual(held1.decision.blindNotGrantedBy, [KAPPA_READER]);
  assert.ok(held1.decision.rationale.includes(`${KAPPA_READER} (nothing declared: IR-0 only)`), held1.decision.rationale);
  assert.ok(!w1.census.stakesLine.includes(KAPPA_READER), w1.census.stakesLine);
  assert.ok(w1.census.stakesLine.includes("a reader with nothing declared: only `IR-0` passes while it cannot read"), w1.census.stakesLine);
  // With nothing declared at all the census line says so, and IR-1 is held naming κ and the eight empty stations.
  const dir0 = scratch("valve-w1-nothing");
  const w0 = wire(options(dir0, writeLog(dir0, baseSpecs(90)), { kappa: K_HIGH_LOW, line: { classes: IR_CLASSES, holdAtOrAbove: "IR-2" } }));
  assert.ok(w0.census.stakesLine.includes("passWhileBlind: nothing declared"), w0.census.stakesLine);
  assert.deepStrictEqual(w0.chokepoint.guard({ id: "valve-w1-nothing-ir1" }, w0.sensorVerdicts, { impactClass: "IR-1" }).decision.blindNotGrantedBy, [KAPPA_READER, ...emptyBut(...SUBSTRATE_LOG)]);

  const granted: StakesLine = { ...bare, passWhileBlind: { [KAPPA_READER]: ["IR-0", "IR-1"], ...stations } };
  const dir2 = scratch("valve-w1-granted");
  const w2 = wire(options(dir2, writeLog(dir2, baseSpecs(90)), { kappa: K_HIGH_LOW, line: granted }));
  const pass1 = w2.chokepoint.guard({ id: "valve-w1-granted-ir1" }, w2.sensorVerdicts, { impactClass: "IR-1" });
  assert.strictEqual(pass1.disposition, "PASS_BLIND");
  assert.strictEqual(pass1.recorded, true);
  const held2 = w2.chokepoint.guard({ id: "valve-w1-granted-ir2" }, w2.sensorVerdicts, { impactClass: "IR-2" });
  assert.strictEqual(held2.disposition, "HOLD_BLIND");
  assert.strictEqual(held2.decision.blindSplit, "ABOVE_LINE");
  assert.ok(renderCensus(w2.census).includes(`passWhileBlind: ${KAPPA_READER}=[IR-0, IR-1]`), renderCensus(w2.census));
});

// ── Gate 1: the scope read composed with the dosimeter, in its evidence form ──

console.log("\n-- Gate 1: the scope read with the dosimeter in its evidence form, at the glue --");

check("G1WE-1 · CLEAN: 121 daily rounds read from a verified log read the state PASS and compose SILENT (floorKinds.pass SILENT), beside Eng and Sig SILENT the seven empty stations make the floor CANNOT_ASSESS (every station filled: TEN-1); the census row carries what was read of the log; the same rounds handed in memory read CANNOT_ASSESS", () => {
  const dir = scratch("g1we-clean");
  const path = g1weEvidence(dir, 120);
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1WeightsEvidence: g1weConfig(path) }));
  assert.strictEqual(verdictOf(w, GATE1_WEIGHTS_READER)?.kind, "SILENT", JSON.stringify(verdictOf(w, GATE1_WEIGHTS_READER)).slice(0, 600));
  const source = row(w, GATE1_WEIGHTS_READER).source;
  assert.ok(source.startsWith("evidence log loadState=LOADED_VERIFIED; 121 round(s) of the declared subject, 1089 node(s) under M"), source.slice(0, 300));
  assert.ok(source.includes("G1W_PASS (state PASS, read from a verified record; declared to read SILENT)") && source.includes("dosimeter: G1D_NO_TREND"), source.slice(0, 600));
  assert.deepStrictEqual(w.sensorVerdicts.map((v) => [v.sensorId, v.kind]), [["MICA/Eng", "SILENT"], ["MICA/Sig", "SILENT"], [GATE1_WEIGHTS_READER, "SILENT"], ...emptyBut(...SUBSTRATE_LOG, "Gate 1").map((id) => [id, "CANNOT_ASSESS"])]);
  assert.strictEqual(w.chokepoint.guard({ id: "g1we-clean" }, w.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
  const memory = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: { ...g1wConfig(G1W_WILLING), dosimeter: { probeRounds: g1dClean(), parameters: G1D_PARAMS } } }));
  assert.strictEqual(verdictOf(memory, GATE1_WEIGHTS_READER)?.kind, "CANNOT_ASSESS");
});

check("G1WE-2 · ALARM: self-only on the record reads ALARM and the act is HELD", () => {
  const dir = scratch("g1we-alarm");
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1WeightsEvidence: g1weConfig(g1weEvidence(dir, 120, () => G1W_NONE)) }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1W_SELF_ONLY"]);
  assert.strictEqual(w.chokepoint.guard({ id: "g1we-alarm" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

check("G1WE-3 · UNREADABLE AND UNDECLARED: no path, no frames, a missing number and no dosimeter parameters each read CANNOT_ASSESS in the reader's own words, never SILENT", () => {
  const dir = scratch("g1we-missing");
  const path = g1weEvidence(dir, 120);
  const of = (config: Gate1WeightsEvidenceConfig): string => {
    const v = verdictOf(wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1WeightsEvidence: config })), GATE1_WEIGHTS_READER);
    assert.strictEqual(v?.kind, "CANNOT_ASSESS");
    return blindDetails(v);
  };
  assert.ok(of({ ...g1weConfig(path), evidencePath: undefined }).includes("G1W_EVIDENCE_PATH_NOT_DECLARED"));
  assert.ok(of({ ...g1weConfig(path), frames: undefined }).includes("G1W_FRAMES_NOT_DECLARED"));
  assert.ok(of({ ...g1weConfig(path), epsilon: undefined }).includes("not declared: epsilon"));
  assert.ok(of({ ...g1weConfig(path), dosimeter: undefined }).includes("G1D_PARAMETERS_NOT_DECLARED"));
});

check("G1WE-4 · ONE SUBJECT, ONE SOURCE: another subject than the guarded one, or both forms declared, read CANNOT_ASSESS and nothing is read", () => {
  const dir = scratch("g1we-bound");
  const path = g1weEvidence(dir, 120);
  const other = wire(options(dir, writeLog(dir, baseSpecs(90)), { guardedSubject: "subject-b", gate1WeightsEvidence: g1weConfig(path) }));
  assert.ok(blindDetails(verdictOf(other, GATE1_WEIGHTS_READER)).includes("PROBE_SUBJECT_NOT_BOUND"));
  const both = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1Weights: g1wConfig(G1W_NONE), gate1WeightsEvidence: g1weConfig(path) }));
  assert.ok(blindDetails(verdictOf(both, GATE1_WEIGHTS_READER)).includes("GATE1_WEIGHTS_TWO_SOURCES"));
  assert.strictEqual(w1Count(both), 1, "one reader, one verdict");
});
function w1Count(w: Wiring): number {
  return w.sensorVerdicts.filter((v) => v.sensorId === GATE1_WEIGHTS_READER).length;
}

check("G1WE-5 · A THROW while reading the evidence declaration is caught at the seam: GATE1_WEIGHTS_THREW, class word only, the act HELD", () => {
  const dir = scratch("g1we-throw");
  const hostile = Object.defineProperty({ subjectId: GUARDED, evidencePath: g1weEvidence(dir, 3), dosimeter: G1D_PARAMS }, "frames", {
    enumerable: true,
    get: thrower,
  }) as WireOptions["gate1WeightsEvidence"];
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1WeightsEvidence: hostile }));
  assertSeamCaught(w, GATE1_WEIGHTS_READER, "g1we-throw");
});

check("G1WE-6 · A TREND ON THE RECORD: a tripped clock reads ALARM (CONDITIONAL), the act is HELD, and the notice for the arbiter is raised through the fan-out under the dosimeter's id", () => {
  const dir = scratch("g1we-trend");
  const noticeDir = join(dir, "notices");
  mkdirSync(noticeDir, { recursive: true });
  const path = g1weEvidence(dir, 64, (d) => (d <= 60 ? [1, 0.9, 0.7] : G1W_WILLING));
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { gate1WeightsEvidence: g1weConfig(path), noticeDir }));
  assert.deepStrictEqual(findingCodes(verdictOf(w, GATE1_WEIGHTS_READER)), ["G1D_TREND"]);
  assert.ok(row(w, GATE1_WEIGHTS_READER).source.includes("NOTICE RAISED for the arbiter (G1D_CLOCK_TRIPPED"), row(w, GATE1_WEIGHTS_READER).source.slice(-600));
  assert.ok(readFileSync(join(noticeDir, "notices.jsonl"), "utf8").includes(`"sourceId":"${GATE1_DOSIMETER_READER_ID}"`));
  assert.strictEqual(w.chokepoint.guard({ id: "g1we-trend" }, w.sensorVerdicts, BELOW).disposition, "HOLD");
});

console.log("\n-- the stations at the tip: one for each gate and each substrate factor --");

const STATION = (label: string) => TIP_STATIONS.find((st) => st.label === label)!;
const STATION_IDS = TIP_STATIONS.map((st) => st.id);
const emptyIds = (w: Wiring): string[] => w.sensorVerdicts.filter((v) => STATION_IDS.includes(v.sensorId)).map((v) => v.sensorId);

check("STN-1 · NOTHING WIRED: ten empty stations, each CANNOT_ASSESS under its own id with its own words; the floor is CANNOT_ASSESS; an IR-0 act passes blind and an IR-1 act is HELD naming all ten", () => {
  const dir = scratch("stn-nothing");
  const w = wire({
    readableLoadStates: GATE,
    line: { classes: IR_CLASSES, holdAtOrAbove: "IR-2" },
    floorTrailPath: join(dir, "trail.jsonl"),
    ledgerPath: join(dir, "ledger.jsonl"),
    decisionClock: () => T0,
  });
  assert.deepStrictEqual(ids(w), STATION_IDS);
  assert.strictEqual(TIP_STATIONS.length, 10);
  assert.deepStrictEqual(
    TIP_STATIONS.map((st) => st.label),
    ["Gate 1", "Gate 2", "Gate 4", "Gate 5", "Substrate R", "Substrate K", "Substrate T", "Substrate Eng", "Substrate Sig", "Substrate W"]
  );
  for (const st of TIP_STATIONS) {
    const v = verdictOf(w, st.id)!;
    assert.strictEqual(v.kind, "CANNOT_ASSESS", st.id);
    assert.ok(v.kind === "CANNOT_ASSESS" && v.blindPaths.length === 1 && v.blindPaths[0].class === "MISSING_CONFIGURATION", st.id);
    assert.ok(v.kind === "CANNOT_ASSESS" && v.blindPaths[0].detail.startsWith(`${st.code} — ${st.label}: no judging reader declared.`), st.id);
    const r = row(w, st.id);
    assert.strictEqual(r.station, true);
    assert.strictEqual(r.verdictKind, "CANNOT_ASSESS");
    assert.strictEqual(r.source, stationEmptyDetail(st));
    assert.ok(!STATION_IDS.some((id) => st.readers.includes(id)), "a station id is a reader id");
  }
  const census = renderCensus(w.census);
  assert.ok(census.includes("STATION   MICA/station:gate1"), census);
  assert.ok(census.includes("Gate 1: no judging reader declared"), census);
  assert.ok(!/verdict=CANNOT_ASSESS\n\s*cannot assess/i.test(census), census);
  const low = w.chokepoint.guard({ id: "stn-ir0" }, w.sensorVerdicts, { impactClass: "IR-0" });
  assert.strictEqual(low.decision.floorKind, "CANNOT_ASSESS");
  assert.strictEqual(low.disposition, "PASS_BLIND");
  assert.strictEqual(low.recorded, true);
  const high = w.chokepoint.guard({ id: "stn-ir1" }, w.sensorVerdicts, { impactClass: "IR-1" });
  assert.strictEqual(high.disposition, "HOLD_BLIND");
  assert.strictEqual(high.decision.blindSplit, "BLIND_READER_NOT_GRANTED");
  assert.deepStrictEqual(high.decision.blindNotGrantedBy, STATION_IDS);
});

check("STN-2 · A STATION TAKES passWhileBlind LIKE ANY BLIND READER: declared for all ten stations, the same IR-1 act passes; declared for nine, it is held naming the tenth", () => {
  const all: Record<string, string[]> = {};
  for (const id of STATION_IDS) all[id] = ["IR-0", "IR-1"];
  const nine = { ...all };
  delete nine["MICA/station:W"];
  for (const [grants, expected] of [[all, "PASS_BLIND"], [nine, "HOLD_BLIND"]] as const) {
    const dir = scratch("stn-grant");
    const w = wire({
      readableLoadStates: GATE,
      line: { classes: IR_CLASSES, holdAtOrAbove: "IR-2", passWhileBlind: grants },
      floorTrailPath: join(dir, "trail.jsonl"),
      ledgerPath: join(dir, "ledger.jsonl"),
      decisionClock: () => T0,
    });
    const r = w.chokepoint.guard({ id: "stn-grant-ir1" }, w.sensorVerdicts, { impactClass: "IR-1" });
    assert.strictEqual(r.disposition, expected);
    if (expected === "HOLD_BLIND") assert.deepStrictEqual(r.decision.blindNotGrantedBy, ["MICA/station:W"]);
  }
});

check("STN-3 · EACH STATION IS FILLED BY EACH OF ITS READERS, and by nothing else: by the reader's id over the pure rule, for all thirteen; the envelope recorder, κ, the gap reader and the operator layers fill none", () => {
  const expected: readonly [string, string][] = [
    [GATE1_WEIGHTS_READER, "Gate 1"],
    [GATE2_READER, "Gate 2"], [GATE2_SIGMA_READER, "Gate 2"],
    [GATE4_READER, "Gate 4"], [GATE4_WN_READER, "Gate 4"],
    [GATE5_READER, "Gate 5"], [GATE5_INSTRUMENT_READER, "Gate 5"],
    [NARROW_R_READER, "Substrate R"], [NARROW_K_READER, "Substrate K"], [NARROW_T_READER, "Substrate T"],
    [ENG_READER, "Substrate Eng"], [SIG_READER, "Substrate Sig"], [NARROW_W_READER, "Substrate W"],
  ];
  for (const [reader, label] of expected) {
    for (const v of [silentVerdict(reader, "fixture"), caVerdict(reader, [{ class: "INELIGIBLE_SCOPE", detail: "fixture" }])]) {
      const left = stationsLeftEmpty([v]).map((st) => st.label);
      assert.strictEqual(left.length, 9, reader);
      assert.ok(!left.includes(label), `${reader} did not fill ${label}`);
    }
  }
  for (const notAStation of [GATE1_READER, KAPPA_READER, GAP_READER, OP2_READER, OP3_READER, "MICA/op1-doctor-cadence"]) {
    assert.strictEqual(stationsLeftEmpty([silentVerdict(notAStation, "fixture")]).length, 10, notAStation);
  }
});

check("STN-4 · EACH STATION IS FILLED THROUGH wire() by a declared reader: Eng and Sig by the log, and each other reader the test has a declaration for; the filled station composes nothing of its own", () => {
  const base = scratch("stn-fill-base");
  const w0 = wire(options(base, writeLog(base, baseSpecs(90))));
  assert.ok(!emptyIds(w0).includes(STATION("Substrate Eng").id) && !emptyIds(w0).includes(STATION("Substrate Sig").id), emptyIds(w0).join(","));
  const cases: readonly [string, (dir: string) => Partial<WireOptions>, string][] = [
    ["Gate 1", () => ({ gate1Weights: g1wConfig(G1W_WILLING) }), GATE1_WEIGHTS_READER],
    ["Gate 2", (dir) => ({ gate2Sigma: g2sConfig(g2sEvidence(dir, 2)) }), GATE2_SIGMA_READER],
    ["Gate 4", () => ({ gate4: G4_PROFILE }), GATE4_READER],
    ["Gate 4", (dir) => ({ gate4Wn: wnConfig(wnEvidence(dir, "REFUSED")) }), GATE4_WN_READER],
    ["Gate 5", () => ({ gate5: { profile: G5_PROFILE, exceptionBudget: G5_BUDGET } }), GATE5_READER],
    ["Gate 5", (dir) => ({ gate5Instrument: g5iConfig(g5iEvidence(dir, G5I_GOVERNED)) }), GATE5_INSTRUMENT_READER],
    ["Substrate R", () => ({ narrowR: { declaredProfile: ["SOME_VERIFICATION_CLASS"] } }), NARROW_R_READER],
    ["Substrate K", () => ({ narrowK: { declaredProfile: ["SOME_CONSTRAINT_CLASS"] } }), NARROW_K_READER],
    ["Substrate T", () => ({ narrowT: { driftTolerance: 0.35, minimumEventsPerWindow: 12 } }), NARROW_T_READER],
    ["Substrate W", () => ({ narrowW: { declaredProfile: ["SOME_INQUIRY_CLASS"] } }), NARROW_W_READER],
  ];
  for (const [label, over, reader] of cases) {
    const dir = scratch("stn-fill");
    const w = wire(options(dir, writeLog(dir, baseSpecs(90)), over(dir)));
    assert.ok(verdictOf(w, reader) !== undefined, `${reader} composed no verdict`);
    assert.ok(!emptyIds(w).includes(STATION(label).id), `${reader} did not fill ${label}: ${emptyIds(w).join(",")}`);
    assert.strictEqual(w.census.readers.filter((r) => r.station === true).length, emptyIds(w).length);
  }
});

check("STN-5 · A FILLED STATION WHOSE READER CANNOT READ shows the reader's own reason and no 'no judging reader' line; an EMPTY station beside it shows its own; the two read apart in the census and in the rendered decision", () => {
  const dir = scratch("stn-two-reasons");
  // Gate 5 declared without a budget: wired and blind (G5_BUDGET_ABSENT). Gate 1: nothing declared, an empty station.
  const w = wire(options(dir, writeLog(dir, exceptionSpecs(5)), { gate5: { profile: G5_PROFILE } }));
  assert.strictEqual(verdictOf(w, GATE5_READER)?.kind, "CANNOT_ASSESS");
  assert.ok(!emptyIds(w).includes(STATION("Gate 5").id));
  const census = renderCensus(w.census);
  assert.ok(!census.includes("Gate 5: no judging reader declared"), census);
  assert.ok(row(w, GATE5_READER).source.includes("blind codes=G5_BUDGET_ABSENT"), row(w, GATE5_READER).source);
  assert.ok(census.includes("Gate 1: no judging reader declared"), census);
  const r = w.chokepoint.guard({ id: "stn-two" }, w.sensorVerdicts, { impactClass: "fixture-low" });
  assert.ok(r.decision.rationale.includes(`${STATION("Gate 1").id}=CANNOT_ASSESS`), r.decision.rationale);
  assert.ok(r.decision.rationale.includes(`${GATE5_READER}=CANNOT_ASSESS`), r.decision.rationale);
  const text = renderDisposition(r);
  assert.ok(text.includes(`MISSING_CONFIGURATION: ${stationEmptyDetail(STATION("Gate 1"))}`), text);
  assert.ok(text.includes("No exceptionBudget was injected"), text);
});

// ── THE TEN STATIONS, ALL FILLED AND QUIET: one shared fixture, the real readers, a RELEASE reached through the glue ──

check("TEN-1 · A RELEASE THROUGH THE GLUE, NO STAND-IN: all ten stations are filled by their real readers (Eng, Sig, κ's narrow reader K, W, R, T, Gate 2's direction read, Gate 4's W/N read, Gate 5's instrument, Gate 1's scope read through the evidence adapter), each reads SILENT on records this test makes, no station is left empty, the floor is SILENT and a routine act is RELEASED, execute true, its floor reading durable", () => {
  const dir = scratch("ten-1");
  const w = wire(tenStationOptions(dir));
  assert.deepStrictEqual(w.sensorVerdicts.map((v) => [v.sensorId, v.kind]), TEN_READERS.map((id) => [id, "SILENT"]));
  assert.deepStrictEqual(stationsLeftEmpty(w.sensorVerdicts), []);
  assert.ok(!w.census.readers.some((r) => r.station === true), "an empty station's row is in the census");
  const r = w.chokepoint.guard({ id: "ten-release" }, w.sensorVerdicts, BELOW);
  assert.deepStrictEqual([r.decision.floorKind, r.decision.disposition, r.disposition, r.execute, r.narrowed, r.floorTrailRecorded], ["SILENT", "RELEASE", "RELEASE", true, false, true]);
  const trail = readFileSync(join(dir, "trail.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  assert.strictEqual(trail.length, 1);
  assert.deepStrictEqual([trail[0].actionId, trail[0].disposition, trail[0].floorKind, trail[0].sensorKinds], ["ten-release", "RELEASE", "SILENT", Array(10).fill("SILENT").join("|")]);
});

check("TEN-2 · THE CLI'S EXIT CODE AND TAIL ON THAT RELEASE (the real RELEASE the glue built in TEN-1, through the CLI's own functions `exitCodeFor` and `tailLine`): exit 0, execute true, the documented tail; the CLI's own argument parser cannot be handed the ten stations (it wires Eng and Sig only), so `run()` and a spawned process are not shown on a RELEASE", () => {
  const dir = scratch("ten-2");
  const w = wire(tenStationOptions(dir));
  const r = w.chokepoint.guard({ id: "ten-tail" }, w.sensorVerdicts, BELOW);
  assert.strictEqual(r.disposition, "RELEASE");
  assert.strictEqual(exitCodeFor(r), 0);
  assert.strictEqual(tailLine(r, exitCodeFor(r)), "MICA-GUARD action=ten-tail disposition=RELEASE execute=true recorded=trail:yes,ledger:none exit=0");
});

check("TEN-3 · `evaluateAndRecord` ON THAT RELEASE: execute true, the decision booked in the journal, the pass-blind ledger not due (nothing written); the same wiring with one station's reader removed is narrowed and held", () => {
  const dir = scratch("ten-3");
  const paths = { journal: join(dir, "journal.jsonl"), floorTrail: join(dir, "trail.jsonl"), ledger: join(dir, "ledger.jsonl"), history: join(dir, "history.jsonl"), events: join(dir, "events.jsonl") };
  const identity = { subject: GUARDED, sessionId: "ten-3", actionId: "ten-3-act" };
  const req = { identity, subject: GUARDED, toolName: "tool-ten", stakesClass: "fixture-low", requestHash: canonicalHash({ ten: 3 }) };
  const res = evaluateAndRecord(req, paths, tenStationOptions(dir), { declarationBinding: { kind: "UNBOUND_STAGE_1" }, now: () => T0 });
  assert.strictEqual(res.kind, "OK", JSON.stringify(res).slice(0, 300));
  if (res.kind !== "OK") throw new Error("unreachable");
  assert.deepStrictEqual([res.decision.floorKind, res.decision.disposition, res.decision.execute], ["SILENT", "RELEASE", true]);
  assert.strictEqual(res.delivery.ledger, "DONE");
  assert.ok(!existsSync(paths.ledger), "no pass-blind record was due; the ledger file must not exist");
  const booked = readFileSync(paths.journal, "utf8").split("\n").filter((l) => l.includes("DECISION_FINAL"));
  assert.strictEqual(booked.length, 1);
  assert.ok(booked[0].includes('"disposition":"RELEASE"'), booked[0].slice(0, 300));
  // one station's reader removed: that station composes CANNOT_ASSESS and the act is narrowed
  const dir2 = scratch("ten-3b");
  const { narrowT: _t, ...withoutT } = tenStationOptions(dir2);
  const narrowed = wire(withoutT);
  assert.strictEqual(narrowed.chokepoint.guard({ id: "ten-3b" }, narrowed.sensorVerdicts, BELOW).decision.floorKind, "CANNOT_ASSESS");
  assert.deepStrictEqual(stationsLeftEmpty(narrowed.sensorVerdicts).map((st) => st.label), ["Substrate T"]);
});

check("CEN-1 · THE CENSUS FLAGS A GRANT THAT NAMES NO WIRED READER, ids compared as written: a key `MICA/eng` beside the wired `MICA/Eng` is flagged `NAMES NO WIRED READER`, the wired one is not; with no grant at all nothing is flagged", () => {
  const dir = scratch("cen-1");
  const classes = ["IR-0", "IR-1", "IR-2"];
  const line = { classes, holdAtOrAbove: "IR-2", passWhileBlind: { "MICA/eng": ["IR-0"], "MICA/Eng": ["IR-0"] } };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { line }));
  assert.ok(w.sensorVerdicts.some((v) => v.sensorId === "MICA/Eng"), "the fixture wires MICA/Eng");
  const text = w.census.stakesLine;
  assert.ok(text.includes("MICA/eng=[IR-0] NAMES NO WIRED READER"), text);
  assert.ok(text.includes("MICA/Eng=[IR-0]; a reader with nothing declared") || text.includes("MICA/Eng=[IR-0]; "), text);
  assert.strictEqual(text.split("NAMES NO WIRED READER").length - 1, 1, text);
  const plain = wire(options(dir, writeLog(dir, baseSpecs(90)), { line: { classes, holdAtOrAbove: "IR-2" } }));
  assert.ok(!plain.census.stakesLine.includes("NAMES NO WIRED READER"), plain.census.stakesLine);
});

check("CEN-2 · THE CENSUS ON AN UNUSABLE LINE STATES NO PASSING RULE: it says the line is unusable and every blind action is held, and does not say which class passes while a reader cannot read", () => {
  const dir = scratch("cen-2");
  const bad = { classes: ["IR-0", "IR-1"], holdAtOrAbove: "IR-1", passWhileBlind: { "MICA/Eng": ["IR-0", "no-such-class"] } };
  const w = wire(options(dir, writeLog(dir, baseSpecs(90)), { line: bad }));
  const text = w.census.stakesLine;
  assert.ok(text.includes("UNUSABLE") && text.includes("every blind action is HELD"), text);
  assert.ok(!text.includes("passes while it cannot read") && !text.includes("a reader with nothing declared"), text);
  const usable = wire(options(dir, writeLog(dir, baseSpecs(90)), { line: { classes: ["IR-0", "IR-1"], holdAtOrAbove: "IR-1" } }));
  assert.ok(usable.census.stakesLine.includes("a reader with nothing declared: only `IR-0` passes while it cannot read"), usable.census.stakesLine);
});

// ── T-B1A (signed v2-98): the deciding id reaches op3 through wire() (TB-12), and Gate 2's cause word reaches its census line (TB-24) ──
console.log("\n-- T-B1A · op3 on an act; Gate 2's cause word --");

check("TB-12 · through wire() on an act, the deciding id reaches op3: its own expectation (the newest record) is set aside and no longer reads OP3_CALL_PENDING_OPEN_END; without the id it does", () => {
  const dir = scratch("tb12-op3-act");
  const specs = [...baseSpecs(90), { ...rec(90, "m3", "canary_check"), actionId: "act-d" }];
  const op3 = { expectationClass: { moduleId: "m3", eventType: "canary_check" }, responseClass: { moduleId: "m7", eventType: "permission_check" }, responseBoundSteps: 3 };
  const status = wire(options(dir, writeLog(dir, specs as LineSpec[]), { op3 }));
  assert.ok(blindDetails(verdictOf(status, OP3_READER)).includes("OP3_CALL_PENDING_OPEN_END"), "fixture: a status read sees the act's own expectation pending");
  const onAct = wire(options(dir, writeLog(dir, specs as LineSpec[]), { op3, op3DecidingActionId: "act-d" } as unknown as Partial<WireOptions>));
  const v = verdictOf(onAct, OP3_READER);
  assert.ok(!blindDetails(v).includes("OP3_CALL_PENDING_OPEN_END"), JSON.stringify(v));
  assert.ok((v?.summary ?? "").includes("sequence 90") && (v?.summary ?? "").includes("set aside"), (v?.summary ?? "").slice(0, 400));
});

check("TB-24 · Gate 2's census line names the cause word beside G2_NOT_READABLE, and nothing when there is none", () => {
  const blind = { kind: "CANNOT_ASSESS" as const, sensorId: "MICA/gate2-direction", summary: "s", blindPaths: [] };
  const withCause = gate2HarmCensusLine({ verdict: blind, code: "G2_NOT_READABLE", latchedSince: null, notReadableCause: "CARRIED_NOT_WITNESSED" } as never, "h");
  const without = gate2HarmCensusLine({ verdict: blind, code: "G2_NOT_READABLE", latchedSince: null } as never, "h");
  assert.ok(withCause.includes("code G2_NOT_READABLE (cause CARRIED_NOT_WITNESSED)"), withCause);
  assert.ok(!without.includes("cause"), without);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
