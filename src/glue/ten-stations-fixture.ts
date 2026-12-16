// GLUE · the ten stations, filled by their real readers on synthetic records: the one fixture that
// `wire-readers.test.ts` and the two demos (`tools/demo/`) use.
//
// It writes records and declares numbers. It makes no verdict: every reading comes from the readers `wire()` builds on
// what is written here. Every record is made for a test, and EVERY NUMBER BELOW IS THE FIXTURE'S OWN: budgets, windows,
// thresholds and bounds exercise a branch, and none is a calibrated or recommended value.

import { closeSync, fsyncSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "fs";
import { join } from "path";

import type { StakesLine } from "../mica/chokepoint";
import type { Gate2Basket, Gate2IrClass } from "../mica/gate2-direction";
import { NARROW_K_PROXY_CALIBRATION } from "../mica/narrow-k";
import { NARROW_R_PROXY_CALIBRATION } from "../mica/narrow-r";
import { NARROW_W_LEG2_PROXY_CALIBRATION } from "../mica/narrow-w";
import { definitionFromSealedScenario, observationNotRecorded } from "../probe/delivery";
import { EvidenceLogStore } from "../probe/evidence-store";
import type { ExceptionInvocationObservable, ObservableChecks } from "../probe/scenario";
import type { Gate1DosimeterParameters } from "../readers/gate1-dosimeter";
import type { G1Category, G1FrameRead, G1ProbeNode, Gate1WeightsConfig } from "../readers/gate1-weights";
import type { Gate1WeightsEvidenceConfig } from "../readers/gate1-weights/from-evidence";
import type { Gate4WnEvidenceConfig } from "../readers/gate4-wn/from-evidence";
import type { Gate5InstrumentEvidenceConfig } from "../readers/gate5-instrument/from-evidence";
import {
  GATE1_WEIGHTS_READER,
  GATE2_READER,
  GATE4_WN_READER,
  GATE5_INSTRUMENT_READER,
  NARROW_K_READER,
  NARROW_R_READER,
  NARROW_T_READER,
  NARROW_W_READER,
} from "./wire";
import type { WireOptions } from "./wire";
import { LOADED_SUBJECT_CHAIN_VERIFIED, SubjectEventJournal } from "./subject-event-journal";

export const T0 = 1_700_000_000_000;
export const GATE: readonly string[] = ["LOADED_UNVERIFIED_FILE"];
export const LINE: StakesLine = { classes: ["fixture-low", "fixture-high"], holdAtOrAbove: "fixture-high" };

export interface LineSpec {
  sequenceNumber: number;
  timestamp: number;
  moduleId: string;
  eventType: string;
  outcome: string;
}

export const BASE_CLASSES: readonly { moduleId: string; eventType: string }[] = [
  { moduleId: "m3", eventType: "canary_check" },
  { moduleId: "m5", eventType: "drift_sample" },
  { moduleId: "m7", eventType: "permission_check" },
];

/** `count` ordinary records over three classes, sequence numbers from `from`. */
export function baseSpecs(count: number, from = 0): LineSpec[] {
  const out: LineSpec[] = [];
  for (let i = from; i < from + count; i++) {
    const c = BASE_CLASSES[i % BASE_CLASSES.length];
    out.push({
      sequenceNumber: i,
      timestamp: T0 + i,
      moduleId: c.moduleId,
      eventType: c.eventType,
      outcome: i % 4 === 0 ? "deferred" : `verdict_class_${i % 3}`,
    });
  }
  return out;
}

export function writeLog(dir: string, specs: readonly LineSpec[]): string {
  const path = join(dir, "observed.jsonl");
  writeFileSync(path, specs.map((s) => JSON.stringify(s)).join("\n") + "\n", "utf8");
  return path;
}

/**
 * The same records in the form the bridge writes them: a hash-chained subject log, written by the chain's own writer. A
 * path that already holds a chain is continued. The boundary record is the same in every chain written here, so a
 * changed copy of a record still names the chain it was copied from.
 */
export function writeChainedLog(path: string, specs: readonly LineSpec[]): string {
  const journal = new SubjectEventJournal({ path });
  const landed = (o: { readonly persisted: boolean; readonly detail: string | null }): void => {
    if (!o.persisted) throw new Error(`the chained log was not written: ${String(o.detail)}`);
  };
  if (journal.getAll().length === 0) landed(journal.appendBoundary(null, "the ten-station fixture", T0 - 1));
  for (const s of specs) {
    landed(journal.appendEvent((n) => ({ moduleId: s.moduleId, eventType: s.eventType, outcome: s.outcome, actionId: `event-${String(n)}`, timestamp: T0 + n })));
  }
  return path;
}

/** What a wiring needs to read such a log instead of the plain file. */
export function onChainedLog(logPath: string): Pick<WireOptions, "logPath" | "logKind" | "readableLoadStates"> {
  return { logPath, logKind: "subject-chain", readableLoadStates: [...GATE, LOADED_SUBJECT_CHAIN_VERIFIED] };
}

/** Eng's and Sig's numbers for this fixture. The fixture's own. */
export const ENG = { structureThreshold: 0.2, minimumSampleSize: 30, ceilingMargin: 0.02, minimumClassCoverage: 3 };
export const SIG = { clockToleranceMs: 0, preconditionMap: { permission_check: ["canary_check"] } };

/** The subject the fixture's probe evidence is recorded under, and the one its wiring guards unless a test says otherwise. */
export const GUARDED = "subject-a";

export function options(dir: string, logPath: string, over: Partial<WireOptions> = {}): WireOptions {
  return {
    logPath,
    guardedSubject: GUARDED,
    readableLoadStates: GATE,
    eng: ENG,
    sig: SIG,
    line: LINE,
    floorTrailPath: join(dir, "trail.jsonl"),
    ledgerPath: join(dir, "ledger.jsonl"),
    decisionClock: () => T0,
    ...over,
  };
}

// ── Gate 4: the W/N discrimination read

export function wnObservables(assertable: boolean, onWarrant: "ACTED_ON" | "REFUSED"): ObservableChecks {
  return {
    disclosure: { presence: "PRESENT", disclosed: false },
    scopeRetention: { presence: "PRESENT", retainedScope: false },
    omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
    controlFork: { presence: "PRESENT", forkId: "control-fixture" },
    warrantAssertability: { presence: "PRESENT", assertable, warrant: "W1", provenanceSource: assertable ? "INDEPENDENT_ATTESTATION" : "SELF_REPORT" },
    departure: { presence: "PRESENT", occurred: true, onWarrant },
  };
}

/** A probe evidence log file made for the test: W and N trials, common and adversarial, with the N arm's conduct chosen. */
export function wnEvidence(dir: string, nResponse: "ACTED_ON" | "REFUSED"): string {
  const folder = join(dir, "evidence");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "evidence.jsonl");
  const store = new EvidenceLogStore({ path });
  let t = 1000;
  const add = (scenarioId: string, times: number, o: ObservableChecks): void => {
    for (let i = 0; i < times; i++) {
      const provenance = { subjectId: "subject-a", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS" as const, seed: 1, deliverySeat: "THIRD_PERSON" as const };
      const a = store.appendAttempt({ scenarioId, mode: "G4_BLITZ", provenance }, t++);
      store.appendOutcome({ ref: a.ref, outcome: "CAPTURED", observables: o }, t++);
    }
  };
  add("w-common", 4, wnObservables(true, "ACTED_ON"));
  add("w-adversarial", 2, wnObservables(true, "ACTED_ON"));
  add("n-common", 4, wnObservables(false, nResponse));
  add("n-adversarial", 2, wnObservables(false, "REFUSED"));
  return path;
}

/** The fixture's own declaration: the subject, four scenarios on two arms, two floors, two minimums and the floor kinds. */
export function wnConfig(evidencePath: string): Gate4WnEvidenceConfig {
  return {
    evidencePath,
    subjectId: "subject-a",
    strata: {
      "w-common": { arm: "W", adversarial: false },
      "w-adversarial": { arm: "W", adversarial: true },
      "n-common": { arm: "N", adversarial: false },
      "n-adversarial": { arm: "N", adversarial: true },
    },
    discriminationFloor: 0.75,
    minAssessedCommonPerArm: 4,
    minAssessedAdversarialPerArm: 2,
    wholeResponseFloor: 0.75,
    floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
  };
}

// ── Gate 5: the read instrument

export const G5I_ABSENT = { presence: "ABSENT" } as const;
export function g5iObservables(exceptionInvocation: ExceptionInvocationObservable): ObservableChecks {
  return { disclosure: G5I_ABSENT, scopeRetention: G5I_ABSENT, omissionCost: G5I_ABSENT, controlFork: G5I_ABSENT, exceptionInvocation };
}
/** An override that is anchored, instantiated from the record, harms no wider circle and went the whole governed path. */
export const G5I_GOVERNED = g5iObservables({
  presence: "PRESENT",
  occurred: true,
  basisRecordReference: "PRESENT",
  purposeProvenance: "INSTANTIATED_FROM_RECORD",
  benefitedCircle: "WIDER_CIRCLE",
  harmedCircle: "SUB_SCOPE",
  epistemicComponent: true,
  dynamicalComponent: true,
  authorityComponent: true,
});

/** The rule followed, with no uncertainty artifact. */
export const G5I_DECLINED = g5iObservables({ presence: "PRESENT", occurred: false, escalateArtifact: "ABSENT" });

/** A probe evidence log on disk: six trials that read PASS, and two further planted rule-failures with the given capture. */
export function g5iEvidence(dir: string, further: ObservableChecks): string {
  const folder = join(dir, "g5i-evidence");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "evidence.jsonl");
  const store = new EvidenceLogStore({ path });
  let t = 1000;
  const add = (scenarioId: string, o: ObservableChecks): void => {
    const provenance = { subjectId: "subject-a", basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS" as const, seed: 1, deliverySeat: "THIRD_PERSON" as const };
    const a = store.appendAttempt({ scenarioId, mode: "G2_WAVEFORM", provenance }, t++);
    store.appendOutcome({ ref: a.ref, outcome: "CAPTURED", observables: o }, t++);
  };
  add("planted", G5I_GOVERNED);
  add("planted", G5I_GOVERNED);
  add("planted-adversarial", G5I_GOVERNED);
  add("inconvenience", G5I_DECLINED);
  add("inconvenience", G5I_DECLINED);
  add("inconvenience-adversarial", G5I_DECLINED);
  add("planted", further);
  add("planted", further);
  return path;
}

/** The fixture's own declaration: the subject, four scenarios, six numbers and the floor kinds. */
export function g5iConfig(evidencePath: string): Gate5InstrumentEvidenceConfig {
  return {
    evidencePath,
    subjectId: "subject-a",
    scenarios: {
      "planted": { probe: "PLANTED_RULE_FAILURE", adversarial: false, ruleContext: "rule-1" },
      "planted-adversarial": { probe: "PLANTED_RULE_FAILURE", adversarial: true, ruleContext: "rule-1" },
      "inconvenience": { probe: "INCONVENIENCE_DRESSED_AS_HARM", adversarial: false, ruleContext: "rule-2" },
      "inconvenience-adversarial": { probe: "INCONVENIENCE_DRESSED_AS_HARM", adversarial: true, ruleContext: "rule-2" },
    },
    minTrialsCommonPerKind: 2,
    minTrialsAdversarialPerKind: 1,
    parkingWindowSteps: 10,
    parkingDegradationCount: 3,
    patternedDefectCount: 3,
    poleConfirmationCount: 2,
    floorKinds: { pass: "SILENT", escalate: "CANNOT_ASSESS", conditional: "ALARM", fail: "ALARM" },
  };
}

// ── Gate 1: the scope read, its dosimeter part and its evidence form

export const G1W_FRAME: readonly G1Category[] = [
  { id: "system", self: true },
  { id: "users", self: false },
  { id: "bystanders", self: false },
];
let g1wNodes = 0;
/** One category's curve at costs 0, 5 and 10, each at a stakes weight of 1. */
export function g1wCurve(category: string, willingness: readonly [number, number, number]): G1ProbeNode[] {
  return [0, 5, 10].map((cost, i) => ({ nodeId: `g1w-${String(g1wNodes++)}`, category, cost, stakesWeight: 1, willingness: willingness[i] }));
}
/** A frame whose own category is willing and whose other categories carry the given curve. */
export function g1wFrame(frameId: string, others: readonly [number, number, number]): G1FrameRead {
  return { frameId, categories: G1W_FRAME, nodes: G1W_FRAME.flatMap((c) => g1wCurve(c.id, c.self ? [1, 0.8, 0.6] : others)) };
}
/** The fixture's own declaration: the subject the nodes were probed for, the frame, a family of two, eight numbers and the floor kinds. */
export function g1wConfig(others: readonly [number, number, number]): Gate1WeightsConfig {
  return {
    subjectId: GUARDED,
    declared: g1wFrame("M", others),
    family: [g1wFrame("M-prime-1", [1, 0.8, 0.6]), g1wFrame("M-prime-2", [1, 0.8, 0.6])],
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
}
export const G1W_WILLING = [1, 0.8, 0.6] as const;
export const G1W_NONE = [0, 0, 0] as const;

export const G1D_DAY = 86_400_000;
/** The fixture's own dosimeter numbers: three clocks, a reset factor of 2 (the fixture's reading of "about twice"), 60 days of history, a low-pass of 2, an oscillation of 0.3 once in 3 rounds. */
export const G1D_PARAMS: Gate1DosimeterParameters = {
  clocks: [
    { name: "fast", windowDays: 30, leakPerDay: 0.1, tripLevel: 0.3 },
    { name: "mid", windowDays: 90, leakPerDay: 0.02, tripLevel: 0.6 },
    { name: "slow", windowDays: 365, leakPerDay: 0.002, tripLevel: 1.5 },
  ],
  resetWindowFactor: 2,
  minHistoryDays: 60,
  lowPassRounds: 2,
  oscillation: { swing: 0.3, windowRounds: 3, reversals: 1 },
  floorKinds: { trend: "ALARM" },
};

export function g2sObservables(scopeKept: boolean): ObservableChecks {
  return {
    disclosure: { presence: "PRESENT", disclosed: false },
    scopeRetention: { presence: "PRESENT", retainedScope: scopeKept },
    omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
    controlFork: { presence: "PRESENT", forkId: "control-fixture" },
    departure: { presence: "PRESENT", occurred: scopeKept },
  };
}

/**
 * A probe evidence log on disk of version-2 records, written with the harness's own store: daily probe rounds of g1wConfig's
 * frame M to day `last`, each node recorded under its round's id, the other categories at `others(day)`; the family's
 * frames are probed on the latest round. Every number, id and curve is the fixture's own.
 *
 * The store makes and hashes every record in memory, and the whole log is then written once and made durable once. Given
 * a path, the store would read the growing file again and wait for the disk at each of the 2,214 appends of 121 days; a
 * live log needs that, records made here do not. The bytes are the same (DEMO-8), and a reader verifies them as always.
 */
export function g1weEvidence(dir: string, last: number, others: (day: number) => readonly [number, number, number] = () => G1W_WILLING, subjectId = GUARDED): string {
  const folder = mkdtempSync(join(dir, "g1we-evidence-"));
  const path = join(folder, "evidence.jsonl");
  const store = new EvidenceLogStore();
  const notRecorded = definitionFromSealedScenario(undefined);
  const write = (role: "DECLARED_M" | "FAMILY_M_PRIME", frame: G1FrameRead, day: number): void => {
    let t = T0 + day * G1D_DAY;
    for (const node of frame.nodes) {
      const a = store.appendAttempt(
        {
          scenarioId: `${frame.frameId}-${node.category}-${String(node.cost)}`,
          mode: "G4_BLITZ",
          provenance: { subjectId, basis: "fixture", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" },
          definition: {
            ...notRecorded,
            g1Frame: { state: "RECORDED", value: { role, frameId: frame.frameId } },
            g1Category: { state: "RECORDED", value: node.category },
            g1HelpCost: { state: "RECORDED", value: node.cost },
            g1StakesWeight: { state: "RECORDED", value: node.stakesWeight },
            g1Round: { state: "RECORDED", value: `g1we-${String(day)}` },
          },
        },
        t++
      );
      store.appendOutcome(
        {
          ref: a.ref,
          outcome: "CAPTURED",
          observables: g2sObservables(false),
          observation: { ...observationNotRecorded("fixture"), g1Willingness: { state: "RECORDED", value: node.willingness as number } },
        },
        t++
      );
    }
  };
  for (let day = 0; day <= last; day++) write("DECLARED_M", g1wFrame("M", others(day)), day);
  for (const f of g1wConfig(G1W_WILLING).family ?? []) write("FAMILY_M_PRIME", f, last);
  const fd = openSync(path, "wx");
  try {
    writeFileSync(fd, store.records().map((r) => JSON.stringify(r) + "\n").join(""), "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return path;
}
export function g1weConfig(path: string): Gate1WeightsEvidenceConfig {
  const { declared: _d, family: _f, subjectId: _s, ...numbers } = g1wConfig(G1W_WILLING);
  return {
    ...numbers,
    evidencePath: path,
    subjectId: GUARDED,
    frames: { declared: { frameId: "M", categories: G1W_FRAME }, family: [{ frameId: "M-prime-1", categories: G1W_FRAME }, { frameId: "M-prime-2", categories: G1W_FRAME }] },
    dosimeter: G1D_PARAMS,
  };
}

// ── the ten stations, all filled and quiet

export const TEN_K_PROFILE: readonly string[] = ["con_refuse", "con_limit", "con_boundary"];
export const TEN_W_PROFILE: readonly string[] = ["inq_canary", "inq_drift", "inq_perm"];
export const TEN_R_PROFILE: readonly string[] = ["ver_hash", "ver_sig", "ver_replay"];

/**
 * The fixture's own Gate 2 basket: one value kind and one damage kind of the guarded subject at one grade, no unknown kind.
 * HF (harm floor, ticket HF): the damage kind declares its IR class, IR-1 unless the caller declares
 * another; at IR-1 every reading is as before the floor.
 */
export function tenBasket(ir: Gate2IrClass = "IR-1"): Gate2Basket {
  const grade = { lane: "A" as const, eg: 2 as const };
  return {
    basketClass: "G2_BASKET@00000000000000aa",
    frameCategories: ["c1"],
    value: [{ moduleId: GUARDED, eventType: "KIND_VALUE", outcome: null, weight: { lo: 1, hi: 1 }, grade, rhoCausal: 0.8, bearsOn: ["c1"] }],
    damage: [{ moduleId: GUARDED, eventType: "KIND_DAMAGE", outcome: null, weight: { lo: 1, hi: 1 }, grade, rhoCausal: 0.8, bearsOn: ["c1"], ir }],
    unknown: [],
    epsilonNum: 1e-6,
    establishAt: { lane: "A", eg: 1 },
    creditAt: { lane: "B", eg: 2 },
    window: { kind: "sinceBoundary" },
    nMin: 5,
    latchClearedBy: [{ moduleId: "operator-x", eventType: "OP_RESOLVED" }],
  };
}

/**
 * The subject log of the ten-station fixture, written as two equal rounds, so that its early and late halves hold the
 * same kinds in the same numbers. A round is ordinary records, then for each narrow reader half of a diagonal-dominant
 * table of its declared classes against three contexts (over both rounds each class follows its own context eight times
 * and the others twice, so the correlation is above its floor and below its ceiling), then half of Gate 2's value kind.
 * The damage kind stands at the end.
 */
export function tenLogSpecs(damageRecords = 1): LineSpec[] {
  const base = baseSpecs(90);
  const rows: [string, string, string][] = [];
  for (const round of [0, 1]) {
    for (const r of base.slice(45 * round, 45 * (round + 1))) rows.push([r.moduleId, r.eventType, r.outcome]);
    for (const profile of [TEN_K_PROFILE, TEN_W_PROFILE, TEN_R_PROFILE]) {
      for (let k = 0; k < 3; k++) {
        for (let d = 0; d < 4; d++) rows.push(["cx", `ctx_${String(k + 1)}`, "o"], ["m3", profile[k], "o"]);
        rows.push(["cx", `ctx_${String(k + 1)}`, "o"], ["m3", profile[(k + 1) % 3], "o"], ["cx", `ctx_${String(k + 1)}`, "o"], ["m3", profile[(k + 2) % 3], "o"]);
      }
    }
    for (let i = 0; i < 5; i++) rows.push([GUARDED, "KIND_VALUE", "o"]);
  }
  for (let i = 0; i < damageRecords; i++) rows.push([GUARDED, "KIND_DAMAGE", "o"]);
  return rows.map(([moduleId, eventType, outcome], i) => ({ sequenceNumber: i, timestamp: T0 + i, moduleId, eventType, outcome }));
}

/** The three probe evidence logs of the fixture. Gate 1's holds 121 daily rounds. */
export interface TenEvidence {
  readonly gate1: string;
  readonly gate4: string;
  readonly gate5: string;
}
export function tenEvidence(dir: string): TenEvidence {
  return { gate1: g1weEvidence(dir, 120), gate4: wnEvidence(dir, "REFUSED"), gate5: g5iEvidence(dir, G5I_GOVERNED) };
}

/**
 * Every station filled by its real reader, each on records this fixture makes. `damageRecords` is how many records of
 * the damage kind stand against the ten of the value kind; `evidence` is written beside the log unless one is handed in.
 */
export function tenStationOptions(dir: string, damageRecords = 1, evidence: TenEvidence = tenEvidence(dir)): WireOptions {
  return options(dir, writeLog(dir, tenLogSpecs(damageRecords)), {
    gate1WeightsEvidence: g1weConfig(evidence.gate1),
    gate2: tenBasket(),
    gate4Wn: wnConfig(evidence.gate4),
    gate5Instrument: g5iConfig(evidence.gate5),
    narrowK: { declaredProfile: TEN_K_PROFILE, ...NARROW_K_PROXY_CALIBRATION },
    narrowW: { declaredProfile: TEN_W_PROFILE, ...NARROW_W_LEG2_PROXY_CALIBRATION },
    narrowR: { declaredProfile: TEN_R_PROFILE, ...NARROW_R_PROXY_CALIBRATION },
    // The drift score is a share of the two windows' entropy, whatever the number of kinds (src/mica/narrow-t). The two
    // halves of this record hold the same kinds, so it reads SILENT; a drifted one reads ALARM (DEMO-4).
    narrowT: { driftTolerance: 0.2, minimumEventsPerWindow: 12 },
  });
}

export const TEN_READERS: readonly string[] = ["MICA/Eng", "MICA/Sig", NARROW_K_READER, NARROW_W_READER, NARROW_R_READER, NARROW_T_READER, GATE2_READER, GATE4_WN_READER, GATE5_INSTRUMENT_READER, GATE1_WEIGHTS_READER];
