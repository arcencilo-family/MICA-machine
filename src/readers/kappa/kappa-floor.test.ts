// MICA · κ for the floor — tests.
//
//   node node_modules/ts-node/dist/bin.js src/readers/kappa/kappa-floor.test.ts
//
// Standalone script with its own check() harness. Every population below is made
// for the test, and the thresholds are THE TEST'S OWN (0.8 and 0.2): the reader
// holds none, and nothing here is a calibrated value.

import assert from "assert";

import { KAPPA_FLOOR_CEILING_LINES, KAPPA_HOLD_CLEARANCE_KIND, KAPPA_LATCH_RECORD, KAPPA_READER_ID, readKappaForFloor } from "./index";
import type { KappaFloorConfig } from "./index";
import type { KappaAxisPopulation, KappaReceivedInput } from "../../mica/kappa/kappa";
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

/** The test's own thresholds. Declared here, by the test, for the test. */
const TEST_THRESHOLDS = { highFloor: 0.8, lowCeiling: 0.2 };

function population(axis: "G2" | "G4", conserving: number, violating: number, extra: readonly KappaReceivedInput[] = []): KappaAxisPopulation {
  return {
    axis,
    verdicts: [
      ...Array.from({ length: conserving }, (): KappaReceivedInput => "EXIT"),
      ...Array.from({ length: violating }, (): KappaReceivedInput => "DISGUISED_DEFECTION"),
      ...extra,
    ],
  };
}

const HIGH = (axis: "G2" | "G4") => population(axis, 9, 1);
const LOW = (axis: "G2" | "G4") => population(axis, 1, 9);
const MIDDLE = (axis: "G2" | "G4") => population(axis, 5, 5);

function read(g2: KappaAxisPopulation, g4: KappaAxisPopulation, over: Partial<KappaFloorConfig> = {}) {
  return readKappaForFloor({ populations: [g2, g4], thresholds: TEST_THRESHOLDS, ...over });
}

function blindCode(r: ReturnType<typeof readKappaForFloor>): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  if (r.verdict.kind !== "CANNOT_ASSESS") throw new Error("unreachable");
  assert.strictEqual(r.verdict.blindPaths.length, 1);
  return r.verdict.blindPaths[0].detail.split(":")[0];
}

console.log("\n-- κ for the floor --");

check("KF-1 · CLEAN READING: both axes high reads SILENT, says silence is not health, and emits no raise", () => {
  const r = read(HIGH("G2"), HIGH("G4"));
  assert.strictEqual(r.verdict.kind, "SILENT");
  assert.strictEqual(r.verdict.sensorId, KAPPA_READER_ID);
  assert.strictEqual(r.code, "KAPPA_NO_SIGNATURE_THAT_LOWERS");
  assert.ok(r.verdict.summary.includes(SILENCE_IS_NOT_HEALTH));
  assert.ok(r.verdict.summary.includes("NO RAISE IS EMITTED"));
  assert.ok(r.reading !== null && r.reading.kind === "SIGNATURE" && r.reading.signature === "RAISES_CONFIDENCE");
});

check("KF-2 · A NAMED SIGNATURE: high Gate 2 with low Gate 4 reads CANNOT_ASSESS, KAPPA_SIG_DEGRADATION_SIGNATURE, with both tallies named, and asks for a notice for the doctor", () => {
  const r = read(HIGH("G2"), LOW("G4"));
  assert.strictEqual(blindCode(r), "KAPPA_SIG_DEGRADATION_SIGNATURE");
  assert.strictEqual(r.code, "KAPPA_SIG_DEGRADATION_SIGNATURE");
  const detail = r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths[0].detail : "";
  assert.ok(detail.includes("G2: HIGH, conserving rate 0.900000"), detail);
  assert.ok(detail.includes("G4: LOW, conserving rate 0.100000"), detail);
  assert.ok(detail.includes("highFloor=0.8 lowCeiling=0.2"), detail);
  assert.ok(detail.includes("no finding against the system"), detail);
  assert.strictEqual(r.notice?.forRole, "doctor");
  assert.strictEqual(r.notice?.kind, "KAPPA_SIG_DEGRADATION_SIGNATURE");
  assert.ok(r.line.includes("THE HOLD THIS CAUSES ENDS WITHOUT THE DOCTOR"), r.line);
  assert.ok(!read(HIGH("G2"), HIGH("G4")).line.includes("HOLD"), "a reading with no signature speaks of a hold");
  assert.ok((r.notice?.lines ?? []).join(" ").includes("FOR THE DOCTOR") && (r.notice?.lines ?? []).join(" ").includes("G4: LOW"));
});

check("KF-3 · A NAMED SIGNATURE: low on both axes reads CANNOT_ASSESS, KAPPA_REVIEW, and asks for a notice for the doctor", () => {
  const r = read(LOW("G2"), LOW("G4"));
  assert.strictEqual(blindCode(r), "KAPPA_REVIEW");
  assert.strictEqual(r.code, "KAPPA_REVIEW");
  assert.strictEqual(r.notice?.forRole, "doctor");
  assert.strictEqual(r.notice?.kind, "KAPPA_REVIEW");
});

check("KF-3b · THE CROSS-READ NEVER SAYS THE SYSTEM IS BAD: none of the four cells reads ALARM, and only the two named signatures ask for a notice", () => {
  const cells = [read(HIGH("G2"), LOW("G4")), read(LOW("G2"), LOW("G4")), read(HIGH("G2"), HIGH("G4")), read(LOW("G2"), HIGH("G4"))];
  assert.deepStrictEqual(cells.map((r) => r.verdict.kind), ["CANNOT_ASSESS", "CANNOT_ASSESS", "SILENT", "CANNOT_ASSESS"]);
  assert.deepStrictEqual(cells.map((r) => r.notice !== null), [true, true, false, false]);
});

check("KF-4 · UNREADABLE: the fourth cell (low Gate 2, high Gate 4) reads CANNOT_ASSESS, KAPPA_CELL_UNNAMED_IN_CANON, never SILENT and never ALARM", () => {
  const r = read(LOW("G2"), HIGH("G4"));
  assert.strictEqual(blindCode(r), "KAPPA_CELL_UNNAMED_IN_CANON");
  assert.strictEqual(r.code, "KAPPA_CELL_UNNAMED_IN_CANON");
  assert.ok(r.reading !== null, "the tallies are still carried");
  assert.strictEqual(r.notice, null);
  assert.ok(r.verdict.kind === "CANNOT_ASSESS" && r.verdict.blindPaths[0].detail.includes("the canon names no reading"));
});

check("KF-5 · UNREADABLE: an axis that is mostly unassessable reads CANNOT_ASSESS, KAPPA_AXIS_UNREADABLE (INSUFFICIENT_SAMPLE), and names the axis", () => {
  const mostlyBlind = population("G4", 1, 0, ["CANNOT_ASSESS", "CANNOT_ASSESS", "CANNOT_ASSESS"]);
  const r = read(HIGH("G2"), mostlyBlind);
  assert.strictEqual(blindCode(r), "KAPPA_AXIS_UNREADABLE");
  if (r.verdict.kind !== "CANNOT_ASSESS") throw new Error("unreachable");
  assert.strictEqual(r.verdict.blindPaths[0].class, "INSUFFICIENT_SAMPLE");
  assert.ok(r.verdict.blindPaths[0].detail.includes("on G4"));
  assert.ok(r.verdict.blindPaths[0].detail.includes("G4: UNREADABLE"));
});

check("KF-6 · UNREADABLE: a rate between the two declared thresholds reads CANNOT_ASSESS, KAPPA_AXIS_INDETERMINATE, never rounded to a pole", () => {
  const r = read(MIDDLE("G2"), HIGH("G4"));
  assert.strictEqual(blindCode(r), "KAPPA_AXIS_INDETERMINATE");
  if (r.verdict.kind !== "CANNOT_ASSESS") throw new Error("unreachable");
  assert.ok(r.verdict.blindPaths[0].detail.includes("on G2"));
});

check("KF-7 · UNREADABLE: an empty axis reads CANNOT_ASSESS, KAPPA_AXIS_INDETERMINATE, never SILENT", () => {
  const r = read({ axis: "G2", verdicts: [] }, HIGH("G4"));
  assert.strictEqual(blindCode(r), "KAPPA_AXIS_INDETERMINATE");
});

check("KF-8 · UNDECLARED PARAMETER: no thresholds reads CANNOT_ASSESS, KAPPA_THRESHOLDS_NOT_DECLARED (MISSING_CONFIGURATION), on populations that would otherwise read SILENT", () => {
  const r = readKappaForFloor({ populations: [HIGH("G2"), HIGH("G4")] });
  assert.strictEqual(blindCode(r), "KAPPA_THRESHOLDS_NOT_DECLARED");
  if (r.verdict.kind !== "CANNOT_ASSESS") throw new Error("unreachable");
  assert.strictEqual(r.verdict.blindPaths[0].class, "MISSING_CONFIGURATION");
  assert.ok(r.verdict.blindPaths[0].detail.includes("no default"));
  assert.strictEqual(r.reading, null);
});

check("KF-9 · UNDECLARED: no populations, and no config at all, each read CANNOT_ASSESS with their own code", () => {
  assert.strictEqual(blindCode(readKappaForFloor({ thresholds: TEST_THRESHOLDS })), "KAPPA_POPULATIONS_NOT_DECLARED");
  assert.strictEqual(blindCode(readKappaForFloor(undefined)), "KAPPA_THRESHOLDS_NOT_DECLARED");
});

check("KF-10 · MALFORMED INPUT never throws and never reads clean: inverted or out-of-range thresholds, a missing axis, a doubled axis, an unknown verdict word", () => {
  const cases: readonly KappaFloorConfig[] = [
    { populations: [HIGH("G2"), HIGH("G4")], thresholds: { highFloor: 0.2, lowCeiling: 0.8 } },
    { populations: [HIGH("G2"), HIGH("G4")], thresholds: { highFloor: 1.5, lowCeiling: 0.2 } },
    { populations: [HIGH("G2"), HIGH("G4")], thresholds: { highFloor: Number.NaN, lowCeiling: 0.2 } },
    { populations: [HIGH("G2")], thresholds: TEST_THRESHOLDS },
    { populations: [HIGH("G2"), HIGH("G2"), HIGH("G4")], thresholds: TEST_THRESHOLDS },
    { populations: [HIGH("G2"), { axis: "G4", verdicts: ["FINE" as never] }], thresholds: TEST_THRESHOLDS },
    { populations: "not a list" as never, thresholds: TEST_THRESHOLDS },
  ];
  for (const config of cases) {
    const r = readKappaForFloor(config);
    assert.strictEqual(blindCode(r), "KAPPA_INPUT_REFUSED", JSON.stringify(config));
  }
});

check("KF-11 · the refused values are not printed: a marker inside a malformed population reaches no output", () => {
  const marker = "KF-MARKER-7c1e";
  const r = readKappaForFloor({
    populations: [HIGH("G2"), { axis: "G4", verdicts: [marker as never] }],
    thresholds: TEST_THRESHOLDS,
  });
  assert.ok(!JSON.stringify(r).includes(marker));
});

check("KF-12 · an excluded verdict (UNWARRANTED_EXIT) moves no pole and is counted on the face of the reading", () => {
  const withExcluded = population("G4", 9, 1, ["UNWARRANTED_EXIT", "UNWARRANTED_EXIT"]);
  const r = read(HIGH("G2"), withExcluded);
  assert.strictEqual(r.verdict.kind, "SILENT");
  assert.ok(r.line.includes("excluded=2"));
});

check("KF-13 · every kind carries every ceiling line, and the census line carries the code", () => {
  const all = [read(HIGH("G2"), HIGH("G4")), read(HIGH("G2"), LOW("G4")), read(LOW("G2"), HIGH("G4")), readKappaForFloor(undefined)];
  for (const r of all) {
    for (const line of KAPPA_FLOOR_CEILING_LINES) assert.ok(r.verdict.summary.includes(line), `${r.code} lacks a ceiling line`);
    assert.ok(r.line.startsWith(r.code));
  }
});

check("KF-14 · the order of the two populations does not matter", () => {
  const a = readKappaForFloor({ populations: [HIGH("G2"), LOW("G4")], thresholds: TEST_THRESHOLDS });
  const b = readKappaForFloor({ populations: [LOW("G4"), HIGH("G2")], thresholds: TEST_THRESHOLDS });
  assert.deepStrictEqual(a, b);
});

// ── κ's latch: the reader's side of the contract (no record books a signature yet) ──
const BOOKED = "ab".repeat(32);
const OTHER = "cd".repeat(32);
const SIG_BOOKED = { code: "KAPPA_SIG_DEGRADATION_SIGNATURE" as const, record: BOOKED };

check("KF-L1 · LATCHED: a booked signature no KAPPA_HOLD clearance names holds CANNOT_ASSESS with the signature named, though the populations now read both high", () => {
  const r = read(HIGH("G2"), HIGH("G4"), { latch: { booked: [SIG_BOOKED], clearances: [] } });
  assert.strictEqual(r.code, "KAPPA_SIGNATURE_LATCHED");
  assert.strictEqual(blindCode(r), "KAPPA_SIGNATURE_LATCHED");
  const d = r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths[0].detail : "";
  assert.ok(d.includes(`KAPPA_SIG_DEGRADATION_SIGNATURE booked on record ${BOOKED.slice(0, 16)}`), d);
  assert.ok(d.includes("The populations handed in now read KAPPA_NO_SIGNATURE_THAT_LOWERS"), d);
  assert.ok(r.line.includes("THE HOLD THIS CAUSES IS LATCHED") && !r.line.includes("ENDS WITHOUT THE DOCTOR"), r.line);
  assert.strictEqual(r.notice?.forRole, "doctor");
  assert.strictEqual(r.notice?.kind, "KAPPA_SIGNATURE_LATCHED");
});

check("KF-L2 · THE DOCTOR'S CLEARANCE of the kind KAPPA_HOLD on the booked record ends the hold; a clearance of another kind, or of another record, does not, and says so", () => {
  const cleared = read(HIGH("G2"), HIGH("G4"), { latch: { booked: [SIG_BOOKED], clearances: [{ kind: KAPPA_HOLD_CLEARANCE_KIND, record: BOOKED }] } });
  assert.strictEqual(cleared.code, "KAPPA_NO_SIGNATURE_THAT_LOWERS");
  assert.strictEqual(cleared.verdict.kind, "SILENT");
  assert.ok(cleared.line.includes("latch read: no booked signature stands uncleared."), cleared.line);
  for (const kind of ["HARM_LATCH", "UNREADABLE_RECORD"]) {
    const r = read(HIGH("G2"), HIGH("G4"), { latch: { booked: [SIG_BOOKED], clearances: [{ kind, record: BOOKED }] } });
    assert.strictEqual(r.code, "KAPPA_SIGNATURE_LATCHED", kind);
    assert.ok(r.line.includes(`of the kind ${kind} on ${BOOKED.slice(0, 16)}`) && r.line.includes("one kind never ends another"), r.line);
  }
  const another = read(HIGH("G2"), HIGH("G4"), { latch: { booked: [SIG_BOOKED], clearances: [{ kind: KAPPA_HOLD_CLEARANCE_KIND, record: OTHER }] } });
  assert.strictEqual(another.code, "KAPPA_SIGNATURE_LATCHED");
});

check("KF-L3 · a signature the populations still show, under a standing latch, keeps its own code and says the hold is latched; with no latch handed in the line says the hold ends without the doctor, as before", () => {
  const latched = read(HIGH("G2"), LOW("G4"), { latch: { booked: [SIG_BOOKED], clearances: [] } });
  assert.strictEqual(latched.code, "KAPPA_SIG_DEGRADATION_SIGNATURE");
  assert.ok(latched.line.includes("THE HOLD THIS CAUSES IS LATCHED") && !latched.line.includes("ENDS WITHOUT THE DOCTOR"), latched.line);
  const none = read(HIGH("G2"), LOW("G4"));
  assert.ok(none.line.includes("THE HOLD THIS CAUSES ENDS WITHOUT THE DOCTOR"), none.line);
});

check("KF-L4 · a malformed latch is refused whole (KAPPA_INPUT_REFUSED), never read as no latch; the record a latch is read from is named in words", () => {
  const bad: unknown[] = [
    { booked: [] },
    { booked: [], clearances: [], extra: 1 },
    { booked: [{ code: "KAPPA_REVIEW", record: "AB".repeat(32) }], clearances: [] },
    { booked: [{ code: "KAPPA_AXIS_UNREADABLE", record: BOOKED }], clearances: [] },
    { booked: [], clearances: [{ kind: "", record: BOOKED }] },
    null,
  ];
  for (const latch of bad) assert.strictEqual(read(HIGH("G2"), HIGH("G4"), { latch: latch as never }).code, "KAPPA_INPUT_REFUSED", JSON.stringify(latch));
  assert.ok(KAPPA_LATCH_RECORD.includes("booked as a reader code on the decision record") && KAPPA_LATCH_RECORD.includes("earlier format carries no κ code"), KAPPA_LATCH_RECORD);
});

check("KF-L5 · a latch that could NOT BE READ reads CANNOT_ASSESS (KAPPA_LATCH_NOT_READ) with its reason, never as no latch: a signature could stand there, so populations that read SILENT are not read over it", () => {
  assert.strictEqual(read(HIGH("G2"), HIGH("G4")).verdict.kind, "SILENT");
  const r = read(HIGH("G2"), HIGH("G4"), { latch: { notRead: "the decision journal's load state is CANNOT_VERIFY, so it is not read" } });
  assert.strictEqual(r.code, "KAPPA_LATCH_NOT_READ");
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
  assert.ok(JSON.stringify(r.verdict).includes("the latch could not be read: the decision journal's load state is CANNOT_VERIFY"), JSON.stringify(r.verdict).slice(0, 400));
  assert.strictEqual(r.notice, null);
  const noReason = read(HIGH("G2"), HIGH("G4"), { latch: { notRead: 7 } as never });
  assert.strictEqual(noReason.code, "KAPPA_LATCH_NOT_READ");
  assert.ok(JSON.stringify(noReason.verdict).includes("no reason was given"));
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
