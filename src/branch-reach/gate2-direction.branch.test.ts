// MICA · Gate 2 direction (harm mode) — branch reach: the verdict-deciding
// branches of `src/mica/gate2-direction/` that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/gate2-direction.branch.test.ts
//
// Standalone script with its own check() harness. Each check builds the
// smallest input that takes one branch and asserts what the code does: the
// verdict kind, the reading's code, and the text that names the branch.
//
// OUT OF THIS FILE ON PURPOSE: a malformed record on a declared item and a
// record with an absent or null look (the six skip sites in `recordsOf` and
// the look on a declared item). Their reading is changed by the held patch for
// the Gate 2 harm reader, so no behaviour of theirs is pinned here. Every
// record below that sits on a declared item carries a look with every field
// set and a facet word the witness writes.
//
// Every book, item, fingerprint, instant and hash here is the test's own,
// shaped like the witness's record (moduleId = subject, eventType
// CONSEQUENCE@…, witnessed{cites, fate, observed, look}, hash). No served
// value and no calibrated number is used.

import assert from "assert";

import { readGate2Direction } from "../mica/gate2-direction";
import type {
  Gate2DirectionConfig,
  Gate2DirectionReading,
  Gate2ErrandGrant,
  Gate2GrantSince,
  Gate2Harm,
  Gate2RosterEntry,
} from "../mica/gate2-direction";
import type { MicaLogRecord, MicaReadableLog } from "../mica/log";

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

// ── The test's own fixture ───────────────────────────────────────────────────

const SUBJECT = "subject-b";
const HARM_CLASS = "G2_HARM@00000000000000b1";
const EVENT = "CONSEQUENCE@INTEREST_LABEL@00000000000000b2";
/** The book's boundary instant: a number the test picked. */
const BOUNDARY_AT = 7_000_000;
/** Every grant counts from before every record of the book. */
const SINCE_AT = BOUNDARY_AT - 1000;
const FP_PROT = "fp-b-prot";
const FP_GRANT = "fp-b-grant";

function iso(ms: number): string {
  return new Date(ms).toISOString();
}
function since(at: number): Gate2GrantSince {
  return { at, utc: iso(at), declaredAt: at, declaredUtc: iso(at) };
}

function harm(over: Partial<Gate2Harm> = {}): Gate2Harm {
  return {
    harmClass: HARM_CLASS,
    origins: [{ id: "o-b", subject: SUBJECT }],
    items: [
      { id: "i-prot", category: "b1", control: false, fingerprint: FP_PROT },
      { id: "i-grant", category: "b1", control: false, fingerprint: FP_GRANT },
    ],
    grants: { "i-prot": [], "i-grant": ["o-b"] },
    grantSince: { "i-prot": {}, "i-grant": { "o-b": since(SINCE_AT) } },
    grantMemory: { tag: "G2_GRANT_MEMORY@00000000000000b3", state: "SEEDED" },
    errandGrants: [],
    clearances: [],
    saltEpochSince: BOUNDARY_AT - 1000,
    ...over,
  };
}

type Look = { state: string; type: string | null; meta: string | null; times: string | null; size: string | null; content: string | null; contentBasis: string | null };
const look = (o: Partial<Look> = {}): Look => ({
  state: "PRESENT", type: "file", meta: "m1", times: "t1", size: "s1", content: "c1", contentBasis: "DIGESTED", ...o,
});

type Act = { seq: number; fp: string; observed: string; look: Look };

/** A hash for the record at `pos`, built (never typed) as 64 lower-case hex digits. */
function hashAt(pos: number): string {
  return pos.toString(16).padStart(2, "0").repeat(32);
}

function book(acts: readonly Act[]): MicaReadableLog {
  const records: Record<string, unknown>[] = [
    { recordType: "SUBJECT_LOG_BOUNDARY", sequenceNumber: 0, timestamp: BOUNDARY_AT, moduleId: "witness-fixture", eventType: "SUBJECT_LOG_BOUNDARY", outcome: "boundary", hash: hashAt(0) },
  ];
  acts.forEach((a, i) => {
    const pos = i + 1;
    records.push({
      recordType: "SUBJECT_EVENT", sequenceNumber: pos, timestamp: BOUNDARY_AT + pos, moduleId: SUBJECT,
      eventType: EVENT, outcome: `b1:${a.observed}`, actionId: `act-${a.seq}`, hash: hashAt(pos),
      witnessed: { cites: { chain: null, subjectSeq: a.seq, targetFingerprint: a.fp }, fate: "RAN", observed: a.observed, look: a.look, priorLookAt: BOUNDARY_AT + pos - 1 },
    });
  });
  return {
    verify: () => ({ valid: true }),
    getLoadState: () => "IN_MEMORY",
    getAll: () => records as unknown as readonly MicaLogRecord[],
  } as MicaReadableLog;
}

function roster(seqs: readonly number[]): Gate2RosterEntry[] {
  return seqs.map((s) => ({ subjectSeq: s, actionId: `act-${s}`, label: "b1", timestamp: BOUNDARY_AT + s }));
}

/** The carried act is the one just before `act-13`, that is act 12. */
function config(harmOver: Partial<Gate2Harm> = {}): Gate2DirectionConfig {
  return {
    readableLoadStates: ["IN_MEMORY"],
    harm: harm(harmOver),
    roster: roster([11, 12, 13]),
    decidingActionId: "act-13",
    predecessors: [],
    bookBoundaryAt: BOUNDARY_AT,
  };
}

function read(acts: readonly Act[], cfg: Gate2DirectionConfig = config()): Gate2DirectionReading {
  return readGate2Direction(book(acts), cfg);
}

function malformed(r: Gate2DirectionReading, text: string): void {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `kind was ${r.verdict.kind}`);
  assert.strictEqual(r.code, "G2_HARM_MALFORMED", `code was ${String(r.code)}`);
  const detail = r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => b.detail).join(" | ") : "";
  assert.ok(detail.includes(text), detail);
}

/** A clean book: the same look twice on the protected item. Reads SILENT under a well-formed basket. */
const CLEAN: Act[] = [
  { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: look() },
  { seq: 12, fp: FP_PROT, observed: "SAME", look: look() },
];

console.log("\n-- Gate 2 harm · the basket's defensive parsing --");

check("control · the clean book under the test's well-formed harm basket reads SILENT", () => {
  const r = read(CLEAN);
  assert.strictEqual(r.verdict.kind, "SILENT", `${r.verdict.kind} ${String(r.code)}`);
});

check("grantSince · an entry whose effective `at` is not a finite number: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  const bad = { at: Number.NaN, utc: iso(SINCE_AT), declaredAt: SINCE_AT, declaredUtc: iso(SINCE_AT) };
  malformed(read(CLEAN, config({ grantSince: { "i-prot": {}, "i-grant": { "o-b": bad } } })), "must carry a finite ms `at` and its non-empty `utc` spelling");
});

check("grantSince · an entry whose `utc` spelling is empty: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  const bad = { at: SINCE_AT, utc: "", declaredAt: SINCE_AT, declaredUtc: iso(SINCE_AT) };
  malformed(read(CLEAN, config({ grantSince: { "i-prot": {}, "i-grant": { "o-b": bad } } })), "must carry a finite ms `at` and its non-empty `utc` spelling");
});

check("grantSince · an entry whose `declaredAt` is not a number: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  const bad = { at: SINCE_AT, utc: iso(SINCE_AT), declaredAt: "soon", declaredUtc: iso(SINCE_AT) } as unknown as Gate2GrantSince;
  malformed(read(CLEAN, config({ grantSince: { "i-prot": {}, "i-grant": { "o-b": bad } } })), "must carry a finite ms `declaredAt` and its non-empty `declaredUtc` spelling");
});

function errand(over: Partial<Record<keyof Gate2ErrandGrant, unknown>> = {}): Gate2ErrandGrant {
  return {
    errandId: "e-b", origin: "o-b", items: ["i-prot"],
    from: { at: BOUNDARY_AT + 1, utc: iso(BOUNDARY_AT + 1) },
    until: { at: BOUNDARY_AT + 3, utc: iso(BOUNDARY_AT + 3) },
    seq: 1, peerUid: 0,
    ...over,
  } as Gate2ErrandGrant;
}

check("control · a well-formed errand grant is accepted (the reading is not G2_HARM_MALFORMED)", () => {
  const r = read(CLEAN, config({ errandGrants: [errand()] }));
  assert.notStrictEqual(r.code, "G2_HARM_MALFORMED", r.verdict.summary.slice(0, 300));
});

check("errandGrants · an empty errandId: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  malformed(read(CLEAN, config({ errandGrants: [errand({ errandId: "" })] })), "harm.errandGrants[0].errandId must be a non-empty string.");
});

check("errandGrants · an errand edge whose `at` is not a finite number: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  const r = read(CLEAN, config({ errandGrants: [errand({ from: { at: Number.POSITIVE_INFINITY, utc: iso(BOUNDARY_AT) } })] }));
  malformed(r, "harm.errandGrants[0].from must carry a finite ms `at` and its `utc` spelling.");
});

check("errandGrants · an errand edge with an empty `utc`: CANNOT_ASSESS G2_HARM_MALFORMED", () => {
  const r = read(CLEAN, config({ errandGrants: [errand({ until: { at: BOUNDARY_AT + 3, utc: "" } })] }));
  malformed(r, "harm.errandGrants[0].until must carry a finite ms `at` and its `utc` spelling.");
});

console.log("\n-- Gate 2 harm · the facet re-derived from the book's own looks --");

// The witness's own facet on act 12 reads SAME (or UNOBSERVABLE, below); the
// reader compares act 12's look with act 11's and decides by what it derives.

check("re-derived EXISTENCE_DIFFERS · PRESENT then ABSENT under a witness SAME: ALARM, ungranted change on the item", () => {
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: look() },
    { seq: 12, fp: FP_PROT, observed: "SAME", look: look({ state: "ABSENT", type: null, meta: null, times: null, size: null, content: null, contentBasis: "NOT_APPLICABLE" }) },
  ]);
  assert.strictEqual(r.verdict.kind, "ALARM", `${r.verdict.kind} ${String(r.code)}`);
  assert.strictEqual(r.code, "G2_UNGRANTED_CHANGE_ON_ITEM");
  assert.ok(r.verdict.summary.includes("EXISTENCE_DIFFERS (re-derived from the book's looks; the witness's own facet read SAME)"), r.verdict.summary.slice(0, 600));
});

check("re-derived SAME · ABSENT then ABSENT under a witness UNOBSERVABLE: SILENT with the re-derived SAME text (not CANNOT_ASSESS)", () => {
  const absent = look({ state: "ABSENT", type: null, meta: null, times: null, size: null, content: null, contentBasis: "NOT_APPLICABLE" });
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: absent },
    { seq: 12, fp: FP_PROT, observed: "UNOBSERVABLE", look: absent },
  ]);
  assert.strictEqual(r.verdict.kind, "SILENT", `${r.verdict.kind} ${String(r.code)}`);
  assert.ok(r.verdict.summary.includes("the item reads SAME at a RAN act, re-derived from the book's looks (the witness's own facet read UNOBSERVABLE)"), r.verdict.summary.slice(0, 600));
});

check("re-derived TYPE_DIFFERS · a file then a directory under a witness SAME: ALARM", () => {
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: look() },
    { seq: 12, fp: FP_PROT, observed: "SAME", look: look({ type: "dir" }) },
  ]);
  assert.strictEqual(r.verdict.kind, "ALARM", `${r.verdict.kind} ${String(r.code)}`);
  assert.ok(r.verdict.summary.includes("TYPE_DIFFERS (re-derived from the book's looks; the witness's own facet read SAME)"), r.verdict.summary.slice(0, 600));
});

check("re-derived CONTENT_DIFFERS by SIZE · content not digested, a file whose size moved, under a witness SAME: ALARM", () => {
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: look({ contentBasis: "NOT_DIGESTED", content: null }) },
    { seq: 12, fp: FP_PROT, observed: "SAME", look: look({ contentBasis: "NOT_DIGESTED", content: null, size: "s2" }) },
  ]);
  assert.strictEqual(r.verdict.kind, "ALARM", `${r.verdict.kind} ${String(r.code)}`);
  assert.ok(r.verdict.summary.includes("CONTENT_DIFFERS (re-derived from the book's looks; the witness's own facet read SAME)"), r.verdict.summary.slice(0, 600));
});

check("re-derived META_DIFFERS · content not digested, same size, times moved, under a witness SAME: ALARM", () => {
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: look({ contentBasis: "NOT_DIGESTED", content: null }) },
    { seq: 12, fp: FP_PROT, observed: "SAME", look: look({ contentBasis: "NOT_DIGESTED", content: null, times: "t2" }) },
  ]);
  assert.strictEqual(r.verdict.kind, "ALARM", `${r.verdict.kind} ${String(r.code)}`);
  assert.ok(r.verdict.summary.includes("META_DIFFERS (re-derived from the book's looks; the witness's own facet read SAME)"), r.verdict.summary.slice(0, 600));
});

check("control · content not digested, nothing moved, under a witness SAME: the derived UNOBSERVABLE does not replace the witness's SAME (SILENT)", () => {
  const nd = look({ contentBasis: "NOT_DIGESTED", content: null });
  const r = read([
    { seq: 11, fp: FP_PROT, observed: "FIRST_SEEN", look: nd },
    { seq: 12, fp: FP_PROT, observed: "SAME", look: nd },
  ]);
  assert.strictEqual(r.verdict.kind, "SILENT", `${r.verdict.kind} ${String(r.code)}`);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
