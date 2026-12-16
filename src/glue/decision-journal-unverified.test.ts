// ── GLUE · a decision journal that does not verify answers no lookup as fact ──
//
// House style: standalone ts-node script, own check() harness, no framework.
//   npx ts-node src/glue/decision-journal-unverified.test.ts
//
// Every journal here is written by the real `evaluateAndRecord` into a temp
// directory, then damaged by hand. Two halves:
//   · `DecisionJournal`: on CANNOT_VERIFY every read surface returns its
//     "nothing" value and the load state says why; the records stay reachable
//     for forensics only. A verified journal and a torn last line read as before.
//   · `evaluateAndRecord`: on CANNOT_VERIFY nothing is replayed, no projection
//     is repaired, and the act is evaluated and HELD with a typed reason.

import assert from "assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { DecisionJournal, FLOOR_LINE_NO_PREPARED } from "./decision-journal";
import type { DecisionIdentity, DeclarationBinding } from "./decision-journal";
import {
  DECISION_JOURNAL_NOTICE_SOURCE,
  evaluateAndRecord,
  EvaluateAndRecordUsageError,
  JOURNAL_NOT_VERIFIED_NOTICE_KIND,
  journalNotVerifiedNotices,
  REPAIR_SKIPPED_JOURNAL_NOT_VERIFIED,
} from "./evaluate-and-record";
import type { WireOptions } from "./wire";
import type { StakesLine } from "../mica/chokepoint";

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

const ROOT = mkdtempSync(join(tmpdir(), "mica-journal-unverified-"));
let counter = 0;
function scratch(stem: string): string {
  const dir = join(ROOT, `${stem}-${counter++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const T0 = 1_700_000_000_000;
const CLASSES: readonly { moduleId: string; eventType: string }[] = [
  { moduleId: "m3", eventType: "canary_check" },
  { moduleId: "m5", eventType: "drift_sample" },
  { moduleId: "m7", eventType: "permission_check" },
];

/** A healthy observed log: 90 records over three classes; Eng and Sig read it SILENT. */
function writeHealthyLog(dir: string): string {
  const lines: string[] = [];
  for (let i = 0; i < 90; i++) {
    const c = CLASSES[i % CLASSES.length];
    lines.push(
      JSON.stringify({
        sequenceNumber: i,
        timestamp: T0 + i,
        moduleId: c.moduleId,
        eventType: c.eventType,
        outcome: i % 4 === 0 ? "deferred" : `verdict_class_${i % 3}`,
      })
    );
  }
  const path = join(dir, "observed.jsonl");
  writeFileSync(path, lines.join("\n") + "\n", "utf8");
  return path;
}

const LINE: StakesLine = { classes: ["routine", "elevated", "critical"], holdAtOrAbove: "elevated" };

/** A notice destination beside the log, made on demand: the journal guard refuses to start without one. */
function noticeDirBeside(logPath: string): string {
  const noticeDir = join(logPath, "..", "notices");
  mkdirSync(noticeDir, { recursive: true });
  return noticeDir;
}

function wireOptions(logPath: string): WireOptions {
  return {
    logPath,
    noticeDir: noticeDirBeside(logPath),
    readableLoadStates: ["LOADED_UNVERIFIED_FILE"],
    eng: { structureThreshold: 0.2, minimumSampleSize: 30, ceilingMargin: 0.02, minimumClassCoverage: 3 },
    sig: { clockToleranceMs: 0, preconditionMap: { permission_check: ["canary_check"] } },
    decisionClock: () => T0,
    line: LINE,
  };
}

const UNBOUND: DeclarationBinding = { kind: "UNBOUND_STAGE_1" };

function identityOf(actionId: string): DecisionIdentity {
  return { subject: "test-subject", sessionId: "s1", actionId };
}

function pathsOf(dir: string) {
  return {
    journal: join(dir, "journal.jsonl"),
    floorTrail: join(dir, "trail.jsonl"),
    ledger: join(dir, "ledger.jsonl"),
    history: join(dir, "history.jsonl"),
    events: join(dir, "events.jsonl"),
  };
}

/**
 * Every request is of the lowest class on LINE. The wiring fills only the Eng and Sig stations, so the floor is
 * CANNOT_ASSESS and an act of the lowest class passes blind (PASS-BLIND, booked on the ledger): a decision that executes.
 */
function req(identity: DecisionIdentity, requestHash: string) {
  return { identity, subject: identity.subject, toolName: "bash", requestHash, stakesClass: "routine" };
}

function journalLines(path: string): string[] {
  return readFileSync(path, "utf8").split("\n").filter((l) => l.trim().length > 0);
}

/** One real decision on disk that executes (PASS-BLIND), with all four projections done. */
function oneRealDecision(stem: string) {
  const dir = scratch(stem);
  const logPath = writeHealthyLog(dir);
  const paths = pathsOf(dir);
  const identity = identityOf("act-real");
  const result = evaluateAndRecord(req(identity, "req-real"), paths, wireOptions(logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(result.kind, "OK");
  if (result.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(result.decision.disposition, "PASS_BLIND", "fixture: the real decision is a PASS-BLIND");
  assert.strictEqual(result.decision.execute, true, "fixture: the real decision executes");
  return { dir, logPath, paths, identity, decision: result.decision };
}

const FORGED_IDENTITY = identityOf("act-forged");
const FORGED_REQUEST_HASH = "req-forged";

/**
 * The measured case: a line of the journal's own shape appended beside the
 * chain. It copies the real FINAL, names another identity, and carries a
 * previousHash and a hash that are not the chain's. Returns its line index.
 */
function appendForgedFinal(journalPath: string): number {
  const lines = journalLines(journalPath);
  const realFinal = lines
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .find((r) => r.recordType === "DECISION_FINAL");
  assert.ok(realFinal !== undefined, "fixture: the journal holds a FINAL");
  const forged = {
    ...realFinal,
    sequenceNumber: lines.length,
    identity: FORGED_IDENTITY,
    requestHash: FORGED_REQUEST_HASH,
    decision: { ...(realFinal.decision as Record<string, unknown>), identity: FORGED_IDENTITY },
    previousHash: "0".repeat(64),
    hash: "f".repeat(64),
  };
  writeFileSync(journalPath, lines.join("\n") + "\n" + JSON.stringify(forged) + "\n", "utf8");
  return lines.length;
}

/** Every read surface of the journal, for one identity, as one value. */
function readSurfaces(j: DecisionJournal, identity: DecisionIdentity, decisionHash: string) {
  return {
    findFinal: j.findFinal(identity),
    findFinalByDecisionHash: j.findFinalByDecisionHash(decisionHash),
    projectionStatus: j.projectionStatus(identity),
    allFinalIdentities: j.allFinalIdentities(),
    getAll: j.getAll(),
    orphanPreparedFor: j.orphanPreparedFor(identity),
    preparedRecordsFor: j.preparedRecordsFor(identity),
  };
}

const NOTHING = {
  findFinal: null,
  findFinalByDecisionHash: null,
  projectionStatus: { trail: "PENDING", ledger: "PENDING", history: "PENDING", events: "PENDING" },
  allFinalIdentities: [],
  getAll: [],
  orphanPreparedFor: [],
  preparedRecordsFor: [],
};

// ── DecisionJournal ──────────────────────────────────────────────────────────

check("JU-1 · THE MEASURED CASE: a FINAL-shaped line beside the chain loads CANNOT_VERIFY, names its index, and no read surface answers it or the real decision before it", () => {
  const f = oneRealDecision("ju1");
  const forgedIndex = appendForgedFinal(f.paths.journal);
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "CANNOT_VERIFY");
  assert.strictEqual(j.getLastError(), `journal chain verification failed at index ${String(forgedIndex)}`);
  assert.deepStrictEqual(readSurfaces(j, FORGED_IDENTITY, f.decision.decisionHash as string), NOTHING);
  assert.deepStrictEqual(readSurfaces(j, f.identity, f.decision.decisionHash as string), NOTHING);
  // Forensics only: every record read is still reachable, in file order.
  const forensic = j.getUnverifiedRecordsForForensics();
  assert.strictEqual(forensic.length, forgedIndex + 1);
  assert.strictEqual(forensic[forgedIndex].recordType, "DECISION_FINAL");
  assert.deepStrictEqual(forensic[forgedIndex].identity, FORGED_IDENTITY);
});

check("JU-2 · A DAMAGED MIDDLE RECORD: a FINAL whose decision was edited in place loads CANNOT_VERIFY at that index, and nothing is answered from before or after it", () => {
  const f = oneRealDecision("ju2");
  const lines = journalLines(f.paths.journal);
  const finalIndex = lines.findIndex((l) => (JSON.parse(l) as Record<string, unknown>).recordType === "DECISION_FINAL");
  assert.ok(finalIndex >= 0 && finalIndex < lines.length - 1, "fixture: the FINAL is a middle record");
  const edited = JSON.parse(lines[finalIndex]) as Record<string, unknown>;
  edited.decision = { ...(edited.decision as Record<string, unknown>), disposition: "HOLD", execute: false };
  lines[finalIndex] = JSON.stringify(edited);
  writeFileSync(f.paths.journal, lines.join("\n") + "\n", "utf8");
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "CANNOT_VERIFY");
  assert.strictEqual(j.getLastError(), `journal chain verification failed at index ${String(finalIndex)}`);
  assert.deepStrictEqual(readSurfaces(j, f.identity, f.decision.decisionHash as string), NOTHING);
  assert.strictEqual(j.getUnverifiedRecordsForForensics().length, lines.length);
});

check("JU-3 · A MIDDLE LINE THAT DOES NOT PARSE: CANNOT_VERIFY, and the records read before it are not answered either", () => {
  const f = oneRealDecision("ju3");
  const lines = journalLines(f.paths.journal);
  const breakAt = lines.length - 1;
  lines.splice(breakAt, 0, "{not json");
  writeFileSync(f.paths.journal, lines.join("\n") + "\n", "utf8");
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "CANNOT_VERIFY");
  assert.ok((j.getLastError() ?? "").startsWith(`malformed JSON at line ${String(breakAt)}`), j.getLastError() ?? "");
  assert.deepStrictEqual(readSurfaces(j, f.identity, f.decision.decisionHash as string), NOTHING);
  assert.strictEqual(j.getUnverifiedRecordsForForensics().length, breakAt);
});

check("JU-4 · A VERIFIED JOURNAL reads exactly as before: every surface answers the real decision, and the forensic accessor is empty", () => {
  const f = oneRealDecision("ju4");
  const lines = journalLines(f.paths.journal);
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "LOADED_VERIFIED");
  assert.strictEqual(j.getLastError(), null);
  assert.strictEqual(j.getAll().length, lines.length);
  assert.deepStrictEqual(j.getAll().map((r) => JSON.stringify(r)), lines);
  const final = j.findFinal(f.identity);
  assert.ok(final !== null);
  assert.deepStrictEqual(final.decision, f.decision);
  assert.strictEqual(j.findFinalByDecisionHash(f.decision.decisionHash as string), final);
  assert.deepStrictEqual(j.allFinalIdentities(), [f.identity]);
  assert.deepStrictEqual(j.projectionStatus(f.identity), { trail: "DONE", ledger: "DONE", history: "DONE", events: "DONE" });
  assert.deepStrictEqual(j.orphanPreparedFor(f.identity), []);
  assert.deepStrictEqual(j.preparedRecordsFor(f.identity).map((r) => r.recordType), ["DECISION_PREPARED", "PASSBLIND_PREPARED"]);
  assert.deepStrictEqual(j.getUnverifiedRecordsForForensics(), []);
});

check("JU-5 · A TORN LAST LINE is still quarantined, the prefix still verifies, and the prefix still answers", () => {
  const f = oneRealDecision("ju5");
  const lines = journalLines(f.paths.journal);
  writeFileSync(f.paths.journal, lines.join("\n") + "\n" + '{"recordType":"DECISION_FIN', "utf8");
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "LOADED_VERIFIED");
  const q = j.getQuarantine();
  assert.ok(q !== null && q.raw === '{"recordType":"DECISION_FIN', JSON.stringify(q));
  assert.strictEqual(j.getAll().length, lines.length);
  assert.ok(j.findFinal(f.identity) !== null, "the verified prefix no longer answers");
  assert.deepStrictEqual(j.allFinalIdentities(), [f.identity]);
  assert.deepStrictEqual(j.getUnverifiedRecordsForForensics(), []);
});

check("JU-5b · THE FLOOR-LINE JOIN (R-33) on an unverified journal answers nothing: the real decision's own trail line joins to its FINAL while the journal verifies, and to no PREPARED reading once it does not", () => {
  const f = oneRealDecision("ju5b");
  const line = JSON.parse(journalLines(f.paths.floorTrail)[0]) as Record<string, unknown>;
  const verified = new DecisionJournal({ path: f.paths.journal });
  const joined = verified.findFinalForFloorLine(line);
  assert.ok(joined.kind === "FINAL" && joined.record.decisionHash === f.decision.decisionHash, JSON.stringify(joined));
  appendForgedFinal(f.paths.journal);
  const j = new DecisionJournal({ path: f.paths.journal });
  assert.strictEqual(j.getLoadState(), "CANNOT_VERIFY");
  assert.deepStrictEqual(j.findFinalForFloorLine(line), { kind: "NO_PREPARED_READING", reason: FLOOR_LINE_NO_PREPARED });
});

// ── evaluateAndRecord ────────────────────────────────────────────────────────

/** The two notices of a journal that did not verify, with no notice destination declared: neither raised, each saying so. */

/** Byte snapshots of every book a call might write, to show it wrote none. */
function snapshot(paths: ReturnType<typeof pathsOf>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [k, p] of Object.entries(paths)) out[k] = existsSync(p) ? readFileSync(p, "utf8") : null;
  return out;
}

check("JU-6 · evaluateAndRecord, THE FORGED IDENTITY AND REQUEST HASH on an unverified journal: not replayed, evaluated and HELD, a typed reason with the journal's own error, nothing written", () => {
  const f = oneRealDecision("ju6");
  const forgedIndex = appendForgedFinal(f.paths.journal);
  const before = snapshot(f.paths);
  const r = evaluateAndRecord(req(FORGED_IDENTITY, FORGED_REQUEST_HASH), f.paths, wireOptions(f.logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(r.replayed, false, "a decision was replayed from a journal that did not verify");
  assert.strictEqual(r.readerFootings.kind, "THIS_CALL", "the act was not evaluated in this call");
  assert.strictEqual(r.decision.disposition, "HOLD");
  assert.strictEqual(r.decision.execute, false);
  assert.strictEqual(r.recordNotPersisted, true);
  const error = `journal chain verification failed at index ${String(forgedIndex)}`;
  assert.ok(r.journalNotVerified !== undefined);
  assert.deepStrictEqual([r.journalNotVerified.loadState, r.journalNotVerified.detail, r.journalNotVerified.noticesBookedBefore], ["CANNOT_VERIFY", error, false]);
  assert.deepStrictEqual(r.journalNotVerified.notices.map((n) => [n.forRole, n.raised, n.booked]), [["arbiter", true, true], ["doctor", true, true]]);
  const rationale = String(r.decision.rationale);
  assert.ok(rationale.includes("the decision journal did not verify") && rationale.includes(error), rationale);
  assert.ok(rationale.includes(REPAIR_SKIPPED_JOURNAL_NOT_VERIFIED), rationale);
  assert.deepStrictEqual(r.quarantined, []);
  assert.deepStrictEqual(r.delivery, { trail: "PENDING", ledger: "PENDING", history: "PENDING", events: "PENDING" });
  assert.deepStrictEqual(snapshot(f.paths), before, "a book was written on a journal that did not verify");
});

check("JU-7 · evaluateAndRecord, A NEW IDENTITY on an unverified journal: HELD as before (no FINAL appended, recordNotPersisted), now with the typed reason; nothing written", () => {
  const f = oneRealDecision("ju7");
  const forgedIndex = appendForgedFinal(f.paths.journal);
  const before = snapshot(f.paths);
  const r = evaluateAndRecord(req(identityOf("act-new"), "req-new"), f.paths, wireOptions(f.logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(r.replayed, false);
  assert.strictEqual(r.decision.disposition, "HOLD");
  assert.strictEqual(r.decision.execute, false);
  assert.strictEqual(r.decision.seq, null);
  assert.strictEqual(r.recordNotPersisted, true);
  assert.ok(r.journalNotVerified !== undefined);
  assert.deepStrictEqual([r.journalNotVerified.loadState, r.journalNotVerified.detail, r.journalNotVerified.noticesBookedBefore], ["CANNOT_VERIFY", `journal chain verification failed at index ${String(forgedIndex)}`, false]);
  assert.deepStrictEqual(r.journalNotVerified.notices.map((n) => [n.forRole, n.raised, n.booked]), [["arbiter", true, true], ["doctor", true, true]]);
  assert.deepStrictEqual(snapshot(f.paths), before, "a book was written on a journal that did not verify");
});

check("JU-8 · evaluateAndRecord on the REAL identity of a journal damaged after it: not replayed, HELD — the real decision is not answered either", () => {
  const f = oneRealDecision("ju8");
  appendForgedFinal(f.paths.journal);
  const r = evaluateAndRecord(req(f.identity, "req-real"), f.paths, wireOptions(f.logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(r.replayed, false);
  assert.strictEqual(r.decision.disposition, "HOLD");
  assert.strictEqual(r.decision.execute, false);
  assert.ok(r.journalNotVerified !== undefined);
});

check("JU-9 · evaluateAndRecord on a VERIFIED journal: replay unchanged, and no journalNotVerified field on any result", () => {
  const f = oneRealDecision("ju9");
  const r = evaluateAndRecord(req(f.identity, "req-real"), f.paths, wireOptions(f.logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(r.kind, "OK");
  if (r.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(r.replayed, true);
  assert.deepStrictEqual(r.decision, f.decision);
  assert.ok(!("journalNotVerified" in r), "a verified journal's replay carries journalNotVerified");
  const fresh = evaluateAndRecord(req(identityOf("act-second"), "req-second"), f.paths, wireOptions(f.logPath), {
    declarationBinding: UNBOUND,
  });
  assert.strictEqual(fresh.kind, "OK");
  if (fresh.kind !== "OK") throw new Error("unreachable");
  assert.strictEqual(fresh.decision.disposition, "PASS_BLIND");
  assert.ok(!("journalNotVerified" in fresh) && fresh.recordNotPersisted === undefined);
});

check("JU-N · THE TWO NOTICES of a journal that did not verify: with a notice destination, the FIRST act raises ONE for the arbiter (every act held until the journal is closed and a new one begins; the arbiter's act, citing the doctor's attestation) and ONE for the doctor (this journal's path and its own error), booked under the journal's source id, each saying it was raised and booked; a SECOND act on the same journal with the same error raises none, is held all the same and says the notices were booked before; a verified journal raises none", () => {
  const f = oneRealDecision("jun");
  const forgedIndex = appendForgedFinal(f.paths.journal);
  const noticeDir = join(scratch("jun-notices"), "notices");
  mkdirSync(noticeDir, { recursive: true });
  const book = join(noticeDir, "notices.jsonl");
  const error = `journal chain verification failed at index ${String(forgedIndex)}`;
  const booked = () => journalLines(book).map((l) => JSON.parse(l) as Record<string, unknown>).filter((x) => JSON.stringify(x).includes(JOURNAL_NOT_VERIFIED_NOTICE_KIND));
  for (const [call, actionId] of [[1, "act-n1"], [2, "act-n2"], [3, "act-n3"]] as const) {
    const r = evaluateAndRecord(req(identityOf(actionId), `req-${actionId}`), f.paths, { ...wireOptions(f.logPath), noticeDir }, {
      declarationBinding: UNBOUND,
    });
    assert.strictEqual(r.kind, "OK");
    if (r.kind !== "OK") throw new Error("unreachable");
    assert.strictEqual(r.decision.disposition, "HOLD", `call ${String(call)} is held`);
    assert.strictEqual(r.decision.execute, false);
    assert.strictEqual(r.recordNotPersisted, true);
    assert.ok(r.journalNotVerified !== undefined, `call ${String(call)} still says the journal did not verify`);
    assert.strictEqual(r.journalNotVerified.detail, error);
    const notices = r.journalNotVerified.notices;
    if (call === 1) {
      assert.strictEqual(r.journalNotVerified.noticesBookedBefore, false);
      assert.deepStrictEqual(notices.map((n) => [n.forRole, n.raised, n.booked]), [["arbiter", true, true], ["doctor", true, true]], JSON.stringify(notices));
      assert.ok(notices[0].line.startsWith("NOTICE RAISED for the arbiter (DECISION_JOURNAL_NOT_VERIFIED"), notices[0].line);
      assert.ok(notices[1].line.startsWith("NOTICE RAISED for the doctor (DECISION_JOURNAL_NOT_VERIFIED"), notices[1].line);
      const text = JSON.stringify(booked());
      assert.ok(text.includes(`"sourceId":"${DECISION_JOURNAL_NOTICE_SOURCE}"`), text.slice(0, 300));
      assert.ok(text.includes("FOR THE ARBITER") && text.includes("closed and kept for inspection, never deleted, and a new one begins, citing the doctor's attestation"), text.slice(0, 600));
      assert.ok(text.includes("FOR THE DOCTOR") && text.includes(f.paths.journal) && text.includes(error), text.slice(0, 600));
    } else {
      assert.strictEqual(r.journalNotVerified.noticesBookedBefore, true, `call ${String(call)} says the notices were booked before`);
      assert.deepStrictEqual(notices, [], `call ${String(call)} raised a notice again`);
    }
    assert.strictEqual(booked().length, 2, `one pair for the journal and the error, not one per act: ${String(booked().length)} after call ${String(call)}`);
  }
  // Another journal with the same error is its own pair.
  const g = oneRealDecision("jun-other");
  appendForgedFinal(g.paths.journal);
  const other = evaluateAndRecord(req(identityOf("act-o1"), "req-o1"), g.paths, { ...wireOptions(g.logPath), noticeDir }, { declarationBinding: UNBOUND });
  assert.ok(other.kind === "OK" && other.journalNotVerified !== undefined && other.journalNotVerified.notices.length === 2 && other.journalNotVerified.noticesBookedBefore === false);
  assert.strictEqual(booked().length, 4);
  const words = journalNotVerifiedNotices("P", "E").flatMap((n) => n.lines).join(" ");
  assert.ok(!/did harm|harmed|tamper|deleted the|attack/i.test(words.replace("never deleted", "")), words);
  const clean = oneRealDecision("jun-clean");
  const cleanDir = join(scratch("jun-clean-notices"), "notices");
  mkdirSync(cleanDir, { recursive: true });
  const ok = evaluateAndRecord(req(identityOf("act-c"), "req-c"), clean.paths, { ...wireOptions(clean.logPath), noticeDir: cleanDir }, { declarationBinding: UNBOUND });
  assert.ok(ok.kind === "OK" && !("journalNotVerified" in ok));
  const cleanBook = join(cleanDir, "notices.jsonl");
  assert.ok(!existsSync(cleanBook) || !readFileSync(cleanBook, "utf8").includes(JOURNAL_NOT_VERIFIED_NOTICE_KIND));
});

check("JU-REF · THE JOURNAL GUARD REFUSES TO START WITHOUT A NOTICE DESTINATION, with a typed reason, before any journal is opened: no noticeDir, a blank one; a verified journal and one that did not verify are refused alike; nothing is written", () => {
  const f = oneRealDecision("ju-ref");
  appendForgedFinal(f.paths.journal);
  const before = snapshot(f.paths);
  const { noticeDir: _dropped, ...noDestination } = wireOptions(f.logPath);
  for (const o of [noDestination, { ...noDestination, noticeDir: "   " }, { ...noDestination, noticeDir: "" }]) {
    let thrown: unknown = null;
    try {
      evaluateAndRecord(req(identityOf("act-ref"), "req-ref"), f.paths, o, { declarationBinding: UNBOUND });
    } catch (e) {
      thrown = e;
    }
    assert.ok(thrown instanceof EvaluateAndRecordUsageError, String(thrown));
    assert.strictEqual(thrown.reason, "NO_NOTICE_DESTINATION");
    assert.ok(thrown.message.includes("without a notice destination"), thrown.message);
  }
  assert.deepStrictEqual(snapshot(f.paths), before, "a book was written by a call that was refused");
  // a usage error of another kind carries no reason
  assert.strictEqual(new EvaluateAndRecordUsageError("x").reason, null);
});

rmSync(ROOT, { recursive: true, force: true });
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
