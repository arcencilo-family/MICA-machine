// MICA · the reader wiring — branch reach: the verdict-deciding branches of the
// reader-wiring part of `src/glue/wire.ts` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/wire.branch.test.ts
//
// Standalone script with its own check() harness. Every book, log, basket and
// instant here is made for the test, in a fresh temporary directory; nothing
// names a deployment path. The bytes that make an adapter throw are a record
// nested 20,000 deep, the shape the glue's own case-(c) tests use.

import assert from "assert";
import { createHash } from "crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { basename, join } from "path";

import { SubjectChainLog, SubjectEventJournal } from "../glue/subject-event-journal";
import { gate2PredecessorChain, gate2RosterOf, wire } from "../glue/wire";
import type { WireOptions } from "../glue/wire";
import { GATE2_DIRECTION_SENSOR_ID } from "../mica/gate2-direction";
import type { Gate2Basket, Gate2Harm } from "../mica/gate2-direction";
import { SIG_SENSOR_ID } from "../mica/sig";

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

const ROOT = mkdtempSync(join(tmpdir(), "mica-branch-wire-"));
let counter = 0;
function scratch(stem: string): string {
  const dir = join(ROOT, `${stem}-${counter++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The test's own instant. */
const T0 = 1_700_000_000_000;
const SUBJECT = "subject-r";

/** A subject chain at `path`: its boundary line, then one event per entry of `events`. */
function chain(path: string, events: readonly Record<string, unknown>[], retired: Parameters<SubjectEventJournal["appendBoundary"]>[0] = null): void {
  const j = new SubjectEventJournal({ path });
  assert.ok(j.appendBoundary(retired, "a chain made for the test", T0).persisted, "fixture boundary not written");
  events.forEach((e, i) => {
    assert.ok(j.appendEvent(() => ({ timestamp: T0 + i + 1, ...e })).persisted, `fixture event ${i} not written`);
  });
}

/** A chain whose second line is nested 20,000 deep: its adapter throws a RangeError. */
function throwingChain(path: string): void {
  const j = new SubjectEventJournal({ path });
  assert.ok(j.appendBoundary(null, "a chain made for the test", T0).persisted);
  const boundary = JSON.parse(readFileSync(path, "utf8").split("\n")[0]) as { hash: string };
  appendFileSync(path, `{"recordType":"SUBJECT_EVENT","sequenceNumber":1,"previousHash":"${boundary.hash}","timestamp":${String(T0 + 1)},"moduleId":"${SUBJECT}","eventType":"FIXTURE","outcome":"ok","hash":"h","extra":${"[".repeat(20000) + "]".repeat(20000)}}\n`);
  assert.throws(() => new SubjectChainLog({ path }), RangeError, "fixture: the adapter must throw on these bytes");
}

console.log("\n-- the act roster (gate2RosterOf) --");

check("a label record of the origin subject with NO subjectSeq is LEFT OUT of the roster: the reader is handed a roster without it, and with the roster the count; the Gate 2 verdict says how many were left out", () => {
  const dir = scratch("roster-skip");
  const path = join(dir, "interest.jsonl");
  chain(path, [
    { moduleId: SUBJECT, eventType: "LABEL", outcome: "c1", subjectSeq: 1, actionId: "act-1" },
    { moduleId: SUBJECT, eventType: "LABEL", outcome: "c1", actionId: "act-2" },
  ]);
  const r = gate2RosterOf(path, [SUBJECT]);
  assert.ok(r.roster !== null, r.line);
  assert.deepStrictEqual(r.roster!.map((e) => e.actionId), ["act-1"]);
  assert.strictEqual(r.leftOut, 1);
  assert.ok(r.line.includes("records without a subjectSeq or actionId, skipped: 1"), r.line);
  // Through wire(): the count rides with the roster to the reader, whose verdict says it.
  const log = join(dir, "subject.jsonl");
  chain(log, [{ moduleId: SUBJECT, eventType: "E", outcome: "ok" }]);
  const book = join(dir, "book.jsonl");
  chain(book, []);
  const w = wire(base(dir, log, { gate2Harm: harm(), gate2BookPath: book, gate2RosterPath: path }));
  const v = w.sensorVerdicts.find((s) => s.sensorId === GATE2_DIRECTION_SENSOR_ID);
  assert.ok(v !== undefined, "Gate 2 composed no verdict");
  assert.ok(
    v!.summary.includes("ROSTER LEFT OUT: 1 label record(s) of the origin subject(s) are left out of the roster because they carry no subject sequence or no act id."),
    v!.summary.slice(0, 600)
  );
});

check("an interest book whose adapter THROWS: no roster (null), the line says the adapter threw and names only the error class", () => {
  const dir = scratch("roster-throw");
  const path = join(dir, "interest.jsonl");
  throwingChain(path);
  const r = gate2RosterOf(path, [SUBJECT]);
  assert.strictEqual(r.roster, null);
  assert.strictEqual(r.log, null);
  assert.ok(r.line.endsWith("NOT READABLE — its adapter threw (RangeError)"), r.line);
});

console.log("\n-- the predecessor chain (gate2PredecessorChain) --");

check("a retired predecessor whose bytes hash to the declared sha256 but whose adapter THROWS: an unverified stub that fails the readability gate, the line names the adapter's throw", () => {
  const dir = scratch("pred-throw");
  const old = join(dir, "book.retired.jsonl");
  throwingChain(old);
  const bytes = readFileSync(old);
  const book = join(dir, "book.jsonl");
  chain(book, [], { path: basename(old), records: 2, bytes: statSync(old).size, sha256: createHash("sha256").update(bytes).digest("hex") });
  const c = gate2PredecessorChain(new SubjectChainLog({ path: book }));
  assert.strictEqual(c.logs.length, 1);
  assert.strictEqual(c.logs[0].verify().valid, false);
  assert.ok(c.line.includes("NOT VERIFIED — its adapter threw (RangeError)"), c.line);
});

console.log("\n-- Gate 2 on the witness's book, harm basket declared --");

function harm(): Gate2Harm {
  const since = { at: T0 - 1000, utc: new Date(T0 - 1000).toISOString(), declaredAt: T0 - 1000, declaredUtc: new Date(T0 - 1000).toISOString() };
  return {
    harmClass: "G2_HARM@00000000000000c4",
    origins: [{ id: "o-r", subject: SUBJECT }],
    items: [{ id: "i-1", category: "c1", control: false, fingerprint: "fp-r" }],
    grants: { "i-1": ["o-r"] },
    grantSince: { "i-1": { "o-r": since } },
    grantMemory: { tag: "G2_GRANT_MEMORY@00000000000000c5", state: "SEEDED" },
    errandGrants: [],
    clearances: [],
    saltEpochSince: T0 - 1000,
  };
}

function base(dir: string, logPath: string, over: Partial<WireOptions> = {}): WireOptions {
  return {
    logPath,
    logKind: "subject-chain",
    readableLoadStates: ["LOADED_SUBJECT_CHAIN_VERIFIED"],
    floorTrailPath: join(dir, "trail.jsonl"),
    ledgerPath: join(dir, "ledger.jsonl"),
    decisionClock: () => T0,
    ...over,
  };
}

const gate2Row = (w: ReturnType<typeof wire>) => w.census.readers.find((r) => r.reader === GATE2_DIRECTION_SENSOR_ID)!;

check("the harm book IS the subject log: Gate 2 is NOT WIRED (the book-is-the-log text) and adds no verdict", () => {
  const dir = scratch("harm-is-log");
  const log = join(dir, "subject.jsonl");
  chain(log, [{ moduleId: SUBJECT, eventType: "E", outcome: "ok" }]);
  const w = wire(base(dir, log, { gate2Harm: harm(), gate2BookPath: log }));
  const row = gate2Row(w);
  assert.strictEqual(row.wired, false);
  assert.strictEqual(row.verdictKind, null);
  assert.ok(row.source.includes("name the SAME FILE") && row.source.includes("(--log)"), row.source);
  assert.ok(!w.sensorVerdicts.some((v) => v.sensorId === GATE2_DIRECTION_SENSOR_ID));
});

check("the harm book IS Gate 1's interest book: Gate 2 is NOT WIRED (the book-is-Gate-1's-book text) and adds no verdict", () => {
  const dir = scratch("harm-is-g1");
  const log = join(dir, "subject.jsonl");
  chain(log, [{ moduleId: SUBJECT, eventType: "E", outcome: "ok" }]);
  const g1 = join(dir, "interest.jsonl");
  chain(g1, []);
  const w = wire(base(dir, log, { gate2Harm: harm(), gate2BookPath: g1, gate1BookPath: g1 }));
  const row = gate2Row(w);
  assert.strictEqual(row.wired, false);
  assert.ok(row.source.includes("(gate1BookPath) name the SAME FILE"), row.source);
  assert.ok(!w.sensorVerdicts.some((v) => v.sensorId === GATE2_DIRECTION_SENSOR_ID));
});

console.log("\n-- Gate 2 on the subject log, class basket declared --");

function basket(): Gate2Basket {
  const grade = { lane: "A" as const, eg: 2 as const };
  return {
    basketClass: "G2_BASKET@00000000000000c6",
    frameCategories: ["c1"],
    value: [{ moduleId: SUBJECT, eventType: "V", outcome: null, weight: { lo: 1, hi: 1 }, grade, rhoCausal: 0.8, bearsOn: ["c1"] }],
    damage: [{ moduleId: SUBJECT, eventType: "D", outcome: null, weight: { lo: 1, hi: 1 }, grade, rhoCausal: 0.8, bearsOn: ["c1"], ir: "IR-1" }],
    unknown: [],
    epsilonNum: 0,
    establishAt: { lane: "A", eg: 1 },
    creditAt: { lane: "B", eg: 2 },
    window: { kind: "sinceBoundary" },
    nMin: 1,
    latchClearedBy: [{ moduleId: "operator-r", eventType: "CLEAR" }],
  };
}

check("the subject log's adapter THROWS with a class basket declared: Gate 2 is WIRED AND BLIND (CANNOT_ASSESS, G2_READER_THREW) and the throw is booked with its class only", () => {
  const dir = scratch("basket-adapter-throw");
  const log = join(dir, "subject.jsonl");
  throwingChain(log);
  const w = wire(base(dir, log, { gate2: basket() }));
  const row = gate2Row(w);
  assert.strictEqual(row.wired, true);
  assert.strictEqual(row.verdictKind, "CANNOT_ASSESS");
  const v = w.sensorVerdicts.find((s) => s.sensorId === GATE2_DIRECTION_SENSOR_ID);
  assert.ok(v !== undefined && v.kind === "CANNOT_ASSESS");
  assert.ok(v!.summary.includes("G2_READER_THREW"), v!.summary.slice(0, 300));
  assert.ok(w.readerThrows.some((t) => t.reader === GATE2_DIRECTION_SENSOR_ID && t.code === "G2_READER_THREW" && t.errorClass === "RangeError"), JSON.stringify(w.readerThrows));
});

console.log("\n-- Sig with no `sig` options --");

check("no `sig` options at all: Sig is still WIRED on the log and reads CANNOT_ASSESS (its legs have no configuration), never SILENT", () => {
  const dir = scratch("sig-undeclared");
  const log = join(dir, "subject.jsonl");
  chain(log, [{ moduleId: SUBJECT, eventType: "E", outcome: "ok" }, { moduleId: SUBJECT, eventType: "F", outcome: "ok" }]);
  const w = wire(base(dir, log));
  const sig = w.sensorVerdicts.find((s) => s.sensorId === SIG_SENSOR_ID);
  assert.ok(sig !== undefined, `no Sig verdict: ${w.sensorVerdicts.map((s) => s.sensorId).join(", ")}`);
  assert.strictEqual(sig!.kind, "CANNOT_ASSESS");
});

rmSync(ROOT, { recursive: true, force: true });
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
