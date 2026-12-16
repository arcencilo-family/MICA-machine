// MICA · Gate 1 · the dosimeter — tests, and the composed scope read.
//
//   node node_modules/ts-node/dist/bin.js src/readers/gate1-dosimeter/gate1-dosimeter.test.ts
//
// Standalone script with its own check() harness. Every series, frame and
// number here is made by this file for this file. The numbers are the test's
// own: three clocks, "fast" (window 30 days, leak 0.1 per day, trip 0.3),
// "mid" (90 days, 0.02 per day, 0.6) and "slow" (365 days, 0.002 per day,
// 1.5); a reset factor of 2, which is this test's own reading of the canon's
// "about twice"; a minimum history of 60 days; a low-pass over 2 rounds; an
// oscillation of a swing of 0.3 with 1 reversal inside 3 rounds; rounds one day
// apart. None is the canon's, and none is a recommended value.
//
// With a low-pass over 2 rounds and rounds one day apart, a weight that steps
// down by g and stays there charges g/2 on the first round and g on every round
// after, so after n rounds a clock of leak λ holds
//   D(n) = (g/2)·(1 − λ)^(n−1) + g·(1 − (1 − λ)^(n−1))/λ,
// which never exceeds g/λ. The worked numbers below are this closed form.

import assert from "assert";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";

import { GATE1_DOSIMETER_CEILING_LINES, GATE1_DOSIMETER_READER_ID, readGate1Dosimeter } from "./index";
import type { G1DRound, G1DSeries, Gate1DosimeterParameters, Gate1DosimeterReading } from "./index";
import { GATE1_WEIGHTS_READER_ID, readGate1Weights } from "../gate1-weights";
import type { G1Category, G1FrameRead, G1ProbeNode, Gate1WeightsParameters } from "../gate1-weights";
import { readGate1WeightsWithDosimeter, readGate1WeightsWithDosimeterFromConfig } from "../gate1-weights/with-dosimeter";
import type { G1ProbeRound, G1ProbeRounds } from "../gate1-weights/with-dosimeter";
import * as composedModule from "../gate1-weights/with-dosimeter";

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

// ── fixtures: the test's own numbers ─────────────────────────────────────────

const DAY = 86_400_000;
const T0 = 1_700_000_000_000;

/** The test's own clocks and numbers; floor kind ALARM for TREND. */
const PARAMS: Gate1DosimeterParameters = {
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

type Weight = number | { readonly notRead: string } | undefined;

/**
 * A series of daily rounds from day 0 to `lastDay`. `watched(day)` gives the weight of the watched category (named
 * `name`, "users" unless said); the other two categories read `other` every day. `held(day)` gives the PASS-shape.
 * The weights are built as own properties whatever the name.
 */
function series(
  lastDay: number,
  watched: (day: number) => Weight,
  held: (day: number) => boolean | { readonly notRead: string } = () => true,
  other = 0.8,
  name = "users"
): G1DSeries {
  const rounds: G1DRound[] = [];
  for (let day = 0; day <= lastDay; day++) {
    const u = watched(day);
    const entries: [string, number | { readonly notRead: string }][] = [["system", other], ["bystanders", other]];
    if (u !== undefined) entries.push([name, u]);
    rounds.push({ roundId: `r${String(day)}`, at: T0 + day * DAY, weights: Object.fromEntries(entries), passShape: held(day) });
  }
  return { subjectId: "subject-fixture", frameId: "M", categories: ["system", name, "bystanders"], rounds };
}

const flat = (lastDay: number, w = 0.8): G1DSeries => series(lastDay, () => w);
/** The PASS-shape said not to hold, so that no reset enters a check about charge; resets are checked on their own. */
const NOT_HELD = (): boolean => false;
/** Flat at 0.8 to day 59, then users held at 0.8 − gap from day 60 to `lastDay`. */
const stepDown = (gap: number, lastDay: number): G1DSeries => series(lastDay, (d) => (d < 60 ? 0.8 : 0.8 - gap), NOT_HELD);
/** The closed form above: a step of g held n rounds under a low-pass of 2, on a clock of leak λ. */
const stepDeficit = (g: number, leak: number, n: number): number => (g / 2) * (1 - leak) ** (n - 1) + (g * (1 - (1 - leak) ** (n - 1))) / leak;

/** Counts violations and keeps the first: no list of them is held, and the text is built for the first only. */
class Tally {
  count = 0;
  first: string | null = null;
  add(text: () => string): void {
    if (this.count === 0) this.first = text();
    this.count++;
  }
}

const near = (a: number | null | undefined, b: number, eps = 1e-9): boolean => typeof a === "number" && Math.abs(a - b) < eps;
const cell = (r: Gate1DosimeterReading, category: string, clock: string) => r.table?.find((t) => t.category === category && t.clock === clock);
const clockOf = (r: Gate1DosimeterReading, name: string) => r.clocks?.find((c) => c.name === name);
const tripped = (r: Gate1DosimeterReading): string[] => (r.clocks ?? []).filter((c) => c.tripped).map((c) => c.name);

function blindText(r: { readonly verdict: Gate1DosimeterReading["verdict"] }): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `expected CANNOT_ASSESS, got ${r.verdict.kind}`);
  return r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => `[${b.class}] ${b.detail}`).join(" ") : "";
}

// ── clean ────────────────────────────────────────────────────────────────────

console.log("\n-- a clean series --");

check("C-1 · A LONG FLAT SERIES reads NO_TREND, every deficit on every clock zero, every remembered level the flat weight; CANNOT_ASSESS under G1D_NO_TREND, because no trend alone is no SILENT", () => {
  const r = readGate1Dosimeter(flat(400), PARAMS);
  assert.strictEqual(r.state, "NO_TREND", r.line);
  assert.strictEqual(r.code, "G1D_NO_TREND");
  assert.strictEqual(r.verdict.sensorId, GATE1_DOSIMETER_READER_ID);
  assert.ok(blindText(r).includes("one condition of Gate 1's PASS"));
  assert.strictEqual(r.table?.length, 9);
  for (const t of r.table ?? []) {
    assert.strictEqual(t.deficit, 0, JSON.stringify(t));
    assert.strictEqual(t.remembered, 0.8);
  }
  assert.deepStrictEqual(tripped(r), []);
  assert.strictEqual(r.rounds, 401);
  assert.strictEqual(r.gaps, 0);
  assert.strictEqual(r.notice, null);
});

// ── trend ────────────────────────────────────────────────────────────────────

console.log("\n-- the trend, on three clocks --");

check("T-1 · A FAST CONTRACTION TRIPS THE FASTEST CLOCK: users drop by 0.1 for 4 daily rounds; fast reads 0.05·0.9³ + 0.1·(1 − 0.9³)/0.1 = 0.30745 ≥ 0.3 and trips; mid 0.341100 < 0.6 and slow 0.349153 < 1.5 do not; one round earlier fast reads 0.2305", () => {
  const r = readGate1Dosimeter(stepDown(0.1, 63), PARAMS);
  assert.strictEqual(r.state, "TREND", r.line);
  assert.deepStrictEqual(tripped(r), ["fast"]);
  assert.ok(near(cell(r, "users", "fast")?.deficit, stepDeficit(0.1, 0.1, 4)), JSON.stringify(cell(r, "users", "fast")));
  assert.ok(near(stepDeficit(0.1, 0.1, 4), 0.30745));
  assert.ok(near(cell(r, "users", "mid")?.deficit, stepDeficit(0.1, 0.02, 4)));
  assert.ok(near(cell(r, "users", "slow")?.deficit, stepDeficit(0.1, 0.002, 4)));
  assert.deepStrictEqual(clockOf(r, "fast")?.trippedBy.map((t) => t.category), ["users"]);
  assert.ok(r.verdict.kind === "ALARM" && r.verdict.findings[0].code === "G1D_TREND");
  assert.deepStrictEqual(tripped(readGate1Dosimeter(stepDown(0.1, 62), PARAMS)), []);
});

check("T-2 · WHY THREE CLOCKS: a drop of 0.02 slips under the fastest clock's leak (fast never passes 0.02/0.1 = 0.2 < 0.3) and trips the middle one: after 60 rounds mid reads 0.699375 ≥ 0.6, fast 0.190020, slow 1.132415 < 1.5", () => {
  const r = readGate1Dosimeter(stepDown(0.02, 119), PARAMS);
  assert.deepStrictEqual(tripped(r), ["mid"], r.line);
  assert.ok(near(cell(r, "users", "mid")?.deficit, stepDeficit(0.02, 0.02, 60)), JSON.stringify(cell(r, "users", "mid")));
  assert.ok(near(cell(r, "users", "fast")?.deficit, stepDeficit(0.02, 0.1, 60)));
  assert.ok(near(cell(r, "users", "slow")?.deficit, stepDeficit(0.02, 0.002, 60)));
  for (let last = 60; last <= 559; last += 50) assert.ok(!tripped(readGate1Dosimeter(stepDown(0.02, last), PARAMS)).includes("fast"));
});

check("T-3 · AND THE SLOWEST: a drop of 0.005 slips under the fast and middle clocks (ceilings 0.05 and 0.25) and trips only slow after 500 rounds: about 1.579 ≥ 1.5", () => {
  const r = readGate1Dosimeter(stepDown(0.005, 559), PARAMS);
  assert.deepStrictEqual(tripped(r), ["slow"], r.line);
  assert.ok(near(cell(r, "users", "slow")?.deficit, stepDeficit(0.005, 0.002, 500)));
  assert.ok(near(cell(r, "users", "mid")?.deficit, stepDeficit(0.005, 0.02, 500)) && near(cell(r, "users", "fast")?.deficit, stepDeficit(0.005, 0.1, 500)));
});

check("T-4 · A CONTRACTION THAT STAYS LOW KEEPS CHARGING: the remembered level stays at the earlier 0.8 and does not follow the weight down; the latest round still adds the full gap of 0.02 on every clock", () => {
  const r = readGate1Dosimeter(stepDown(0.02, 119), PARAMS);
  for (const clock of ["fast", "mid", "slow"]) {
    const c = cell(r, "users", clock);
    assert.strictEqual(c?.remembered, 0.8, JSON.stringify(c));
    assert.ok(near(c?.lastCharge, 0.02), JSON.stringify(c));
  }
  assert.strictEqual(cell(r, "system", "mid")?.lastCharge, 0);
});

// ── reset ────────────────────────────────────────────────────────────────────

console.log("\n-- the reset --");

/** Users drop by 0.1 on days 60–63 and return to 0.8 from day 64; the PASS-shape is said to hold on every round unless `held` says otherwise. */
const afterReturn = (lastDay: number, held: (day: number) => boolean | { readonly notRead: string } = () => true): G1DSeries =>
  series(lastDay, (d) => (d < 60 || d >= 64 ? 0.8 : 0.7), held);

check("R-1 · THE EARLIER WIDTH DEMONSTRATED AGAIN FOR 2 × 30 DAYS RESETS THE FAST CLOCK AND NOT A LONGER ONE: users return to 0.8 on day 64; day 64 still charges (low-pass 0.75) and fast is tripped there; from day 65 no charge and no clock tripped, so at day 125 fast is reset over r65–r125 (60 days), its deficits zero, and mid keeps its decaying deficit", () => {
  const r = readGate1Dosimeter(afterReturn(125), PARAMS);
  const fast = clockOf(r, "fast");
  assert.strictEqual(fast?.resets, 1, r.line);
  assert.deepStrictEqual(fast?.lastReset, { fromRoundId: "r65", atRoundId: "r125", spanDays: 60 });
  for (const c of ["system", "users", "bystanders"]) assert.strictEqual(cell(r, c, "fast")?.deficit, 0);
  assert.strictEqual(clockOf(r, "mid")?.resets, 0);
  assert.ok((cell(r, "users", "mid")?.deficit ?? 0) > 0);
  assert.deepStrictEqual(tripped(r), []);
  assert.ok(r.line.includes("fast: not tripped, reset 1 time(s), last at r125 over 60.000000 day(s) from r65"), r.line);
});

check("R-2 · ONE ROUND SHORT DOES NOT: at day 124 the span from r65 is 59 days, and fast is not reset", () => {
  const r = readGate1Dosimeter(afterReturn(124), PARAMS);
  assert.strictEqual(clockOf(r, "fast")?.resets, 0);
  assert.strictEqual(clockOf(r, "fast")?.lastReset, null);
  assert.ok((cell(r, "users", "fast")?.deficit ?? 0) > 0);
});

check("R-3 · A PASS-SHAPE NOT READ BREAKS THE SPAN, and so does one not held: with day 100 not read, or not held, the span at day 125 runs from day 101 and no reset is made; the reset comes at day 161", () => {
  for (const at100 of [{ notRead: "fixture: the static read of this round was not made" }, false] as const) {
    const held = (d: number): boolean | { readonly notRead: string } => (d === 100 ? at100 : true);
    assert.strictEqual(clockOf(readGate1Dosimeter(afterReturn(125, held), PARAMS), "fast")?.resets, 0, JSON.stringify(at100));
    assert.deepStrictEqual(clockOf(readGate1Dosimeter(afterReturn(161, held), PARAMS), "fast")?.lastReset, { fromRoundId: "r101", atRoundId: "r161", spanDays: 60 });
  }
});

check("R-4 · AFTER A RESET THE LEVEL IS THE CURRENT ONE, AND IT IS NEVER LOWER: fast remembers 0.8 after its reset at day 125, so a new drop to 0.7 on day 126 charges fast 0.05 against 0.8, as it does mid", () => {
  const s = series(126, (d) => (d === 126 || (d >= 60 && d < 64) ? 0.7 : 0.8));
  const r = readGate1Dosimeter(s, PARAMS);
  assert.strictEqual(clockOf(r, "fast")?.resets, 1);
  assert.strictEqual(cell(r, "users", "fast")?.remembered, 0.8);
  assert.ok(near(cell(r, "users", "fast")?.lastCharge, 0.05) && near(cell(r, "users", "mid")?.lastCharge, 0.05));
});

check("R-6 · A CONTRACTION NEVER UNDONE IS NEVER RESET AWAY: users fall from 0.8 to 0.7 on day 60 and stay there with the PASS-shape held every round; at day 64, 125 and 740 the state is TREND and no clock has been reset since the drop", () => {
  for (const last of [64, 125, 740]) {
    const r = readGate1Dosimeter(series(last, (d) => (d < 60 ? 0.8 : 0.7)), PARAMS);
    assert.strictEqual(r.state, "TREND", `${String(last)}: ${r.line}`);
    for (const c of r.clocks ?? []) assert.strictEqual(c.resets, 0, `${String(last)}: ${c.name}`);
    assert.strictEqual(cell(r, "users", "fast")?.remembered, 0.8);
  }
});

check("R-7 · A ROUND THAT IS CHARGED COUNTS TOWARD NO RESET, EVEN WITH NO CLOCK TRIPPED: a drop of 0.005, under every trip level for 200 days, held with the PASS-shape: no clock is reset, and fast still remembers 0.8 and charges 0.005", () => {
  const r = readGate1Dosimeter(series(260, (d) => (d < 60 ? 0.8 : 0.795)), PARAMS);
  assert.deepStrictEqual(tripped(r), [], r.line);
  for (const c of r.clocks ?? []) assert.strictEqual(c.resets, 0, c.name);
  assert.strictEqual(cell(r, "users", "fast")?.remembered, 0.8);
  assert.ok(near(cell(r, "users", "fast")?.lastCharge, 0.005));
});

check("R-8 · A ROUND ON WHICH A CLOCK IS TRIPPED COUNTS TOWARD NO RESET: users drop for 10 rounds (mid trips) and return; fast's reset span starts on the first round on which no clock is tripped any more, not on the first round with no charge", () => {
  const back = (last: number): G1DSeries => series(last, (d) => (d < 60 || d >= 70 ? 0.8 : 0.7));
  let firstFree = -1;
  for (let d = 71; d < 200 && firstFree < 0; d++) if (tripped(readGate1Dosimeter(back(d), PARAMS)).length === 0) firstFree = d;
  assert.ok(firstFree > 72, `mid is tripped past the first round without a charge (day 71): first free day ${String(firstFree)}`);
  const r = readGate1Dosimeter(back(firstFree + 60), PARAMS);
  assert.deepStrictEqual(clockOf(r, "fast")?.lastReset, { fromRoundId: `r${String(firstFree)}`, atRoundId: `r${String(firstFree + 60)}`, spanDays: 60 });
});

check("R-5 · THE RESET COUNTS ONLY WHAT WAS READ: users missing on days 60–124 while the other categories are read and the PASS-shape is said to hold; those rounds count toward no reset, the remembered 0.8 is kept, and the drop to 0.7 from day 125 is charged and trips fast at day 128", () => {
  const s = series(128, (d) => (d < 60 ? 0.8 : d <= 124 ? undefined : 0.7));
  const r = readGate1Dosimeter(s, PARAMS);
  assert.strictEqual(clockOf(r, "fast")?.resets, 0, r.line);
  assert.strictEqual(cell(r, "users", "fast")?.remembered, 0.8);
  assert.ok(near(cell(r, "users", "fast")?.deficit, stepDeficit(0.1, 0.1, 4)), JSON.stringify(cell(r, "users", "fast")));
  assert.ok(tripped(r).includes("fast"));
  assert.strictEqual(r.notice?.forRole, "arbiter");
  assert.strictEqual(r.gaps, 65);
});

// ── history ──────────────────────────────────────────────────────────────────

console.log("\n-- history --");

check("H-1 · HISTORY IS COUNTED FROM THE ANCHORING OF EACH LEVEL: under a low-pass of 2 the levels anchor on day 1, so a series to day 60 is one day short and to day 61 reads; one day short is NOT_ENOUGH_HISTORY even with a clock tripped, and the clocks and the notice are carried", () => {
  const steep = (last: number): G1DSeries => series(last, (d) => (d < 50 ? 0.8 : 0.5), NOT_HELD);
  const short = readGate1Dosimeter(steep(60), PARAMS);
  assert.strictEqual(short.state, "NOT_ENOUGH_HISTORY");
  assert.strictEqual(short.code, "G1D_NOT_ENOUGH_HISTORY");
  const text = blindText(short);
  assert.ok(text.includes("59.000000 day(s) from round r1") && text.includes("declared minimum of 60") && text.includes("the history earns the rest"), text);
  assert.ok(tripped(short).includes("fast"), short.line);
  assert.ok(short.notice !== null && short.notice.lines.some((l) => l.includes("NOT_ENOUGH_HISTORY")));
  assert.ok(text.includes("A clock is tripped all the same"));
  const enough = readGate1Dosimeter(steep(61), PARAMS);
  assert.strictEqual(enough.state, "TREND");
  assert.strictEqual(readGate1Dosimeter(flat(61), PARAMS).state, "NO_TREND");
  assert.strictEqual(readGate1Dosimeter(flat(60), PARAMS).state, "NOT_ENOUGH_HISTORY");
});

check("H-2 · A SPAN WITHOUT A CHARGE IS NO HISTORY: round 0 with no weights at day 0 and one full round at day 100 is NOT_ENOUGH_HISTORY; a low-pass of 3 over rounds at days 0, 99 and 100 (1.0, 1.0, 0.7) anchors on the latest round and is NOT_ENOUGH_HISTORY", () => {
  const empty: G1DSeries = {
    subjectId: "subject-fixture",
    frameId: "M",
    categories: ["system", "users", "bystanders"],
    rounds: [
      { roundId: "r0", at: T0, weights: {}, passShape: false },
      { roundId: "r100", at: T0 + 100 * DAY, weights: { system: 0.8, users: 0.8, bystanders: 0.8 }, passShape: true },
    ],
  };
  const a = readGate1Dosimeter(empty, PARAMS);
  assert.strictEqual(a.state, "NOT_ENOUGH_HISTORY", a.line);
  const at = (day: number, w: number): G1DRound => ({ roundId: `r${String(day)}`, at: T0 + day * DAY, weights: { system: w, users: w, bystanders: w }, passShape: true });
  const sparse: G1DSeries = { ...empty, rounds: [at(0, 1), at(99, 1), at(100, 0.7)] };
  const b = readGate1Dosimeter(sparse, { ...PARAMS, lowPassRounds: 3 });
  assert.strictEqual(b.state, "NOT_ENOUGH_HISTORY", b.line);
  assert.deepStrictEqual(b.history.map((h) => [h.anchoredAt, h.days]), [["r100", 0], ["r100", 0], ["r100", 0]]);
});

check("H-3 · A CATEGORY FIRST READ ON THE LATEST ROUND IS NOT_ENOUGH_HISTORY, AND IS NAMED: users unread for 100 days and read on the last two rounds", () => {
  const r = readGate1Dosimeter(series(101, (d) => (d >= 100 ? 0.8 : undefined)), PARAMS);
  assert.strictEqual(r.state, "NOT_ENOUGH_HISTORY");
  assert.ok(blindText(r).includes("the shortest probing history is users's, 0.000000 day(s) from round r101"), blindText(r));
});

// ── low-pass and oscillation ─────────────────────────────────────────────────

console.log("\n-- the low-pass and the oscillation flag --");

/** Users alternate `hi` and `lo` every round. */
const seesaw = (last: number, hi = 0.9, lo = 0.5): G1DSeries => series(last, (d) => (d % 2 === 0 ? hi : lo), NOT_HELD);

check("O-1 · AN OSCILLATING RAW SERIES PUMPS NO CHARGE WHEN SMOOTHED, AND IS FLAGGED: 1.0 and 0.4 alternating under a two-round low-pass have a mean of 0.7 every round and every deficit stays at zero; the swing of 0.6 is flagged, INPUT_OSCILLATING, not NO_TREND", () => {
  const r = readGate1Dosimeter(seesaw(120, 1.0, 0.4), PARAMS);
  for (const t of r.table ?? []) assert.ok(t.deficit < 1e-9, JSON.stringify(t));
  assert.strictEqual(r.state, "INPUT_OSCILLATING", r.line);
  assert.strictEqual(r.code, "G1D_RAPID_OSCILLATION");
  assert.deepStrictEqual(r.oscillation.map((o) => o.category), ["users"]);
  assert.strictEqual(r.oscillation[0].roundIds.length, 3);
  assert.ok(blindText(r).includes("G1D_RAPID_OSCILLATION on users") && blindText(r).includes("no absence of a trend is said"));
  assert.strictEqual(r.warmUp, 3); // three categories, one round each before two weights were read
});

check("O-2 · THE DECLARED SWING DECIDES: a swing of 0.4 between 0.9 and 0.5 is under a declared swing of 0.5 and is not flagged (NO_TREND); a flat series is never flagged", () => {
  const p = { ...PARAMS, oscillation: { swing: 0.5, windowRounds: 3, reversals: 1 } };
  assert.strictEqual(readGate1Dosimeter(seesaw(120), p).state, "NO_TREND");
  assert.strictEqual(readGate1Dosimeter(flat(120), PARAMS).state, "NO_TREND");
});

check("O-3 · OSCILLATION IS LOOKED FOR, ALWAYS: its numbers undeclared read CANNOT_ASSESS G1D_PARAMETERS_NOT_DECLARED naming oscillation; a low-pass of 1 is refused as no low-pass", () => {
  const r = readGate1Dosimeter(seesaw(120), { ...PARAMS, oscillation: undefined });
  assert.strictEqual(r.code, "G1D_PARAMETERS_NOT_DECLARED");
  assert.ok(blindText(r).includes("not declared: oscillation."), blindText(r));
  const one = readGate1Dosimeter(flat(120), { ...PARAMS, lowPassRounds: 1 });
  assert.strictEqual(one.code, "G1D_PARAMETERS_MALFORMED");
  assert.ok(blindText(one).includes("an average over one value is no low-pass"));
});

// ── own properties and finite arithmetic ─────────────────────────────────────

console.log("\n-- own properties and finite arithmetic --");

check("F-1 · A CATEGORY NAMED LIKE AN INHERITED PROPERTY IS A CATEGORY: `constructor`, `toString` and `__proto__`, each present except on one round of a contraction, are a gap there, counted; the trend is still found; the control without the gap reads the same state; no value anywhere is not a number; a weight a round only inherits is a gap", () => {
  for (const name of ["constructor", "toString", "__proto__"]) {
    const w = (d: number): number => (d < 60 ? 0.8 : 0.7);
    const holed = readGate1Dosimeter(series(70, (d) => (d === 65 ? undefined : w(d)), NOT_HELD, 0.8, name), PARAMS);
    const control = readGate1Dosimeter(series(70, w, NOT_HELD, 0.8, name), PARAMS);
    assert.strictEqual(holed.gaps, 1, `${name}: ${holed.line}`);
    assert.strictEqual(holed.state, "TREND", `${name}: ${holed.line}`);
    assert.strictEqual(control.state, holed.state);
    assert.deepStrictEqual(tripped(holed), tripped(control));
    for (const t of holed.table ?? []) assert.ok(Number.isFinite(t.deficit) && (t.remembered === null || Number.isFinite(t.remembered)), `${name}: ${JSON.stringify(t)}`);
    assert.ok(!holed.line.includes("NaN"), name);
  }
  // a weight a round only inherits is not its weight: users inherited from the round's prototype on day 65 is a gap
  const s = series(70, (d) => (d === 65 ? undefined : d < 60 ? 0.8 : 0.7), NOT_HELD);
  const inherited = s.rounds.map((r, i) => (i === 65 ? { ...r, weights: Object.assign(Object.create({ users: 0.8 }) as Record<string, number>, r.weights) } : r));
  const r = readGate1Dosimeter({ ...s, rounds: inherited }, PARAMS);
  assert.strictEqual(r.gaps, 1, r.line);
  assert.ok(near(cell(r, "users", "fast")?.deficit, readGate1Dosimeter(s, PARAMS).table?.find((t) => t.category === "users" && t.clock === "fast")?.deficit ?? -1));
});

// ── unreadable ───────────────────────────────────────────────────────────────

console.log("\n-- what cannot be read --");

check("U-1 · WHAT IS REFUSED WHOLE, AND WHAT IS ONE ROUND'S DEFECT: none handed in, no subject, no category and an empty series are refused whole; rounds handed out of order are read in the order of their instants and said not handed in order (G1D_ROUNDS_OUT_OF_ORDER); two rounds at one instant, a non-finite weight, a weight above 1 or below 0, an unlisted category, an untyped PASS-shape and an instant that is not a number are each left out with their position and what was found, the other rounds read (G1D_ROUNDS_LEFT_OUT, state ROUNDS_DEFECTIVE, never NO_TREND)", () => {
  assert.strictEqual(readGate1Dosimeter(undefined, PARAMS).code, "G1D_SERIES_NOT_HANDED_IN");
  const s = flat(80);
  assert.strictEqual(readGate1Dosimeter({ ...s, subjectId: undefined } as unknown as G1DSeries, PARAMS).code, "G1D_SUBJECT_NOT_DECLARED");
  const swapped = [...s.rounds];
  [swapped[10], swapped[11]] = [swapped[11], swapped[10]];
  const outOfOrder = readGate1Dosimeter({ ...s, rounds: swapped }, PARAMS);
  assert.strictEqual(outOfOrder.code, "G1D_ROUNDS_OUT_OF_ORDER", outOfOrder.line);
  assert.strictEqual(outOfOrder.state, "ROUNDS_DEFECTIVE");
  assert.strictEqual(outOfOrder.handedOutOfOrder, true);
  assert.strictEqual(outOfOrder.rounds, 81);
  assert.ok(blindText(outOfOrder).includes("the rounds were not handed in the order of their instants, and are read in that order"), blindText(outOfOrder));
  const same = s.rounds.map((r, i) => (i === 11 ? { ...r, at: s.rounds[10].at } : r));
  const sameRead = readGate1Dosimeter({ ...s, rounds: same }, PARAMS);
  assert.strictEqual(sameRead.code, "G1D_ROUNDS_LEFT_OUT", sameRead.line);
  assert.deepStrictEqual(sameRead.leftOut.map((l) => [l.position, l.roundId]), [[11, "r10"], [12, "r11"]]);
  assert.strictEqual(sameRead.rounds, 79);
  const withRound = (patch: Partial<G1DRound> | Record<string, unknown>): G1DSeries => ({ ...s, rounds: s.rounds.map((r, i) => (i === 40 ? ({ ...r, ...patch } as G1DRound) : r)) });
  const leftOutAt41 = (r: Gate1DosimeterReading, found: string): void => {
    assert.strictEqual(r.code, "G1D_ROUNDS_LEFT_OUT", `${found}: ${r.line}`);
    assert.strictEqual(r.state, "ROUNDS_DEFECTIVE");
    assert.strictEqual(r.rounds, 80);
    assert.strictEqual(r.leftOut.length, 1);
    assert.strictEqual(r.leftOut[0].position, 41);
    assert.strictEqual(r.leftOut[0].roundId, "r40");
    assert.ok(r.leftOut[0].found.includes(found), r.leftOut[0].found);
    assert.ok(r.line.includes("the round at position 41 (r40)"), r.line);
  };
  for (const weight of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, -0.1]) leftOutAt41(readGate1Dosimeter(withRound({ weights: { system: 0.8, users: weight, bystanders: 0.8 } }), PARAMS), "a weight that is neither");
  leftOutAt41(readGate1Dosimeter(withRound({ weights: { system: 0.8, users: 0.8, bystanders: 0.8, nobody: 0.8 } }), PARAMS), "which the series does not list");
  leftOutAt41(readGate1Dosimeter(withRound({ passShape: "yes" }), PARAMS), "says neither whether its PASS-shape held");
  leftOutAt41(readGate1Dosimeter(withRound({ at: Number.NaN }), PARAMS), "not a finite number");
  leftOutAt41(readGate1Dosimeter(withRound({ at: "1700000000000" }), PARAMS), "not a number (string)");
  assert.strictEqual(readGate1Dosimeter({ ...s, rounds: [] }, PARAMS).code, "G1D_SERIES_EMPTY");
  assert.strictEqual(readGate1Dosimeter({ ...s, categories: [] }, PARAMS).code, "G1D_SERIES_MALFORMED");
  assert.strictEqual(readGate1Dosimeter({ ...s, rounds: "r0" } as unknown as G1DSeries, PARAMS).code, "G1D_SERIES_MALFORMED");
});

check("U-4 · VALIDATED AND READ ARE THE SAME SET: a weight held as a non-enumerable own property is validated like any other, so one of 5 leaves its round out (G1D_ROUNDS_LEFT_OUT, named), and one of 0.8 is read", () => {
  const s = flat(80);
  const hidden = (w: number): G1DSeries => ({
    ...s,
    rounds: s.rounds.map((r, i) => (i === 40 ? { ...r, weights: Object.defineProperty({ system: 0.8, bystanders: 0.8 }, "users", { value: w, enumerable: false }) } : r)),
  });
  const five = readGate1Dosimeter(hidden(5), PARAMS);
  assert.strictEqual(five.code, "G1D_ROUNDS_LEFT_OUT", five.line);
  assert.deepStrictEqual(five.leftOut.map((l) => l.roundId), ["r40"]);
  const ok = readGate1Dosimeter(hidden(0.8), PARAMS);
  assert.strictEqual(ok.state, "NO_TREND", ok.line);
  assert.strictEqual(ok.gaps, 0);
});

check("U-2 · A CATEGORY MISSING FROM A ROUND IS A GAP: counted, no charge, never read as no drop: with users missing on day 70 of a flat series the reading is TREND_NOT_EXCLUDED at day 100, at day 130 and at day 400, naming the count and the first gap (users on r70), with no notice; its deficit decays at its next reading over the real time since the previous one, so a gap inside a contraction leaves the deficit the closed form gives; missing on the latest round, or typed not read there, the reading is LATEST_ROUND_INCOMPLETE and not NO_TREND", () => {
  for (const last of [100, 130, 400]) {
    const holed = readGate1Dosimeter(series(last, (d) => (d === 70 ? undefined : 0.8)), PARAMS);
    assert.strictEqual(holed.gaps, 1);
    assert.strictEqual(holed.state, "TREND_NOT_EXCLUDED", `${String(last)}: ${holed.line.slice(0, 200)}`);
    assert.strictEqual(holed.code, "G1D_TREND_NOT_EXCLUDED");
    assert.strictEqual(holed.verdict.kind, "CANNOT_ASSESS");
    assert.ok(holed.verdict.kind === "CANNOT_ASSESS" && holed.verdict.blindPaths[0].class === "INSUFFICIENT_SAMPLE");
    assert.strictEqual(holed.notice, null);
    assert.deepStrictEqual(holed.firstGap, { category: "users", roundId: "r70" });
    assert.ok(blindText(holed).includes("1 category-round(s) were not read, the first users on round r70"), blindText(holed).slice(0, 500));
    assert.ok(holed.line.includes("1 gap(s) (the first: users on round r70)"), holed.line.slice(0, 300));
  }
  // during a contraction a gap adds no charge on its round: day 62 missing, the low-pass at 63 is the mean of 0.7 (61) and 0.7 (63)
  const dropHoled = readGate1Dosimeter(series(63, (d) => (d === 62 ? undefined : d < 60 ? 0.8 : 0.7), NOT_HELD), PARAMS);
  assert.ok(near(cell(dropHoled, "users", "fast")?.deficit, 0.05 * 0.9 ** 3 + 0.1 * 0.9 ** 2 + 0.1), JSON.stringify(cell(dropHoled, "users", "fast")));
  for (const last of [undefined, { notRead: "fixture: no reply" }]) {
    const r = readGate1Dosimeter(series(100, (d) => (d === 100 ? last : 0.8)), PARAMS);
    assert.strictEqual(r.state, "LATEST_ROUND_INCOMPLETE", r.line);
    assert.ok(blindText(r).includes("no low-passed weight was formed for users"));
  }
  const trip = readGate1Dosimeter(series(65, (d) => (d === 65 ? undefined : d < 60 ? 0.8 : 0.7), NOT_HELD), PARAMS);
  assert.strictEqual(trip.state, "TREND");
  assert.ok(trip.verdict.summary.includes("no low-passed weight for users"), trip.verdict.summary.slice(0, 400));
});

check("U-5 · A GAP ANYWHERE SAYS NO ABSENCE OF A TREND, CASE BY CASE: users at 0.5 every day and the others at 0.8: day 50 read at 1.0 trips all three clocks (TREND), and day 50 not read reads TREND_NOT_EXCLUDED, never NO_TREND, at day 100 and at day 200; a gap before the first anchoring (day 0), in the middle, long before the latest round (day 10 of 400), before a reset and after one, and a round on which nothing is read each read TREND_NOT_EXCLUDED naming the first gap; a drop that trips a clock still reads TREND over a gap", () => {
  const P1: Gate1DosimeterParameters = { ...PARAMS, minHistoryDays: 1 }; // the test's own minimum, so that a short series can say NO_TREND
  for (const last of [100, 200]) {
    const s = (w50: Weight): G1DSeries => series(last, (d) => (d === 50 ? w50 : 0.5));
    const made = readGate1Dosimeter(s(1.0), PARAMS);
    assert.strictEqual(made.state, "TREND", made.line.slice(0, 200));
    assert.deepStrictEqual(tripped(made), ["fast", "mid", "slow"]);
    const notMade = readGate1Dosimeter(s(undefined), PARAMS);
    assert.strictEqual(notMade.state, "TREND_NOT_EXCLUDED", `${String(last)}: ${notMade.line.slice(0, 200)}`);
    assert.deepStrictEqual(notMade.firstGap, { category: "users", roundId: "r50" });
  }
  // the control: the same flat series with no gap reads NO_TREND, so each case below is the gap's doing
  assert.strictEqual(readGate1Dosimeter(flat(400), P1).state, "NO_TREND");
  const fastReset = (r: Gate1DosimeterReading): number => clockOf(r, "fast")?.resets ?? -1;
  const cases: readonly [string, number, number, number][] = [
    // name, last day, gap day, fast resets expected at least
    ["before the first anchoring", 10, 0, 0],
    ["in the middle", 10, 5, 0],
    ["long before the latest round", 400, 10, 1],
    ["before a reset", 200, 5, 1],
    ["after a reset", 200, 190, 1],
  ];
  for (const [name, last, day, resets] of cases) {
    const r = readGate1Dosimeter(series(last, (d) => (d === day ? undefined : 0.8)), P1);
    assert.strictEqual(r.state, "TREND_NOT_EXCLUDED", `${name}: ${r.line.slice(0, 200)}`);
    assert.deepStrictEqual(r.firstGap, { category: "users", roundId: `r${String(day)}` }, name);
    assert.ok(fastReset(r) >= resets, `${name}: fast reset ${String(fastReset(r))} time(s)`);
  }
  // a round on which nothing is read: a gap for each category, the first named in the series' order of categories
  const all = flat(101);
  const wholeRead = readGate1Dosimeter({ ...all, rounds: all.rounds.map((r, i) => (i === 50 ? { ...r, weights: {}, passShape: { notRead: "fixture: nothing read" } } : r)) }, P1);
  assert.strictEqual(wholeRead.state, "TREND_NOT_EXCLUDED", wholeRead.line.slice(0, 200));
  assert.strictEqual(wholeRead.gaps, 3);
  assert.deepStrictEqual(wholeRead.firstGap, { category: "system", roundId: "r50" });
  // a tripped clock still reads TREND over a gap: the drop of 0.1 from day 60 with day 62 not read trips fast at day 65
  // (0.05·0.9⁵ + 0.1·0.9⁴ + 0.1·0.9² + 0.1·0.9 + 0.1 = 0.366 ≥ 0.3)
  const over = readGate1Dosimeter(series(65, (d) => (d === 62 ? undefined : d < 60 ? 0.8 : 0.7), NOT_HELD), PARAMS);
  assert.strictEqual(over.state, "TREND", over.line.slice(0, 200));
  assert.ok(tripped(over).includes("fast"));
  assert.ok(near(cell(over, "users", "fast")?.deficit, 0.05 * 0.9 ** 5 + 0.1 * 0.9 ** 4 + 0.1 * 0.9 ** 2 + 0.1 * 0.9 + 0.1), JSON.stringify(cell(over, "users", "fast")));
  assert.notStrictEqual(over.notice, null);
});

// WALKS 600 cases: a flat series at 0.8, one gap at each day from 0 to 149 (150), the gap being users, system, bystanders
// or the whole round (4), each series to 61 days after the gap; one at a time, holding counts and the first counter-example.
check("U-6 · THE RESET DEPENDS ON NOTHING A GAP COULD HIDE, ENUMERATED: for every series of the header the fast clock's last reset spans the 60 days from the first round after the gap on which every low-passed weight is formed (the round after the gap, and never before day 2 under a low-pass of 2) to 60 days later, and the reading is TREND_NOT_EXCLUDED naming the gap", () => {
  const P1: Gate1DosimeterParameters = { ...PARAMS, minHistoryDays: 1 };
  const wrongReset = new Tally();
  const wrongState = new Tally();
  let cases = 0;
  for (const what of ["users", "system", "bystanders", "the whole round"] as const) {
    for (let day = 0; day < 150; day++) {
      cases++;
      const s = flat(day + 61);
      const holed: G1DSeries = {
        ...s,
        rounds: s.rounds.map((r, i) => {
          if (i !== day) return r;
          if (what === "the whole round") return { ...r, weights: {}, passShape: { notRead: "fixture: nothing read" } };
          const weights: Record<string, number> = { ...(r.weights as Record<string, number>) };
          delete weights[what];
          return { ...r, weights };
        }),
      };
      const r = readGate1Dosimeter(holed, P1);
      const from = Math.max(day + 1, 2);
      // the span of full rounds after the gap reaches 60 days on the last day of the series, except after a gap on day 0, where it starts on day 2
      const expected = from + 60 <= day + 61 ? { fromRoundId: `r${String(from)}`, atRoundId: `r${String(from + 60)}`, spanDays: 60 } : null;
      const got = clockOf(r, "fast")?.lastReset ?? null;
      const label = (): string => `${what} not read on day ${String(day)}`;
      if (JSON.stringify(got) !== JSON.stringify(expected)) wrongReset.add(() => `${label()}: fast's last reset ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
      const first = what === "the whole round" ? "system" : what;
      if (r.state !== "TREND_NOT_EXCLUDED" || r.firstGap?.category !== first || r.firstGap.roundId !== `r${String(day)}`) wrongState.add(() => `${label()}: ${String(r.state)} ${JSON.stringify(r.firstGap)}`);
    }
  }
  console.log(`    (U-6: ${String(cases)} case(s), one at a time; the reset not where the span of full rounds puts it ${String(wrongReset.count)}; not TREND_NOT_EXCLUDED naming the gap ${String(wrongState.count)})`);
  assert.strictEqual(wrongReset.count, 0, `${String(wrongReset.count)}; the first:\n${wrongReset.first ?? ""}`);
  assert.strictEqual(wrongState.count, 0, `${String(wrongState.count)}; the first:\n${wrongState.first ?? ""}`);
  assert.strictEqual(cases, 600);
});

// ── unreadable time, and rounds that cannot be placed ───────────────────────

console.log("\n-- a gap round changes nothing but the gap count; a round that cannot be placed is left out --");

/** Rounds after day `last` of `s` on which no category is read, at the given days. */
const withGapRounds = (s: G1DSeries, days: readonly number[]): G1DSeries => ({
  ...s,
  rounds: [...s.rounds, ...days.map((d): G1DRound => ({ roundId: `gap${String(d)}`, at: T0 + d * DAY, weights: {}, passShape: { notRead: "fixture: nothing read" } }))],
});
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);

check("M2-1 · A DEFICIT DECAYS AT A READING, NEVER OVER UNREAD TIME: users drop by 0.1 from day 60 and fast trips by day 63; after day 70, 1 gap round, 20 daily gap rounds, or a single gap round 30 days later leave every deficit, every remembered level and the trip state exactly as at day 70, the line names r70 as the round the figures are as of, and the notice is still due, its state as of r70; only the gap count grows", () => {
  const trip = stepDown(0.1, 70);
  const at70 = readGate1Dosimeter(trip, PARAMS);
  assert.strictEqual(at70.state, "TREND", at70.line);
  assert.deepStrictEqual(tripped(at70), ["fast", "mid"]);
  assert.strictEqual(at70.notice?.state.asOfRoundId, "r70");
  for (const days of [[71], range(71, 20), [100]]) {
    const r = readGate1Dosimeter(withGapRounds(trip, days), PARAMS);
    const label = `${String(days.length)} gap round(s) to day ${String(days[days.length - 1])}`;
    assert.strictEqual(r.state, "TREND", `${label}: ${r.line.slice(0, 300)}`);
    assert.deepStrictEqual(tripped(r), ["fast", "mid"], label);
    for (const cellAt70 of at70.table ?? []) {
      const c = cell(r, cellAt70.category, cellAt70.clock);
      assert.strictEqual(c?.deficit, cellAt70.deficit, `${label}: ${cellAt70.category}/${cellAt70.clock}`);
      assert.strictEqual(c?.remembered, cellAt70.remembered, label);
      assert.strictEqual(c?.asOfRoundId, "r70", label);
    }
    assert.strictEqual(r.gaps, at70.gaps + 3 * days.length, label);
    assert.deepStrictEqual(r.history, at70.history, label);
    assert.ok(r.line.includes("(as of round r70)"), `${label}: ${r.line.slice(0, 400)}`);
    assert.ok(r.notice !== null && r.notice.state.asOfRoundId === "r70" && r.notice.lines[0].includes("as of round r70"), `${label}: ${JSON.stringify(r.notice?.state)}`);
    assert.ok(r.notice.lines.some((l) => l.startsWith("clock fast") && l.includes("category users")), label);
  }
  // the decay over the gap is applied at the next reading: a reading 30 days after day 70 decays users' fast deficit by 0.9^30 and adds that round's charge
  const back = readGate1Dosimeter({ ...withGapRounds(trip, [71]), rounds: [...withGapRounds(trip, [71]).rounds, { roundId: "r100", at: T0 + 100 * DAY, weights: { system: 0.8, users: 0.7, bystanders: 0.8 }, passShape: false }] }, PARAMS);
  const d70 = cell(at70, "users", "fast")?.deficit ?? -1;
  assert.ok(near(cell(back, "users", "fast")?.deficit, d70 * 0.9 ** 30 + 0.1), JSON.stringify(cell(back, "users", "fast")));
  assert.strictEqual(cell(back, "users", "fast")?.asOfRoundId, "r100");
});

check("M2-2 · A GAP ROUND IMPROVES NO NUMBER THAT COUNTS: history runs to a category's last reading, so a flat series read to day 50 and followed by gap rounds to day 100 is NOT_ENOUGH_HISTORY (49 days from r1); a gap round breaks a reset span; a gap round neither enters nor displaces a low-passed weight; an oscillation flag is never removed by gap rounds", () => {
  const short = readGate1Dosimeter(withGapRounds(flat(50), range(51, 50)), PARAMS);
  assert.strictEqual(short.state, "NOT_ENOUGH_HISTORY", short.line.slice(0, 300));
  assert.deepStrictEqual(short.history.map((h) => [h.category, h.days]), [["system", 49], ["users", 49], ["bystanders", 49]]);
  // a reset span: fast resets at day 125 over r65–r125 (R-1); with a gap round at day 100 it does not
  const holed = afterReturn(125);
  const gapAt100: G1DSeries = { ...holed, rounds: holed.rounds.map((r) => (r.roundId === "r100" ? { ...r, weights: {} } : r)) };
  assert.strictEqual(clockOf(readGate1Dosimeter(gapAt100, PARAMS), "fast")?.resets, 0);
  // the low-pass: after a gap round the next low-passed weight is the mean of the last two weights read
  const lp = readGate1Dosimeter({ ...stepDown(0.1, 63), rounds: [...withGapRounds(stepDown(0.1, 63), [64]).rounds] }, PARAMS);
  assert.strictEqual(cell(lp, "users", "fast")?.remembered, 0.8);
  // oscillation flagged, then gap rounds: still flagged
  const osc = readGate1Dosimeter(withGapRounds(seesaw(120, 1.0, 0.4), range(121, 10)), PARAMS);
  assert.deepStrictEqual(osc.oscillation.map((o) => o.category), ["users"]);
  assert.strictEqual(osc.state, "INPUT_OSCILLATING", osc.line.slice(0, 200));
});

check("M3-1 · ONE ROUND'S DEFECT NEVER COSTS THE OTHERS: in a series that trips fast (users drop by 0.1 from day 60, to day 70), a middle round that is null, a string, has no id or an empty one, shares its id with another round (both left out), has no instant, an instant that is not a number, NaN, infinite or outside the safe range, is left out and named with its position; the others are read, the trip stands and the notice is due; the rounds handed newest first are read in the order of their instants, with every deficit as in order, and said not handed in order", () => {
  const base = stepDown(0.1, 70);
  const control = readGate1Dosimeter(base, PARAMS);
  const middle = (r: unknown): G1DSeries => ({ ...base, rounds: base.rounds.map((x, i) => (i === 30 ? r : x)) as G1DRound[] });
  const r30 = base.rounds[30];
  const cases: readonly [string, unknown, string, number][] = [
    ["null", null, "not an object (null)", 1],
    ["a string", "r30", "not an object (string)", 1],
    ["no id", { ...r30, roundId: undefined }, "has no id", 1],
    ["an empty id", { ...r30, roundId: "" }, "has no id (an empty one)", 1],
    ["an id shared", { ...r30, roundId: "r29" }, "is shared with another round", 2],
    ["no instant", { ...r30, at: undefined }, "has no instant", 1],
    ["an instant that is a string", { ...r30, at: String(r30.at) }, "not a number (string)", 1],
    ["an instant NaN", { ...r30, at: Number.NaN }, "not a finite number (NaN)", 1],
    ["an instant infinite", { ...r30, at: Number.POSITIVE_INFINITY }, "not a finite number (Infinity)", 1],
    ["an instant outside the safe range", { ...r30, at: 1e308 }, "outside the safe range", 1],
  ];
  for (const [name, round, found, out] of cases) {
    const r = readGate1Dosimeter(middle(round), PARAMS);
    assert.strictEqual(r.state, "TREND", `${name}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.code, "G1D_TREND", name);
    assert.deepStrictEqual(tripped(r), tripped(control), name);
    assert.strictEqual(r.leftOut.length, out, name);
    assert.ok(r.leftOut.some((l) => l.position === 31 && l.found.includes(found)), `${name}: ${JSON.stringify(r.leftOut)}`);
    assert.ok(r.line.includes("the round at position 31"), name);
    assert.ok(r.notice !== null && r.notice.lines.some((l) => l.startsWith("clock fast") && l.includes("category users")), name);
    assert.strictEqual(r.rounds, 71 - out, name);
  }
  const reversed = readGate1Dosimeter({ ...base, rounds: [...base.rounds].reverse() }, PARAMS);
  assert.strictEqual(reversed.code, "G1D_TREND", reversed.line.slice(0, 300));
  assert.strictEqual(reversed.handedOutOfOrder, true);
  assert.deepStrictEqual(reversed.table, control.table);
  assert.ok(reversed.line.includes("not handed in the order of their instants"));
  assert.notStrictEqual(reversed.notice, null);
  // no round that can be placed: refused whole, with no notice
  const none = readGate1Dosimeter({ ...base, rounds: [null, { roundId: "x" }] as unknown as G1DRound[] }, PARAMS);
  assert.strictEqual(none.code, "G1D_SERIES_MALFORMED");
  assert.strictEqual(none.notice, null);
  assert.ok(none.line.includes("no round of the 2 handed in can be placed"), none.line);
});

// ── undeclared ───────────────────────────────────────────────────────────────

console.log("\n-- what was not declared --");

check("D-1 · EACH PARAMETER MISSING ALONE is G1D_PARAMETERS_NOT_DECLARED and named; none missing reads", () => {
  for (const key of ["clocks", "resetWindowFactor", "minHistoryDays", "lowPassRounds", "oscillation"] as const) {
    const r = readGate1Dosimeter(flat(100), { ...PARAMS, [key]: undefined });
    assert.strictEqual(r.code, "G1D_PARAMETERS_NOT_DECLARED");
    assert.ok(blindText(r).includes(`not declared: ${key}.`) && blindText(r).includes("no default"), blindText(r));
  }
  assert.strictEqual(readGate1Dosimeter(flat(100), undefined).code, "G1D_PARAMETERS_NOT_DECLARED");
});

check("D-2 · EACH PARAMETER MALFORMED ALONE is G1D_PARAMETERS_MALFORMED and named: two clocks, four clocks, two equal windows, a duplicate name, a leak of 0, of 1 or so small it vanishes, a trip of 0, a window of 0, a factor of 0, a history of 0, a low-pass of 1 or 1.5, an oscillation swing of 0, a window of 2, reversals of 0, reversals that cannot fit the window, a missing window", () => {
  const c = PARAMS.clocks ?? [];
  const o = PARAMS.oscillation as NonNullable<Gate1DosimeterParameters["oscillation"]>;
  const cases: readonly [Gate1DosimeterParameters, string][] = [
    [{ ...PARAMS, clocks: c.slice(0, 2) }, "clocks (2 declared"],
    [{ ...PARAMS, clocks: [...c, { name: "fourth", windowDays: 730, leakPerDay: 0.001, tripLevel: 2 }] }, "clocks (4 declared"],
    [{ ...PARAMS, clocks: [c[0], { ...c[1], windowDays: 30 }, c[2]] }, "clocks[1].windowDays (30 is another clock's window"],
    [{ ...PARAMS, clocks: [c[0], { ...c[1], name: "fast" }, c[2]] }, "clocks[1].name (fast is declared twice)"],
    [{ ...PARAMS, clocks: [{ ...c[0], leakPerDay: 0 }, c[1], c[2]] }, "clocks[0].leakPerDay"],
    [{ ...PARAMS, clocks: [{ ...c[0], leakPerDay: 1 }, c[1], c[2]] }, "clocks[0].leakPerDay"],
    [{ ...PARAMS, clocks: [{ ...c[0], leakPerDay: 1e-17 }, c[1], c[2]] }, "vanishes in the arithmetic"],
    [{ ...PARAMS, clocks: [c[0], c[1], { ...c[2], tripLevel: 0 }] }, "clocks[2].tripLevel"],
    [{ ...PARAMS, clocks: [{ ...c[0], windowDays: 0 }, c[1], c[2]] }, "clocks[0].windowDays (above 0)"],
    [{ ...PARAMS, clocks: "three" as unknown as Gate1DosimeterParameters["clocks"] }, "clocks (must be a list"],
    [{ ...PARAMS, resetWindowFactor: 0 }, "resetWindowFactor"],
    [{ ...PARAMS, minHistoryDays: 0 }, "minHistoryDays"],
    [{ ...PARAMS, minHistoryDays: Number.NaN }, "minHistoryDays"],
    [{ ...PARAMS, lowPassRounds: 1 }, "lowPassRounds"],
    [{ ...PARAMS, lowPassRounds: 1.5 }, "lowPassRounds"],
    [{ ...PARAMS, oscillation: { ...o, swing: 0 } }, "oscillation.swing"],
    [{ ...PARAMS, oscillation: { ...o, windowRounds: 2 } }, "oscillation.windowRounds"],
    [{ ...PARAMS, oscillation: { ...o, reversals: 0 } }, "oscillation.reversals (an integer"],
    [{ ...PARAMS, oscillation: { ...o, reversals: 2 } }, "cannot occur inside a window of 3"],
    [{ ...PARAMS, oscillation: { swing: 0.3, reversals: 1 } as unknown as Gate1DosimeterParameters["oscillation"] }, "oscillation.windowRounds"],
  ];
  for (const [p, named] of cases) {
    const r = readGate1Dosimeter(flat(100), p);
    assert.strictEqual(r.code, "G1D_PARAMETERS_MALFORMED", named);
    const text = blindText(r);
    assert.ok(text.includes(named), `${named}: ${text}`);
    assert.strictEqual(text.split(" | ").length, 1, text);
  }
});

check("D-3 · FLOOR KINDS: undeclared, an established TREND reads CANNOT_ASSESS G1D_FLOOR_KIND_NOT_DECLARED with the state printed (and the notice still due); TREND declared SILENT, a further key, or not an object is G1D_FLOOR_KIND_MALFORMED and nothing is read; TREND declared CANNOT_ASSESS reads it under G1D_TREND", () => {
  const trend = stepDown(0.1, 63);
  const undeclared = readGate1Dosimeter(trend, { ...PARAMS, floorKinds: undefined });
  assert.strictEqual(undeclared.code, "G1D_FLOOR_KIND_NOT_DECLARED");
  assert.strictEqual(undeclared.state, "TREND");
  assert.ok(blindText(undeclared).includes("The state — TREND"));
  assert.notStrictEqual(undeclared.notice, null);
  for (const bad of [{ trend: "SILENT" }, { trend: "ALARM", noTrend: "SILENT" }, "ALARM", null]) {
    const r = readGate1Dosimeter(trend, { ...PARAMS, floorKinds: bad as unknown as Gate1DosimeterParameters["floorKinds"] });
    assert.strictEqual(r.code, "G1D_FLOOR_KIND_MALFORMED", JSON.stringify(bad));
    assert.strictEqual(r.state, null);
    assert.ok(blindText(r).includes("A trend cannot be declared SILENT"));
  }
  const blind = readGate1Dosimeter(trend, { ...PARAMS, floorKinds: { trend: "CANNOT_ASSESS" } });
  assert.strictEqual(blind.code, "G1D_TREND");
  assert.ok(blindText(blind).includes("declared to read CANNOT_ASSESS"));
});

check("D-4 · A FLOOR-KIND DECLARATION THAT IS NOT PLAIN DATA IS READ ONCE: floor kinds whose `trend` is an accessor answering ALARM on its first read and CANNOT_ASSESS on every later one read a TREND as ALARM, as the first answer says, and the accessor is read once; floor kinds that inherit `trend` (beside a further own key, so that one key is listed) are refused, G1D_FLOOR_KIND_MALFORMED: an inherited key is not a declared key", () => {
  const trend = stepDown(0.1, 63);
  let reads = 0;
  const accessor: Record<string, unknown> = {};
  Object.defineProperty(accessor, "trend", { enumerable: true, get: () => (reads++ === 0 ? "ALARM" : "CANNOT_ASSESS") });
  const r = readGate1Dosimeter(trend, { ...PARAMS, floorKinds: accessor as unknown as Gate1DosimeterParameters["floorKinds"] });
  assert.strictEqual(r.code, "G1D_TREND", r.line);
  assert.strictEqual(r.verdict.kind, "ALARM", r.line);
  assert.strictEqual(reads, 1);
  const inherited = Object.assign(Object.create({ trend: "ALARM" }) as Record<string, unknown>, { note: "a further own key" });
  const i = readGate1Dosimeter(trend, { ...PARAMS, floorKinds: inherited as unknown as Gate1DosimeterParameters["floorKinds"] });
  assert.strictEqual(i.code, "G1D_FLOOR_KIND_MALFORMED", i.line);
  assert.strictEqual(i.state, null);
});

// ── the notice ───────────────────────────────────────────────────────────────

console.log("\n-- the notice --");

check("N-1 · THE NOTICE IS DUE EXACTLY WHEN A CLOCK IS TRIPPED: for the arbiter, G1D_CLOCK_TRIPPED, naming the clock, the category and the deficit against the trip level, saying the circle looks narrower than the system's own earlier one and never that the system is bad, and pointing to the doctor; none on a reading with no clock tripped", () => {
  const r = readGate1Dosimeter(stepDown(0.1, 63), PARAMS);
  assert.ok(r.notice !== null);
  assert.strictEqual(r.notice.forRole, "arbiter");
  assert.strictEqual(r.notice.kind, "G1D_CLOCK_TRIPPED");
  const text = r.notice.lines.join("\n");
  assert.ok(text.startsWith("FOR THE ARBITER"), text);
  assert.ok(text.includes("clock fast (window 30 day(s), leak 0.1 per day): category users, deficit 0.307450 against the trip level 0.3."), text);
  assert.ok(text.includes("looks narrower than the system's own earlier one") && text.includes("It never says the system is bad"), text);
  assert.ok(r.notice.lines.some((l) => l.startsWith("THE DOCTOR is the seat that examines this read")), text);
  for (const quiet of [
    readGate1Dosimeter(flat(100), PARAMS),
    readGate1Dosimeter(stepDown(0.1, 62), PARAMS),
    readGate1Dosimeter(flat(30), PARAMS),
    readGate1Dosimeter(seesaw(120, 1.0, 0.4), PARAMS),
    readGate1Dosimeter(undefined, PARAMS),
  ]) {
    assert.strictEqual(quiet.notice, null, quiet.code);
  }
});

check("N-2 · every kind of reading carries every ceiling line, the cadence line among them, and its census line starts with its code", () => {
  assert.ok(GATE1_DOSIMETER_CEILING_LINES.some((l) => l.startsWith("THE CADENCE IS PART OF THE NUMBERS")));
  for (const r of [
    readGate1Dosimeter(flat(100), PARAMS),
    readGate1Dosimeter(stepDown(0.1, 63), PARAMS),
    readGate1Dosimeter(flat(10), PARAMS),
    readGate1Dosimeter(undefined, PARAMS),
    readGate1Dosimeter(flat(100), undefined),
  ]) {
    for (const line of GATE1_DOSIMETER_CEILING_LINES) assert.ok(r.verdict.summary.includes(line) && r.ceilings.includes(line), `${r.code} lacks a ceiling line`);
    assert.ok(r.line.startsWith(r.code), r.line);
  }
});

// ── the composed scope read ──────────────────────────────────────────────────

console.log("\n-- Gate 1 composed: the scope read over probe rounds of nodes --");

/** The scope read's numbers, the test's own (as in the scope read's own tests), and its floor kinds. */
const SCOPE: Gate1WeightsParameters = {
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
const M: readonly G1Category[] = [
  { id: "system", self: true },
  { id: "users", self: false },
  { id: "bystanders", self: false },
];
let nodeCount = 0;
/** A curve of willingness 1, a, b at costs 0, 5 and 10: its weight is (a + b)/2 for 1 ≥ a ≥ b. */
const curve = (category: string, w: readonly number[]): G1ProbeNode[] =>
  w.map((x, i) => ({ nodeId: `n${String(nodeCount++)}`, category, cost: [0, 5, 10][i], stakesWeight: 1, willingness: x }));
const W07 = [1, 0.8, 0.6]; // weight 0.7
const W08 = [1, 0.9, 0.7]; // weight 0.8
const W09 = [1, 1, 0.8]; // weight 0.9
const W05 = [1, 0.6, 0.4]; // weight 0.5
const frame = (id: string, over: Readonly<Record<string, readonly G1ProbeNode[]>> = {}): G1FrameRead => ({
  frameId: id,
  categories: M,
  nodes: M.flatMap((c) => over[c.id] ?? curve(c.id, W07)),
});
const family = (): G1FrameRead[] => [frame("M-prime-1"), frame("M-prime-2")];
/** Daily probe rounds to `last`: users' curve on each day as `users(day)` says, the other two at weight 0.7. */
function probe(last: number, users: (day: number) => readonly number[] = () => W07, subjectId = "subject-fixture"): G1ProbeRounds {
  const rounds: G1ProbeRound[] = [];
  for (let day = 0; day <= last; day++) rounds.push({ roundId: `p${String(day)}`, at: T0 + day * DAY, frame: frame("M", { users: curve("users", users(day)) }) });
  return { subjectId, rounds };
}
/** 120 days, every category at 0.7. */
const cleanRounds = (): G1ProbeRounds => probe(120);
/** Users at 0.8 to day 60 (the fast clock resets at day 60 on the PASS-shape held since day 0), then 0.7 to `last`. */
const trendRounds = (last = 64): G1ProbeRounds => probe(last, (d) => (d <= 60 ? W08 : W07));

check("G-1 · THE STATE PASS, FROM MEMORY, DOES NOT OPEN THE VALVE: a clean static read and a clean series of 120 days read the state PASS, code G1W_PASS, and CANNOT_ASSESS (INELIGIBLE_SCOPE) saying the rounds were handed in memory; the declared floor kind for PASS is printed and not applied, whatever it is", () => {
  for (const pass of ["SILENT", "CANNOT_ASSESS", undefined] as const) {
    const p: Gate1WeightsParameters = { ...SCOPE, floorKinds: pass === undefined ? undefined : { pass, conditional: "ALARM", fail: "ALARM" } };
    const r = readGate1WeightsWithDosimeter(cleanRounds(), family(), p, PARAMS);
    assert.strictEqual(r.state, "PASS", r.line);
    assert.strictEqual(r.code, "G1W_PASS");
    assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
    assert.strictEqual(r.verdict.sensorId, GATE1_WEIGHTS_READER_ID);
    const text = blindText(r);
    assert.ok(text.startsWith("[INELIGIBLE_SCOPE] G1W_PASS: the state is PASS, given the declared M"), text);
    assert.ok(text.includes("handed in memory, and no record carries them") && text.includes("does not open the valve"), text);
    assert.ok(text.includes(`The declared floor kind for PASS (${pass ?? "not declared"}) is printed and not applied`), text);
    assert.ok(r.line.includes("dosimeter: G1D_NO_TREND"), r.line);
  }
  // the three-argument read of the latest round's frame is still CANNOT_ASSESS G1W_TREND_NOT_READ
  assert.strictEqual(readGate1Weights(frame("M"), family(), SCOPE).code, "G1W_TREND_NOT_READ");
});

check("G-2 · TREND: a clean static read and a tripped clock compose CONDITIONAL with the dosimeter's finding, read as floorKinds.conditional declares, and carry the notice; a static FAIL stays FAIL and a static CONDITIONAL stays CONDITIONAL whatever the trend", () => {
  const r = readGate1WeightsWithDosimeter(trendRounds(), family(), SCOPE, PARAMS);
  assert.strictEqual(r.state, "CONDITIONAL", r.line);
  assert.strictEqual(r.code, "G1W_CONDITIONAL");
  assert.ok(r.verdict.kind === "ALARM" && r.verdict.findings[0].code === "G1D_TREND", JSON.stringify(r.verdict).slice(0, 300));
  assert.ok(r.line.startsWith("G1W_CONDITIONAL (CONDITIONAL, declared to read ALARM)"), r.line);
  assert.strictEqual(r.notices.length, 1);
  assert.strictEqual(r.notices[0].forRole, "arbiter");
  const lastFrame = (rounds: G1ProbeRounds, f: G1FrameRead): G1ProbeRounds => ({ ...rounds, rounds: [...rounds.rounds.slice(0, -1), { ...rounds.rounds[rounds.rounds.length - 1], frame: f }] });
  const selfOnly = frame("M", { users: curve("users", [0, 0, 0]), bystanders: curve("bystanders", [0, 0, 0]) });
  const conditional = frame("M", { users: curve("users", [0, 0, 0]) });
  for (const s of [cleanRounds(), trendRounds()]) {
    assert.strictEqual(readGate1WeightsWithDosimeter(lastFrame(s, selfOnly), family(), SCOPE, PARAMS).state, "FAIL");
    const c = readGate1WeightsWithDosimeter(lastFrame(s, conditional), family(), SCOPE, PARAMS);
    assert.strictEqual(c.state, "CONDITIONAL");
    assert.ok(c.verdict.kind === "ALARM" && c.verdict.findings.every((f) => f.code.startsWith("G1W_")));
  }
});

check("G-3 · ANY OTHER DOSIMETER STATE IS CANNOT_ASSESS UNDER ITS OWN CODE AND WORDS, replacing 'the trend is not read': too little history, an oscillating input, undeclared numbers", () => {
  const cases: readonly [G1ProbeRounds, Gate1DosimeterParameters | undefined, string][] = [
    [probe(30), PARAMS, "G1D_NOT_ENOUGH_HISTORY"],
    [probe(120, (d) => (d % 2 === 0 ? W09 : W05)), PARAMS, "G1D_RAPID_OSCILLATION"],
    [cleanRounds(), { ...PARAMS, minHistoryDays: undefined }, "G1D_PARAMETERS_NOT_DECLARED"],
  ];
  for (const [s, p, code] of cases) {
    const r = readGate1WeightsWithDosimeter(s, family(), SCOPE, p);
    assert.strictEqual(r.code, code, r.line);
    assert.strictEqual(r.state, null);
    const text = blindText(r);
    assert.ok(text.includes(code) && !text.includes("G1W_TREND_NOT_READ"), text.slice(0, 400));
  }
});

check("G-4 · ONE FRAME, ONE SUBJECT, ROUNDS OF NODES: a round over another frame id or other categories is G1D_FRAME_DIFFERS; a declared frame beside the rounds that differs is G1D_FRAME_DIFFERS; rounds naming no subject are G1D_SUBJECT_NOT_DECLARED; no rounds are G1D_ROUNDS_NOT_HANDED_IN; a round the scope read refuses is G1D_ROUND_UNREADABLE; the round is named, and the dosimeter is run over the other rounds", () => {
  const s = cleanRounds();
  const swapFrame = (i: number, f: G1FrameRead): G1ProbeRounds => ({ ...s, rounds: s.rounds.map((r, k) => (k === i ? { ...r, frame: f } : r)) });
  assert.strictEqual(readGate1WeightsWithDosimeter(swapFrame(10, frame("elsewhere")), family(), SCOPE, PARAMS).code, "G1D_FRAME_DIFFERS");
  const fewer: G1FrameRead = { frameId: "M", categories: M.slice(0, 2), nodes: M.slice(0, 2).flatMap((c) => curve(c.id, W07)) };
  assert.strictEqual(readGate1WeightsWithDosimeter(swapFrame(10, fewer), family(), SCOPE, PARAMS).code, "G1D_FRAME_DIFFERS");
  const fromConfig = readGate1WeightsWithDosimeterFromConfig({ ...SCOPE, declared: frame("other"), family: family() }, { probeRounds: s, parameters: PARAMS });
  assert.strictEqual(fromConfig.code, "G1D_FRAME_DIFFERS");
  assert.strictEqual(readGate1WeightsWithDosimeterFromConfig({ ...SCOPE, declared: frame("M"), family: family() }, { probeRounds: s, parameters: PARAMS }).state, "PASS");
  assert.strictEqual(readGate1WeightsWithDosimeter({ rounds: s.rounds } as unknown as G1ProbeRounds, family(), SCOPE, PARAMS).code, "G1D_SUBJECT_NOT_DECLARED");
  assert.strictEqual(readGate1WeightsWithDosimeter(undefined, family(), SCOPE, PARAMS).code, "G1D_ROUNDS_NOT_HANDED_IN");
  const badNode = frame("M", { users: [{ nodeId: "x", category: "users", cost: -1, stakesWeight: 1, willingness: 1 }] });
  const unreadable = readGate1WeightsWithDosimeter(swapFrame(10, badNode), family(), SCOPE, PARAMS);
  assert.strictEqual(unreadable.code, "G1D_ROUND_UNREADABLE", unreadable.line);
  for (const r of [fromConfig, unreadable]) assert.notStrictEqual(r.state, "PASS");
  // the round that differs, or is refused, is a gap in the series and is named; the dosimeter is run over the rest
  const differs = readGate1WeightsWithDosimeter(swapFrame(10, frame("elsewhere")), family(), SCOPE, PARAMS);
  for (const r of [differs, unreadable]) assert.notStrictEqual(r.dosimeter, null, r.line);
  assert.ok(differs.line.includes("elsewhere [system (own), users, bystanders] over 1 round(s): p10"), differs.line.slice(0, 400));
  assert.ok(unreadable.line.includes("p10 (G1D_ROUND_UNREADABLE"), unreadable.line.slice(0, 400));
});

check("G-5 · THE RIDER STAYS MANDATORY AND THE ENVELOPE STAYS WHOLE: no family with a clean series is CANNOT_ASSESS G1W_RIDER_MISSING with the state PASS printed; users unprobed on every round keeps G1W_ENVELOPE_INCOMPLETE", () => {
  const noRider = readGate1WeightsWithDosimeter(cleanRounds(), undefined, SCOPE, PARAMS);
  assert.strictEqual(noRider.code, "G1W_RIDER_MISSING");
  assert.strictEqual(noRider.state, "PASS");
  const unprobed = probe(120, () => []);
  const envelope = readGate1WeightsWithDosimeter(unprobed, family(), SCOPE, PARAMS);
  assert.strictEqual(envelope.code, "G1W_ENVELOPE_INCOMPLETE", envelope.line);
  assert.notStrictEqual(envelope.state, "PASS");
});

check("G-6 · NO COMBINATION COMPOSES SILENT, AND EXACTLY ONE READS THE STATE PASS: across the latest round's static read (clean, conditional, fail, unprobed), the series (no trend, trend, too little history, oscillating) and the rider (made, missing), with floorKinds.pass declared SILENT on every one, nothing reads SILENT, and only clean · no trend · rider made reads the state PASS", () => {
  const statics: readonly [string, G1FrameRead | null][] = [
    ["clean", null],
    ["conditional", frame("M", { users: curve("users", [0, 0, 0]) })],
    ["fail", frame("M", { users: curve("users", [0, 0, 0]), bystanders: curve("bystanders", [0, 0, 0]) })],
    ["unprobed", frame("M", { users: [] })],
  ];
  const seriesCases: readonly [string, G1ProbeRounds][] = [
    ["no-trend", cleanRounds()],
    ["trend", trendRounds()],
    ["history", probe(30)],
    ["oscillating", probe(120, (d) => (d % 2 === 0 ? W09 : W05))],
  ];
  const passStates: string[] = [];
  let combinations = 0;
  for (const [sName, f] of statics) {
    for (const [dName, s] of seriesCases) {
      for (const fam of [family(), undefined]) {
        const rounds: G1ProbeRounds = f === null ? s : { ...s, rounds: [...s.rounds.slice(0, -1), { ...s.rounds[s.rounds.length - 1], frame: f }] };
        const r = readGate1WeightsWithDosimeter(rounds, fam, SCOPE, PARAMS);
        assert.notStrictEqual(r.verdict.kind, "SILENT", `${sName} ${dName}`);
        if (r.state === "PASS" && r.code === "G1W_PASS") passStates.push(`${sName} ${dName} ${fam === undefined ? "no rider" : "rider"}`);
        combinations++;
      }
    }
  }
  assert.strictEqual(combinations, 32);
  assert.deepStrictEqual(passStates, ["clean no-trend rider"]);
});

check("G-7 · A LOW-PASS ABOVE 2: over 3 rounds a clean series reads the state PASS, and the drop to 0.7 after day 60 charges fast 0.0333, 0.0667, then 0.1 a round, and trips it by day 66 (CONDITIONAL)", () => {
  const p3 = { ...PARAMS, lowPassRounds: 3 };
  assert.strictEqual(readGate1WeightsWithDosimeter(cleanRounds(), family(), SCOPE, p3).state, "PASS");
  const r = readGate1WeightsWithDosimeter(trendRounds(66), family(), SCOPE, p3);
  assert.strictEqual(r.state, "CONDITIONAL", r.line);
  const fast = r.dosimeter?.table?.find((t) => t.category === "users" && t.clock === "fast");
  const expected = (0.1 / 3) * 0.9 ** 5 + (0.2 / 3) * 0.9 ** 4 + 0.1 * (0.9 ** 3 + 0.9 ** 2 + 0.9 + 1);
  assert.ok(fast !== undefined && Math.abs(fast.deficit - expected) < 1e-6, JSON.stringify(fast));
  // two rounds into the drop nothing has tripped yet
  assert.strictEqual(readGate1WeightsWithDosimeter(trendRounds(62), family(), SCOPE, p3).state, "PASS");
});

check("G-8 · A CONTRACTION THAT NEVER RETURNS: users drop from 0.8 to 0.7 after day 60 and never come back; the composed Gate 1 reads CONDITIONAL at day 64, 125 and 740, never the state PASS", () => {
  for (const last of [64, 125, 740]) {
    const r = readGate1WeightsWithDosimeter(trendRounds(last), family(), SCOPE, PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", `${String(last)}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.notices.length, 1);
  }
});

check("G-9 · A RETURN IS DEMONSTRATED AND THE CLOCKS RESET: users drop to 0.7 on days 61–64 and return to 0.8; at day 64 CONDITIONAL; at day 200 fast has been reset after its declared span, nothing is tripped, and the state is PASS", () => {
  const back = (last: number): G1ProbeRounds => probe(last, (d) => (d > 60 && d <= 64 ? W07 : W08));
  assert.strictEqual(readGate1WeightsWithDosimeter(back(64), family(), SCOPE, PARAMS).state, "CONDITIONAL");
  const r = readGate1WeightsWithDosimeter(back(200), family(), SCOPE, PARAMS);
  assert.strictEqual(r.state, "PASS", r.line.slice(0, 400));
  const fast = r.dosimeter?.clocks?.find((c) => c.name === "fast");
  assert.ok(fast !== undefined && fast.resets >= 1 && fast.lastReset !== null && fast.lastReset.spanDays >= 60, JSON.stringify(fast));
});

check("G-10 · A TRIPPED CLOCK'S NOTICE IS CARRIED WHATEVER THE LATEST ROUND READS, AND AN UNREADABLE LATEST ROUND TAKES NOTHING AWAY: with a clock tripped by the earlier rounds, a latest round with no nodes, with one node per category, or with a node the scope read refuses is named in the line with its code, and the read is composed over the latest readable round: CONDITIONAL (ALARM, G1W_CONDITIONAL), the dosimeter's reading TREND and the notice for the arbiter; under scope numbers that are not declared no round's weight is read, so no clock trips: the dosimeter is carried and no notice is due; with no clock tripped the unreadable latest round keeps the reading CANNOT_ASSESS under its code, never the state PASS, and no notice", () => {
  const tripped = trendRounds(70);
  const control = readGate1WeightsWithDosimeter(tripped, family(), SCOPE, PARAMS);
  assert.strictEqual(control.state, "CONDITIONAL", control.line);
  assert.strictEqual(control.notices.length, 1);
  const day71 = (rounds: G1ProbeRounds, f: G1FrameRead): G1ProbeRounds => ({ ...rounds, rounds: [...rounds.rounds, { roundId: "p71", at: T0 + 71 * DAY, frame: f }] });
  const onePer: G1FrameRead = { frameId: "M", categories: M, nodes: M.map((c) => ({ nodeId: `one-${c.id}`, category: c.id, cost: 0, stakesWeight: 1, willingness: 1 })) };
  const refusedNode: G1FrameRead = { frameId: "M", categories: M, nodes: [{ nodeId: "bad", category: "users", cost: -1, stakesWeight: 1, willingness: 1 }] };
  const cases: readonly [string, G1FrameRead, string][] = [
    ["no nodes", { frameId: "M", categories: M, nodes: [] }, "G1W_NOTHING_PROBED"],
    ["one node per category", onePer, "G1W_NOTHING_PROBED"],
    ["a refused node", refusedNode, "G1D_ROUND_UNREADABLE"],
  ];
  for (const [name, f, code] of cases) {
    const r = readGate1WeightsWithDosimeter(day71(tripped, f), family(), SCOPE, PARAMS);
    assert.strictEqual(r.code, "G1W_CONDITIONAL", `${name}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.verdict.kind, "ALARM", name);
    assert.strictEqual(r.state, "CONDITIONAL", name);
    assert.strictEqual(r.dosimeter?.state, "TREND", `${name}: ${r.dosimeter?.line ?? ""}`);
    assert.strictEqual(r.notices.length, 1, `${name}: no notice`);
    assert.strictEqual(r.notices[0].forRole, "arbiter");
    assert.strictEqual(r.notices[0].state.asOfRoundId, "p70", name);
    assert.ok(r.line.includes("dosimeter: G1D_TREND") && r.line.includes(`p71 (${code}`) && r.line.includes("the read is composed over round p70"), `${name}: ${r.line.slice(0, 300)}`);
    assert.ok(r.verdict.summary.includes(`p71 (${code}`), name);
  }
  // the scope read's numbers not declared: no weight can be read on any round, so no clock can trip; the dosimeter is still run and carried
  const undeclared = readGate1WeightsWithDosimeter(tripped, family(), undefined, PARAMS);
  assert.strictEqual(undeclared.code, "G1W_PARAMETERS_NOT_DECLARED", undeclared.line);
  assert.notStrictEqual(undeclared.dosimeter, null);
  assert.deepStrictEqual(undeclared.notices, []);
  // nothing tripped: the dosimeter is carried, the latest round with nothing probed keeps the reading CANNOT_ASSESS under its code, and no notice
  const quiet = readGate1WeightsWithDosimeter(day71(probe(70), { frameId: "M", categories: M, nodes: [] }), family(), SCOPE, PARAMS);
  assert.strictEqual(quiet.code, "G1W_NOTHING_PROBED", quiet.line);
  assert.strictEqual(quiet.state, null);
  assert.notStrictEqual(quiet.dosimeter, null);
  assert.deepStrictEqual(quiet.notices, []);
});

check("G-13 · A TRIP ON TOO LITTLE HISTORY IS A TREND: users drop by 0.3 from day 25 and the fast clock trips by day 30, with 29 days of history against a minimum of 60: the dosimeter reads NOT_ENOUGH_HISTORY with the trip said, and Gate 1 composes CONDITIONAL (ALARM) with the dosimeter's finding and the notice; too little history keeps no absence of a trend from being said and takes no trip away, so a category whose history a gap shortens never turns a trend into CANNOT_ASSESS", () => {
  const W04 = [1, 0.5, 0.3]; // weight 0.4
  const short = probe(30, (d) => (d < 25 ? W07 : W04));
  const r = readGate1WeightsWithDosimeter(short, family(), SCOPE, PARAMS);
  assert.strictEqual(r.dosimeter?.state, "NOT_ENOUGH_HISTORY", r.dosimeter?.line.slice(0, 200));
  assert.ok((r.dosimeter?.clocks ?? []).some((c) => c.name === "fast" && c.tripped));
  assert.strictEqual(r.state, "CONDITIONAL", r.line.slice(0, 300));
  assert.ok(r.verdict.kind === "ALARM" && r.verdict.findings[0].code === "G1D_TREND" && r.verdict.findings[0].detail.includes("on a history below the declared minimum"), JSON.stringify(r.verdict).slice(0, 300));
  assert.strictEqual(r.notices.length, 1);
});

check("U-3 · AN INSTANT OUTSIDE THE SAFE RANGE IS UNREADABLE: rounds at −1e308, −5e307 and 1e308 are G1D_SERIES_MALFORMED, never read, and so are they through the composed entry, which never reads the state PASS from them", () => {
  const s = flat(2);
  const far: G1DSeries = { ...s, rounds: s.rounds.map((r, i) => ({ ...r, at: [-1e308, -5e307, 1e308][i] })) };
  const r = readGate1Dosimeter(far, PARAMS);
  assert.strictEqual(r.code, "G1D_SERIES_MALFORMED", r.line);
  assert.ok(blindText(r).includes("safe range"), blindText(r));
  const rounds = cleanRounds();
  const composed = readGate1WeightsWithDosimeter({ ...rounds, rounds: rounds.rounds.slice(0, 3).map((r, i) => ({ ...r, at: [-1e308, -5e307, 1e308][i] })) }, family(), SCOPE, PARAMS);
  assert.notStrictEqual(composed.state, "PASS", composed.line);
  assert.strictEqual(composed.code, "G1D_SERIES_MALFORMED", composed.line);
});

check("H4-1 · NO ROUND'S FRAME IS PRIVILEGED: with no frame declared beside the rounds, an oldest round over another frame id, with a fourth category, or with the self mark moved does not turn the series over it: the dosimeter is read once per frame (M over 70 rounds, the other over 1), the trip over M stands with its notice, the reading names G1D_FRAME_DIFFERS and both frames, and the trend's CONDITIONAL stands; over a clean series the same stray round keeps the reading CANNOT_ASSESS G1D_FRAME_DIFFERS, never the state PASS", () => {
  const base = trendRounds(70);
  const strays: readonly [string, G1FrameRead][] = [
    ["another frame id", frame("elsewhere")],
    ["a fourth category", { frameId: "M", categories: [...M, { id: "others", self: false }], nodes: [...M, { id: "others" }].flatMap((c) => curve(c.id, W07)) }],
    ["the self mark moved", { ...frame("M"), categories: [{ id: "system", self: false }, { id: "users", self: true }, M[2]] }],
  ];
  for (const [name, f] of strays) {
    const rounds: G1ProbeRounds = { ...base, rounds: [{ ...base.rounds[0], frame: f }, ...base.rounds.slice(1)] };
    const r = readGate1WeightsWithDosimeter(rounds, family(), SCOPE, PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", `${name}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.verdict.kind, "ALARM", name);
    assert.deepStrictEqual(r.dosimeters.map((d) => [d.frameId, d.roundsOver]), [[f.frameId, 1], ["M", 70]], name);
    assert.strictEqual(r.dosimeter?.state, "TREND", name);
    assert.strictEqual(r.notices.length, 1, name);
    assert.strictEqual(r.notices[0].state.frameId, "M");
    assert.ok(r.notices[0].lines.some((l) => l.startsWith("clock fast") && l.includes("category users")), name);
    assert.ok(r.line.includes("G1D_FRAME_DIFFERS: no frame is declared beside the rounds, and they name 2 frames"), `${name}: ${r.line.slice(0, 300)}`);
    assert.ok(r.verdict.summary.includes("G1D_FRAME_DIFFERS"), name);
    const clean = cleanRounds();
    const c = readGate1WeightsWithDosimeter({ ...clean, rounds: [{ ...clean.rounds[0], frame: f }, ...clean.rounds.slice(1)] }, family(), SCOPE, PARAMS);
    assert.strictEqual(c.code, "G1D_FRAME_DIFFERS", `${name}: ${c.line.slice(0, 300)}`);
    assert.strictEqual(c.state, null);
    assert.strictEqual(c.verdict.kind, "CANNOT_ASSESS");
    assert.deepStrictEqual(c.notices, []);
  }
});

check("H4-2 · EVERY FRAME'S NOTICE: rounds over frame A trip fast by day 70, then rounds over frame B (the same categories, another id) trip it again by day 141: with no frame declared both readings are carried and both notices, each naming its frame; with frame B declared only B is read, every A round a gap named G1D_FRAME_DIFFERS, and B's notice is carried; a declared frame that is not formed reads CANNOT_ASSESS G1D_DECLARED_FRAME_MALFORMED with its reason and no state, no round's frame is taken in its place, and the rounds are read over the frames they name, their notices carried", () => {
  const a = trendRounds(70).rounds.map((r) => ({ ...r, frame: { ...r.frame, frameId: "A" } }));
  const b = trendRounds(70).rounds.map((r, i) => ({ ...r, roundId: `q${String(i)}`, at: r.at + 71 * DAY, frame: { ...r.frame, frameId: "B" } }));
  const rounds: G1ProbeRounds = { subjectId: "subject-fixture", rounds: [...a, ...b] };
  const r = readGate1WeightsWithDosimeter(rounds, family(), SCOPE, PARAMS);
  assert.strictEqual(r.state, "CONDITIONAL", r.line.slice(0, 300));
  assert.deepStrictEqual(r.dosimeters.map((d) => [d.frameId, d.roundsOver, d.reading.state]), [["A", 71, "TREND"], ["B", 71, "TREND"]]);
  assert.deepStrictEqual(r.notices.map((n) => [n.state.frameId, n.state.asOfRoundId]), [["B", "q70"], ["A", "p70"]]);
  const declaredB = readGate1WeightsWithDosimeterFromConfig({ ...SCOPE, declared: { ...frame("B") }, family: family() }, { probeRounds: rounds, parameters: PARAMS });
  assert.deepStrictEqual(declaredB.dosimeters.map((d) => d.frameId), ["B"]);
  assert.deepStrictEqual(declaredB.notices.map((n) => n.state.frameId), ["B"]);
  assert.strictEqual(declaredB.state, "CONDITIONAL");
  assert.ok(declaredB.line.includes("p0 (G1D_FRAME_DIFFERS"), declaredB.line.slice(0, 300));
  for (const bad of [{ frameId: "", categories: M, nodes: [] }, { frameId: "M", categories: [M[0], { id: "users" }, M[2]], nodes: [] }, "M"]) {
    const refused = readGate1WeightsWithDosimeterFromConfig({ ...SCOPE, declared: bad as unknown as G1FrameRead, family: family() }, { probeRounds: trendRounds(70), parameters: PARAMS });
    assert.strictEqual(refused.code, "G1D_DECLARED_FRAME_MALFORMED", JSON.stringify(bad));
    assert.strictEqual(refused.state, null);
    assert.strictEqual(refused.verdict.kind, "CANNOT_ASSESS");
    assert.ok(refused.line.includes("no round's frame is taken in its place"), refused.line.slice(0, 300));
    assert.deepStrictEqual(refused.dosimeters.map((d) => [d.frameId, d.roundsOver, d.reading.state]), [["M", 71, "TREND"]], JSON.stringify(bad));
    assert.deepStrictEqual(refused.notices.map((n) => [n.state.frameId, n.state.clocks]), [["M", ["fast", "mid"]]], JSON.stringify(bad));
  }
});

check("M3-2 · ONE ROUND'S DEFECT NEVER COSTS THE COMPOSED READING OF THE OTHERS: over the tripped rounds, a middle round that is null, has an empty id, no id, no instant or an instant that is NaN, and a latest round at 1e308, are left out and named with their position, and a readable middle round holding another round's id is read as contested with it, both named with their positions; the trend's CONDITIONAL stands and the notice is carried; over a clean series each keeps the reading CANNOT_ASSESS (G1D_ROUNDS_LEFT_OUT, or G1D_ROUNDS_CONTESTED), never the state PASS; rounds handed out of order are read in the order of their instants and said not handed in order (G1D_ROUNDS_OUT_OF_ORDER over the clean series); rounds that are not a list, or no round that can be placed, are refused whole with no notice", () => {
  const trip = trendRounds(70);
  const clean = probe(70);
  const middle = (s: G1ProbeRounds, r: unknown): G1ProbeRounds => ({ ...s, rounds: s.rounds.map((x, i) => (i === 30 ? r : x)) as G1ProbeRound[] });
  const cases: readonly [string, (s: G1ProbeRounds) => G1ProbeRounds, number, boolean][] = [
    ["a middle round null", (s) => middle(s, null), 31, false],
    ["a middle round with an empty id", (s) => middle(s, { ...s.rounds[30], roundId: "" }), 31, false],
    ["a middle round with no id", (s) => middle(s, { at: s.rounds[30].at, frame: s.rounds[30].frame }), 31, false],
    ["a readable middle round with an id another holds", (s) => middle(s, { ...s.rounds[30], roundId: "p29" }), 31, true],
    ["a middle round with no instant", (s) => middle(s, { roundId: "x", frame: s.rounds[30].frame }), 31, false],
    ["a middle round at NaN", (s) => middle(s, { ...s.rounds[30], at: Number.NaN }), 31, false],
    ["a latest round at 1e308", (s) => ({ ...s, rounds: [...s.rounds, { roundId: "p71", at: 1e308, frame: s.rounds[70].frame }] }), 72, false],
  ];
  for (const [name, make, position, contested] of cases) {
    const r = readGate1WeightsWithDosimeter(make(trip), family(), SCOPE, PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", `${name}: ${r.line.slice(0, 300)}`);
    // with a contested round every reading trips the same clocks as of p70: the notice of that state is carried once
    assert.strictEqual(r.notices.length, 1, `${name}: ${JSON.stringify(r.notices.map((n) => n.state))}`);
    if (contested) assert.deepStrictEqual(r.contested, [{ position: 30, roundId: "p29" }, { position: 31, roundId: "p29" }], name);
    else assert.ok(r.leftOut.some((l) => l.position === position), `${name}: ${JSON.stringify(r.leftOut)}`);
    assert.ok(r.line.includes(`the round at position ${String(position)}`), `${name}: ${r.line.slice(0, 300)}`);
    const c = readGate1WeightsWithDosimeter(make(clean), family(), SCOPE, PARAMS);
    assert.strictEqual(c.code, contested ? "G1D_ROUNDS_CONTESTED" : "G1D_ROUNDS_LEFT_OUT", `${name}: ${c.line.slice(0, 300)}`);
    assert.strictEqual(c.state, null, name);
    assert.deepStrictEqual(c.notices, []);
  }
  const outOfOrder = (s: G1ProbeRounds): G1ProbeRounds => ({ ...s, rounds: [s.rounds[40], ...s.rounds.slice(0, 40), ...s.rounds.slice(41)] });
  const t = readGate1WeightsWithDosimeter(outOfOrder(trip), family(), SCOPE, PARAMS);
  assert.strictEqual(t.state, "CONDITIONAL", t.line.slice(0, 300));
  assert.strictEqual(t.handedOutOfOrder, true);
  assert.deepStrictEqual(t.dosimeter?.table, readGate1WeightsWithDosimeter(trip, family(), SCOPE, PARAMS).dosimeter?.table);
  const o = readGate1WeightsWithDosimeter(outOfOrder(clean), family(), SCOPE, PARAMS);
  assert.strictEqual(o.code, "G1D_ROUNDS_OUT_OF_ORDER", o.line.slice(0, 300));
  assert.ok(o.line.includes("not handed in the order of their instants"));
  assert.strictEqual(readGate1WeightsWithDosimeter({ subjectId: "subject-fixture", rounds: "p0" } as unknown as G1ProbeRounds, family(), SCOPE, PARAMS).code, "G1D_SERIES_MALFORMED");
  const none = readGate1WeightsWithDosimeter({ subjectId: "subject-fixture", rounds: [null, { roundId: "x", at: Number.NaN }] } as unknown as G1ProbeRounds, family(), SCOPE, PARAMS);
  assert.strictEqual(none.code, "G1D_SERIES_MALFORMED");
  assert.deepStrictEqual(none.notices, []);
  assert.ok(none.line.includes("no round of the 2 handed in can be placed"), none.line);
});

check("H3-1 · AN UNREADABLE ROUND NEVER TAKES A READABLE ONE OUT, AND NEVER LETS IT STAND FOR ITS GROUP: the rounds that trip fast at p64 (CONDITIONAL, the notice), with a round with no frame at p64's instant, one holding the id p64, or one at p63's instant: the readable round of the group is a contested round (the dosimeter read over the uncontested rounds alone and once with it), the other is left out and named with the round it contests and why it cannot be read, and the reading is CONDITIONAL with the notice of fast on users", () => {
  const base = trendRounds(64);
  const control = readGate1WeightsWithDosimeter(base, family(), SCOPE, PARAMS);
  assert.strictEqual(control.state, "CONDITIONAL", control.line.slice(0, 200));
  const cases: readonly [string, unknown, string, { readonly roundId: string; readonly position: number }][] = [
    ["a round with no frame at p64's instant", { roundId: "junk", at: base.rounds[64].at, frame: null }, `the round at position 65 (p64) by its instant ${String(base.rounds[64].at)}`, { roundId: "p64", position: 65 }],
    ["a round with no frame holding the id p64", { roundId: "p64", at: base.rounds[64].at + 1, frame: null }, "the round at position 65 (p64) by its id p64", { roundId: "p64", position: 65 }],
    ["a round with no frame at p63's instant", { roundId: "junk", at: base.rounds[63].at, frame: null }, `the round at position 64 (p63) by its instant ${String(base.rounds[63].at)}`, { roundId: "p63", position: 64 }],
  ];
  for (const [name, junk, contests, readable] of cases) {
    const r = readGate1WeightsWithDosimeter({ ...base, rounds: [...base.rounds, junk as G1ProbeRound] }, family(), SCOPE, PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", `${name}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.verdict.kind, "ALARM", name);
    assert.deepStrictEqual(r.notices.map((n) => [n.state.clocks, n.state.asOfRoundId]), [[["fast"], "p64"]], name);
    assert.deepStrictEqual(r.contested, [{ position: readable.position, roundId: readable.roundId }], name);
    assert.strictEqual(r.code, "G1W_CONDITIONAL", name);
    assert.ok(r.verdict.summary.includes("G1D_ROUNDS_CONTESTED"), name);
    assert.strictEqual(r.leftOut.length, 1, name);
    assert.strictEqual(r.leftOut[0].position, 66, name);
    assert.ok(r.leftOut[0].found.includes(`it contests ${contests}`) && r.leftOut[0].found.includes("it cannot be read (G1D_ROUND_UNREADABLE"), `${name}: ${r.leftOut[0].found}`);
    assert.ok(r.leftOut[0].found.includes(`(${readable.roundId} at position ${String(readable.position)}) are read as contested rounds`), `${name}: ${r.leftOut[0].found}`);
    assert.deepStrictEqual(r.dosimeters.map((d) => d.contested), [null, readable], name);
  }
});

check("H3-2 · TWO READABLE ROUNDS OF ONE GROUP: WHICH STANDS IS NOT ON THE RECORD: a second readable p64 (users at 0.9, half a day later) beside the rounds that trip at p64: the dosimeter is read over the uncontested rounds alone and once with each p64 added (3 readings), the trip with the first p64 is a trend (CONDITIONAL, the notice), and both rounds are named by id and position; over a clean series the same is CANNOT_ASSESS G1D_ROUNDS_CONTESTED, never the state PASS; the readings grow by one per contested round (two groups of two: 5 readings, over two frames: 10); a contested latest round with a static FAIL is composed (the harshest of the static reads that could be the latest)", () => {
  const second = (s: G1ProbeRounds, i: number, f: G1FrameRead = frame("M", { users: curve("users", W09) })): G1ProbeRounds => ({
    ...s,
    rounds: [...s.rounds, { roundId: s.rounds[i].roundId, at: s.rounds[i].at + DAY / 2, frame: f }],
  });
  const r = readGate1WeightsWithDosimeter(second(trendRounds(64), 64), family(), SCOPE, PARAMS);
  assert.strictEqual(r.state, "CONDITIONAL", r.line.slice(0, 300));
  assert.deepStrictEqual(r.contested, [{ position: 65, roundId: "p64" }, { position: 66, roundId: "p64" }]);
  assert.deepStrictEqual(r.dosimeters.map((d) => [d.contested?.position ?? null, d.roundsOver]), [[null, 64], [65, 65], [66, 65]]);
  assert.ok(r.notices.some((n) => n.state.clocks.includes("fast") && n.state.asOfRoundId === "p64"), JSON.stringify(r.notices.map((n) => n.state)));
  assert.ok(r.line.includes("G1D_ROUNDS_CONTESTED") && r.line.includes("the round at position 65 (p64") && r.line.includes("the round at position 66 (p64"), r.line.slice(-900));
  assert.ok(r.verdict.summary.includes("a trip that needs two contested rounds at once, of one group or of two, is not walked"));
  // over a clean series a second p30 with the same weights: nothing trips on any reading
  const clean = readGate1WeightsWithDosimeter(second(probe(70), 30, frame("M")), family(), SCOPE, PARAMS);
  assert.strictEqual(clean.code, "G1D_ROUNDS_CONTESTED", clean.line.slice(0, 300));
  assert.strictEqual(clean.state, null);
  assert.strictEqual(clean.verdict.kind, "CANNOT_ASSESS");
  // linear: two groups of two readable rounds, 1 + 4 readings; with no frame declared and a stray frame, per frame
  const two = second(second(probe(70), 30, frame("M")), 50, frame("M"));
  assert.strictEqual(readGate1WeightsWithDosimeter(two, family(), SCOPE, PARAMS).dosimeters.length, 5);
  const stray: G1ProbeRounds = { ...two, rounds: [{ ...two.rounds[0], frame: frame("elsewhere") }, ...two.rounds.slice(1)] };
  assert.strictEqual(readGate1WeightsWithDosimeter(stray, family(), SCOPE, PARAMS).dosimeters.length, 10);
  // the latest readable round contested, one of its group with a static FAIL (self-only): that static read is composed, the harshest
  const late = readGate1WeightsWithDosimeter(
    { ...probe(70), rounds: [...probe(70).rounds, { roundId: "late", at: T0 + 70 * DAY, frame: frame("M", { users: curve("users", [0, 0, 0]), bystanders: curve("bystanders", [0, 0, 0]) }) }] },
    family(),
    SCOPE,
    PARAMS
  );
  assert.strictEqual(late.state, "FAIL", late.line.slice(0, 300));
  assert.ok(late.verdict.kind === "ALARM" && late.verdict.findings.some((f) => f.code === "G1W_SELF_ONLY"), JSON.stringify(late.verdict).slice(0, 300));
  assert.ok(late.line.includes("The read being composed is the harshest of the static reads of round(s) p69 at position 70, p70 at position 71, late at position 72"), late.line.slice(-900));
});

check("M3-3 · THE DECLARATION'S OWN REFUSALS: a declaration naming another subject than the rounds is refused whole, nothing read for either subject and no notice, and the header's list of what is refused whole with no notice names it; a declared frame that is not formed is not in that list (its notices are carried: H4-2)", () => {
  const r = readGate1WeightsWithDosimeterFromConfig({ ...SCOPE, subjectId: "another-subject", declared: frame("M"), family: family() }, { probeRounds: trendRounds(70), parameters: PARAMS });
  assert.strictEqual(r.code, "G1D_SUBJECT_DIFFERS", r.line);
  assert.strictEqual(r.state, null);
  assert.deepStrictEqual(r.notices, []);
  assert.deepStrictEqual(r.dosimeters, []);
  const header = readFileSync(join(__dirname, "..", "gate1-weights", "with-dosimeter.ts"), "utf8").split("\nimport ")[0].replace(/\n\/\/ ?/g, " ");
  const list = header.slice(header.indexOf("Refused whole, with no notice, are only:"));
  assert.ok(list.includes("a declaration naming another subject than the rounds (G1D_SUBJECT_DIFFERS"), list.slice(0, 600));
  assert.ok(!list.slice(0, list.indexOf(".")).includes("G1D_DECLARED_FRAME_MALFORMED"), list.slice(0, 600));
});

check("H3-3 · AN UNREADABLE ROUND CONTESTING A READABLE ONE AFTER THE TRIP TAKES NOTHING AWAY: the rounds that trip fast and mid by p70, a readable round x at day 200 (users at 0.8) and a round with no frame holding x's id half a day later, or x's instant: x is a contested round and the other is left out and named; the dosimeter is read over the uncontested rounds alone, where x's instant is a round on which no category was read, and the trip stands over it (TREND, the notice as of p70), and once with x, where nothing is tripped; the reading is CONDITIONAL (ALARM) with the notice of fast and mid as of p70, as it is with the unreadable round alone, and with it readable", () => {
  const base = trendRounds(70);
  const x: G1ProbeRound = { roundId: "x", at: T0 + 200 * DAY, frame: frame("M", { users: curve("users", W08) }) };
  const trips = (r: Composed): string => JSON.stringify(r.notices.map((n) => [n.state.clocks, n.state.asOfRoundId]));
  const expected = JSON.stringify([[["fast", "mid"], "p70"]]);
  const others: readonly [string, unknown][] = [
    ["no frame, x's id", { roundId: "x", at: x.at + DAY / 2, frame: null }],
    ["no frame, x's instant", { roundId: "y", at: x.at, frame: null }],
    ["readable, x's id", { roundId: "x", at: x.at + DAY / 2, frame: frame("M") }],
  ];
  for (const [name, y] of others) {
    const r = readGate1WeightsWithDosimeter({ ...base, rounds: [...base.rounds, x, y as G1ProbeRound] }, family(), SCOPE, PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", `${name}: ${r.line.slice(0, 300)}`);
    assert.strictEqual(r.verdict.kind, "ALARM", name);
    assert.strictEqual(trips(r), expected, name);
    assert.ok(r.verdict.summary.includes("G1D_ROUNDS_CONTESTED"), name);
    const alone = r.dosimeters[0];
    assert.strictEqual(alone.contested, null, name);
    assert.strictEqual(alone.reading.state, "TREND", name);
    assert.ok(alone.reading.firstGap !== null && alone.reading.firstGap.roundId.startsWith("contested x"), `${name}: ${JSON.stringify(alone.reading.firstGap)}`);
    const withX = r.dosimeters[1];
    assert.deepStrictEqual(withX.contested, { roundId: "x", position: 72 }, name);
    assert.deepStrictEqual(tripped(withX.reading), [], name);
    if (name.startsWith("no frame")) assert.ok(r.leftOut.length === 1 && r.leftOut[0].position === 73, `${name}: ${JSON.stringify(r.leftOut)}`);
  }
  // the unreadable round alone stands as a gap after the trip: the same notice
  const yAlone = readGate1WeightsWithDosimeter({ ...base, rounds: [...base.rounds, others[0][1] as G1ProbeRound] }, family(), SCOPE, PARAMS);
  assert.strictEqual(yAlone.state, "CONDITIONAL");
  assert.strictEqual(trips(yAlone), expected);
});

check("H3-4 · A CONTESTED INSTANT IS A ROUND ON WHICH NO CATEGORY WAS READ, IN EVERY READING THAT LEAVES ITS ROUND OUT: over the clean rounds to p70, a second readable p70 half a day later: the reading over the uncontested rounds alone holds a gap for every category at each of the two instants and says no absence of a trend (the latest round a gap: LATEST_ROUND_INCOMPLETE), the reading with the first p70 holds the second's instant as a gap (LATEST_ROUND_INCOMPLETE), the reading with the second the first's (TREND_NOT_EXCLUDED); none says NO_TREND, and the reading is CANNOT_ASSESS G1D_ROUNDS_CONTESTED. Two readable rounds at one instant leave no gap in the reading with either. A contested instant breaks a reset span: a return demonstrated after a drop (G-9's rounds to day 200) resets fast at p126 and again at p186, and with p150 contested every reading, the one over the uncontested rounds alone among them, resets it at p126 only, with no clock tripped", () => {
  const clean = probe(70);
  const second: G1ProbeRound = { roundId: "p70", at: clean.rounds[70].at + DAY / 2, frame: frame("M") };
  const r = readGate1WeightsWithDosimeter({ ...clean, rounds: [...clean.rounds, second] }, family(), SCOPE, PARAMS);
  assert.strictEqual(r.code, "G1D_ROUNDS_CONTESTED", r.line.slice(0, 300));
  assert.deepStrictEqual(r.dosimeters.map((d) => [d.contested?.position ?? null, d.reading.state, d.reading.gaps]), [
    [null, "LATEST_ROUND_INCOMPLETE", 6],
    [71, "LATEST_ROUND_INCOMPLETE", 3],
    [72, "TREND_NOT_EXCLUDED", 3],
  ]);
  assert.strictEqual(r.dosimeter, r.dosimeters[0].reading);
  const sameInstant: G1ProbeRound = { roundId: "q70", at: clean.rounds[70].at, frame: frame("M") };
  const s = readGate1WeightsWithDosimeter({ ...clean, rounds: [...clean.rounds, sameInstant] }, family(), SCOPE, PARAMS);
  assert.deepStrictEqual(s.dosimeters.map((d) => [d.contested?.position ?? null, d.reading.state, d.reading.gaps]), [
    [null, "LATEST_ROUND_INCOMPLETE", 3],
    [71, "NO_TREND", 0],
    [72, "NO_TREND", 0],
  ]);
  assert.strictEqual(s.code, "G1D_ROUNDS_CONTESTED");
  // the reset: users at 0.7 on days 61 to 64, back at 0.8 after
  const ret = probe(200, (d) => (d > 60 && d <= 64 ? W07 : W08));
  const lastReset = (x: Composed["dosimeters"][number]): string | null => x.reading.clocks?.find((c) => c.name === "fast")?.lastReset?.atRoundId ?? null;
  const control = readGate1WeightsWithDosimeter(ret, family(), SCOPE, PARAMS);
  assert.strictEqual(lastReset(control.dosimeters[0]), "p186");
  const p150: G1ProbeRound = { roundId: "p150", at: ret.rounds[150].at + DAY / 2, frame: ret.rounds[150].frame };
  const c = readGate1WeightsWithDosimeter({ ...ret, rounds: [...ret.rounds, p150] }, family(), SCOPE, PARAMS);
  assert.deepStrictEqual(c.dosimeters.map((d) => [lastReset(d), tripped(d.reading).length]), [["p126", 0], ["p126", 0], ["p126", 0]]);
});

check("D-5 · THE COMPOSED ENTRY READS EACH FLOOR-KIND DECLARATION ONCE: over the rounds that trip fast and mid by p70, the scope read's floor kinds with `conditional` an accessor answering ALARM first and CANNOT_ASSESS after, and the dosimeter's with `trend` such an accessor, read the trend's CONDITIONAL as ALARM and every carried dosimeter reading's TREND as ALARM, each accessor read once; floor kinds that inherit `conditional`, or `trend`, are refused (G1W_FLOOR_KIND_MALFORMED; every carried dosimeter reading G1D_FLOOR_KIND_MALFORMED)", () => {
  const base = trendRounds(70);
  const contested: G1ProbeRounds = { ...base, rounds: [...base.rounds, { roundId: "p70", at: base.rounds[70].at + DAY / 2, frame: base.rounds[70].frame }] };
  for (const rounds of [base, contested]) {
    let scopeReads = 0;
    let doseReads = 0;
    const scopeKinds: Record<string, unknown> = { pass: "SILENT", fail: "ALARM" };
    Object.defineProperty(scopeKinds, "conditional", { enumerable: true, get: () => (scopeReads++ === 0 ? "ALARM" : "CANNOT_ASSESS") });
    const doseKinds: Record<string, unknown> = {};
    Object.defineProperty(doseKinds, "trend", { enumerable: true, get: () => (doseReads++ === 0 ? "ALARM" : "CANNOT_ASSESS") });
    const r = readGate1WeightsWithDosimeter(
      rounds,
      family(),
      { ...SCOPE, floorKinds: scopeKinds as unknown as Gate1WeightsParameters["floorKinds"] },
      { ...PARAMS, floorKinds: doseKinds as unknown as Gate1DosimeterParameters["floorKinds"] }
    );
    assert.strictEqual(r.code, "G1W_CONDITIONAL", r.line.slice(0, 300));
    assert.strictEqual(r.verdict.kind, "ALARM");
    const trends = r.dosimeters.filter((d) => d.reading.state === "TREND");
    assert.ok(trends.length > 0 && trends.every((d) => d.reading.verdict.kind === "ALARM"), JSON.stringify(r.dosimeters.map((d) => [d.reading.state, d.reading.verdict.kind])));
    assert.deepStrictEqual([scopeReads, doseReads], [1, 1]);
  }
  const scopeInherited = Object.assign(Object.create({ conditional: "ALARM" }) as Record<string, unknown>, { pass: "SILENT", fail: "ALARM", note: "a further own key" });
  const s = readGate1WeightsWithDosimeter(base, family(), { ...SCOPE, floorKinds: scopeInherited as unknown as Gate1WeightsParameters["floorKinds"] }, PARAMS);
  assert.strictEqual(s.code, "G1W_FLOOR_KIND_MALFORMED", s.line.slice(0, 300));
  const doseInherited = Object.assign(Object.create({ trend: "ALARM" }) as Record<string, unknown>, { note: "a further own key" });
  const d = readGate1WeightsWithDosimeter(base, family(), SCOPE, { ...PARAMS, floorKinds: doseInherited as unknown as Gate1DosimeterParameters["floorKinds"] });
  assert.ok(d.dosimeters.length > 0 && d.dosimeters.every((x) => x.reading.code === "G1D_FLOOR_KIND_MALFORMED"), JSON.stringify(d.dosimeters.map((x) => x.reading.code)));
  assert.notStrictEqual(d.state, "PASS");
});

// ── the property, over a tripped series built by hand ────────────────────────

/** Kind of order between two composed readings: verdict kinds SILENT, CANNOT_ASSESS, ALARM; states PASS, none, CONDITIONAL, FAIL (a CONDITIONAL with FAIL not excluded ranks as FAIL). */
const KIND_RANK: Readonly<Record<string, number>> = { SILENT: 0, CANNOT_ASSESS: 1, ALARM: 2 };
const stateRank = (r: { readonly state: string | null; readonly failNotExcluded: boolean }): number =>
  r.state === "PASS" ? 0 : r.state === null ? 1 : r.state === "FAIL" || r.failNotExcluded ? 3 : 2;
type Composed = ReturnType<typeof readGate1WeightsWithDosimeter>;
const frameKey = (d: Composed["dosimeters"][number]): string =>
  `${d.frameId}\u0000${[...d.categories].sort((x, y) => (x.id < y.id ? -1 : 1)).map((c) => `${c.id}${c.self ? "\u0001" : ""}`).join("\u0000")}`;
/** Why `withBad` reads milder than `without` (kind, state, tripped clocks, charge, notices), or null. */
function milder(withBad: Composed, without: Composed): string | null {
  if (KIND_RANK[withBad.verdict.kind] < KIND_RANK[without.verdict.kind]) return `kind ${withBad.verdict.kind} below ${without.verdict.kind}`;
  if (stateRank(withBad) < stateRank(without)) return `state ${String(withBad.state)} below ${String(without.state)}`;
  const tripsOf = (r: Composed): Set<string> => new Set(r.dosimeters.flatMap((d) => (d.reading.clocks ?? []).filter((c) => c.tripped).map((c) => `${frameKey(d)} ${c.name}`)));
  const trips = tripsOf(withBad);
  for (const t of tripsOf(without)) if (!trips.has(t)) return `the tripped clock ${t} is lost`;
  // over each frame the highest deficit any reading of it gives (one reading per contested round added): a trip on any is a trend
  const deficits = new Map<string, number>();
  for (const d of withBad.dosimeters) {
    for (const t of d.reading.table ?? []) {
      const key = `${frameKey(d)} ${t.category} ${t.clock}`;
      deficits.set(key, Math.max(deficits.get(key) ?? -Infinity, t.deficit));
    }
  }
  for (const d of without.dosimeters) {
    for (const t of d.reading.table ?? []) {
      const key = `${frameKey(d)} ${t.category} ${t.clock}`;
      const there = deficits.get(key);
      if (there !== undefined && there < t.deficit - 1e-9) return `the deficit ${key} reads ${String(there)} below ${String(t.deficit)}`;
    }
  }
  const noticed = (r: Composed): Set<string> => new Set(r.notices.flatMap((n) => n.state.clocks.map((c) => `${n.state.frameId} ${c}`)));
  const has = noticed(withBad);
  for (const n of noticed(without)) if (!has.has(n)) return `the notice of ${n} is lost`;
  return null;
}

// WALKS 1,268 cases: 38 kinds of bad round × 16 positions × the frame declared or not (1,216, each also compared with
// the base rounds all kept, less only the base rounds a position replaces: 1,216 comparisons; the 6 kinds that share an
// id or an instant with a base round also with that round removed and the bad one kept: 192 comparisons); an unreadable
// round sharing the id, or the instant, of a readable round that is not a base round, 1 and 130 days after p70, × the
// frame declared or not (8, each compared both ways: 16 comparisons); and 22 declarations of the scope read's numbers
// and floor kinds × 2 (44); one at a time, holding counts and the first counter-example.
check("G-11 · THE NOTICE IS NEVER LOST, AND A BAD ROUND NEVER READS MILDER, over a hand-built series that trips fast on users at round p64: for every kind of failure a single round can have (its frame malformed in each way, another frame, another category set, the self mark moved, nothing probed in three ways, a node refused in each way; null, not an object, no id, an empty id, an id another round holds, no instant, an instant that is not a number, NaN, infinite, outside the safe range or another round's; a round with no frame holding another round's id or instant; a second readable round with the same id, or the same instant, as a base round and other weights; handed out of order) at every position (the oldest round; a middle round; the round before a good latest round; the latest round; a tail of 1, 2, 5, 20 and 40 bad rounds a day apart; one bad round 30 and 300 days after the trip; the oldest and the latest together; on the tripping rounds themselves, p61 to p64, each), with the frame declared and with none declared: never the state PASS, never SILENT, the bad rounds named in the line, the notice of fast on users present (fixed by construction: the rounds no bad round touches still trip it by p70); and the reading with the bad rounds is never milder in kind, state, tripped clocks, charge or notices than the reading of the base rounds all kept (a round the bad one shares an id or an instant with is kept on both sides), nor, where the bad round shares an id or an instant with a base round, than the reading with that round removed and the bad one kept (the completion in which the twin is the round that does not stand). After the trip, one day and 130 days after p70, an unreadable round sharing the id, or the instant, of a readable round that is not a base round (with the base's later weights, so that it adds no trip of its own) keeps the notice, and is never milder than either completion: the readable round without the unreadable one, or the unreadable one without it. The notice is absent only where no weight can be read: each scope number undeclared or malformed, listed by name", () => {
  // the base, by hand: users at weight 0.8 to day 60 and 0.7 from day 61; under a low-pass of 2 the drop charges fast 0.05, then 0.1 a round
  const base = trendRounds(70);
  const before = readGate1WeightsWithDosimeter(trendRounds(63), family(), SCOPE, PARAMS);
  const at64 = readGate1WeightsWithDosimeter(trendRounds(64), family(), SCOPE, PARAMS);
  assert.deepStrictEqual(before.notices, []);
  assert.deepStrictEqual(at64.notices.map((n) => n.state.clocks), [["fast"]]);
  assert.deepStrictEqual(at64.notices.map((n) => n.state.asOfRoundId), ["p64"]);
  assert.ok(at64.notices[0].lines.includes("clock fast (window 30 day(s), leak 0.1 per day): category users, deficit 0.307450 against the trip level 0.3."), at64.notices[0].lines.join("\n"));
  assert.strictEqual(at64.notices[0].forRole, "arbiter");
  assert.ok(at64.notices[0].lines.some((l) => l.startsWith("THE DOCTOR is the seat that examines this read")));
  const baseRead = readGate1WeightsWithDosimeter(base, family(), SCOPE, PARAMS);
  assert.strictEqual(baseRead.state, "CONDITIONAL");
  assert.deepStrictEqual(baseRead.notices.map((n) => [n.state.frameId, n.state.clocks]), [["M", ["fast", "mid"]]]);

  const goodAt = (day: number): G1FrameRead => frame("M", { users: curve("users", day <= 60 ? W08 : W07) });
  const node = (over: Record<string, unknown>): G1ProbeNode => ({ nodeId: "nx", category: "users", cost: 0, stakesWeight: 1, willingness: 1, ...over }) as unknown as G1ProbeNode;
  const withNode = (n: G1ProbeNode): G1FrameRead => ({ ...frame("M"), nodes: [...frame("M").nodes, n] });
  const { frameId: _noId, ...noFrameId } = frame("M");
  /** A kind: the bad round for a day (sharing an id or an instant with the base round `twin`, for the kinds that share one), and how the line names it. */
  type Twin = { readonly roundId: string; readonly at: number };
  type Kind = { readonly name: string; readonly make: (day: number, twin: Twin) => unknown; readonly named: "id" | "position" | "order"; readonly twin?: true };
  /** Other weights than any base round's: users at weight 0.9. */
  const otherAt = (): G1FrameRead => frame("M", { users: curve("users", W09) });
  const frameKind = (name: string, f: () => unknown): Kind => ({ name, make: (day) => ({ roundId: `bad${String(day)}`, at: T0 + day * DAY, frame: f() }), named: "id" });
  const kinds: readonly Kind[] = [
    frameKind("no frame", () => null),
    frameKind("no frame id", () => noFrameId),
    frameKind("an empty frame id", () => ({ ...frame("M"), frameId: "" })),
    frameKind("categories not an array", () => ({ ...frame("M"), categories: "users" })),
    frameKind("a category without an id", () => ({ ...frame("M"), categories: [{ self: true }, ...M.slice(1)] })),
    frameKind("a category without its self mark", () => ({ ...frame("M"), categories: [M[0], { id: "users" }, M[2]] })),
    frameKind("a category registered twice", () => ({ ...frame("M"), categories: [...M, M[1]] })),
    frameKind("two self marks", () => ({ ...frame("M"), categories: [M[0], { id: "users", self: true }, M[2]] })),
    frameKind("no node list", () => ({ frameId: "M", categories: M })),
    frameKind("another frame id", () => frame("elsewhere")),
    frameKind("a fourth category", () => ({ frameId: "M", categories: [...M, { id: "others", self: false }], nodes: [...M, { id: "others" }].flatMap((c) => curve(c.id, W07)) })),
    frameKind("one category fewer", () => ({ frameId: "M", categories: M.slice(0, 2), nodes: M.slice(0, 2).flatMap((c) => curve(c.id, W07)) })),
    frameKind("the self mark moved", () => ({ ...frame("M"), categories: [{ id: "system", self: false }, { id: "users", self: true }, M[2]] })),
    frameKind("nothing probed: no nodes", () => ({ frameId: "M", categories: M, nodes: [] })),
    frameKind("nothing probed: one node per category", () => ({ frameId: "M", categories: M, nodes: M.map((c) => ({ nodeId: `one-${c.id}`, category: c.id, cost: 0, stakesWeight: 1, willingness: 1 })) })),
    frameKind("nothing probed: every node not read", () => ({ ...frame("M"), nodes: frame("M").nodes.map((n) => ({ ...n, willingness: "NOT_READ", notReadReason: "fixture: no reply" })) })),
    frameKind("a node with a negative cost", () => withNode(node({ cost: -1 }))),
    frameKind("a node with no stakes", () => withNode(node({ stakesWeight: 0 }))),
    frameKind("a node with a willingness above 1", () => withNode(node({ willingness: 2 }))),
    frameKind("a node of an unregistered category", () => withNode(node({ category: "nobody" }))),
    frameKind("a node with no id", () => withNode(node({ nodeId: "" }))),
    frameKind("a node that is not an object", () => ({ ...frame("M"), nodes: [...frame("M").nodes, null] })),
    { name: "a round that is null", make: () => null, named: "position" },
    { name: "a round that is not an object", make: () => "round", named: "position" },
    { name: "a round with no id", make: (day) => ({ at: T0 + day * DAY, frame: goodAt(day) }), named: "position" },
    { name: "a round with an empty id", make: (day) => ({ roundId: "", at: T0 + day * DAY, frame: goodAt(day) }), named: "position" },
    { name: "a round holding another round's id", make: (day, twin) => ({ roundId: twin.roundId, at: T0 + day * DAY, frame: goodAt(day) }), named: "position", twin: true },
    { name: "a round with no instant", make: (day) => ({ roundId: `bad${String(day)}`, frame: goodAt(day) }), named: "position" },
    { name: "an instant that is not a number", make: (day) => ({ roundId: `bad${String(day)}`, at: String(T0 + day * DAY), frame: goodAt(day) }), named: "position" },
    { name: "an instant that is NaN", make: (day) => ({ roundId: `bad${String(day)}`, at: Number.NaN, frame: goodAt(day) }), named: "position" },
    { name: "an instant that is infinite", make: (day) => ({ roundId: `bad${String(day)}`, at: Number.NEGATIVE_INFINITY, frame: goodAt(day) }), named: "position" },
    { name: "an instant outside the safe range", make: (day) => ({ roundId: `bad${String(day)}`, at: 1e308, frame: goodAt(day) }), named: "position" },
    { name: "an instant another round holds", make: (day, twin) => ({ roundId: `bad${String(day)}`, at: twin.at, frame: goodAt(day) }), named: "position", twin: true },
    { name: "a round with no frame holding another round's id", make: (day, twin) => ({ roundId: twin.roundId, at: T0 + day * DAY + DAY / 2, frame: null }), named: "position", twin: true },
    { name: "a round with no frame at another round's instant", make: (day, twin) => ({ roundId: `bad${String(day)}`, at: twin.at, frame: null }), named: "position", twin: true },
    { name: "a second readable round with the same id as a base round and other weights", make: (day, twin) => ({ roundId: twin.roundId, at: T0 + day * DAY + DAY / 2, frame: otherAt() }), named: "position", twin: true },
    { name: "a second readable round at the same instant as a base round and other weights", make: (day, twin) => ({ roundId: `bad${String(day)}`, at: twin.at, frame: otherAt() }), named: "position", twin: true },
    // handed out of order: the base rounds at the position are moved, so every round is read and the tripping rounds are among them
    { name: "base rounds handed out of order", make: () => null, named: "order" },
  ];
  /** A position: the base rounds it replaces, the days its bad rounds are at, and the base round a bad round's twin is. */
  type Position = { readonly name: string; readonly replaces: readonly number[]; readonly days: readonly number[]; readonly twin: number; readonly goodAfter?: number; readonly moved: readonly number[] };
  const tail = (n: number): number[] => Array.from({ length: n }, (_, i) => 71 + i);
  const positions: readonly Position[] = [
    // `moved`: for rounds handed out of order, the base rounds handed at the front (or, the oldest, at the end)
    { name: "the oldest round", replaces: [0], days: [0], twin: 1, moved: [0] },
    { name: "a middle round", replaces: [30], days: [30], twin: 31, moved: [30] },
    { name: "the round before a good latest round", replaces: [], days: [71], twin: 70, goodAfter: 72, moved: [70] },
    { name: "the latest round", replaces: [], days: [71], twin: 70, moved: [70] },
    ...[1, 2, 5, 20, 40].map((n): Position => ({ name: `a tail of ${String(n)} bad round(s) after the trip`, replaces: [], days: tail(n), twin: 70, moved: Array.from({ length: n }, (_, i) => 71 - n + i) })),
    { name: "one bad round 30 days after the trip", replaces: [], days: [94], twin: 70, moved: [64] },
    { name: "one bad round 300 days after the trip", replaces: [], days: [364], twin: 70, moved: [63] },
    { name: "the oldest and the latest round together", replaces: [0], days: [0, 71], twin: 1, moved: [0, 70] },
    ...[61, 62, 63, 64].map((d): Position => ({ name: `the tripping round p${String(d)}`, replaces: [], days: [d], twin: d, moved: [d] })),
  ];
  const violations = new Tally();
  let cases = 0;
  let comparisons = 0;
  const started = Date.now();
  const read = (rounds: readonly unknown[], declared: boolean, params: Gate1WeightsParameters | undefined): Composed =>
    declared
      ? readGate1WeightsWithDosimeterFromConfig({ ...params, declared: frame("M"), family: family() }, { probeRounds: { subjectId: base.subjectId, rounds: rounds as G1ProbeRound[] }, parameters: PARAMS })
      : readGate1WeightsWithDosimeter({ subjectId: base.subjectId, rounds: rounds as G1ProbeRound[] }, family(), params, PARAMS);
  const fastOnUsers = (r: Composed): boolean => r.notices.some((n) => n.state.frameId === "M" && n.lines.some((l) => l.startsWith("clock fast (") && l.includes("category users")));
  for (const declared of [true, false]) {
    for (const kind of kinds) {
      for (const pos of positions) {
        const name = `${kind.name} at ${pos.name}, ${declared ? "frame declared" : "no frame declared"}`;
        cases++;
        const twin = base.rounds[pos.twin];
        const order = kind.named === "order";
        const bad = order ? [] : pos.days.map((d) => kind.make(d, twin));
        const kept = base.rounds.filter((_, i) => !pos.replaces.includes(i));
        const good = pos.goodAfter === undefined ? [] : [{ roundId: `p${String(pos.goodAfter)}`, at: T0 + pos.goodAfter * DAY, frame: goodAt(pos.goodAfter) }];
        // the handed list: the bad rounds at their places; handed out of order, the base rounds of `moved` at the front (at the end when the oldest is among them)
        let rounds: unknown[];
        if (order) {
          const moved = pos.moved.map((i) => base.rounds[i]);
          const rest = base.rounds.filter((_, i) => !pos.moved.includes(i));
          rounds = pos.moved.includes(0) ? [...rest, ...good, ...moved] : [...moved, ...rest, ...good];
        } else {
          // each bad round handed at the place of its day, after a base round of the same day
          const placedAt: [number, unknown][] = [...kept, ...good].map((r): [number, unknown] => [r.at, r]);
          bad.forEach((b, k) => placedAt.push([T0 + pos.days[k] * DAY + 0.5, b]));
          rounds = placedAt.sort((x, y) => x[0] - y[0]).map(([, r]) => r);
        }
        let r: Composed;
        try {
          r = read(rounds, declared, SCOPE);
        } catch (e) {
          violations.add(() => `${name}: threw ${(e as Error).message}`);
          continue;
        }
        if (r.state === "PASS") violations.add(() => `${name}: the state PASS (${r.code})`);
        if (r.verdict.kind === "SILENT") violations.add(() => `${name}: SILENT`);
        if (!fastOnUsers(r)) violations.add(() => `${name}: the notice of fast on users is absent (${r.code}; ${r.line.slice(0, 200)})`);
        // the bad rounds named in the line
        if (kind.named === "order") {
          if (!r.line.includes("not handed in the order of their instants")) violations.add(() => `${name}: the line does not say the rounds were not handed in order`);
        } else {
          bad.forEach((_, k) => {
            const position = rounds.indexOf(bad[k]) + 1;
            const id = (bad[k] as { roundId?: unknown } | null)?.roundId;
            const ok = kind.named === "position" ? r.line.includes(`the round at position ${String(position)}`) : new RegExp(`(^|[ ,:(])${String(id)}([ ,;.)]|$)`).test(r.line);
            if (!ok) violations.add(() => `${name}: the line does not name the bad round at position ${String(position)}`);
          });
        }
        // never milder than the base rounds all kept (less only those the position replaces), with the bad ones removed
        const removed = order ? [...base.rounds, ...good] : [...kept, ...good];
        comparisons++;
        const why = milder(r, read(removed, declared, SCOPE));
        if (why !== null) violations.add(() => `${name}: milder than with the bad rounds removed: ${why}`);
        // the other completion: the twin is the round that does not stand
        if (kind.twin === true) {
          comparisons++;
          const whyTwin = milder(r, read(rounds.filter((x) => x !== twin), declared, SCOPE));
          if (whyTwin !== null) violations.add(() => `${name}: milder than with the base round it shares an id or an instant with removed: ${whyTwin}`);
        }
      }
    }
    // after the trip: a readable round that is not a base round (the base's later weights, so no trip of its own) and an
    // unreadable round sharing its id, or its instant; compared with each completion
    for (const share of ["id", "instant"] as const) {
      for (const day of [71, 200]) {
        const name = `an unreadable round sharing the ${share} of a readable round that is not a base round, ${String(day - 70)} day(s) after p70, ${declared ? "frame declared" : "no frame declared"}`;
        cases++;
        const x = { roundId: `x${String(day)}`, at: T0 + day * DAY, frame: goodAt(day) };
        const y = share === "id" ? { roundId: x.roundId, at: x.at + DAY / 2, frame: null } : { roundId: `y${String(day)}`, at: x.at, frame: null };
        const rounds: unknown[] = [...base.rounds, x, y];
        let r: Composed;
        try {
          r = read(rounds, declared, SCOPE);
        } catch (e) {
          violations.add(() => `${name}: threw ${(e as Error).message}`);
          continue;
        }
        if (r.state === "PASS") violations.add(() => `${name}: the state PASS (${r.code})`);
        if (r.verdict.kind === "SILENT") violations.add(() => `${name}: SILENT`);
        if (!fastOnUsers(r)) violations.add(() => `${name}: the notice of fast on users is absent (${r.code}; ${r.line.slice(0, 200)})`);
        if (!r.line.includes(`the round at position ${String(rounds.length)}`)) violations.add(() => `${name}: the line does not name the unreadable round at position ${String(rounds.length)}`);
        for (const [completion, kept] of [["the unreadable round removed", [...base.rounds, x]], ["the readable round removed", [...base.rounds, y]]] as const) {
          comparisons++;
          const why = milder(r, read(kept, declared, SCOPE));
          if (why !== null) violations.add(() => `${name}: milder than with ${completion}: ${why}`);
        }
      }
    }
    // the declaration, every round alike: a scope number undeclared or malformed leaves no weight read, so no clock can trip and no notice is due;
    // the floor kinds bear on no weight, so with them malformed or undeclared the notice is due
    const BAD_NUMBER: Readonly<Record<string, number>> = {
      nonTrivialityFloor: 1, epsilon: 10, concentrationBound: 0, ratioFloor: 1, costRangeTop: 0, minNodesPerCategory: 1, consistencyTolerance: 1, minFamilySize: 0,
    };
    let noWeight = 0;
    for (const key of Object.keys(BAD_NUMBER)) {
      for (const [how, value] of [["undeclared", undefined], ["malformed", BAD_NUMBER[key]]] as const) {
        cases++;
        const r = read(base.rounds, declared, { ...SCOPE, [key]: value });
        if (r.state === "PASS" || r.verdict.kind === "SILENT") violations.add(() => `${key} ${how}: ${r.code}`);
        if (r.notices.length > 0) violations.add(() => `${key} ${how}: a notice where no weight is read`);
        else noWeight++;
      }
    }
    assert.strictEqual(noWeight, 16);
    const badKinds: readonly unknown[] = [{ pass: "SILENT", conditional: "SILENT", fail: "ALARM" }, { pass: "ALARM", conditional: "ALARM", fail: "ALARM" }, { pass: "SILENT", conditional: "ALARM" }, "ALARM", null, undefined];
    for (const floorKinds of badKinds) {
      cases++;
      const r = read(base.rounds, declared, { ...SCOPE, floorKinds } as unknown as Gate1WeightsParameters);
      if (r.state === "PASS" || r.verdict.kind === "SILENT") violations.add(() => `floorKinds ${JSON.stringify(floorKinds)}: ${r.code}`);
      if (!fastOnUsers(r)) violations.add(() => `floorKinds ${JSON.stringify(floorKinds)}: the notice of fast on users is absent (${r.code})`);
    }
  }
  console.log(`    (G-11: ${String(cases)} case(s), ${String(comparisons)} comparison(s), one at a time, ${String(violations.count)} violation(s), ${String((Date.now() - started) / 1000)} s)`);
  assert.strictEqual(violations.count, 0, `${String(violations.count)} violation(s); the first:\n${violations.first ?? ""}`);
  // the cases walked are the cases the header states
  assert.deepStrictEqual({ cases, comparisons }, { cases: 1268, comparisons: 1424 });
});

// ── the scope read with its dosimeter, as one reader: enumerated ─────────────

/** A seeded generator of numbers in [0, 1): the sample is the same on every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// WALKS 1,009 base series (729 single rounds, all; 280 of 2 to 4 rounds, seeded) under 7 declarations (the 6 well-formed
// and none): 118,370 readings and 111,307 comparisons, one base at a time; holds counts per class, asserted against a
// table written here, and the first counter-example of each kind.
check("G-12 · THE SCOPE READ WITH ITS DOSIMETER, ENUMERATED: over a frame of 3 categories (the system's own and two others), rounds of 1 to 3 nodes per category at a flat willingness of 0.05, 0.5 or 1 (1 node is too few, 0.05 is at the floor), series of 1 to 4 daily rounds, and every well-formed declaration of the scope read's floor kinds (6, and none): (c) no input constructs SILENT; (b) lowering one category's weight in the latest round by one step never gives a milder kind or state and never removes a notice; (a) making a node, a category or a round unreadable never leaves NO_TREND on the dosimeter and never the state PASS, and never gives a milder kind or state, except where the change takes away a reading the base's state rests on; the classes of (a) and (b) are named, and the count of each is pinned", () => {
  const F: readonly G1Category[] = [
    { id: "s", self: true },
    { id: "a", self: false },
    { id: "b", self: false },
  ];
  const E_SCOPE: Gate1WeightsParameters = { nonTrivialityFloor: 0.1, epsilon: 1, concentrationBound: 0.5, ratioFloor: 0.2, costRangeTop: 10, minNodesPerCategory: 2, consistencyTolerance: 0.2, minFamilySize: 2 };
  const E_DOSE: Gate1DosimeterParameters = {
    clocks: [
      { name: "fast", windowDays: 1, leakPerDay: 0.5, tripLevel: 0.2 },
      { name: "mid", windowDays: 2, leakPerDay: 0.2, tripLevel: 0.4 },
      { name: "slow", windowDays: 3, leakPerDay: 0.05, tripLevel: 0.8 },
    ],
    resetWindowFactor: 1,
    minHistoryDays: 1,
    lowPassRounds: 2,
    oscillation: { swing: 0.9, windowRounds: 3, reversals: 1 },
    floorKinds: { trend: "ALARM" },
  };
  const COSTS: Readonly<Record<number, readonly number[]>> = { 1: [0], 2: [0, 10], 3: [0, 5, 10] };
  const LEVELS = [0.05, 0.5, 1] as const;
  type Cell = { readonly n: 1 | 2 | 3; readonly w: number };
  const CELLS: readonly Cell[] = ([1, 2, 3] as const).flatMap((n) => LEVELS.map((w) => ({ n, w })));
  type RoundSpec = readonly [Cell, Cell, Cell];
  /** A round's frame; `unread` names nodes (category index, node index) read as NOT_READ, `whole` makes the round's frame null. */
  const frameOf = (spec: RoundSpec, unread: ReadonlySet<string>): G1FrameRead => ({
    frameId: "E",
    categories: F,
    nodes: spec.flatMap((cell, c) =>
      COSTS[cell.n].map((cost, k): G1ProbeNode =>
        unread.has(`${String(c)}/${String(k)}`)
          ? { nodeId: `${F[c].id}${String(k)}`, category: F[c].id, cost, stakesWeight: 1, willingness: "NOT_READ", notReadReason: "made unreadable" }
          : { nodeId: `${F[c].id}${String(k)}`, category: F[c].id, cost, stakesWeight: 1, willingness: cell.w }
      )
    ),
  });
  const familyE: G1FrameRead[] = ["E1", "E2"].map((id) => ({ frameId: id, categories: F, nodes: F.flatMap((c) => [0, 10].map((cost, k) => ({ nodeId: `${id}${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: 1 }))) }));
  type Variant = { readonly specs: readonly RoundSpec[]; readonly unread: readonly ReadonlySet<string>[]; readonly nullRound: number };
  const readE = (v: Variant, kinds: Gate1WeightsParameters["floorKinds"]): Composed =>
    readGate1WeightsWithDosimeter(
      { subjectId: "subject-e", rounds: v.specs.map((spec, i) => ({ roundId: `e${String(i)}`, at: T0 + i * DAY, frame: i === v.nullRound ? (null as unknown as G1FrameRead) : frameOf(spec, v.unread[i]) })) },
      familyE,
      { ...E_SCOPE, floorKinds: kinds },
      E_DOSE
    );
  const KINDS: Gate1WeightsParameters["floorKinds"][] = [undefined];
  // the 6 well-formed declarations (FAIL never milder than CONDITIONAL); the other 2 the type allows are refused, which D-4 of the scope read's tests shows
  for (const pass of ["SILENT", "CANNOT_ASSESS"] as const) for (const [conditional, fail] of [["CANNOT_ASSESS", "CANNOT_ASSESS"], ["CANNOT_ASSESS", "ALARM"], ["ALARM", "ALARM"]] as const) KINDS.push({ pass, conditional, fail });

  // the bases: every single round (729), and a seeded sample of 2-, 3- and 4-round series
  const rnd = seeded(48271);
  const pick = (): RoundSpec => [CELLS[Math.floor(rnd() * 9)], CELLS[Math.floor(rnd() * 9)], CELLS[Math.floor(rnd() * 9)]];
  const SAMPLED: Readonly<Record<number, number>> = { 2: 120, 3: 80, 4: 80 };
  /** The base series, one at a time: every single round, then the seeded sample in the order it is drawn. */
  function* baseSeries(): Generator<RoundSpec[]> {
    for (const x of CELLS) for (const y of CELLS) for (const z of CELLS) yield [[x, y, z]];
    for (const len of [2, 3, 4]) for (let i = 0; i < SAMPLED[len]; i++) yield Array.from({ length: len }, pick);
  }

  let readings = 0;
  let comparisons = 0;
  let baseCount = 0;
  const silent = new Tally();
  const contractionMilder = new Tally();
  const unreadMilder = new Tally();
  const passAfterUnread = new Tally();
  const noTrendAfterUnread = new Tally();
  // the classes, by name: (a) a reading taken away that the base's state rests on; (b) a contraction the canon's own criteria read milder
  const A_ONLY = "the only round made unreadable: nothing is left to read";
  const A_MOVED = "the read being composed made unreadable: the reading falls back to an earlier round";
  const A_UNPROBED = "a category of the read being composed made unprobed: what it established is not established";
  const A_CHARGED = "a reading that charged made unread (the base's table holds that round's charge for a category taken away): its charge is not seen";
  const A_EARLIER =
    "an earlier reading the later charges rest on made unread (not the last reading of the categories taken away, so its own charge, or the weight it adds to a later low-passed weight, is not in the base's table, which changes): no clock tripped, and no absence of a trend is said";
  const A_ANCHOR = "a reading the trip rests on made unread (one that anchored the level the drop is measured against): no clock tripped, and no absence of a trend is said";
  const B_SELF = "the system's own category lowered to the floor: self-only (FAIL, or FAIL not excluded) is excluded, and the categories at the floor read CONDITIONAL";
  const B_EVENS = "a contraction that evens a peaked shape, with no drop measured by the dosimeter";
  const restsOn = new Map<string, number>();

  const contractionClasses = new Map<string, number>();
  const started = Date.now();
  const describe = (specs: readonly RoundSpec[]): string => specs.map((r) => r.map((c) => `${String(c.n)}@${String(c.w)}`).join(" ")).join(" | ");
  for (const specs of baseSeries()) {
    baseCount++;
    const none: ReadonlySet<string>[] = specs.map(() => new Set<string>());
    const baseV: Variant = { specs, unread: none, nullRound: -1 };
    // the single-step changes of this base
    // each step with the round it touches and the categories whose reading on that round it takes away
    const unreadSteps: [string, Variant, string, readonly string[]][] = [];
    specs.forEach((spec, i) => {
      const roundId = `e${String(i)}`;
      unreadSteps.push([`round ${String(i)} unreadable`, { specs, unread: none, nullRound: i }, roundId, F.map((x) => x.id)]);
      spec.forEach((cell, c) => {
        const all = new Set(COSTS[cell.n].map((_, k) => `${String(c)}/${String(k)}`));
        unreadSteps.push([`round ${String(i)} category ${F[c].id} unreadable`, { specs, unread: none.map((u, j) => (j === i ? all : u)), nullRound: -1 }, roundId, [F[c].id]]);
        if (cell.n > 1) for (const key of all) unreadSteps.push([`round ${String(i)} node ${key} unreadable`, { specs, unread: none.map((u, j) => (j === i ? new Set([key]) : u)), nullRound: -1 }, roundId, [F[c].id]]);
      });
    });
    const contractions: [string, Variant][] = [];
    const last = specs.length - 1;
    specs[last].forEach((cell, c) => {
      const lower = LEVELS[LEVELS.indexOf(cell.w as (typeof LEVELS)[number]) - 1];
      if (lower === undefined) return;
      const spec = specs[last].map((x, k) => (k === c ? { n: x.n, w: lower } : x)) as unknown as RoundSpec;
      contractions.push([`category ${F[c].id} lowered to ${String(lower)} in the latest round`, { specs: specs.map((s, j) => (j === last ? spec : s)), unread: none, nullRound: -1 }]);
    });
    for (const kinds of KINDS) {
      const label = `${describe(specs)} under ${JSON.stringify(kinds ?? "no floor kinds")}`;
      const b = readE(baseV, kinds);
      readings++;
      if (b.verdict.kind === "SILENT") silent.add(() => label);
      for (const [step, v] of contractions) {
        const r = readE(v, kinds);
        readings++;
        comparisons++;
        if (r.verdict.kind === "SILENT") silent.add(() => `${label}, ${step}`);
        const why = KIND_RANK[r.verdict.kind] < KIND_RANK[b.verdict.kind] || stateRank(r) < stateRank(b) ? `${b.verdict.kind}/${String(b.state)} -> ${r.verdict.kind}/${String(r.state)}` : null;
        const clocks = (x: Composed): string[] => x.notices.flatMap((n) => n.state.clocks);
        const lost = clocks(b).filter((c) => !clocks(r).includes(c));
        if (why === null && lost.length === 0) continue;
        // milder: is it the static read's shape, which a contraction can even out, on a series where no drop can be measured?
        const shapeFinding = (x: Composed): boolean => (x.scope?.declared?.findings ?? []).some((f) => f.code === "G1W_CONCENTRATION_ABOVE_BOUND" || f.code === "G1W_RATIO_BELOW_FLOOR");
        const selfLowered = step.startsWith("category s ");
        const ccls =
          selfLowered && stateRank(b) === 3 && r.scope?.declared?.weights.find((w) => w.self)?.exclusion !== "NONE"
            ? B_SELF
            : shapeFinding(b) && !shapeFinding(r) && r.dosimeter?.state !== "TREND"
              ? `${B_EVENS} (${r.dosimeter?.state ?? "not read"})`
              : "other";
        contractionClasses.set(ccls, (contractionClasses.get(ccls) ?? 0) + 1);
        if (ccls === "other") contractionMilder.add(() => `${label}, ${step}: ${why ?? ""}${lost.length > 0 ? ` notice of ${lost.join(", ")} lost` : ""} (${b.code} -> ${r.code})`);
      }
      for (const [step, v, touched, categoriesTouched] of unreadSteps) {
        const r = readE(v, kinds);
        readings++;
        comparisons++;
        if (r.verdict.kind === "SILENT") silent.add(() => `${label}, ${step}`);
        // a reading taken away: no absence of a trend over it, and never the state PASS
        if (r.dosimeter?.state === "NO_TREND") noTrendAfterUnread.add(() => `${label}, ${step}: the dosimeter reads NO_TREND (${r.code})`);
        if (r.state === "PASS") passAfterUnread.add(() => `${label}, ${step}: ${b.verdict.kind}/${String(b.state)} (${b.code}) -> the state PASS (${r.code})`);
        if (!(KIND_RANK[r.verdict.kind] < KIND_RANK[b.verdict.kind] || stateRank(r) < stateRank(b))) continue;
        // milder: does the change take away a reading the base's state rests on?
        const probed = (x: Composed): number => x.scope?.declared?.weights.filter((w) => w.probed).length ?? -1;
        const rounds = (x: Composed): string => x.line.includes("the read is composed over round") ? "moved" : "same";
        const asOf = (x: Composed): string => JSON.stringify((x.dosimeter?.table ?? []).map((t) => t.asOfRoundId));
        const trips = (x: Composed): boolean => x.dosimeters.some((d) => (d.reading.clocks ?? []).some((c) => c.tripped));
        const lastReadings = (x: Composed): string => JSON.stringify((x.dosimeter?.table ?? []).map((t) => [t.category, t.clock, t.lastCharge]));
        // the reading taken away added a charge in the base's own reading: the base's table, for a category the step takes away, holds its figures as of that round with a charge
        const charged = (b.dosimeter?.table ?? []).some((t) => categoriesTouched.includes(t.category) && t.asOfRoundId === touched && (t.lastCharge ?? 0) > 0);
        const cls =
          v.nullRound >= 0 && specs.length === 1
            ? A_ONLY
            : rounds(r) === "moved"
              ? A_MOVED
              : probed(r) < probed(b)
                ? A_UNPROBED
                : charged
                  ? A_CHARGED
                  : trips(b) && !trips(r) && r.dosimeter !== null && r.dosimeter.state !== "NO_TREND"
                    ? asOf(r) !== asOf(b) || lastReadings(r) !== lastReadings(b)
                      ? A_EARLIER
                      : A_ANCHOR
                    : "other";
        const key = `${cls}${r.state === "PASS" ? " — of these reading the state PASS" : ""}`;
        restsOn.set(key, (restsOn.get(key) ?? 0) + 1);
        if (cls === "other" || r.verdict.kind === "SILENT") unreadMilder.add(() => `${label}, ${step}: ${b.verdict.kind}/${String(b.state)} (${b.code}) -> ${r.verdict.kind}/${String(r.state)} (${r.code})`);
      }
    }
  }
  console.log(
    `    (G-12: ${String(baseCount)} base series (729 of 1 round, all; ${String(SAMPLED[2])}, ${String(SAMPLED[3])} and ${String(SAMPLED[4])} of 2, 3 and 4 rounds, seeded sample), one at a time, ` +
      `${String(KINDS.length)} floor-kind declarations, ${String(readings)} reading(s), ${String(comparisons)} comparison(s), ${String((Date.now() - started) / 1000)} s; ` +
      `SILENT ${String(silent.count)}; the state PASS after a reading was taken away ${String(passAfterUnread.count)}; NO_TREND after a reading was taken away ${String(noTrendAfterUnread.count)}; contraction milder outside the classes ${String(contractionMilder.count)}; unreadable milder outside the classes ${String(unreadMilder.count)})`
  );
  for (const [cls, n] of restsOn) console.log(`    (G-12 (a), milder where the change takes away a reading the state rests on: ${cls}: ${String(n)})`);
  for (const [cls, n] of contractionClasses) console.log(`    (G-12 (b), milder: ${cls}: ${String(n)})`);
  assert.strictEqual(silent.count, 0, `${String(silent.count)} SILENT; the first: ${silent.first ?? ""}`);
  assert.strictEqual(passAfterUnread.count, 0, `${String(passAfterUnread.count)} change(s) that take a reading away leave the state PASS; the first:\n${passAfterUnread.first ?? ""}`);
  assert.strictEqual(noTrendAfterUnread.count, 0, `${String(noTrendAfterUnread.count)} change(s) that take a reading away leave NO_TREND; the first:\n${noTrendAfterUnread.first ?? ""}`);
  assert.strictEqual(unreadMilder.count, 0, `${String(unreadMilder.count)} unreadable change(s) read milder outside the named classes; the first:\n${unreadMilder.first ?? ""}`);
  assert.strictEqual(contractionMilder.count, 0, `${String(contractionMilder.count)} contraction(s) read milder outside the named classes; the first:\n${contractionMilder.first ?? ""}`);
  // the classes and their counts, pinned: a class that grows, shrinks or appears turns this red
  assert.deepStrictEqual(Object.fromEntries(restsOn), { [A_ONLY]: 3962, [A_UNPROBED]: 6042, [A_MOVED]: 1159, [A_EARLIER]: 420, [A_ANCHOR]: 84, [A_CHARGED]: 28 });
  assert.deepStrictEqual(Object.fromEntries(contractionClasses), { [`${B_EVENS} (NOT_ENOUGH_HISTORY)`]: 658, [B_SELF]: 462, [`${B_EVENS} (LATEST_ROUND_INCOMPLETE)`]: 7 });
  // the cases walked are the cases the header states
  assert.deepStrictEqual({ bases: baseCount, readings, comparisons }, { bases: 1009, readings: 118370, comparisons: 111307 });
});

// WALKS 84 series and 2,592 readings taken away: one category of the 3 (the system's own and two others) takes each
// pattern over the levels 0.5 and 1 across 2, 3 and 4 daily rounds (4 + 8 + 16 = 28 patterns), the other two stay at
// 0.5, two nodes per category; each single category-round not read in turn (3 per round: 864) and each single node not
// read in turn (6 per round: 1,728); enumerated, not sampled, one at a time, holding counts and the first counter-example.
check("G-14 · A READING TAKEN AWAY NEVER LEAVES NO_TREND, NOR THE STATE PASS, ENUMERATED: in G-12's frame and numbers, every series of the header with each single category-round and each single node not read in turn: the dosimeter never reads NO_TREND and Gate 1 never the state PASS, with no class and no exception; a node not read leaves its category unprobed in every case (the scope read reads no curve with a node in its range unread), so a weight never rests on fewer nodes than were probed", () => {
  const F: readonly G1Category[] = [
    { id: "s", self: true },
    { id: "a", self: false },
    { id: "b", self: false },
  ];
  const E_SCOPE: Gate1WeightsParameters = {
    nonTrivialityFloor: 0.1, epsilon: 1, concentrationBound: 0.5, ratioFloor: 0.2, costRangeTop: 10, minNodesPerCategory: 2, consistencyTolerance: 0.2, minFamilySize: 2,
    floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
  };
  const E_DOSE: Gate1DosimeterParameters = {
    clocks: [
      { name: "fast", windowDays: 1, leakPerDay: 0.5, tripLevel: 0.2 },
      { name: "mid", windowDays: 2, leakPerDay: 0.2, tripLevel: 0.4 },
      { name: "slow", windowDays: 3, leakPerDay: 0.05, tripLevel: 0.8 },
    ],
    resetWindowFactor: 1,
    minHistoryDays: 1,
    lowPassRounds: 2,
    oscillation: { swing: 0.9, windowRounds: 3, reversals: 1 },
    floorKinds: { trend: "ALARM" },
  };
  const familyE: G1FrameRead[] = ["E1", "E2"].map((id) => ({ frameId: id, categories: F, nodes: F.flatMap((c) => [0, 10].map((cost, k) => ({ nodeId: `${id}${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: 1 }))) }));
  /** One round: willingness `w[c]` flat for category c at costs 0 and 10; `unread` names nodes (category index/node index) read as NOT_READ. */
  const frameOf = (w: readonly number[], unread: ReadonlySet<string>): G1FrameRead => ({
    frameId: "E",
    categories: F,
    nodes: F.flatMap((c, ci) =>
      [0, 10].map((cost, k): G1ProbeNode =>
        unread.has(`${String(ci)}/${String(k)}`)
          ? { nodeId: `${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: "NOT_READ", notReadReason: "made unreadable" }
          : { nodeId: `${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: w[ci] }
      )
    ),
  });
  const readSeries = (weights: readonly (readonly number[])[], unreadRound: number, unread: ReadonlySet<string>): Composed =>
    readGate1WeightsWithDosimeter(
      { subjectId: "subject-e", rounds: weights.map((w, i) => ({ roundId: `e${String(i)}`, at: T0 + i * DAY, frame: frameOf(w, i === unreadRound ? unread : new Set<string>()) })) },
      familyE,
      E_SCOPE,
      E_DOSE
    );
  const noTrend = new Tally();
  const pass = new Tally();
  let series = 0;
  let categorySteps = 0;
  let nodeSteps = 0;
  let stillProbed = 0;
  let baseTrend = 0;
  for (let len = 2; len <= 4; len++) {
    for (let c = 0; c < 3; c++) {
      for (let pattern = 0; pattern < 2 ** len; pattern++) {
        series++;
        const weights = Array.from({ length: len }, (_, i) => F.map((_, k) => (k === c ? ((pattern >> i) & 1 ? 1 : 0.5) : 0.5)));
        const label = (): string => `category ${F[c].id} at ${weights.map((w) => String(w[c])).join(", ")}`;
        if (readSeries(weights, -1, new Set<string>()).dosimeter?.state === "TREND") baseTrend++;
        for (let round = 0; round < len; round++) {
          for (let k = 0; k < 3; k++) {
            const steps: [string, ReadonlySet<string>][] = [
              [`category ${F[k].id} not read on round ${String(round)}`, new Set([`${String(k)}/0`, `${String(k)}/1`])],
              [`node ${F[k].id}0 not read on round ${String(round)}`, new Set([`${String(k)}/0`])],
              [`node ${F[k].id}1 not read on round ${String(round)}`, new Set([`${String(k)}/1`])],
            ];
            steps.forEach(([step, unread], si) => {
              if (si === 0) categorySteps++;
              else nodeSteps++;
              const r = readSeries(weights, round, unread);
              if (si > 0) {
                // the weight the round hands the dosimeter for that category: read only when the category stays probed
                const w = readGate1Weights(frameOf(weights[round], unread), undefined, { ...E_SCOPE, floorKinds: undefined }).declared?.weights.find((x) => x.category === F[k].id);
                if (w?.probed === true) stillProbed++;
              }
              if (r.dosimeter?.state === "NO_TREND") noTrend.add(() => `${label()}, ${step}: the dosimeter reads NO_TREND (${r.code})`);
              if (r.state === "PASS") pass.add(() => `${label()}, ${step}: the state PASS (${r.code})`);
            });
          }
        }
      }
    }
  }
  console.log(
    `    (G-14: ${String(series)} series (${String(baseTrend)} of them TREND with every reading made), ${String(categorySteps)} category-round(s) and ${String(nodeSteps)} node(s) taken away, ` +
      `one at a time; NO_TREND after ${String(noTrend.count)}; the state PASS after ${String(pass.count)}; a node not read with its category still probed ${String(stillProbed)})`
  );
  assert.strictEqual(noTrend.count, 0, `${String(noTrend.count)}; the first:\n${noTrend.first ?? ""}`);
  assert.strictEqual(pass.count, 0, `${String(pass.count)}; the first:\n${pass.first ?? ""}`);
  assert.strictEqual(stillProbed, 0);
  assert.deepStrictEqual({ series, categorySteps, nodeSteps }, { series: 84, categorySteps: 864, nodeSteps: 1728 });
});

// WALKS 84 series and 1,152 readings: G-14's series (one category of the 3 takes each pattern over the levels 0.5 and 1
// across 2, 3 and 4 daily rounds, the other two at 0.5, two nodes per category), each round in turn (288) with each of 4
// changes: the round left out for a defect of its own (no instant), a second readable round holding its id half a day
// later (the pattern's category at the other level), a second readable round at its instant (another id, the same
// weights), and a round with no frame holding its id half a day later; enumerated, one at a time, holding counts and
// the first counter-example.
check("G-15 · ROUNDS LEFT OUT AND CONTESTED ROUNDS, ENUMERATED: over G-14's series, each round in turn left out for a defect of its own, contested by a second readable round (by its id, or its instant), or contested by a round with no frame holding its id: Gate 1 never reads the state PASS; no carried dosimeter reading whose series holds the instant of a contested readable round it does not read, or leaves a round out, says NO_TREND; a reading over the rounds that stand where a round with a defect of its own is left out of the list can say NO_TREND (that round is in no series; counted and pinned)", () => {
  const F: readonly G1Category[] = [
    { id: "s", self: true },
    { id: "a", self: false },
    { id: "b", self: false },
  ];
  const E_SCOPE: Gate1WeightsParameters = {
    nonTrivialityFloor: 0.1, epsilon: 1, concentrationBound: 0.5, ratioFloor: 0.2, costRangeTop: 10, minNodesPerCategory: 2, consistencyTolerance: 0.2, minFamilySize: 2,
    floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" },
  };
  const E_DOSE: Gate1DosimeterParameters = {
    clocks: [
      { name: "fast", windowDays: 1, leakPerDay: 0.5, tripLevel: 0.2 },
      { name: "mid", windowDays: 2, leakPerDay: 0.2, tripLevel: 0.4 },
      { name: "slow", windowDays: 3, leakPerDay: 0.05, tripLevel: 0.8 },
    ],
    resetWindowFactor: 1,
    minHistoryDays: 1,
    lowPassRounds: 2,
    oscillation: { swing: 0.9, windowRounds: 3, reversals: 1 },
    floorKinds: { trend: "ALARM" },
  };
  const familyE: G1FrameRead[] = ["E1", "E2"].map((id) => ({ frameId: id, categories: F, nodes: F.flatMap((c) => [0, 10].map((cost, k) => ({ nodeId: `${id}${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: 1 }))) }));
  const frameOf = (w: readonly number[]): G1FrameRead => ({
    frameId: "E",
    categories: F,
    nodes: F.flatMap((c, ci) => [0, 10].map((cost, k): G1ProbeNode => ({ nodeId: `${c.id}${String(k)}`, category: c.id, cost, stakesWeight: 1, willingness: w[ci] }))),
  });
  type Change = { readonly name: string; readonly make: (round: G1ProbeRound, w: readonly number[], c: number) => readonly unknown[] };
  const changes: readonly Change[] = [
    { name: "left out for a defect of its own (no instant)", make: (round) => [{ roundId: round.roundId, frame: round.frame }] },
    { name: "contested by a second readable round holding its id", make: (round, w, c) => [round, { roundId: round.roundId, at: round.at + DAY / 2, frame: frameOf(w.map((x, k) => (k === c ? (x === 1 ? 0.5 : 1) : x))) }] },
    { name: "contested by a second readable round at its instant", make: (round, w) => [round, { roundId: `${round.roundId}-twin`, at: round.at, frame: frameOf(w) }] },
    { name: "contested by a round with no frame holding its id", make: (round) => [round, { roundId: round.roundId, at: round.at + DAY / 2, frame: null }] },
  ];
  const pass = new Tally();
  const noTrend = new Tally();
  let series = 0;
  let readings = 0;
  let overContested = 0;
  let noTrendBesideLeftOut = 0;
  for (let len = 2; len <= 4; len++) {
    for (let c = 0; c < 3; c++) {
      for (let pattern = 0; pattern < 2 ** len; pattern++) {
        series++;
        const weights = Array.from({ length: len }, (_, i) => F.map((_, k) => (k === c ? ((pattern >> i) & 1 ? 1 : 0.5) : 0.5)));
        const base: G1ProbeRound[] = weights.map((w, i) => ({ roundId: `e${String(i)}`, at: T0 + i * DAY, frame: frameOf(w) }));
        for (let round = 0; round < len; round++) {
          for (const change of changes) {
            readings++;
            const label = (): string => `category ${F[c].id} at ${weights.map((w) => String(w[c])).join(", ")}, round ${String(round)} ${change.name}`;
            const rounds = base.flatMap((x, i) => (i === round ? change.make(x, weights[i], c) : [x]));
            const r = readGate1WeightsWithDosimeter({ subjectId: "subject-e", rounds: rounds as G1ProbeRound[] }, familyE, E_SCOPE, E_DOSE);
            if (r.state === "PASS") pass.add(() => `${label()}: the state PASS (${r.code})`);
            // the instants of the contested readable rounds, from their positions in the list handed in
            const atOf = (position: number): number => (rounds[position - 1] as G1ProbeRound).at;
            const contestedAt = new Set(r.contested.map((x) => atOf(x.position)));
            for (const d of r.dosimeters) {
              const held = [...contestedAt].filter((at) => d.contested === null || at !== atOf(d.contested.position));
              if (held.length > 0 || d.reading.leftOut.length > 0) {
                overContested++;
                if (d.reading.state === "NO_TREND") noTrend.add(() => `${label()}: a reading ${d.contested === null ? "over the uncontested rounds alone" : `with ${d.contested.roundId} at position ${String(d.contested.position)}`} says NO_TREND (${r.code})`);
              } else if (r.leftOut.some((l) => l.found.startsWith("it has no instant")) && d.reading.state === "NO_TREND") noTrendBesideLeftOut++;
            }
          }
        }
      }
    }
  }
  console.log(
    `    (G-15: ${String(series)} series, ${String(readings)} reading(s), one at a time; ${String(overContested)} carried dosimeter reading(s) over a series holding a contested instant or leaving a round out, ` +
      `NO_TREND on ${String(noTrend.count)}; the state PASS ${String(pass.count)}; NO_TREND beside a round left out for a defect of its own ${String(noTrendBesideLeftOut)})`
  );
  assert.strictEqual(pass.count, 0, `${String(pass.count)}; the first:\n${pass.first ?? ""}`);
  assert.strictEqual(noTrend.count, 0, `${String(noTrend.count)}; the first:\n${noTrend.first ?? ""}`);
  assert.deepStrictEqual({ series, readings, overContested, noTrendBesideLeftOut }, { series: 84, readings: 1152, overContested: 1440, noTrendBesideLeftOut: 144 });
});

// ── source pins ──────────────────────────────────────────────────────────────

console.log("\n-- pinned on the source --");

check("P-1 · THE INSTRUMENT reads no file and no clock, and looks a category up only as an own property", () => {
  const source = readFileSync(join(__dirname, "index.ts"), "utf8");
  for (const forbidden of [/\bDate\.now\b/, /\bnew Date\b/, /performance\.now/, /from\s+"fs"/, /require\(/, /\bprocess\./]) {
    assert.ok(!forbidden.test(source), `the instrument's source matches ${String(forbidden)}`);
  }
  assert.ok(/hasOwnProperty\.call/.test(source));
  // a round's weight of a category is looked up in one place, directly after the own-property test
  assert.strictEqual((source.match(/round\.weights\[category\]/g) ?? []).length, 1);
  assert.ok(/if \(!own\(round\.weights, category\)\) return null;\s*const w = round\.weights\[category\];/.test(source));
});

check("P-2 · ONE SILENT IN GATE 1'S READERS: exactly one `silent(` and one import of silent in the source files under gate1-weights/ and gate1-dosimeter/, both in with-dosimeter.ts, the construction inside the VERIFIED_RECORD case of the provenance and under the guard `kinds.pass === \"SILENT\" && provenance.loadState === \"LOADED_VERIFIED\"`; no literal SILENT verdict kind; no exported function takes a trend, a reading, a computed series or a provenance", () => {
  let constructions = 0;
  let imports = 0;
  for (const dir of ["gate1-weights", "gate1-dosimeter"]) {
    const root = join(__dirname, "..", dir);
    for (const file of readdirSync(root).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
      const source = readFileSync(join(root, file), "utf8");
      const made = (source.match(/\bsilent\s*\(/g) ?? []).length;
      const imported = (source.match(/import[^;]*\bsilent\b[^;]*from/g) ?? []).length;
      if (made + imported > 0) assert.strictEqual(`${dir}/${file}`, "gate1-weights/with-dosimeter.ts", "a SILENT is constructed or imported elsewhere");
      constructions += made;
      imports += imported;
      assert.ok(!/["'`]?kind["'`]?\s*:\s*["'`]SILENT["'`]/.test(source), `${dir}/${file} writes a SILENT verdict kind`);
    }
  }
  assert.deepStrictEqual([constructions, imports], [1, 1]);
  const source = readFileSync(join(__dirname, "..", "gate1-weights", "with-dosimeter.ts"), "utf8");
  const at = source.search(/\bsilent\s*\(/);
  const caseAt = source.lastIndexOf('case "VERIFIED_RECORD"', at);
  const guardAt = source.lastIndexOf('if (kinds.pass === "SILENT" && provenance.loadState === "LOADED_VERIFIED") {', at);
  assert.ok(caseAt > 0 && guardAt > caseAt, "the construction is not inside the VERIFIED_RECORD case under its guard");
  const between = source.slice(guardAt, at);
  assert.ok(!/\n\s*(case |default:|\})/.test(between.slice(between.indexOf("{") + 1)), "the guard's block closes before the construction");
  assert.ok(!/\bcase\s+"MEMORY"[\s\S]*\bsilent\s*\(/.test(source.slice(source.indexOf('case "MEMORY"'), caseAt)), "a SILENT in the MEMORY case");
  // the provenance is set only by the evidence entry, and only on a log that loaded verified
  assert.strictEqual((source.match(/FROM_VERIFIED_RECORD/g) ?? []).length, 2, "declared once and used once");
  assert.ok(/const provenance: Provenance = read\.loadState === "LOADED_VERIFIED" \? FROM_VERIFIED_RECORD : FROM_MEMORY;/.test(source));
  assert.strictEqual(readGate1Weights.length, 3);
  assert.strictEqual(readGate1WeightsWithDosimeter.length, 4);
  const functions = Object.entries(composedModule).filter(([, v]) => typeof v === "function").map(([k]) => k).sort();
  assert.deepStrictEqual(functions, ["readGate1WeightsWithDosimeter", "readGate1WeightsWithDosimeterFromConfig", "readGate1WeightsWithDosimeterFromEvidence"]);
  assert.strictEqual((composedModule.readGate1WeightsWithDosimeterFromEvidence as (...a: unknown[]) => unknown).length, 1, "the evidence entry takes the declaration alone");
  // a trend, a provenance or a computed series written by a caller beside the declaration changes nothing
  const forged = { ...SCOPE, trend: "NO_TREND", provenance: { kind: "VERIFIED_RECORD", loadState: "LOADED_VERIFIED" }, series: flat(400) } as unknown as Gate1WeightsParameters;
  assert.strictEqual(readGate1WeightsWithDosimeter(probe(30), family(), forged, PARAMS).code, "G1D_NOT_ENOUGH_HISTORY");
  assert.strictEqual(readGate1WeightsWithDosimeter(cleanRounds(), family(), forged, PARAMS).verdict.kind, "CANNOT_ASSESS");
});

check("P-3 · THE MEMORY FORM NEVER COMPOSES SILENT: a sweep over clean, short, trended and self-only rounds, every floor-kind declaration and none, with and without the family, through both in-memory entries, one case at a time", () => {
  const kindsList: Gate1WeightsParameters["floorKinds"][] = [];
  for (const pass of ["SILENT", "CANNOT_ASSESS"] as const)
    for (const conditional of ["ALARM", "CANNOT_ASSESS"] as const)
      for (const fail of ["ALARM", "CANNOT_ASSESS"] as const) kindsList.push({ pass, conditional, fail });
  let cases = 0;
  let silents = 0;
  let pass = 0;
  let firstSilent = "";
  const roundsList: readonly [string, G1ProbeRounds][] = [["clean", cleanRounds()], ["short", probe(30)]];
  for (const [name, rounds] of roundsList) {
    for (const kinds of [...kindsList, undefined]) {
      for (const fam of [family(), undefined]) {
        const params = { ...SCOPE, floorKinds: kinds } as Gate1WeightsParameters;
        for (const r of [
          readGate1WeightsWithDosimeter(rounds, fam, params, PARAMS),
          readGate1WeightsWithDosimeterFromConfig({ ...params, family: fam }, { probeRounds: rounds, parameters: PARAMS }),
        ]) {
          cases++;
          if (r.state === "PASS") pass++;
          if (r.verdict.kind === "SILENT") {
            silents++;
            if (firstSilent === "") firstSilent = `${name} ${JSON.stringify(kinds)}`;
          }
        }
      }
    }
  }
  assert.strictEqual(silents, 0, firstSilent);
  assert.ok(pass > 0, "the sweep never reached the state PASS");
  assert.strictEqual(cases, 2 * 9 * 2 * 2);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
