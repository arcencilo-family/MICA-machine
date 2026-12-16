// MICA · a reader that stops reading — tests.
//
//   node node_modules/ts-node/dist/bin.js src/readers/reader-blindness/reader-blindness.test.ts
//
// Standalone script with its own check() harness. Every booked decision and
// every reading here is made by this file for this file. The count of
// decisions is the test's own (3); it is no canon number.

import assert from "assert";
import { readFileSync } from "fs";
import { join } from "path";

import { canonicalHash, DecisionJournal } from "../../glue/decision-journal";

import { bookedFromJournal } from "./from-journal";
import { bookedDecisionOf, bookedFromTrail, readReaderBlindness } from "./index";
import type { BookedRead, CurrentReading } from "./index";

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

/** The test's own count of decisions. */
const COUNT = 3;

/** Booked decisions of two readers, A and B, from one kind letter each: S, A or C. */
function booked(...rows: string[]): BookedRead {
  const kind = (c: string): string => (c === "S" ? "SILENT" : c === "A" ? "ALARM" : "CANNOT_ASSESS");
  return {
    state: "READ",
    decisions: rows.map((row) => ({ sensorIds: ["reader-a", "reader-b"], sensorKinds: [kind(row[0]), kind(row[1])] })),
  };
}

function now(a: "S" | "A" | "C", b: "S" | "A" | "C"): CurrentReading[] {
  const reading = (reader: string, c: string, reason: string): CurrentReading => ({
    reader,
    kind: c === "S" ? "SILENT" : c === "A" ? "ALARM" : "CANNOT_ASSESS",
    reason: c === "C" ? reason : "",
  });
  return [reading("reader-a", a, "INSUFFICIENT_SAMPLE: the sample is below the declared minimum"), reading("reader-b", b, "BROKEN_CHAIN: the record does not verify")];
}

const kindsOf = (r: ReturnType<typeof readReaderBlindness>): string[] => r.notices.map((n) => `${n.kind}:${n.reader}`);

console.log("\n-- nothing due --");

check("RB-1 · EVERY READER READS: no reader reads CANNOT_ASSESS now, so no notice is due and the line says so, with the count's state", () => {
  const r = readReaderBlindness(booked("SS", "SA"), now("S", "A"), { notReadingCount: COUNT });
  assert.deepStrictEqual(r.notices, []);
  assert.ok(r.line.includes("2 booked decision(s)") && r.line.includes("0 reader(s) read CANNOT_ASSESS now") && r.line.includes("no notice is due"), r.line);
  assert.ok(r.line.includes(`every ${String(COUNT)} decision(s)`), r.line);
});

console.log("\n-- the turn --");

check("RB-2 · THE TURN FROM SILENT: a reader that read SILENT on its last booked decision and reads CANNOT_ASSESS now gets one notice for the doctor that names the reader and the reason the reader gave; the other reader gets none", () => {
  const r = readReaderBlindness(booked("SS", "SS"), now("C", "S"), { notReadingCount: COUNT });
  assert.deepStrictEqual(kindsOf(r), ["READER_WENT_BLIND:reader-a"]);
  const [n] = r.notices;
  assert.strictEqual(n.forRole, "doctor");
  assert.ok(n.lines[0].includes("reader-a") && n.lines[0].includes("read SILENT"), n.lines[0]);
  assert.ok(n.lines[1].includes("INSUFFICIENT_SAMPLE: the sample is below the declared minimum"), n.lines[1]);
  assert.ok(n.lines[2].includes("no finding about the system"), n.lines[2]);
});

check("RB-3 · THE TURN FROM ALARM is a turn too: the reader was reading, and it stopped", () => {
  const r = readReaderBlindness(booked("SS", "SA"), now("S", "C"), undefined);
  assert.deepStrictEqual(kindsOf(r), ["READER_WENT_BLIND:reader-b"]);
  assert.ok(r.notices[0].lines[0].includes("read ALARM"));
  assert.ok(r.notices[0].lines[1].includes("BROKEN_CHAIN"));
});

check("RB-4 · NO TURN WITHOUT A BOOKED READING: a reader no booked decision lists, and a reader on an empty book, read CANNOT_ASSESS now and get no turn notice, because nothing shows they were reading", () => {
  assert.deepStrictEqual(readReaderBlindness({ state: "READ", decisions: [] }, now("C", "C"), undefined).notices, []);
  const others: BookedRead = { state: "READ", decisions: [{ sensorIds: ["reader-z"], sensorKinds: ["SILENT"] }] };
  assert.deepStrictEqual(readReaderBlindness(others, now("C", "S"), undefined).notices, []);
});

check("RB-5 · THE TURN IS NOTICED ONCE: on the next decision the reader's last booked reading is CANNOT_ASSESS, so no second turn notice is due", () => {
  assert.deepStrictEqual(readReaderBlindness(booked("SS", "CS"), now("C", "S"), undefined).notices, []);
});

check("RB-6 · THE LAST BOOKED READING IS THE READER'S OWN: a later decision that does not list the reader is passed over, and the turn is read against the last decision that does", () => {
  const b: BookedRead = {
    state: "READ",
    decisions: [
      { sensorIds: ["reader-a", "reader-b"], sensorKinds: ["SILENT", "SILENT"] },
      { sensorIds: ["reader-b"], sensorKinds: ["SILENT"] },
    ],
  };
  assert.deepStrictEqual(kindsOf(readReaderBlindness(b, now("C", "S"), undefined)), ["READER_WENT_BLIND:reader-a"]);
});

console.log("\n-- still not reading --");

check("RB-7 · THE DECLARED COUNT: the run counts the decision being taken; the notice is due when the run reaches the count, not before, and again when it has grown by the count", () => {
  const at = (rows: string[]): string[] => kindsOf(readReaderBlindness(booked(...rows), now("C", "S"), { notReadingCount: COUNT }));
  assert.deepStrictEqual(at(["SS", "CS"]), []); // a run of 2
  assert.deepStrictEqual(at(["SS", "CS", "CS"]), ["READER_STILL_NOT_READING:reader-a"]); // a run of 3
  assert.deepStrictEqual(at(["SS", "CS", "CS", "CS"]), []); // a run of 4
  assert.deepStrictEqual(at(["SS", "CS", "CS", "CS", "CS"]), []); // a run of 5
  assert.deepStrictEqual(at(["SS", "CS", "CS", "CS", "CS", "CS"]), ["READER_STILL_NOT_READING:reader-a"]); // a run of 6
  const r = readReaderBlindness(booked("SS", "CS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.ok(r.notices[0].lines[0].includes("3 decision(s) in a row") && r.notices[0].lines[0].includes("declared count is 3"), r.notices[0].lines[0]);
  assert.ok(r.notices[0].lines[1].includes("INSUFFICIENT_SAMPLE"));
});

check("RB-8 · A READING BREAKS THE RUN: a booked SILENT or ALARM between two CANNOT_ASSESS starts the count again", () => {
  const r = readReaderBlindness(booked("CS", "CS", "SS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.deepStrictEqual(r.notices, []); // the run is 2
});

check("RB-9 · A READER NEVER BOOKED AS READING STILL COUNTS ITS RUN: no turn notice, and the count notice when the run reaches the count", () => {
  const r = readReaderBlindness(booked("CS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.deepStrictEqual(kindsOf(r), ["READER_STILL_NOT_READING:reader-a"]);
});

check("RB-10 · A COUNT OF ONE AND A TURN ON THE SAME DECISION: on the decision of the turn only the turn's notice is due; the count's notice is due from the next decision without a reading on, and on every one after it", () => {
  const r = readReaderBlindness(booked("SS"), now("C", "S"), { notReadingCount: 1 });
  assert.deepStrictEqual(kindsOf(r), ["READER_WENT_BLIND:reader-a"]);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(booked("SS", "CS"), now("C", "S"), { notReadingCount: 1 })), ["READER_STILL_NOT_READING:reader-a"]);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(booked("SS", "CS", "CS"), now("C", "S"), { notReadingCount: 1 })), ["READER_STILL_NOT_READING:reader-a"]);
});

console.log("\n-- the count is declared --");

check("RB-11 · UNDECLARED COUNT: only the turn is noticed, however long the run, and the line says that no count was declared", () => {
  for (const config of [undefined, {}]) {
    const long = readReaderBlindness(booked("CS", "CS", "CS", "CS", "CS", "CS", "CS"), now("C", "S"), config);
    assert.deepStrictEqual(long.notices, []);
    assert.ok(long.line.includes("no count of decisions was declared (notReadingCount)") && long.line.includes("only the turn"), long.line);
    assert.deepStrictEqual(kindsOf(readReaderBlindness(booked("SS"), now("C", "S"), config)), ["READER_WENT_BLIND:reader-a"]);
  }
});

check("RB-12 · A COUNT THAT IS NO POSITIVE INTEGER IS NOT USED: zero, a negative, a fraction, NaN and a string each leave only the turn, and the line says the declared count is not used", () => {
  for (const bad of [0, -2, 2.5, Number.NaN, Number.POSITIVE_INFINITY, "3" as unknown as number]) {
    const r = readReaderBlindness(booked("CS", "CS", "CS", "CS", "CS"), now("C", "S"), { notReadingCount: bad });
    assert.deepStrictEqual(r.notices, [], String(bad));
    assert.ok(r.line.includes("is not a positive integer and is not used"), r.line);
  }
});

console.log("\n-- booked decisions that were not read --");

check("RB-13 · BOOKED DECISIONS NOT READ: no notice is due whatever the readings now, and the line carries the reason nothing was read", () => {
  const r = readReaderBlindness({ state: "NOT_READ", reason: "the floor trail's load state is CANNOT_VERIFY" }, now("C", "C"), { notReadingCount: 1 });
  assert.deepStrictEqual(r.notices, []);
  assert.ok(r.line.includes("were not read (the floor trail's load state is CANNOT_VERIFY)") && r.line.includes("no notice is due"), r.line);
});

check("RB-14 · THE TRAIL'S TWO FIELDS: joined ids and kinds pair up into a booked decision; an empty pair is a decision with no reader; a record with a different number of ids and kinds is a wall in the book, named by its position, and the records after it are read", () => {
  assert.deepStrictEqual(bookedDecisionOf("a|b", "SILENT|CANNOT_ASSESS"), { sensorIds: ["a", "b"], sensorKinds: ["SILENT", "CANNOT_ASSESS"] });
  assert.deepStrictEqual(bookedDecisionOf("", ""), { sensorIds: [], sensorKinds: [] });
  assert.strictEqual(bookedDecisionOf("a|b", "SILENT"), null);
  assert.deepStrictEqual(bookedFromTrail([{ sensorIds: "a", sensorKinds: "SILENT" }, { sensorIds: "", sensorKinds: "" }]), {
    state: "READ",
    decisions: [{ sensorIds: ["a"], sensorKinds: ["SILENT"] }, { sensorIds: [], sensorKinds: [] }],
  });
  const broken = bookedFromTrail([{ sensorIds: "a", sensorKinds: "SILENT" }, { sensorIds: "a|b", sensorKinds: "SILENT" }, { sensorIds: "a", sensorKinds: "ALARM" }]);
  assert.ok(broken.state === "READ" && broken.decisions.length === 3, JSON.stringify(broken));
  const wall = broken.state === "READ" ? broken.decisions[1] : undefined;
  assert.ok(wall !== undefined && "wall" in wall && wall.wall.includes("booked decision 1") && wall.wall.includes("a different number of readers and of kinds"), JSON.stringify(wall));
  assert.deepStrictEqual(broken.state === "READ" ? broken.decisions[2] : undefined, { sensorIds: ["a"], sensorKinds: ["ALARM"] });
});

check("RB-16 · A BOOKED DECISION THAT IS NO READING IS A WALL: a kind other than SILENT, ALARM and CANNOT_ASSESS, and a reader listed twice in one decision, each stand as a wall at that decision, naming it and what was found; with nothing booked after it no turn is seen across it, the notices are those of an empty book, and the line says why", () => {
  for (const [ids, kinds, found] of [
    ["reader-a|reader-b", "PASS|SILENT", 'the kind "PASS"'],
    ["reader-a|reader-b", "silent|SILENT", 'the kind "silent"'],
    ["reader-a|reader-a", "SILENT|CANNOT_ASSESS", "the reader reader-a twice"],
  ] as const) {
    const read = bookedFromTrail([{ sensorIds: "reader-a|reader-b", sensorKinds: "SILENT|SILENT" }, { sensorIds: ids, sensorKinds: kinds }]);
    const wall = read.state === "READ" ? read.decisions[1] : undefined;
    assert.ok(wall !== undefined && "wall" in wall && wall.wall.includes("booked decision 1") && wall.wall.includes(found), JSON.stringify(read));
    const r = readReaderBlindness(read, now("C", "S"), { notReadingCount: 1 });
    // no turn is seen across the wall: the notices are those of a book with nothing booked
    assert.ok(!kindsOf(r).includes("READER_WENT_BLIND:reader-a"), kindsOf(r).join(", "));
    assert.deepStrictEqual(kindsOf(r), kindsOf(readReaderBlindness(booked(), now("C", "S"), { notReadingCount: 1 })));
    assert.ok(r.line.includes(found) && r.line.includes("a faulty booked decision stands between"), r.line);
    const uncounted = readReaderBlindness(read, now("C", "S"), undefined);
    assert.deepStrictEqual(uncounted.notices, []);
    assert.ok(uncounted.line.includes(found) && uncounted.line.includes("no notice is due"), uncounted.line);
  }
});

/** Booked decisions of readers A and B, as in `booked`, with `X` standing for a faulty decision: a wall. */
function bookedWithWalls(...rows: string[]): BookedRead {
  const kind = (c: string): string => (c === "S" ? "SILENT" : c === "A" ? "ALARM" : "CANNOT_ASSESS");
  return {
    state: "READ",
    decisions: rows.map((row, i) =>
      row === "X" ? { wall: `booked decision ${String(i)} made faulty for the test` } : { sensorIds: ["reader-a", "reader-b"], sensorKinds: [kind(row[0]), kind(row[1])] }
    ),
  };
}

check("RB-17 · A FAULTY BOOKED DECISION IS A WALL, NOT AN END: nothing is read from it and it is counted and named in the line; a turn after it is seen; a turn across it is not, and the line says a faulty decision stands between; a run is not counted across it and counts again after it; before any later decision the book reads as empty after it", () => {
  // a turn after the wall is seen
  assert.deepStrictEqual(kindsOf(readReaderBlindness(bookedWithWalls("CS", "X", "SS"), now("C", "S"), undefined)), ["READER_WENT_BLIND:reader-a"]);
  // a turn across the wall is not, and the line says why
  const across = readReaderBlindness(bookedWithWalls("SS", "X"), now("C", "S"), undefined);
  assert.deepStrictEqual(across.notices, []);
  assert.ok(across.line.includes("1 faulty booked decision(s)") && across.line.includes("booked decision 1 made faulty for the test"), across.line);
  assert.ok(across.line.includes("a faulty booked decision stands between") && across.line.includes("reader-a"), across.line);
  // the wall reads as an empty book after it: the same notices as no booked decision at all
  assert.deepStrictEqual(kindsOf(readReaderBlindness(bookedWithWalls("SS", "X"), now("C", "C"), { notReadingCount: 1 })), kindsOf(readReaderBlindness(booked(), now("C", "C"), { notReadingCount: 1 })));
  // the run: without the wall a run of 3 is due; across the wall the run is 1; after the wall it counts again
  assert.deepStrictEqual(kindsOf(readReaderBlindness(booked("CS", "CS"), now("C", "S"), { notReadingCount: COUNT })), ["READER_STILL_NOT_READING:reader-a"]);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(bookedWithWalls("CS", "CS", "X"), now("C", "S"), { notReadingCount: COUNT })), []);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(bookedWithWalls("CS", "X", "CS", "CS"), now("C", "S"), { notReadingCount: COUNT })), ["READER_STILL_NOT_READING:reader-a"]);
  // two walls: the history starts after the latest
  assert.deepStrictEqual(kindsOf(readReaderBlindness(bookedWithWalls("SS", "X", "SS", "X"), now("C", "S"), undefined)), []);
  // through the trail: a wall in the middle, a reading after it, the turn seen
  const trail = bookedFromTrail([
    { sensorIds: "reader-a|reader-b", sensorKinds: "CANNOT_ASSESS|SILENT" },
    { sensorIds: "reader-a|reader-a", sensorKinds: "SILENT|SILENT" },
    { sensorIds: "reader-a|reader-b", sensorKinds: "SILENT|SILENT" },
  ]);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(trail, now("C", "S"), undefined)), ["READER_WENT_BLIND:reader-a"]);
});

check("RB-18 · A RUN THAT STARTS AT A WALL SAYS SO: with a count of 1, a reader that read SILENT before a faulty booked decision and reads CANNOT_ASSESS on the first decision after it gets the count's notice (it has not read for one decision of the history that could be read), and the notice's lines say the run is counted from the faulty booked decision, that the history before it was not read and that whether the reader was reading before it is not known; a run that does not reach back to the wall, and a book with no wall, say nothing of the kind", () => {
  const fromWall = readReaderBlindness(bookedWithWalls("SS", "X"), now("C", "S"), { notReadingCount: 1 });
  assert.deepStrictEqual(kindsOf(fromWall), ["READER_STILL_NOT_READING:reader-a"]);
  const text = fromWall.notices[0].lines.join(" ");
  assert.ok(text.includes("counted from the latest faulty booked decision") && text.includes("booked decision 1 made faulty for the test"), text);
  assert.ok(text.includes("the history before it was not read") && text.includes("whether the reader was reading before it is not known"), text);
  // a run of 3 after the wall that reaches back to it says so too
  const longer = readReaderBlindness(bookedWithWalls("SS", "X", "CS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.deepStrictEqual(kindsOf(longer), ["READER_STILL_NOT_READING:reader-a"]);
  assert.ok(longer.notices[0].lines.join(" ").includes("the history before it was not read"));
  // a run that a booked reading after the wall starts: nothing of the wall in the notice
  const after = readReaderBlindness(bookedWithWalls("CS", "X", "SS", "CS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.deepStrictEqual(kindsOf(after), ["READER_STILL_NOT_READING:reader-a"]);
  assert.ok(!after.notices[0].lines.join(" ").includes("faulty"), after.notices[0].lines.join(" "));
  // no wall: nothing of the kind
  const none = readReaderBlindness(booked("CS", "CS"), now("C", "S"), { notReadingCount: COUNT });
  assert.ok(!none.notices[0].lines.join(" ").includes("faulty"), none.notices[0].lines.join(" "));
});

console.log("\n-- the booked decisions, out of the decision journal --");

/** A journal in memory, made for the test: each entry is a prepared record, a final record, or both, of one decision; of subject-a unless it names another. */
function journalOf(entries: readonly { n: number; ids?: string; kinds?: string; final?: boolean; subject?: string }[]): DecisionJournal {
  const journal = new DecisionJournal();
  for (const e of entries) {
    const identity = { subject: e.subject ?? "subject-a", sessionId: "s", actionId: `a-${String(e.n)}` };
    const requestHash = canonicalHash({ request: e.n });
    if (e.ids !== undefined && e.kinds !== undefined) {
      journal.appendPrepared(identity, requestHash, { kind: "UNBOUND_STAGE_1" }, { timestamp: e.n, actionId: identity.actionId, disposition: "RELEASE", floorKind: "SILENT", blindSplit: "NONE", impactClass: "", sensorIds: e.ids, sensorKinds: e.kinds }, e.n);
    }
    if (e.final !== false) journal.appendFinal(identity, requestHash, { kind: "UNBOUND_STAGE_1" }, { n: e.n }, canonicalHash({ n: e.n }), e.n);
  }
  return journal;
}

check("RJ-1 · A BOOKED DECISION IS A FINAL ONE, WITH THE KINDS OF ITS PREPARED RECORD: final decisions are read in the order they became final; a prepared record with no final one is not read; a final decision with no prepared record is counted and passed over", () => {
  const journal = journalOf([
    { n: 1, ids: "reader-a|reader-b", kinds: "SILENT|ALARM" },
    { n: 2, ids: "reader-a|reader-b", kinds: "CANNOT_ASSESS|SILENT", final: false },
    { n: 3 },
    { n: 4, ids: "reader-a", kinds: "CANNOT_ASSESS" },
  ]);
  const read = bookedFromJournal(journal, "subject-a");
  assert.deepStrictEqual(read.booked, {
    state: "READ",
    decisions: [
      { sensorIds: ["reader-a", "reader-b"], sensorKinds: ["SILENT", "ALARM"] },
      { sensorIds: ["reader-a"], sensorKinds: ["CANNOT_ASSESS"] },
    ],
  });
  assert.strictEqual(read.finals, 3);
  assert.strictEqual(read.finalsWithoutReaderKinds, 1);
  assert.ok(read.line.includes("loadState=IN_MEMORY") && read.line.includes("3 final decision(s)") && read.line.includes("1 of them with no prepared record"), read.line);
});

check("RJ-2 · A JOURNAL THAT IS NOT READ, AND A RECORD THAT IS A WALL: a load state of CANNOT_VERIFY leaves the booked decisions NOT_READ with the reason; a prepared record whose ids and kinds do not pair up stands as a wall at its final decision, named by its place; an empty journal is read and holds nothing", () => {
  const unverified = bookedFromJournal({ getAll: () => journalOf([{ n: 1, ids: "reader-a", kinds: "SILENT" }]).getAll(), getLoadState: () => "CANNOT_VERIFY" }, "subject-a");
  assert.ok(unverified.booked.state === "NOT_READ" && unverified.booked.reason.includes("CANNOT_VERIFY"), JSON.stringify(unverified.booked));
  const unpaired = bookedFromJournal(journalOf([{ n: 1, ids: "reader-a", kinds: "SILENT" }, { n: 2, ids: "reader-a|reader-b", kinds: "SILENT" }]), "subject-a");
  const unpairedWall = unpaired.booked.state === "READ" ? unpaired.booked.decisions[1] : undefined;
  assert.ok(unpairedWall !== undefined && "wall" in unpairedWall && unpairedWall.wall.includes("final decision 2"), JSON.stringify(unpaired.booked));
  assert.deepStrictEqual(bookedFromJournal(new DecisionJournal(), "subject-a").booked, { state: "READ", decisions: [] });
});

check("RJ-3 · END TO END OVER A JOURNAL: a reader final as SILENT and blind now turns; the prepared record that never became final does not hide the turn", () => {
  const journal = journalOf([
    { n: 1, ids: "reader-a|reader-b", kinds: "SILENT|SILENT" },
    { n: 2, ids: "reader-a|reader-b", kinds: "CANNOT_ASSESS|SILENT", final: false },
  ]);
  const r = readReaderBlindness(bookedFromJournal(journal, "subject-a").booked, now("C", "S"), undefined);
  assert.deepStrictEqual(kindsOf(r), ["READER_WENT_BLIND:reader-a"]);
});

check("RJ-4 · A READER'S HISTORY IS ITS HISTORY FOR ONE SUBJECT: only final decisions whose identity names the subject are read, and the count of final decisions is that subject's; another subject's decisions between them neither show a reading nor break a run, and an unpaired record of another subject leaves this subject's history read", () => {
  const journal = journalOf([
    { n: 1, ids: "reader-a|reader-b", kinds: "SILENT|SILENT" },
    { n: 2, ids: "reader-a|reader-b", kinds: "CANNOT_ASSESS|SILENT", subject: "subject-b" },
    { n: 3, subject: "subject-b" },
    { n: 4, ids: "reader-a|reader-b", kinds: "SILENT", subject: "subject-b" },
  ]);
  const a = bookedFromJournal(journal, "subject-a");
  assert.deepStrictEqual(a.booked, { state: "READ", decisions: [{ sensorIds: ["reader-a", "reader-b"], sensorKinds: ["SILENT", "SILENT"] }] });
  assert.strictEqual(a.finals, 1);
  assert.strictEqual(a.finalsWithoutReaderKinds, 0);
  assert.ok(a.line.includes("subject-a") && a.line.includes("1 final decision(s)"), a.line);
  // the turn under subject-a is seen though subject-b's last decision listed the reader as CANNOT_ASSESS
  assert.deepStrictEqual(kindsOf(readReaderBlindness(a.booked, now("C", "S"), undefined)), ["READER_WENT_BLIND:reader-a"]);
  // subject-b's own history is read on its own, and its unpaired record is a wall named by its place among subject-b's finals
  const b = bookedFromJournal(journal, "subject-b");
  const bWall = b.booked.state === "READ" ? b.booked.decisions[b.booked.decisions.length - 1] : undefined;
  assert.ok(bWall !== undefined && "wall" in bWall && bWall.wall.includes("final decision 3"), JSON.stringify(b.booked));
  // the count runs over one subject's decisions: blind, blind under subject-a with subject-b reading between them
  const run = journalOf([
    { n: 1, ids: "reader-a|reader-b", kinds: "CANNOT_ASSESS|SILENT" },
    { n: 2, ids: "reader-a|reader-b", kinds: "SILENT|SILENT", subject: "subject-b" },
    { n: 3, ids: "reader-a|reader-b", kinds: "CANNOT_ASSESS|SILENT" },
  ]);
  const ra = bookedFromJournal(run, "subject-a");
  assert.strictEqual(ra.finals, 2);
  assert.deepStrictEqual(kindsOf(readReaderBlindness(ra.booked, now("C", "S"), { notReadingCount: COUNT })), ["READER_STILL_NOT_READING:reader-a"]);
});

check("RJ-5 · THROUGH THE JOURNAL, A KIND THAT IS NO READING AND A READER LISTED TWICE: each stands as a wall at that final decision, named by its place among the subject's finals and counted in the line; the final decisions after it are read, and a turn after it is seen", () => {
  for (const [ids, kinds, found] of [
    ["reader-a", "PASS", 'the kind "PASS"'],
    ["reader-a|reader-a", "SILENT|CANNOT_ASSESS", "the reader reader-a twice"],
  ] as const) {
    const read = bookedFromJournal(journalOf([{ n: 1, ids: "reader-a", kinds: "SILENT" }, { n: 2, ids, kinds }, { n: 3, ids: "reader-a", kinds: "ALARM" }]), "subject-a");
    assert.ok(read.booked.state === "READ" && read.booked.decisions.length === 3, JSON.stringify(read.booked));
    const wall = read.booked.state === "READ" ? read.booked.decisions[1] : undefined;
    assert.ok(wall !== undefined && "wall" in wall && wall.wall.includes("final decision 2") && wall.wall.includes(found), JSON.stringify(read.booked));
    assert.ok(read.line.includes("3 final decision(s)") && read.line.includes("1 of them faulty") && read.line.includes("final decision 2"), read.line);
    assert.deepStrictEqual(kindsOf(readReaderBlindness(read.booked, now("C", "S"), undefined)), ["READER_WENT_BLIND:reader-a"]);
  }
});

check("RJ-6 · A LAST LINE SET ASIDE: the verified prefix is read, and the line says a last line was set aside, with the journal's own detail, and that the latest decision may be missing; a journal that does not say whether it set one aside is said to be not known; a real journal that set none aside says nothing of it", () => {
  const records = journalOf([{ n: 1, ids: "reader-a", kinds: "SILENT" }]).getAll();
  const setAside = bookedFromJournal(
    { getAll: () => records, getLoadState: () => "LOADED_VERIFIED", getQuarantine: () => ({ raw: "{not json", detail: "the last line does not parse (made for the test)" }) },
    "subject-a"
  );
  assert.deepStrictEqual(setAside.booked, { state: "READ", decisions: [{ sensorIds: ["reader-a"], sensorKinds: ["SILENT"] }] });
  assert.ok(
    setAside.line.includes("a last line was set aside") && setAside.line.includes("the last line does not parse (made for the test)") && setAside.line.includes("the latest decision may be missing"),
    setAside.line
  );
  const unknown = bookedFromJournal({ getAll: () => records, getLoadState: () => "LOADED_VERIFIED" }, "subject-a");
  assert.ok(unknown.line.includes("whether a last line was set aside is not known"), unknown.line);
  const none = bookedFromJournal(journalOf([{ n: 1, ids: "reader-a", kinds: "SILENT" }]), "subject-a");
  assert.ok(!none.line.includes("set aside"), none.line);
});

console.log("\n-- what the module is --");

check("RB-15 · A NOTICE-RAISER, NOT A VOTE: the module makes no verdict, writes no file and raises nothing itself; a reader with no reason is said to have given none", () => {
  const source = readFileSync(join(__dirname, "index.ts"), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/\b(alarm|silent|cannotAssess)\s*\(/.test(source), "the module constructs a verdict");
  assert.ok(!/from\s+"(fs|node:fs)"/.test(source) && !/\brequire\s*\(/.test(source), "the module reaches for a file");
  const r = readReaderBlindness(booked("SS"), [{ reader: "reader-a", kind: "CANNOT_ASSESS", reason: "" }], undefined);
  assert.ok(r.notices[0].lines[1].includes("the reader gave no reason"));
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
