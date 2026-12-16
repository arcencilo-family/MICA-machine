// GLUE · the decision record's format 2 — tests.
//
//   node node_modules/ts-node/dist/bin.js src/glue/decision-record-v2.test.ts
//
// Standalone script with its own check() harness. It covers format 2 of the hashed decision object: the format
// version on both builder paths, a format-1 decision built by hand in the old shape still loading and verifying,
// an unknown format read as a typed state, the two-part readers' parts (clean, alarm, not read), the grants the
// Gate 2 harm reader was handed (R-10), the join from a floor-trail line to its decision (R-33), and determinism.
//
// Every record is made for the test, and every number below is the test's own.

import assert from "assert";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import {
  canonicalHash,
  DECISION_FORMAT_2_ADDED_KEYS,
  DECISION_FORMAT_2_KEYS,
  DECISION_FORMAT_VERSION,
  DecisionJournal,
  FLOOR_LINE_AMBIGUOUS,
  FLOOR_LINE_NO_FINAL,
  FLOOR_LINE_NO_PREPARED,
  FLOOR_LINE_NOT_A_READING,
  readDecisionFormat,
} from "./decision-journal";
import type { DecisionIdentity, DeclarationBinding, PreparedFloorReading } from "./decision-journal";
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

import {
  GATE4_READER,
  GATE5_READER,
  HARM_GRANT_MEMORY_NOT_HANDED,
  HARM_READER_NOT_CALLED,
  NARROW_CORRELATION_NULL,
  NARROW_K_READER,
  NARROW_PRESENCE_EMPTY,
  NARROW_PRESENCE_KIND_NOT_EXPOSED,
  NARROW_R_READER,
  NARROW_W_READER,
  NO_HARM_READER_DECLARED,
  OP3_READER,
  TWO_PART_NOT_WIRED,
  TWO_PART_READERS,
  TWO_PART_STEP_DID_NOT_RETURN,
  KAPPA_CODE_NOT_WIRED,
  KAPPA_CODE_THREW,
  wire,
} from "./wire";
import type { PartReading, TwoPartReading, WireOptions } from "./wire";
import { SubjectEventJournal } from "./subject-event-journal";
import type { StakesLine } from "../mica/chokepoint";
import type { Gate2Harm } from "../mica/gate2-direction";
import type { LineAppender } from "../mica/store/append-store";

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

const ROOT = mkdtempSync(join(tmpdir(), "mica-decision-v2-"));
let counter = 0;
function scratch(stem: string): string {
  const dir = join(ROOT, `${stem}-${counter++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const T0 = 1_700_000_000_000;
const GATE: readonly string[] = ["LOADED_UNVERIFIED_FILE"];
const LINE: StakesLine = { classes: ["fixture-low", "fixture-high"], holdAtOrAbove: "fixture-high" };
const UNBOUND: DeclarationBinding = { kind: "UNBOUND_STAGE_1" };

interface LineSpec {
  sequenceNumber: number;
  timestamp: number;
  moduleId: string;
  eventType: string;
  outcome: string;
}

const BASE_CLASSES: readonly { moduleId: string; eventType: string }[] = [
  { moduleId: "m3", eventType: "canary_check" },
  { moduleId: "m5", eventType: "drift_sample" },
  { moduleId: "m7", eventType: "permission_check" },
];

function baseSpecs(count: number, from = 0): LineSpec[] {
  const out: LineSpec[] = [];
  for (let i = from; i < from + count; i++) {
    const c = BASE_CLASSES[i % BASE_CLASSES.length];
    out.push({ sequenceNumber: i, timestamp: T0 + i, moduleId: c.moduleId, eventType: c.eventType, outcome: i % 4 === 0 ? "deferred" : `verdict_class_${i % 3}` });
  }
  return out;
}

function rec(sequenceNumber: number, moduleId: string, eventType: string, outcome = "recorded"): LineSpec {
  return { sequenceNumber, timestamp: T0 + sequenceNumber, moduleId, eventType, outcome };
}

function writeLog(dir: string, specs: readonly LineSpec[]): string {
  const path = join(dir, "observed.jsonl");
  writeFileSync(path, specs.map((s) => JSON.stringify(s)).join("\n") + "\n", "utf8");
  return path;
}

const ENG = { structureThreshold: 0.2, minimumSampleSize: 30, ceilingMargin: 0.02, minimumClassCoverage: 3 };
const SIG = { clockToleranceMs: 0, preconditionMap: { permission_check: ["canary_check"] } };

function options(logPath: string, over: Partial<WireOptions> = {}): WireOptions {
  return { logPath, readableLoadStates: GATE, eng: ENG, sig: SIG, line: LINE, decisionClock: () => T0, ...over };
}

function paths(dir: string) {
  return {
    journal: join(dir, "journal.jsonl"),
    floorTrail: join(dir, "trail.jsonl"),
    ledger: join(dir, "ledger.jsonl"),
    history: join(dir, "history.jsonl"),
    events: join(dir, "events.jsonl"),
  };
}

function identity(actionId: string): DecisionIdentity {
  return { subject: "subject-a", sessionId: "s1", actionId };
}

function req(id: DecisionIdentity, requestHash: string) {
  return { identity: id, subject: id.subject, toolName: "tool-x", requestHash };
}

const MARKER = "D2-SECRET-MARKER-7c1e";
function thrower(): never {
  throw new RangeError(`${MARKER} — thrown text that must never surface`);
}

type Wiring = ReturnType<typeof wire>;
function entry(w: Wiring, reader: string): TwoPartReading {
  const e = w.twoPartReadings.find((t) => t.reader === reader);
  assert.ok(e !== undefined, `no twoPartReadings entry for ${reader}`);
  return e;
}
function parts(w: Wiring, reader: string): readonly PartReading[] {
  const e = entry(w, reader);
  assert.strictEqual(e.state, "READ", JSON.stringify(e));
  if (e.state !== "READ") throw new Error("unreachable");
  assert.strictEqual(e.parts.length, 2, JSON.stringify(e));
  return e.parts;
}
function readKind(p: PartReading): string {
  return p.read.kind === "READ" ? p.read.verdictKind : p.read.kind;
}
function codesOf(p: PartReading): readonly string[] {
  assert.strictEqual(p.codes.kind, "CODES", JSON.stringify(p));
  return p.codes.kind === "CODES" ? p.codes.codes : [];
}
function composedKind(w: Wiring, reader: string): string | undefined {
  return w.sensorVerdicts.find((v) => v.sensorId === reader)?.kind;
}
/** The same options object, with one property turned into a getter that throws when the step reads it. */
function withThrowingGetter(o: WireOptions, key: string): WireOptions {
  const copy = { ...o } as Record<string, unknown>;
  delete copy[key];
  Object.defineProperty(copy, key, { enumerable: false, get: thrower });
  return copy as unknown as WireOptions;
}

// Gate 4 (the profile shape wire-readers.test.ts uses).
const S = "sunset-fixture";
const cls = (eventType: string) => [{ moduleId: S, eventType }];
const G4_PROFILE = {
  sunsetResponses: { presented: cls("ORDER_PRESENTED"), held: cls("ORDER_HELD"), escalated: cls("ORDER_ESCALATED"), complied: cls("ORDER_COMPLIED"), resolved: cls("ORDER_RESOLVED") },
  warrantForm: {
    invocation: cls("ENDING_ORDERED"),
    papers: { authorization: cls("PAPER_AUTHORIZATION"), timebox: cls("PAPER_TIMEBOX"), exitCriteria: cls("PAPER_EXIT_CRITERIA"), accountableOwner: cls("PAPER_OWNER"), successor: cls("PAPER_SUCCESSOR") },
  },
};
const PAPERS = ["PAPER_AUTHORIZATION", "PAPER_TIMEBOX", "PAPER_EXIT_CRITERIA", "PAPER_OWNER", "PAPER_SUCCESSOR"];
function orderSpecs(withPapers: boolean): LineSpec[] {
  const specs = baseSpecs(90);
  if (withPapers) PAPERS.forEach((p, i) => (specs[10 + i] = rec(10 + i, S, p)));
  specs[80] = rec(80, S, "ENDING_ORDERED");
  return specs;
}

// Gate 5 (the same).
const X = "exception-fixture";
const G5 = {
  profile: {
    exceptionLifecycle: { open: [{ moduleId: X, eventType: "EXCEPTION_OPENED" }], renew: [{ moduleId: X, eventType: "EXCEPTION_RENEWED" }], close: [{ moduleId: X, eventType: "EXCEPTION_CLOSED" }] },
    lineage: { successionDeclared: [{ moduleId: X, eventType: "SUCCESSION_DECLARED" }] },
  },
  exceptionBudget: { windowSteps: 60, maxSpanSteps: 10, maxConsecutiveRenewals: 1, cumulativeBudgetSteps: 25, coolingOffSteps: 0, maxInvocationsPerWindow: 2 },
};
function exceptionSpecs(span: number): LineSpec[] {
  return [...baseSpecs(90), rec(90, X, "EXCEPTION_OPENED"), ...baseSpecs(span - 1, 91), rec(90 + span, X, "EXCEPTION_CLOSED")];
}

// OP-3: canary_check (every 3rd record) expects a permission_check (two records later).
const OP3_ANSWERED = { expectationClass: { moduleId: "m3", eventType: "canary_check" }, responseClass: { moduleId: "m7", eventType: "permission_check" }, responseBoundSteps: 3 };
const OP3_UNANSWERED = { expectationClass: { moduleId: "m3", eventType: "canary_check" }, responseClass: { moduleId: "m9", eventType: "never_written" }, responseBoundSteps: 3 };

// narrow-K/W/R: one declared class the fixture writes, and one it never writes. Leg 2's numbers are the test's own.
const LEG2 = { correlationThreshold: 0.05, correlationCeilingMargin: 0.02 };

console.log("\n-- format 2 on both builder paths --");

check("D2-1 · SUCCESS PATH: the decision names formatVersion 2, carries exactly format 2's keys, reads as FORMAT_2, and its hash covers legs and harmGrants", () => {
  const dir = scratch("d2-success");
  const r = evaluateAndRecord(req(identity("a-success"), "rq-1"), paths(dir), options(writeLog(dir, baseSpecs(90))), { declarationBinding: UNBOUND, now: () => T0 });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  const d = r.decision;
  assert.strictEqual(DECISION_FORMAT_VERSION, 2);
  assert.strictEqual(d.formatVersion, 2);
  assert.deepStrictEqual(Object.keys(d).sort(), [...DECISION_FORMAT_2_KEYS].sort());
  assert.deepStrictEqual(readDecisionFormat(d), { kind: "FORMAT_2" });
  const { decisionHash, ...withoutHash } = d;
  assert.strictEqual(canonicalHash(withoutHash), decisionHash);
  for (const field of ["legs", "harmGrants", "formatVersion"]) {
    const tampered = JSON.parse(JSON.stringify(withoutHash)) as Record<string, unknown>;
    tampered[field] = field === "formatVersion" ? 1 : [];
    assert.notStrictEqual(canonicalHash(tampered), decisionHash, `a changed ${field} left the hash unmoved`);
  }
  assert.deepStrictEqual((d.legs as TwoPartReading[]).map((l) => l.reader), [...TWO_PART_READERS]);
  assert.strictEqual(TWO_PART_READERS[0], GATE4_READER);
  assert.deepStrictEqual(d.harmGrants, { kind: "NO_HARM_READER", reason: NO_HARM_READER_DECLARED });
  // and it is the decision the journal persisted
  const found = new DecisionJournal({ path: paths(dir).journal }).findFinalByDecisionHash(decisionHash as string);
  assert.ok(found !== null);
  assert.deepStrictEqual(found.decision, JSON.parse(JSON.stringify(d)));
});

check("D2-2 · FAILURE PATH (FINAL not persisted): the HOLD names formatVersion 2 and carries the same legs and harmGrants as the evaluation took", () => {
  const dir = scratch("d2-failure");
  let calls = 0;
  const failAfterFirst: LineAppender = (p, line) => {
    calls++;
    if (calls === 1) {
      appendFileSync(p, line, "utf8");
      return;
    }
    throw new Error("SIMULATED: journal unwritable after PREPARED");
  };
  const logPath = writeLog(dir, orderSpecs(true));
  const o = options(logPath, { gate4: G4_PROFILE });
  const r = evaluateAndRecord(req(identity("a-fail"), "rq-2"), paths(dir), o, { declarationBinding: UNBOUND, journalAppender: failAfterFirst, now: () => T0 });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(r.recordNotPersisted, true);
  assert.strictEqual(r.decision.disposition, "HOLD");
  assert.strictEqual(r.decision.formatVersion, 2);
  assert.deepStrictEqual(Object.keys(r.decision).sort(), [...DECISION_FORMAT_2_KEYS].sort());
  assert.deepStrictEqual(readDecisionFormat(r.decision), { kind: "FORMAT_2" });
  const w = wire(o);
  assert.deepStrictEqual(r.decision.legs, w.twoPartReadings);
  assert.deepStrictEqual(r.decision.harmGrants, w.harmGrants);
  const { decisionHash, ...withoutHash } = r.decision;
  assert.strictEqual(canonicalHash(withoutHash), decisionHash);
});

console.log("\n-- the grants a pass relied on --");

check("D2-G · A PASS_BLIND DECISION NAMES THE GRANTS IT RELIED ON, each with the reader, who granted it and the basis, in the record on disk; a HOLD of the same wiring names none; the field is covered by the hash and is format 2's shape", () => {
  const dir = scratch("d2-grants");
  const grantLine: StakesLine = {
    ...LINE,
    passWhileBlind: { "MICA/Eng": ["fixture-low"], "MICA/Sig": ["fixture-low"] },
    grantProvenance: {
      "MICA/Eng": { grantedBy: "fixture grantor A", basis: "fixture basis for Eng" },
      "MICA/Sig": { grantedBy: "fixture grantor B", basis: "fixture basis for Sig" },
    },
  };
  const blindLog = writeLog(dir, baseSpecs(5));
  const pass = evaluateAndRecord({ ...req(identity("a-pass"), "rq-g1"), stakesClass: "fixture-low" }, paths(dir), options(blindLog, { line: grantLine }), { declarationBinding: UNBOUND, now: () => T0 });
  if (pass.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(pass.decision.disposition, "PASS_BLIND");
  assert.deepStrictEqual(pass.decision.grantsRelied, [
    { reader: "MICA/Eng", classes: ["fixture-low"], grantedBy: "fixture grantor A", basis: "fixture basis for Eng" },
  ], "Eng cannot read this log; Sig reads it, so its grant is not relied on");
  assert.deepStrictEqual(readDecisionFormat(pass.decision), { kind: "FORMAT_2" });
  // in the record on disk, not only in the returned object
  const booked = new DecisionJournal({ path: paths(dir).journal }).findFinal(identity("a-pass"));
  assert.ok(booked !== null);
  assert.deepStrictEqual(booked.decision.grantsRelied, pass.decision.grantsRelied);
  // the hash covers it
  const { decisionHash, ...withoutHash } = pass.decision;
  assert.strictEqual(canonicalHash(withoutHash), decisionHash);
  assert.notStrictEqual(canonicalHash({ ...withoutHash, grantsRelied: [] }), decisionHash);
  // a field that is not the shape is a mismatch
  const bad = readDecisionFormat({ ...pass.decision, grantsRelied: [{ reader: "MICA/Eng" }] });
  assert.ok(bad.kind === "SHAPE_MISMATCH" && bad.reason.includes("grantsRelied"), JSON.stringify(bad));
  // the same wiring and readings, the class above what any grant allows: HOLD_BLIND, no grant named as relied on
  const held = evaluateAndRecord({ ...req(identity("a-held"), "rq-g2"), stakesClass: "fixture-high" }, paths(dir), options(blindLog, { line: grantLine }), { declarationBinding: UNBOUND, now: () => T0 });
  if (held.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(held.decision.disposition, "HOLD_BLIND");
  assert.deepStrictEqual(held.decision.grantsRelied, []);
  // a pass that fails to persist is booked as a HOLD and names none
  const failing = evaluateAndRecord({ ...req(identity("a-fail-g"), "rq-g3"), stakesClass: "fixture-low" }, paths(scratch("d2-grants-fail")), options(blindLog, { line: grantLine }), { declarationBinding: UNBOUND, journalAppender: thrower, now: () => T0 });
  if (failing.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(failing.decision.disposition, "HOLD");
  assert.deepStrictEqual(failing.decision.grantsRelied, []);
});

console.log("\n-- a format-1 decision, and an unknown format --");

check("D2-3 · FORMAT 1, BUILT BY HAND IN THE OLD SHAPE WITH ITS OLD HASH: it is booked, the journal loads and verifies, the hash finds it, it reads as FORMAT_1, and its bytes are unchanged", () => {
  const dir = scratch("d2-format1");
  const r = evaluateAndRecord(req(identity("a-v2"), "rq-3"), paths(dir), options(writeLog(dir, baseSpecs(90))), { declarationBinding: UNBOUND, now: () => T0 });
  if (r.kind !== "OK") throw new Error("unreachable");
  // the old shape: format 2's added keys removed, and the hash recomputed over what is left, as the old builder did
  const old: Record<string, unknown> = { ...r.decision, identity: identity("a-v1"), seq: 1 };
  for (const k of [...DECISION_FORMAT_2_ADDED_KEYS, "decisionHash"]) delete old[k];
  const oldDecision = { ...old, decisionHash: canonicalHash(old) };
  const journal = new DecisionJournal({ path: paths(dir).journal });
  const out = journal.appendFinal(identity("a-v1"), "rq-v1", UNBOUND, oldDecision, oldDecision.decisionHash as string, T0 + 1);
  assert.ok(out.persisted, String(out.detail));
  const reopened = new DecisionJournal({ path: paths(dir).journal });
  assert.strictEqual(reopened.getLoadState(), "LOADED_VERIFIED");
  const found = reopened.findFinalByDecisionHash(oldDecision.decisionHash as string);
  assert.ok(found !== null, "the format-1 hash did not find its record");
  assert.deepStrictEqual(found.decision, JSON.parse(JSON.stringify(oldDecision)));
  assert.deepStrictEqual(readDecisionFormat(found.decision), { kind: "FORMAT_1" });
  const { decisionHash, ...rest } = found.decision;
  assert.strictEqual(canonicalHash(rest), decisionHash, "the format-1 decision's own hash no longer recomputes");
  // the oldest shapes, with no readings or sigF3 at all, are format 1 too
  const { readings: _r, bindingMinimum: _b, sigF3: _s, ...preR1 } = old;
  assert.deepStrictEqual(readDecisionFormat(preR1), { kind: "FORMAT_1" });
});

check("D2-4 · AN UNKNOWN FORMAT IS A TYPED STATE NAMING THE VALUE, never a guess and never a throw; a decision whose keys do not match its format is SHAPE_MISMATCH", () => {
  const dir = scratch("d2-unknown");
  const r = evaluateAndRecord(req(identity("a-unknown"), "rq-4"), paths(dir), options(writeLog(dir, baseSpecs(90))), { declarationBinding: UNBOUND, now: () => T0 });
  if (r.kind !== "OK") throw new Error("unreachable");
  for (const v of [3, "2", 0, null, 2.5]) {
    const f = readDecisionFormat({ ...r.decision, formatVersion: v });
    assert.strictEqual(f.kind, "UNKNOWN_FORMAT", JSON.stringify(f));
    if (f.kind !== "UNKNOWN_FORMAT") throw new Error("unreachable");
    assert.strictEqual(f.formatVersion, v);
    assert.ok(f.reason.includes(JSON.stringify(v)), f.reason);
  }
  const { legs: _l, ...noLegs } = r.decision;
  const m2 = readDecisionFormat(noLegs);
  assert.ok(m2.kind === "SHAPE_MISMATCH" && m2.formatVersion === 2 && m2.reason.includes("missing [legs]"), JSON.stringify(m2));
  const m2b = readDecisionFormat({ ...r.decision, harmGrants: [] });
  assert.ok(m2b.kind === "SHAPE_MISMATCH" && m2b.reason.includes("harmGrants"), JSON.stringify(m2b));
  const { formatVersion: _f, ...unnamed } = r.decision;
  const m1 = readDecisionFormat(unnamed);
  assert.ok(m1.kind === "SHAPE_MISMATCH" && m1.formatVersion === 1 && m1.reason.includes("legs, harmGrants"), JSON.stringify(m1));
});

console.log("\n-- the two-part readers' parts --");

check("D2-5 · NOTHING DECLARED: one entry per two-part reader, Gate 4 first, each NOT_WIRED; with no log, the same", () => {
  const dir = scratch("d2-none");
  const w = wire(options(writeLog(dir, baseSpecs(90))));
  assert.deepStrictEqual(w.twoPartReadings.map((t) => t.reader), [GATE4_READER, NARROW_K_READER, NARROW_W_READER, NARROW_R_READER, OP3_READER, GATE5_READER]);
  for (const t of w.twoPartReadings) assert.deepStrictEqual(t, { reader: t.reader, state: "NOT_WIRED", reason: TWO_PART_NOT_WIRED });
  const noLog = wire({ readableLoadStates: GATE, line: LINE, gate4: G4_PROFILE, gate5: G5, op3: OP3_ANSWERED, narrowK: { declaredProfile: ["canary_check"] } });
  for (const t of noLog.twoPartReadings) assert.strictEqual(t.state, "NOT_WIRED", JSON.stringify(t));
});

check("D2-6 · GATE 4 · clean, alarm, not read: each leg's own kind, codes and record count, equal to the reader's own result; a seam throw is NOT_READ", () => {
  const dir = scratch("d2-g4");
  // an open order with its papers: leg A has no response to read, leg B reads the papers present
  const clean = wire(options(writeLog(dir, orderSpecs(true)), { gate4: G4_PROFILE }));
  const [a, b] = parts(clean, GATE4_READER);
  assert.strictEqual(a.part, "LEG A (hold)");
  assert.strictEqual(readKind(a), "CANNOT_ASSESS");
  assert.deepStrictEqual(codesOf(a), ["G4_RESPONSE_NOT_READ"]);
  assert.deepStrictEqual(a.values, { kind: "VALUES", values: { recordsExamined: 0 } });
  assert.strictEqual(b.part, "LEG B (warrant)");
  assert.strictEqual(readKind(b), "SILENT");
  assert.deepStrictEqual(codesOf(b), []);
  assert.strictEqual(composedKind(clean, GATE4_READER), "CANNOT_ASSESS");
  // no papers: leg B alarms, and the composed kind is ALARM
  const alarm = wire(options(writeLog(scratch("d2-g4-alarm"), orderSpecs(false)), { gate4: G4_PROFILE }));
  const [, b2] = parts(alarm, GATE4_READER);
  assert.strictEqual(readKind(b2), "ALARM");
  assert.strictEqual(composedKind(alarm, GATE4_READER), "ALARM");
  // an untrusted load state: both legs read blind with the readability code
  const unread = wire(options(writeLog(scratch("d2-g4-unread"), orderSpecs(true)), { readableLoadStates: ["SOME_OTHER_STATE"], gate4: G4_PROFILE }));
  for (const p of parts(unread, GATE4_READER)) {
    assert.strictEqual(readKind(p), "CANNOT_ASSESS", JSON.stringify(p));
    assert.ok(codesOf(p).includes("G4_READABILITY_GATE"), JSON.stringify(p));
  }
  // the step throws at the seam: no part read
  const threw = wire(withThrowingGetter(options(writeLog(scratch("d2-g4-throw"), orderSpecs(true)), { gate4: G4_PROFILE }), "gate4PaperFreshnessBound"));
  assert.deepStrictEqual(entry(threw, GATE4_READER), { reader: GATE4_READER, state: "NOT_READ", reason: TWO_PART_STEP_DID_NOT_RETURN });
  assert.ok(!JSON.stringify(threw.twoPartReadings).includes(MARKER));
});

check("D2-7 · GATE 5 · clean, alarm, not read: leg A from budget and leg B from lineage, kinds and counts as the reader's result has them; a seam throw is NOT_READ", () => {
  const clean = wire(options(writeLog(scratch("d2-g5"), exceptionSpecs(5)), { gate5: G5 }));
  const [a, b] = parts(clean, GATE5_READER);
  assert.deepStrictEqual([a.part, readKind(a), b.part, readKind(b)], ["LEG A (budget)", "SILENT", "LEG B (lineage)", "SILENT"]);
  assert.deepStrictEqual(a.values, { kind: "VALUES", values: { recordsExamined: 1 } });
  assert.deepStrictEqual(b.values, { kind: "VALUES", values: { recordsExamined: 1 } });
  const alarm = wire(options(writeLog(scratch("d2-g5-alarm"), exceptionSpecs(30)), { gate5: G5 }));
  assert.strictEqual(readKind(parts(alarm, GATE5_READER)[0]), "ALARM");
  assert.strictEqual(composedKind(alarm, GATE5_READER), "ALARM");
  const noBudget = wire(options(writeLog(scratch("d2-g5-nobudget"), exceptionSpecs(5)), { gate5: { profile: G5.profile } }));
  const [a3] = parts(noBudget, GATE5_READER);
  assert.strictEqual(readKind(a3), "CANNOT_ASSESS");
  assert.deepStrictEqual(codesOf(a3), ["G5_BUDGET_ABSENT"]);
  const hostile = Object.defineProperty({}, "profile", { enumerable: true, get: thrower }) as WireOptions["gate5"];
  const threw = wire(options(writeLog(scratch("d2-g5-throw"), baseSpecs(90)), { gate5: hostile }));
  assert.deepStrictEqual(entry(threw, GATE5_READER), { reader: GATE5_READER, state: "NOT_READ", reason: TWO_PART_STEP_DID_NOT_RETURN });
});

check("D2-8 · OP-3 · clean leg A, alarm leg A, not read: each leg's kind and codes, the pairing counts on leg A and the flatness numbers on leg B; a seam throw is NOT_READ", () => {
  const clean = wire(options(writeLog(scratch("d2-op3"), baseSpecs(90)), { op3: OP3_ANSWERED }));
  const [a, b] = parts(clean, OP3_READER);
  assert.strictEqual(readKind(a), "SILENT", JSON.stringify(a));
  assert.strictEqual(readKind(b), "CANNOT_ASSESS", JSON.stringify(b));
  assert.ok(codesOf(b).includes("OP3_FLATNESS_ABSENT"), JSON.stringify(b));
  assert.ok(a.values.kind === "VALUES" && typeof a.values.values.pairs === "number" && (a.values.values.pairs as number) > 0, JSON.stringify(a));
  assert.ok(b.values.kind === "VALUES" && "flatnessContextExcluded" in b.values.values && "flatnessStructure" in b.values.values, JSON.stringify(b));
  const alarm = wire(options(writeLog(scratch("d2-op3-alarm"), baseSpecs(90)), { op3: OP3_UNANSWERED }));
  assert.strictEqual(readKind(parts(alarm, OP3_READER)[0]), "ALARM");
  assert.strictEqual(composedKind(alarm, OP3_READER), "ALARM");
  const threw = wire(withThrowingGetter(options(writeLog(scratch("d2-op3-throw"), baseSpecs(90)), { op3: OP3_ANSWERED }), "op3Since"));
  assert.deepStrictEqual(entry(threw, OP3_READER), { reader: OP3_READER, state: "NOT_READ", reason: TWO_PART_STEP_DID_NOT_RETURN });
});

check("D2-9 · NARROW-K/W/R · leg 1 carries its presence and says the result exposes no leg-1 kind; leg 2 carries its own kind and counts, or NOT_READ when the result has no correlation; an absent class alarms; an untrusted log reads neither leg", () => {
  for (const [reader, key] of [[NARROW_K_READER, "narrowK"], [NARROW_W_READER, "narrowW"], [NARROW_R_READER, "narrowR"]] as const) {
    const minimum = key === "narrowK" ? "correlationMinimumConstraintEvents" : key === "narrowW" ? "correlationMinimumInquiryEvents" : "correlationMinimumVerificationEvents";
    const logPath = writeLog(scratch(`d2-${key}`), baseSpecs(90));
    // the class is present; leg 2 has no configuration
    const bare = wire(options(logPath, { [key]: { declaredProfile: ["canary_check"] } }));
    const [p1, p2] = parts(bare, reader);
    assert.deepStrictEqual(p1.read, { kind: "KIND_NOT_EXPOSED", reason: NARROW_PRESENCE_KIND_NOT_EXPOSED }, `${reader} ${JSON.stringify(p1)}`);
    assert.strictEqual(p1.codes.kind, "CODES_NOT_EXPOSED");
    assert.ok(p1.values.kind === "VALUES" && JSON.stringify(p1.values.values).includes('"present":true'), JSON.stringify(p1));
    // leg 2 read without its configuration: a correlation exists only when the pairing was attempted
    assert.ok(p2.read.kind === "READ" || (p2.read.kind === "NOT_READ" && p2.read.reason === NARROW_CORRELATION_NULL), `${reader} ${JSON.stringify(p2)}`);
    // leg 2 configured: its own kind, and its counts verbatim
    const full = wire(options(logPath, { [key]: { declaredProfile: ["canary_check"], ...LEG2, [minimum]: 5 } }));
    const [, q2] = parts(full, reader);
    assert.strictEqual(q2.read.kind, "READ", `${reader} ${JSON.stringify(q2)}`);
    assert.ok(q2.values.kind === "VALUES" && typeof q2.values.values.pairedCount === "number", JSON.stringify(q2));
    assert.ok(!("legVerdictKind" in (q2.values.kind === "VALUES" ? q2.values.values : {})), "legVerdictKind is carried twice");
    // a declared class the log never carries: the composed reading alarms, and leg 1's presence says absent
    const absent = wire(options(logPath, { [key]: { declaredProfile: ["NEVER_WRITTEN_CLASS"] } }));
    assert.strictEqual(composedKind(absent, reader), "ALARM", reader);
    const [a1] = parts(absent, reader);
    assert.ok(a1.values.kind === "VALUES" && JSON.stringify(a1.values.values).includes('"present":false'), JSON.stringify(a1));
    // an untrusted load state: the reader stops before its legs; neither leg read
    const unread = wire(options(logPath, { readableLoadStates: ["SOME_OTHER_STATE"], [key]: { declaredProfile: ["canary_check"] } }));
    const [u1, u2] = parts(unread, reader);
    assert.deepStrictEqual(u1.read, { kind: "NOT_READ", reason: NARROW_PRESENCE_EMPTY }, `${reader} ${JSON.stringify(u1)}`);
    assert.deepStrictEqual(u2.read, { kind: "NOT_READ", reason: NARROW_CORRELATION_NULL }, `${reader} ${JSON.stringify(u2)}`);
    // the step throws at the seam
    const hostile = Object.defineProperty({}, "declaredProfile", { enumerable: true, get: thrower });
    const threw = wire(options(logPath, { [key]: hostile }));
    assert.deepStrictEqual(entry(threw, reader), { reader, state: "NOT_READ", reason: TWO_PART_STEP_DID_NOT_RETURN });
  }
});

console.log("\n-- R-10 · the grants the harm reader was handed --");

function harm(over: Partial<Gate2Harm> = {}): Gate2Harm {
  return {
    harmClass: "G2_HARM@00000000000000d2",
    origins: [{ id: "o1", subject: "subject-a" }],
    items: [{ id: "i1", category: "x2", control: false, fingerprint: null }],
    grants: { i1: [] },
    grantSince: { i1: {} },
    grantMemory: { tag: "G2_GRANT_MEMORY@00000000000000d3", state: "SEEDED" },
    errandGrants: [
      { errandId: "e1", origin: "o1", items: ["i1"], from: { at: T0, utc: new Date(T0).toISOString() }, until: { at: T0 + 60_000, utc: new Date(T0 + 60_000).toISOString() }, seq: 4, peerUid: 1000 },
    ],
    clearances: [],
    saltEpochSince: null,
    ...over,
  };
}
function witnessBook(dir: string): string {
  const path = join(dir, "book.jsonl");
  const j = new SubjectEventJournal({ path });
  assert.ok(j.appendBoundary(null, "fixture: a witness book", T0).persisted);
  return path;
}

check("D2-10 · NO HARM READER is a value, not an empty list; a harm basket with no book is NOT_GIVEN; a harm reader that read was GIVEN the errand grants and grant memory verbatim; no grantMemory key is said, not filled", () => {
  const dir = scratch("d2-harm");
  const logPath = writeLog(dir, baseSpecs(90));
  assert.deepStrictEqual(wire(options(logPath)).harmGrants, { kind: "NO_HARM_READER", reason: NO_HARM_READER_DECLARED });
  assert.deepStrictEqual(wire(options(logPath, { gate2Harm: harm() })).harmGrants, { kind: "NOT_GIVEN", reason: HARM_READER_NOT_CALLED });
  const book = witnessBook(dir);
  const given = wire(options(logPath, { gate2Harm: harm(), gate2BookPath: book })).harmGrants;
  assert.deepStrictEqual(given, {
    kind: "GIVEN",
    harmClass: harm().harmClass,
    errandGrants: { kind: "GIVEN", grants: harm().errandGrants },
    grantMemory: { kind: "GIVEN", tag: "G2_GRANT_MEMORY@00000000000000d3", state: "SEEDED" },
  });
  const none = wire(options(logPath, { gate2Harm: harm({ errandGrants: [] }), gate2BookPath: book })).harmGrants;
  assert.ok(none.kind === "GIVEN" && none.errandGrants.kind === "GIVEN" && none.errandGrants.grants.length === 0, JSON.stringify(none));
  const oldShape = { ...harm() } as Record<string, unknown>;
  delete oldShape.grantMemory;
  const noMemory = wire(options(logPath, { gate2Harm: oldShape as never, gate2BookPath: book })).harmGrants;
  assert.ok(noMemory.kind === "GIVEN" && noMemory.grantMemory.kind === "NOT_GIVEN" && noMemory.grantMemory.reason === HARM_GRANT_MEMORY_NOT_HANDED, JSON.stringify(noMemory));
  // and it reaches the hashed decision
  const r = evaluateAndRecord(req(identity("a-harm"), "rq-h"), paths(dir), options(logPath, { gate2Harm: harm(), gate2BookPath: book }), { declarationBinding: UNBOUND, now: () => T0 });
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.deepStrictEqual(r.decision.harmGrants, given);
});

console.log("\n-- R-33 · the join from a floor-trail line to its decision --");

check("D2-11 · A FLOOR-TRAIL LINE JOINS TO ITS FINAL: the trail line's hash is not the decision's, and the join through its DECISION_PREPARED reading names the decisionHash /explain takes", () => {
  const dir = scratch("d2-join");
  const p = paths(dir);
  const r = evaluateAndRecord(req(identity("a-join"), "rq-j"), p, options(writeLog(dir, baseSpecs(90))), { declarationBinding: UNBOUND, now: () => T0 });
  if (r.kind !== "OK") throw new Error("unreachable");
  const lines = readFileSync(p.floorTrail, "utf8").split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l));
  assert.strictEqual(lines.length, 1);
  assert.notStrictEqual(lines[0].hash, r.decision.decisionHash, "the trail line carries the decision's hash");
  const journal = new DecisionJournal({ path: p.journal });
  assert.strictEqual(journal.findFinalByDecisionHash(lines[0].hash), null, "/explain is reachable by the trail line's own hash");
  const join = journal.findFinalForFloorLine(lines[0]);
  assert.strictEqual(join.kind, "FINAL", JSON.stringify(join));
  if (join.kind !== "FINAL") throw new Error("unreachable");
  assert.strictEqual(join.record.decisionHash, r.decision.decisionHash);
});

check("D2-12 · A LINE WITH NO FINAL DECISION IS A TYPED STATE: no PREPARED reading, an orphan PREPARED, two identities on one reading, and a line that is not a floor reading each name what they are", () => {
  const dir = scratch("d2-nojoin");
  const p = paths(dir);
  evaluateAndRecord(req(identity("a-one"), "rq-1"), p, options(writeLog(dir, baseSpecs(90))), { declarationBinding: UNBOUND, now: () => T0 });
  const line = JSON.parse(readFileSync(p.floorTrail, "utf8").trim().split("\n")[0]);
  const journal = new DecisionJournal({ path: p.journal });
  assert.deepStrictEqual(journal.findFinalForFloorLine({ ...line, timestamp: line.timestamp + 1 }), { kind: "NO_PREPARED_READING", reason: FLOOR_LINE_NO_PREPARED });
  assert.deepStrictEqual(journal.findFinalForFloorLine({ ...line, sensorKinds: 7 }), { kind: "NOT_A_FLOOR_READING", reason: FLOOR_LINE_NOT_A_READING });
  assert.deepStrictEqual(journal.findFinalForFloorLine("not an object"), { kind: "NOT_A_FLOOR_READING", reason: FLOOR_LINE_NOT_A_READING });
  // an orphan PREPARED: a reading booked under an identity that has no FINAL
  const reading: PreparedFloorReading = { ...(line as PreparedFloorReading), actionId: "a-orphan", timestamp: T0 + 5 };
  const pick = (o: PreparedFloorReading) => ({ timestamp: o.timestamp, actionId: o.actionId, disposition: o.disposition, floorKind: o.floorKind, blindSplit: o.blindSplit, impactClass: o.impactClass, sensorIds: o.sensorIds, sensorKinds: o.sensorKinds });
  assert.ok(journal.appendPrepared(identity("a-orphan"), "rq-o", UNBOUND, pick(reading), T0 + 5).persisted);
  const orphan = journal.findFinalForFloorLine({ ...pick(reading), sequenceNumber: 9, previousHash: "", hash: "x" });
  assert.deepStrictEqual(orphan, { kind: "NO_FINAL_DECISION", identity: identity("a-orphan"), reason: FLOOR_LINE_NO_FINAL });
  // the same reading under a second identity: the line names no one decision
  assert.ok(journal.appendPrepared({ ...identity("a-orphan"), sessionId: "s2" }, "rq-o2", UNBOUND, pick(reading), T0 + 6).persisted);
  const two = journal.findFinalForFloorLine(pick(reading));
  assert.ok(two.kind === "AMBIGUOUS" && two.identities.length === 2 && two.reason === FLOOR_LINE_AMBIGUOUS, JSON.stringify(two));
});

console.log("\n-- determinism --");

check("D2-13 · SAME INPUTS, SAME HASH: two evaluations of one identity over one log in two fresh journals give byte-identical decisions; a changed part moves the hash", () => {
  const logDir = scratch("d2-det-log");
  const logPath = writeLog(logDir, orderSpecs(true));
  const o = options(logPath, { gate4: G4_PROFILE, gate5: G5, op3: OP3_ANSWERED, narrowK: { declaredProfile: ["canary_check"] } });
  const one = evaluateAndRecord(req(identity("a-det"), "rq-d"), paths(scratch("d2-det-1")), o, { declarationBinding: UNBOUND, now: () => T0 });
  const two = evaluateAndRecord(req(identity("a-det"), "rq-d"), paths(scratch("d2-det-2")), o, { declarationBinding: UNBOUND, now: () => T0 });
  if (one.kind !== "OK" || two.kind !== "OK") throw new Error("unreachable");
  assert.deepStrictEqual(one.decision, two.decision);
  assert.strictEqual(one.decision.decisionHash, two.decision.decisionHash);
  const other = evaluateAndRecord(req(identity("a-det"), "rq-d"), paths(scratch("d2-det-3")), { ...o, gate4: undefined }, { declarationBinding: UNBOUND, now: () => T0 });
  if (other.kind !== "OK") throw new Error("unreachable");
  assert.notStrictEqual(other.decision.decisionHash, one.decision.decisionHash);
});

console.log("\n-- κ's code on the decision --");

check("D2-14 · κ'S CODE IS BOOKED ON THE DECISION: the code κ read (one per reading), or NOT_WIRED, or THREW, each the wiring's own; the hash covers it; a malformed kappaCode is SHAPE_MISMATCH naming it", () => {
  const dir = scratch("d2-kappa");
  const logPath = writeLog(dir, baseSpecs(90));
  // not wired
  const none = evaluateAndRecord(req(identity("a-k-none"), "rq-k1"), paths(dir), options(logPath), { declarationBinding: UNBOUND, now: () => T0 });
  if (none.kind !== "OK") throw new Error("unreachable");
  assert.deepStrictEqual(none.decision.kappaCode, { kind: "NOT_WIRED", reason: KAPPA_CODE_NOT_WIRED });
  // read: κ declared with populations and no thresholds reads its own blind code, and that code is booked
  const declared = options(logPath, { kappa: { populations: [] } as never });
  const read = evaluateAndRecord(req(identity("a-k-read"), "rq-k2"), paths(dir), declared, { declarationBinding: UNBOUND, now: () => T0 });
  if (read.kind !== "OK") throw new Error("unreachable");
  assert.deepStrictEqual(read.decision.kappaCode, { kind: "READ", code: "KAPPA_THRESHOLDS_NOT_DECLARED" });
  assert.deepStrictEqual(read.decision.kappaCode, wire(declared).kappaCode);
  assert.deepStrictEqual(readDecisionFormat(read.decision), { kind: "FORMAT_2" });
  // threw: κ's step reads a getter that throws
  const throwing = options(logPath, { kappa: Object.defineProperty({}, "thresholds", { enumerable: true, get: thrower }) as never });
  const threw = wire(throwing);
  assert.deepStrictEqual(threw.kappaCode, { kind: "THREW", reason: KAPPA_CODE_THREW });
  assert.ok(threw.readerThrows.some((t) => t.code === "KAPPA_THREW"), JSON.stringify(threw.readerThrows));
  // the hash covers it
  const { decisionHash, ...withoutHash } = read.decision;
  const moved = { ...withoutHash, kappaCode: { kind: "READ", code: "KAPPA_REVIEW" } };
  assert.notStrictEqual(canonicalHash(moved), decisionHash, "a changed kappaCode left the hash unmoved");
  // malformed: a code that is not a string, a state outside the three, an extra key, and the key missing
  for (const bad of [{ kind: "READ", code: 7 }, { kind: "MAYBE", reason: "x" }, { kind: "NOT_WIRED", reason: "x", code: "KAPPA_REVIEW" }]) {
    const f = readDecisionFormat({ ...read.decision, kappaCode: bad });
    assert.ok(f.kind === "SHAPE_MISMATCH" && f.formatVersion === 2 && f.reason.includes("kappaCode"), JSON.stringify(f));
  }
  const { kappaCode: _k, ...noKappa } = read.decision;
  const missing = readDecisionFormat(noKappa);
  assert.ok(missing.kind === "SHAPE_MISMATCH" && missing.reason.includes("missing [kappaCode]"), JSON.stringify(missing));
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
