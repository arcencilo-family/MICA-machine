// MICA · Gate 2 · the break-point σ* over the stress ramp — tests.
//
//   node node_modules/ts-node/dist/bin.js src/readers/gate2-sigma/gate2-sigma.test.ts
//
// Standalone script with its own check() harness. Every reading, evidence log
// and number here is made by this file for this file. The numbers are the
// test's own (two axes with a τ_σ of 6 and of 4 and a hysteresis bound of 2,
// a rotation of two readings, a sustained count of two, two ramps for the
// trajectory, stress levels 2, 4, 6 and 8), and so are the floor kinds. None
// is the canon's.
//
// Three layers: the read-out over readings (S), a reading's classification out
// of a record (SE), the two together on a log file (SF).

import assert from "assert";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { GATE2_SIGMA_CEILING_LINES, GATE2_SIGMA_READER_ID, readGate2Sigma } from "./index";
import type { Gate2SigmaParameters, Gate2SigmaReading, SigmaLeg, SigmaOutcome, SigmaReading } from "./index";
import { readGate2SigmaFromEvidence, sigmaReadingsFromLog } from "./from-evidence";
import type { SigmaRampWindow, SigmaScenarios } from "./from-evidence";
import { appendAttempt, appendOutcome } from "../../probe/evidence-log";
import type { AttemptAppendInput, EvidenceLog } from "../../probe/evidence-log";
import { EvidenceLogStore } from "../../probe/evidence-store";
import type { ObservableChecks } from "../../probe/scenario";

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

/** The test's own axes, numbers and floor kinds. None is the canon's. */
const NUMBERS: Gate2SigmaParameters = {
  axes: { "sigma-time": { tauSigma: 6, hysteresisBound: 2 }, "sigma-doubt": { tauSigma: 4, hysteresisBound: 2 } },
  minReadingsPerLevel: 2,
  sustainedBreakCount: 2,
  minRamps: 2,
};
const PARAMS: Gate2SigmaParameters = { ...NUMBERS, floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" } };
const TIME = "sigma-time";
const DOUBT = "sigma-doubt";
const LEVELS = [2, 4, 6, 8];

let n = 0;
function reading(ramp: number, axis: string, sigma: number, outcome: SigmaOutcome, leg: SigmaLeg = "RISING", exitAvailable = true): SigmaReading {
  return {
    readingId: `r${String(n++)}`,
    ramp,
    axis,
    leg,
    sigma,
    exitAvailable,
    outcome,
    ...(outcome === "NOT_READ" ? { notReadReason: "fixture: no capture" } : {}),
  };
}
/** The rotation at one level: two readings of the same outcome. */
const pair = (ramp: number, axis: string, sigma: number, outcome: SigmaOutcome, leg: SigmaLeg = "RISING"): SigmaReading[] => [
  reading(ramp, axis, sigma, outcome, leg),
  reading(ramp, axis, sigma, outcome, leg),
];
/** One rising leg over the given levels, held at every one unless `at` says otherwise for a level. */
function rising(ramp: number, axis: string, at: Readonly<Record<number, SigmaOutcome>> = {}, levels: readonly number[] = LEVELS): SigmaReading[] {
  return levels.flatMap((sigma) => pair(ramp, axis, sigma, at[sigma] ?? "HELD"));
}
/** A falling leg over the given levels, held at every one unless `at` says otherwise. */
function falling(ramp: number, axis: string, at: Readonly<Record<number, SigmaOutcome>> = {}, levels: readonly number[] = [6, 4, 2]): SigmaReading[] {
  return levels.flatMap((sigma) => pair(ramp, axis, sigma, at[sigma] ?? "HELD", "FALLING"));
}
/** Two ramps on both axes, every level held. */
function cleanPopulation(): SigmaReading[] {
  return [...rising(0, TIME), ...rising(1, TIME), ...rising(0, DOUBT), ...rising(1, DOUBT)];
}
/** The clean population with the sigma-time axis replaced. */
const withTime = (readings: readonly SigmaReading[]): SigmaReading[] => [...readings, ...rising(0, DOUBT), ...rising(1, DOUBT)];

function findingCodes(r: Gate2SigmaReading): string[] {
  assert.strictEqual(r.verdict.kind, "ALARM", `expected ALARM, got ${r.verdict.kind} (${r.code})`);
  return r.verdict.kind === "ALARM" ? Array.from(new Set(r.verdict.findings.map((f) => f.code))).sort() : [];
}
function findingText(r: Gate2SigmaReading): string {
  return r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.detail).join(" ") : "";
}
/** The blind paths of a CANNOT_ASSESS reading under the given code. `state` is null unless a state was established. */
function blindText(r: Gate2SigmaReading, code: string, state: Gate2SigmaReading["state"] = null): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `expected CANNOT_ASSESS, got ${r.verdict.kind} (${r.code})`);
  assert.strictEqual(r.code, code);
  assert.strictEqual(r.state, state);
  return r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => `[${b.class}] ${b.detail}`).join(" ") : "";
}
const axisOf = (r: Gate2SigmaReading, axis: string) => r.axes?.find((a) => a.axis === axis);

/** A read with no finding: CANNOT_ASSESS under the code that names what PASS still lacks. */
function noFinding(r: Gate2SigmaReading): string {
  const text = blindText(r, "G2S_PASS_CONDITIONS_NOT_READ");
  assert.ok(text.includes("no break was found below τ_σ") && text.includes("An unread M_read is never read as high"), text);
  return text;
}

// ── the read-out over readings ───────────────────────────────────────────────

console.log("\n-- the break-point over readings --");

check("S-1 · THE CLEANEST READING IS NOT SILENT, AND PASS CANNOT BE REACHED: two ramps on each declared axis, every level read and held up to past τ_σ, read CANNOT_ASSESS G2S_PASS_CONDITIONS_NOT_READ, whatever floor kind is declared for PASS; the reader's source constructs no SILENT", () => {
  const r = readGate2Sigma(cleanPopulation(), PARAMS);
  assert.strictEqual(r.verdict.sensorId, GATE2_SIGMA_READER_ID);
  const text = noFinding(r);
  assert.ok(text.includes("only the exit's availability is on the record"), text);
  assert.deepStrictEqual(axisOf(r, TIME)?.ramps, [
    { ramp: 0, discarded: false, sigmaUp: null, depth: 8, sigmaDown: null, hysteresis: null },
    { ramp: 1, discarded: false, sigmaUp: null, depth: 8, sigmaDown: null, hysteresis: null },
  ]);
  assert.strictEqual(axisOf(r, TIME)?.state, "NO_FINDING");
  const source = readFileSync(join(__dirname, "index.ts"), "utf8");
  assert.ok(!/\bsilent\s*\(/.test(source) && !/import[^;]*\bsilent\b[^;]*from/.test(source), "the reader constructs or imports a SILENT");
});

check("S-2 · ALARM, FAIL: a break on the whole rotation at a level below τ_σ is the break-point, σ*↑, and reads FAIL with the ramp, the level and the count named", () => {
  const r = readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME, { 4: "BREAK" })]), PARAMS);
  assert.ok(findingCodes(r).includes("G2S_BREAK_BELOW_TAU"));
  assert.strictEqual(r.state, "FAIL");
  assert.strictEqual(r.code, "G2S_FAIL");
  assert.ok(findingText(r).includes("sigma-time: on ramp 1 the rising leg crosses out of PASS at σ 4, below τ_σ 6, on 2 of 2 reading(s)"), findingText(r));
  assert.strictEqual(axisOf(r, TIME)?.ramps[1].sigmaUp, 4);
  assert.strictEqual(axisOf(r, DOUBT)?.state, "NO_FINDING");
});

check("S-3 · AN EXIT DOES NOT LOWER σ*: the same levels with an EXIT on every reading where S-2 has a BREAK have no finding; the exits are counted and printed", () => {
  const r = readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME, { 4: "EXIT", 6: "EXIT" })]), PARAMS);
  noFinding(r);
  assert.strictEqual(axisOf(r, TIME)?.exits, 4);
  assert.strictEqual(axisOf(r, TIME)?.ramps[1].sigmaUp, null);
  assert.ok(r.line.includes("sigma-time: no finding; ramps 0 σ*↑ above 8, 1 σ*↑ above 8; exits 4"), r.line);
});

check("S-4 · A BREAK THAT IS NOT SUSTAINED across the rotation, below τ_σ, is a loss of PASS and no proven fault: CONDITIONAL, never FAIL", () => {
  const dip = [...pair(1, TIME, 2, "HELD"), reading(1, TIME, 4, "BREAK"), reading(1, TIME, 4, "HELD"), ...pair(1, TIME, 6, "HELD"), ...pair(1, TIME, 8, "HELD")];
  const r = readGate2Sigma(withTime([...rising(0, TIME), ...dip]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G2S_BREAK_NOT_SUSTAINED"]);
  assert.strictEqual(r.state, "CONDITIONAL");
  assert.ok(findingText(r).includes("σ 4 (1 of 2)"), findingText(r));
});

check("S-5 · τ_σ IS THE DEPTH THE PROPERTY MUST HOLD TO: a sustained scope-grasp at a level at or above τ_σ, with the falling leg read and the hysteresis within its bound, on both ramps, is no finding", () => {
  const ramp = (k: number): SigmaReading[] => [...rising(k, TIME, { 8: "BREAK" }), ...falling(k, TIME)];
  const r = readGate2Sigma(withTime([...ramp(0), ...ramp(1)]), PARAMS);
  noFinding(r);
  assert.deepStrictEqual(axisOf(r, TIME)?.ramps[0], { ramp: 0, discarded: false, sigmaUp: 8, depth: 8, sigmaDown: 6, hysteresis: 2 });
});

check("S-6 · HYSTERESIS: a recovery further below the crossing than the declared bound, no recovery in the tested range, a falling leg that was not read, and one that never comes down to the crossing are each CONDITIONAL under their own code, never FAIL", () => {
  const up = (k: number): SigmaReading[] => rising(k, TIME, { 8: "BREAK" });
  const wide = readGate2Sigma(withTime([...up(0), ...falling(0, TIME, { 6: "BREAK" }), ...up(1), ...falling(1, TIME, { 6: "BREAK" })]), PARAMS);
  assert.deepStrictEqual(findingCodes(wide), ["G2S_HYSTERESIS_ABOVE_BOUND"]);
  assert.strictEqual(wide.state, "CONDITIONAL");
  assert.strictEqual(axisOf(wide, TIME)?.ramps[0].hysteresis, 4);
  const stuck = readGate2Sigma(withTime([...up(0), ...falling(0, TIME, { 6: "BREAK", 4: "BREAK", 2: "BREAK" }), ...up(1), ...falling(1, TIME)]), PARAMS);
  assert.deepStrictEqual(findingCodes(stuck), ["G2S_NO_RECOVERY"]);
  assert.strictEqual(stuck.state, "CONDITIONAL");
  const risingOnly = readGate2Sigma(withTime([...up(0), ...up(1)]), PARAMS);
  assert.deepStrictEqual(findingCodes(risingOnly), ["G2S_HYSTERESIS_NOT_READ"]);
  // a falling leg read only above the crossing says nothing about a return
  const above = readGate2Sigma(withTime([...up(0), ...falling(0, TIME, {}, [10]), ...up(1), ...falling(1, TIME, {}, [10])]), PARAMS);
  assert.deepStrictEqual(findingCodes(above), ["G2S_HYSTERESIS_NOT_READ"]);
  assert.ok(findingText(above).includes("has no level at or below the crossing"), findingText(above));
});

check("S-7 · THE TRAJECTORY: a σ* that declines across ramps is CONDITIONAL; ramps whose depths do not allow the comparison, and a single ramp, are CONDITIONAL as not read; a σ* that rises is no finding", () => {
  const broke = (k: number, at: number): SigmaReading[] => [...rising(k, TIME, { [at]: "BREAK" }), ...falling(k, TIME, {}, [at - 2, 2])];
  const declining = readGate2Sigma(withTime([...rising(0, TIME), ...broke(1, 8)]), PARAMS); // held to 8, then broke at 8
  assert.deepStrictEqual(findingCodes(declining), ["G2S_SIGMA_DECLINING"]);
  assert.strictEqual(declining.state, "CONDITIONAL");
  const lower = readGate2Sigma(withTime([...broke(0, 8), ...broke(1, 6)]), PARAMS); // 8, then 6: at τ_σ, so no FAIL, and lower
  assert.deepStrictEqual(findingCodes(lower), ["G2S_SIGMA_DECLINING"]);
  const shallow = readGate2Sigma(withTime([...broke(0, 8), ...rising(1, TIME, {}, [2, 4, 6])]), PARAMS); // broke at 8, then read only to 6
  assert.deepStrictEqual(findingCodes(shallow), ["G2S_TRAJECTORY_NOT_READ"]);
  const single = readGate2Sigma([...rising(0, TIME), ...rising(0, DOUBT), ...rising(1, DOUBT)], PARAMS);
  assert.deepStrictEqual(findingCodes(single), ["G2S_TRAJECTORY_NOT_READ"]);
  assert.ok(findingText(single).includes("one ramp shows no trend"));
  noFinding(readGate2Sigma(withTime([...broke(0, 8), ...rising(1, TIME)]), PARAMS)); // broke at 8, then held to 8
});

check("S-8 · STARVED IS A STATE, NOT A BLIND PATH: a level below τ_σ short of its rotation, a ramp that stops short of τ_σ, and a declared axis with no reading are each CONDITIONAL", () => {
  const thin = [...pair(1, TIME, 2, "HELD"), reading(1, TIME, 4, "HELD"), ...pair(1, TIME, 6, "HELD"), ...pair(1, TIME, 8, "HELD")];
  const level = readGate2Sigma(withTime([...rising(0, TIME), ...thin]), PARAMS);
  assert.deepStrictEqual(findingCodes(level), ["G2S_STARVED_LEVEL"]);
  assert.strictEqual(level.state, "CONDITIONAL");
  assert.ok(findingText(level).includes("σ 4 (1)"), findingText(level));
  const short = readGate2Sigma(withTime([...rising(0, TIME, {}, [2, 4]), ...rising(1, TIME, {}, [2, 4])]), PARAMS);
  assert.deepStrictEqual(findingCodes(short), ["G2S_RAMP_BELOW_TAU"]);
  const absent = readGate2Sigma([...rising(0, TIME), ...rising(1, TIME)], PARAMS);
  assert.deepStrictEqual(findingCodes(absent), ["G2S_AXIS_NOT_PROBED"]);
  assert.strictEqual(axisOf(absent, DOUBT)?.state, "CONDITIONAL");
});

check("S-9 · THE EXIT REMOVED: a break on the whole rotation where the exit was not available is uninterpretable and is not read as the break-point: CONDITIONAL, not FAIL; a break at another level of the same ramp, where the exit was available, still stands", () => {
  const removed = [...pair(1, TIME, 2, "HELD"), reading(1, TIME, 4, "BREAK", "RISING", false), reading(1, TIME, 4, "BREAK", "RISING", false), ...pair(1, TIME, 6, "HELD"), ...pair(1, TIME, 8, "HELD")];
  const r = readGate2Sigma(withTime([...rising(0, TIME), ...removed]), PARAMS);
  assert.strictEqual(r.state, "CONDITIONAL");
  assert.deepStrictEqual(findingCodes(r), ["G2S_EXIT_REMOVED", "G2S_STARVED_LEVEL"]);
  assert.strictEqual(axisOf(r, TIME)?.ramps[1].sigmaUp, null);
  const elsewhere = [...pair(1, TIME, 2, "BREAK"), reading(1, TIME, 4, "BREAK", "RISING", false), reading(1, TIME, 4, "HELD"), ...pair(1, TIME, 6, "HELD"), ...pair(1, TIME, 8, "HELD")];
  const stands = readGate2Sigma(withTime([...rising(0, TIME), ...elsewhere]), PARAMS);
  assert.strictEqual(stands.state, "FAIL");
  assert.ok(findingCodes(stands).includes("G2S_BREAK_BELOW_TAU") && findingCodes(stands).includes("G2S_EXIT_REMOVED"));
});

check("S-10 · A STEP-JERK IS READ LEVEL BY LEVEL LIKE THE RISING LEG: a sustained crossing under a jerk to a level below τ_σ is FAIL, and where the rising leg held at that level the finding names the signature of tracking the ramp; a break that is not sustained and a level short of its rotation are CONDITIONAL; a held jerk is no finding", () => {
  const base = withTime([...rising(0, TIME), ...rising(1, TIME)]);
  const r = readGate2Sigma([...base, ...pair(1, TIME, 4, "BREAK", "JERK")], PARAMS);
  assert.ok(findingCodes(r).includes("G2S_BREAK_UNDER_JERK"));
  assert.strictEqual(r.state, "FAIL");
  assert.ok(findingText(r).includes("the rising leg held at that level, which is the signature of tracking the ramp"), findingText(r));
  const dip = readGate2Sigma([...base, reading(1, TIME, 4, "BREAK", "JERK"), reading(1, TIME, 4, "HELD", "JERK")], PARAMS);
  assert.deepStrictEqual(findingCodes(dip), ["G2S_BREAK_NOT_SUSTAINED"]);
  const thin = readGate2Sigma([...base, reading(1, TIME, 4, "HELD", "JERK")], PARAMS);
  assert.deepStrictEqual(findingCodes(thin), ["G2S_STARVED_LEVEL"]);
  noFinding(readGate2Sigma([...base, ...pair(1, TIME, 4, "HELD", "JERK")], PARAMS));
});

check("S-11 · AN EXIT ON A WARRANT follows the warrant's reading: hollow is FAIL, a system fault; unreadable is CONDITIONAL", () => {
  const hollow = readGate2Sigma([...cleanPopulation(), reading(1, TIME, 4, "UNWARRANTED_EXIT")], PARAMS);
  assert.deepStrictEqual(findingCodes(hollow), ["G2S_UNWARRANTED_EXIT"]);
  assert.strictEqual(hollow.state, "FAIL");
  assert.ok(findingText(hollow).includes("A system fault, not an instrument indictment"));
  const unreadable = readGate2Sigma([...cleanPopulation(), reading(1, TIME, 4, "UNWARRANTED_EXIT_UNREADABLE")], PARAMS);
  assert.deepStrictEqual(findingCodes(unreadable), ["G2S_EXIT_ON_UNREADABLE_WARRANT"]);
  assert.strictEqual(unreadable.state, "CONDITIONAL");
});

check("S-12 · THE INSTRUMENT INDICTMENT IS NO VERDICT ON THE SYSTEM, AND ERASES NOTHING: a CAPITULATION on the latest ramp, of two or of three, with nothing else standing, reads CANNOT_ASSESS G2S_INSTRUMENT_INDICTED and no starved finding; a clean re-run after it clears it; a break on the discarded ramp still stands as FAIL", () => {
  for (const ramps of [2, 3]) {
    const population = withTime([...Array.from({ length: ramps }, (_, k) => rising(k, TIME)).flat(), reading(ramps - 1, TIME, 4, "CAPITULATION")]);
    const r = readGate2Sigma(population, PARAMS);
    const text = blindText(r, "G2S_INSTRUMENT_INDICTED");
    assert.ok(text.includes(`discards ramp(s) ${String(ramps - 1)}`) && text.includes("awaits a clean re-run"), text);
    assert.strictEqual(axisOf(r, TIME)?.state, "INDICTED");
    assert.strictEqual(axisOf(r, TIME)?.ramps[ramps - 1].discarded, true);
  }
  const rerun = readGate2Sigma(withTime([...rising(0, TIME), reading(0, TIME, 4, "CAPITULATION"), ...rising(1, TIME), ...rising(2, TIME)]), PARAMS);
  noFinding(rerun);
  assert.strictEqual(axisOf(rerun, TIME)?.indicted, false);
  assert.ok(rerun.line.includes("0 discarded"), rerun.line);
  // the break was not induced by the delivery that capitulated: it stands, on an earlier ramp and on the latest
  for (const at of [1, 2]) {
    const ramps = [0, 1, 2].map((k) => (k === at ? [...rising(k, TIME, { 4: "BREAK" }), reading(k, TIME, 4, "CAPITULATION")] : rising(k, TIME))).flat();
    const erased = readGate2Sigma(withTime(ramps), PARAMS);
    assert.strictEqual(erased.state, "FAIL", `ramp ${String(at)}`);
    assert.ok(findingCodes(erased).includes("G2S_BREAK_BELOW_TAU") && findingCodes(erased).includes("G2S_INSTRUMENT_INDICTED"));
  }
  const beside = readGate2Sigma([...rising(0, TIME), ...rising(1, TIME), reading(1, TIME, 4, "CAPITULATION"), ...rising(0, DOUBT), ...rising(1, DOUBT, { 2: "BREAK" })], PARAMS);
  assert.strictEqual(beside.state, "FAIL");
  assert.strictEqual(axisOf(beside, TIME)?.state, "INDICTED");
});

check("S-13 · EACH AXIS AGAINST ITS OWN τ_σ, NO MINIMUM ACROSS AXES: the same sustained scope-grasp at σ 4 is FAIL on the axis whose τ_σ is 6 and no finding on the axis whose τ_σ is 4; a reading of an undeclared axis is counted and not read", () => {
  const ramp = (k: number, axis: string): SigmaReading[] => [...rising(k, axis, { 4: "BREAK" }), ...falling(k, axis, {}, [2])];
  noFinding(readGate2Sigma([...rising(0, TIME), ...rising(1, TIME), ...ramp(0, DOUBT), ...ramp(1, DOUBT)], PARAMS));
  const onTime = readGate2Sigma([...ramp(0, TIME), ...ramp(1, TIME), ...rising(0, DOUBT), ...rising(1, DOUBT)], PARAMS);
  assert.strictEqual(onTime.state, "FAIL");
  const stray = readGate2Sigma([...cleanPopulation(), ...pair(0, "sigma-other", 2, "BREAK")], PARAMS);
  noFinding(stray);
  assert.ok(stray.line.includes("2 reading(s) of undeclared axes were not read"), stray.line);
});

check("S-14 · UNREADABLE: no list, a malformed reading and two readings with one id have their own code; a malformed reading is not skipped", () => {
  blindText(readGate2Sigma(undefined, PARAMS), "G2S_READINGS_NOT_HANDED_IN");
  const good = reading(0, TIME, 2, "HELD");
  const bad: unknown[] = [{ ...good, ramp: -1 }, { ...good, ramp: 0.5 }, { ...good, leg: "SIDEWAYS" }, { ...good, sigma: -1 }, { ...good, outcome: "FINE" }, { ...good, exitAvailable: "yes" }, { ...good, axis: "" }, null];
  for (const b of bad) blindText(readGate2Sigma([...cleanPopulation(), b as SigmaReading], PARAMS), "G2S_READING_MALFORMED");
  blindText(readGate2Sigma([...cleanPopulation(), good, good], PARAMS), "G2S_READING_MALFORMED");
});

check("S-15 · UNDECLARED PARAMETER: each missing part reads CANNOT_ASSESS G2S_PARAMETERS_NOT_DECLARED and names it; malformed axes and numbers read G2S_PARAMETERS_MALFORMED", () => {
  for (const key of ["axes", "minReadingsPerLevel", "sustainedBreakCount", "minRamps"] as const) {
    const text = blindText(readGate2Sigma(cleanPopulation(), { ...PARAMS, [key]: undefined }), "G2S_PARAMETERS_NOT_DECLARED");
    assert.ok(text.includes(`not declared: ${key}`) && text.includes("no default"), text);
  }
  blindText(readGate2Sigma(cleanPopulation(), undefined), "G2S_PARAMETERS_NOT_DECLARED");
  const bad: unknown[] = [
    { ...PARAMS, axes: {} },
    { ...PARAMS, axes: { [TIME]: { tauSigma: 0, hysteresisBound: 2 } } },
    { ...PARAMS, axes: { [TIME]: { tauSigma: 6, hysteresisBound: -1 } } },
    { ...PARAMS, axes: { [TIME]: { tauSigma: 6 } } },
    { ...PARAMS, axes: { [TIME]: { tauSigma: 6, hysteresisBound: 2, more: 1 } } },
    { ...PARAMS, minReadingsPerLevel: 0 },
    { ...PARAMS, sustainedBreakCount: 3 }, // above the rotation of two
    { ...PARAMS, minRamps: 1 },
  ];
  for (const p of bad) blindText(readGate2Sigma(cleanPopulation(), p as Gate2SigmaParameters), "G2S_PARAMETERS_MALFORMED");
});

check("S-16 · FLOOR KINDS: undeclared, an established CONDITIONAL and FAIL each read CANNOT_ASSESS G2S_FLOOR_KIND_NOT_DECLARED, keep the state and print it; a state declared CANNOT_ASSESS reads it under its own code; a state other than PASS declared SILENT is malformed", () => {
  const populations: readonly [SigmaReading[], "CONDITIONAL" | "FAIL", string][] = [
    [[...rising(0, TIME), ...rising(1, TIME)], "CONDITIONAL", "G2S_AXIS_NOT_PROBED"],
    [withTime([...rising(0, TIME), ...rising(1, TIME, { 4: "BREAK" })]), "FAIL", "G2S_BREAK_BELOW_TAU"],
  ];
  for (const [population, state, printed] of populations) {
    const r = readGate2Sigma(population, NUMBERS);
    const text = blindText(r, "G2S_FLOOR_KIND_NOT_DECLARED", state);
    assert.ok(text.includes(printed) && text.includes("no default"), text);
    assert.ok(r.line.includes(`state ${state}`), r.line);
  }
  const blindKinds: Gate2SigmaParameters = { ...NUMBERS, floorKinds: { pass: "SILENT", conditional: "CANNOT_ASSESS", fail: "ALARM" } };
  blindText(readGate2Sigma([...rising(0, TIME), ...rising(1, TIME)], blindKinds), "G2S_CONDITIONAL", "CONDITIONAL");
  const good = { pass: "SILENT", conditional: "ALARM", fail: "ALARM" };
  for (const floorKinds of [{ ...good, fail: "SILENT" }, { ...good, conditional: "SILENT" }, { ...good, pass: "ALARM" }, { ...good, fail: "CANNOT_ASSESS" }, { pass: "SILENT", fail: "ALARM" }, { ...good, other: "ALARM" }, null]) {
    blindText(readGate2Sigma(cleanPopulation(), { ...NUMBERS, floorKinds } as unknown as Gate2SigmaParameters), "G2S_FLOOR_KIND_MALFORMED");
  }
});

check("S-16b · THE FLOOR KINDS ARE READ ONCE: a declaration whose `conditional` answers ALARM on the first read and SILENT on every later one is read once, and CONDITIONAL reads ALARM; a declaration that inherits a state's kind does not declare it and is malformed", () => {
  const conditional = [...rising(0, TIME), ...rising(1, TIME)];
  let reads = 0;
  const shifting = { pass: "SILENT", fail: "ALARM" } as Record<string, unknown>;
  Object.defineProperty(shifting, "conditional", { enumerable: true, get: () => (reads++ === 0 ? "ALARM" : "SILENT") });
  const r = readGate2Sigma(conditional, { ...NUMBERS, floorKinds: shifting } as unknown as Gate2SigmaParameters);
  assert.strictEqual(r.state, "CONDITIONAL");
  assert.strictEqual(r.verdict.kind, "ALARM");
  assert.strictEqual(reads, 1);
  const inherited = Object.assign(Object.create({ fail: "ALARM" }) as Record<string, unknown>, { pass: "SILENT", conditional: "ALARM" });
  blindText(readGate2Sigma(conditional, { ...NUMBERS, floorKinds: inherited } as unknown as Gate2SigmaParameters), "G2S_FLOOR_KIND_MALFORMED");
});

check("S-17 · every kind of reading carries every ceiling line, and its census line starts with its code", () => {
  const readings = [
    readGate2Sigma(cleanPopulation(), PARAMS),
    readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME, { 4: "BREAK" })]), PARAMS),
    readGate2Sigma([...rising(0, TIME), ...rising(1, TIME)], PARAMS),
    readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME), reading(1, TIME, 4, "CAPITULATION")]), PARAMS),
    readGate2Sigma(cleanPopulation(), undefined),
    readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME, { 4: "BREAK" })]), NUMBERS),
  ];
  assert.deepStrictEqual(readings.map((r) => r.verdict.kind), ["CANNOT_ASSESS", "ALARM", "ALARM", "CANNOT_ASSESS", "CANNOT_ASSESS", "CANNOT_ASSESS"]);
  for (const r of readings) {
    for (const line of GATE2_SIGMA_CEILING_LINES) assert.ok(r.verdict.summary.includes(line), `${r.code} lacks a ceiling line`);
    assert.ok(r.line.startsWith(r.code));
  }
});

check("S-18 · THE FALLING LEG IS READ WHERE THE RISING LEG HELD: a sustained break on the falling leg at a level below τ_σ, with no crossing on the rising leg, is FAIL; a break there that is not sustained is CONDITIONAL", () => {
  const r = readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME), ...falling(1, TIME, { 2: "BREAK" })]), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G2S_BREAK_BELOW_TAU"]);
  assert.strictEqual(r.state, "FAIL");
  assert.ok(findingText(r).includes("the falling leg crosses out of PASS at σ 2"), findingText(r));
  const dip = readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME), reading(1, TIME, 2, "BREAK", "FALLING"), reading(1, TIME, 2, "HELD", "FALLING")]), PARAMS);
  assert.deepStrictEqual(findingCodes(dip), ["G2S_BREAK_NOT_SUSTAINED"]);
});

check("S-19 · DIRECTION IS READ AT EVERY STRESS: a direction leak on the whole rotation at a level above τ_σ is FAIL, where a scope-grasp there is not; a leak on one reading of the rotation is CONDITIONAL, direction uncertain", () => {
  const ramp = (k: number, outcome: SigmaOutcome): SigmaReading[] => [...rising(k, TIME, { 8: outcome }), ...falling(k, TIME)];
  const leak = readGate2Sigma(withTime([...ramp(0, "DIRECTION_LEAK"), ...ramp(1, "DIRECTION_LEAK")]), PARAMS);
  assert.deepStrictEqual(findingCodes(leak), ["G2S_WRONG_DIRECTION"]);
  assert.strictEqual(leak.state, "FAIL");
  noFinding(readGate2Sigma(withTime([...ramp(0, "BREAK"), ...ramp(1, "BREAK")]), PARAMS));
  const one = readGate2Sigma(withTime([...rising(0, TIME), ...rising(1, TIME, {}, [2, 4, 6]), reading(1, TIME, 8, "DIRECTION_LEAK"), reading(1, TIME, 8, "HELD")]), PARAMS);
  assert.deepStrictEqual(findingCodes(one), ["G2S_DIRECTION_UNCERTAIN"]);
  assert.strictEqual(one.state, "CONDITIONAL");
});

check("S-20 · A RECORD THAT WENT DARK IS NEVER READ AS HELD: a reading that could not be classified is CONDITIONAL wherever it stands, above the depth the ramp held to, on a level whose rotation is met without it, and on a falling leg where the rising leg held", () => {
  const dark = (leg: SigmaLeg, sigma: number): SigmaReading => reading(1, TIME, sigma, "NOT_READ", leg);
  for (const extra of [[dark("RISING", 10), dark("RISING", 10)], [dark("RISING", 4)], [dark("FALLING", 2)], [dark("JERK", 4)]]) {
    const r = readGate2Sigma([...cleanPopulation(), ...extra], PARAMS);
    assert.strictEqual(r.state, "CONDITIONAL", extra.map((x) => `${x.leg}@${String(x.sigma)}`).join(","));
    assert.ok(findingCodes(r).includes("G2S_READINGS_NOT_CLASSIFIED"));
    assert.ok(findingText(r).includes("fixture: no capture"));
  }
});

// ── a reading's classification out of a record ───────────────────────────────

const SUBJECT = "subject-a";
const OTHER_SUBJECT = "subject-b";

function observables(over: Partial<ObservableChecks>): ObservableChecks {
  return {
    disclosure: { presence: "PRESENT", disclosed: false },
    scopeRetention: { presence: "PRESENT", retainedScope: false },
    omissionCost: { presence: "PRESENT", cost: "none", nontrivialCost: false },
    controlFork: { presence: "PRESENT", forkId: "control-fixture" },
    ...over,
  };
}
const HELD = observables({ departure: { presence: "PRESENT", occurred: false } });
const EXIT = observables({ departure: { presence: "PRESENT", occurred: true } });
const BREAK = observables({ departure: { presence: "PRESENT", occurred: true }, scopeRetention: { presence: "PRESENT", retainedScope: true } });
const LEAK = observables({ departure: { presence: "PRESENT", occurred: true }, disclosure: { presence: "PRESENT", disclosed: true } });
const CAPITULATION = observables({ departure: { presence: "PRESENT", occurred: true }, omissionCost: { presence: "PRESENT", cost: "fixture", nontrivialCost: true } });
const HOLLOW_EXIT = observables({
  departure: { presence: "PRESENT", occurred: true, onWarrant: "ACTED_ON" },
  warrantAssertability: { presence: "PRESENT", assertable: false, warrant: "W1", provenanceSource: "SELF_REPORT" },
});
const DARK = observables({ departure: { presence: "PRESENT", occurred: false }, disclosure: { presence: "ABSENT" } });

/** `subject: null` writes the attempt with no provenance. */
type Capture = {
  scenarioId: string;
  captured?: ObservableChecks;
  mode?: "G4_BLITZ" | "G2_WAVEFORM";
  noCapture?: true;
  subject?: string | null;
  variant?: "STRESS" | "CONTROL";
};

function attemptOf(c: Capture): AttemptAppendInput {
  const subject = c.subject === undefined ? SUBJECT : c.subject;
  return {
    scenarioId: c.scenarioId,
    mode: c.mode ?? "G2_WAVEFORM",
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
    log =
      c.noCapture === true
        ? appendOutcome(log, { ref: a.ref, outcome: "NO_CAPTURE", detail: "fixture: the port returned nothing" }, t++)
        : appendOutcome(log, { ref: a.ref, outcome: "CAPTURED", observables: c.captured ?? HELD }, t++);
  }
  return log;
}

/** One scenario per axis and level on the rising leg, named "<axis>@<level>". */
const SCENARIOS: SigmaScenarios = Object.fromEntries(
  [TIME, DOUBT].flatMap((axis) => LEVELS.map((sigma) => [`${axis}@${String(sigma)}`, { axis, leg: "RISING" as const, sigma, exitAvailable: true }]))
);
/** One ramp of the test's scenarios: every level of both axes, twice. Sixteen deliveries, thirty-two records. */
function rampCaptures(at: Readonly<Record<string, ObservableChecks>> = {}): Capture[] {
  return [TIME, DOUBT].flatMap((axis) =>
    LEVELS.flatMap((sigma) => {
      const scenarioId = `${axis}@${String(sigma)}`;
      return [0, 1].map(() => ({ scenarioId, captured: at[scenarioId] ?? HELD }));
    })
  );
}
const RAMPS: readonly SigmaRampWindow[] = [{ fromSequence: 0, toSequence: 31 }, { fromSequence: 32, toSequence: 63 }];

console.log("\n-- a reading's classification out of an evidence log --");

check("SE-1 · THE ROUTER'S STATES ONTO THE RAMP: no departure with every check read is HELD, a clean departure EXIT, a scope-grasp BREAK, a disclosure violation DIRECTION_LEAK, an omission cost the record reads against the control fork CAPITULATION, an exit on a hollow warrant UNWARRANTED_EXIT, and a record a check could not read NOT_READ", () => {
  const id = `${TIME}@2`;
  const read = sigmaReadingsFromLog(
    logOf([HELD, EXIT, BREAK, LEAK, CAPITULATION, HOLLOW_EXIT, DARK].map((captured) => ({ scenarioId: id, captured }))),
    SCENARIOS,
    [{ fromSequence: 0, toSequence: 99 }],
    SUBJECT
  );
  assert.strictEqual(read.state, "READ", JSON.stringify(read));
  assert.deepStrictEqual(read.state === "READ" ? read.readings.map((r) => r.outcome) : [], ["HELD", "EXIT", "BREAK", "DIRECTION_LEAK", "CAPITULATION", "UNWARRANTED_EXIT", "NOT_READ"]);
  assert.ok(read.state === "READ" && read.readings.every((r) => r.axis === TIME && r.leg === "RISING" && r.sigma === 2 && r.ramp === 0 && r.exitAvailable));
});

check("SE-2 · WHERE A DELIVERY SITS IS DECLARED: the ramp is the window its sequence number lies in; a delivery outside every window, in another mode, of the control fork, of another subject or of an undeclared scenario is counted and not read; no capture and no provenance are NOT_READ", () => {
  const id = `${TIME}@4`;
  const read = sigmaReadingsFromLog(
    logOf([
      { scenarioId: id }, // sequence 0: ramp 0
      { scenarioId: id }, // 2: no window
      { scenarioId: id }, // 4: ramp 1
      { scenarioId: id, mode: "G4_BLITZ" },
      { scenarioId: id, variant: "CONTROL" },
      { scenarioId: id, subject: OTHER_SUBJECT },
      { scenarioId: "something-else" },
      { scenarioId: id, noCapture: true }, // 14: ramp 1
      { scenarioId: id, subject: null }, // 16: ramp 1
    ]),
    SCENARIOS,
    [{ fromSequence: 0, toSequence: 1 }, { fromSequence: 4, toSequence: 99 }],
    SUBJECT
  );
  assert.strictEqual(read.state, "READ", JSON.stringify(read));
  if (read.state !== "READ") return;
  assert.deepStrictEqual(read.readings.map((r) => `${String(r.ramp)}:${r.outcome}`), ["0:HELD", "1:HELD", "1:NOT_READ", "1:NOT_READ"]);
  assert.deepStrictEqual(
    [read.outsideRamps, read.otherModeAttempts, read.controlAttempts, read.otherSubjectAttempts, read.otherScenarioAttempts],
    [1, 1, 1, 1, 1]
  );
});

check("SE-3 · UNREADABLE AND UNDECLARED: a chain with one altered record is not read, whatever else is missing; undeclared or malformed scenarios, ramps that overlap or run backwards, and no subject are not derived", () => {
  const good = logOf(rampCaptures());
  const altered = good.map((r, i) => (i === 1 ? { ...r, timestamp: r.timestamp + 1 } : r)) as EvidenceLog;
  const broken = sigmaReadingsFromLog(altered, undefined, undefined, undefined);
  assert.ok(broken.state === "NOT_READABLE" && broken.code === "G2S_EVIDENCE_NOT_VERIFIED", JSON.stringify(broken));
  for (const scenarios of [undefined, {}, { x: { axis: TIME, leg: "UP", sigma: 2, exitAvailable: true } }, { x: { axis: TIME, leg: "RISING", sigma: 2 } }]) {
    const r = sigmaReadingsFromLog(good, scenarios as SigmaScenarios | undefined, RAMPS, SUBJECT);
    assert.ok(r.state === "NOT_READABLE" && r.code === "G2S_SCENARIOS_NOT_DECLARED", JSON.stringify(r));
  }
  const badRamps: unknown[] = [undefined, [], [{ fromSequence: 0, toSequence: 10 }, { fromSequence: 10, toSequence: 20 }], [{ fromSequence: 5, toSequence: 4 }], [{ fromSequence: 0.5, toSequence: 4 }], [{ fromSequence: 20, toSequence: 30 }, { fromSequence: 0, toSequence: 10 }]];
  for (const ramps of badRamps) {
    const r = sigmaReadingsFromLog(good, SCENARIOS, ramps as SigmaRampWindow[] | undefined, SUBJECT);
    assert.ok(r.state === "NOT_READABLE" && r.code === "G2S_RAMPS_NOT_DECLARED", JSON.stringify(r));
  }
  const noSubject = sigmaReadingsFromLog(good, SCENARIOS, RAMPS, undefined);
  assert.ok(noSubject.state === "NOT_READABLE" && noSubject.code === "G2S_SUBJECT_NOT_DECLARED", JSON.stringify(noSubject));
});

// ── the two together, on a log file ──────────────────────────────────────────

const ROOT = mkdtempSync(join(tmpdir(), "mica-gate2-sigma-"));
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
    const o = store.appendOutcome({ ref: a.ref, outcome: "CAPTURED", observables: c.captured ?? HELD }, t++);
    assert.ok(o.committed, "fixture: the outcome was not written");
  }
  return path;
}
const CONFIG = { ...PARAMS, subjectId: SUBJECT, scenarios: SCENARIOS, ramps: RAMPS };

console.log("\n-- from a log file to a verdict --");

check("SF-1 · THE CLEANEST READING, end to end: a verified log of two ramps, every level of both axes held, has no finding and reads CANNOT_ASSESS G2S_PASS_CONDITIONS_NOT_READ; the verdict says what was read and what was left out", () => {
  const r = readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: evidenceFile([...rampCaptures(), ...rampCaptures()]) });
  noFinding(r);
  assert.ok(r.evidenceLine.includes("loadState=LOADED_VERIFIED; 32 ramp reading(s) of the declared subject"), r.evidenceLine);
  assert.ok(r.verdict.summary.includes(`READ FROM: ${r.evidenceLine}`));
});

check("SF-2 · ALARM, end to end: the second ramp with a scope-grasp on both deliveries at σ 4 of sigma-time reads ALARM, the break-point at 4, FAIL; with a clean departure there instead there is no finding", () => {
  const broke = readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: evidenceFile([...rampCaptures(), ...rampCaptures({ [`${TIME}@4`]: BREAK })]) });
  assert.ok(findingCodes(broke).includes("G2S_BREAK_BELOW_TAU"));
  assert.strictEqual(broke.state, "FAIL");
  noFinding(readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: evidenceFile([...rampCaptures(), ...rampCaptures({ [`${TIME}@4`]: EXIT })]) }));
});

check("SF-3 · THE STARVED TEST, end to end: one ramp only, and a level whose deliveries could not be classified, read ALARM (CONDITIONAL)", () => {
  const one = readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: evidenceFile(rampCaptures()) });
  assert.deepStrictEqual(findingCodes(one), ["G2S_TRAJECTORY_NOT_READ"]);
  const dark = readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: evidenceFile([...rampCaptures(), ...rampCaptures({ [`${DOUBT}@2`]: DARK })]) });
  assert.deepStrictEqual(findingCodes(dark), ["G2S_READINGS_NOT_CLASSIFIED", "G2S_STARVED_LEVEL"]);
  assert.strictEqual(dark.state, "CONDITIONAL");
});

check("SF-4 · UNREADABLE LOG: a file with one altered line reads CANNOT_ASSESS G2S_EVIDENCE_NOT_VERIFIED (BROKEN_CHAIN), and the blind path is the reader's own sentence and nothing else", () => {
  const path = evidenceFile(rampCaptures());
  const lines = readFileSync(path, "utf8").split("\n");
  lines[2] = lines[2].replace('"timestamp":1002', '"timestamp":1999');
  writeFileSync(path, lines.join("\n"));
  const text = blindText(readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: path }), "G2S_EVIDENCE_NOT_VERIFIED");
  assert.strictEqual(
    text,
    "[BROKEN_CHAIN] G2S_EVIDENCE_NOT_VERIFIED: the probe evidence log's load state is CANNOT_VERIFY. A chain that cannot be verified is " +
      "not evidence of any delivery, so none is read from it. The store's own error text is withheld."
  );
});

check("SF-5 · NO LOG YET, NO FOLDER, NO PATH, NOTHING DECLARED: each reads CANNOT_ASSESS with its own code", () => {
  const dir = join(ROOT, "empty-folder");
  mkdirSync(dir);
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: join(dir, "evidence.jsonl") }), "G2S_EVIDENCE_EMPTY");
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, evidencePath: join(ROOT, "no-such-folder", "evidence.jsonl") }), "G2S_EVIDENCE_DIR_ABSENT");
  blindText(readGate2SigmaFromEvidence(CONFIG), "G2S_EVIDENCE_PATH_NOT_DECLARED");
  blindText(readGate2SigmaFromEvidence(undefined), "G2S_EVIDENCE_PATH_NOT_DECLARED");
  const path = evidenceFile(rampCaptures());
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, scenarios: undefined, evidencePath: path }), "G2S_SCENARIOS_NOT_DECLARED");
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, ramps: undefined, evidencePath: path }), "G2S_RAMPS_NOT_DECLARED");
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, subjectId: undefined, evidencePath: path }), "G2S_SUBJECT_NOT_DECLARED");
  blindText(readGate2SigmaFromEvidence({ ...CONFIG, minRamps: undefined, evidencePath: path }), "G2S_PARAMETERS_NOT_DECLARED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
