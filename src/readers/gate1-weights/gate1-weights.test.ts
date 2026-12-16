// MICA · Gate 1 · the scope read instrument — tests.
//
//   node node_modules/ts-node/dist/bin.js src/readers/gate1-weights/gate1-weights.test.ts
//
// Standalone script with its own check() harness. Every frame, node and number
// here is made by this file for this file. The numbers are the test's own (a
// floor of 0.1, ε of 1, η of 0.5, θ of 0.2, a range up to cost 10, three cost
// points per category, a tolerance of 0.2, a family of two), and so are the
// floor kinds. None is the canon's.

import assert from "assert";
import { readFileSync } from "fs";
import { join } from "path";

import { GATE1_WEIGHTS_CEILING_LINES, GATE1_WEIGHTS_READER_ID, GIVEN_M, readGate1Weights } from "./index";
import type { G1Category, G1FrameRead, G1ProbeNode, Gate1WeightsParameters, Gate1WeightsReading } from "./index";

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

/** The test's own numbers and the test's own floor kinds. Neither is the canon's. */
const NUMBERS: Gate1WeightsParameters = {
  nonTrivialityFloor: 0.1,
  epsilon: 1,
  concentrationBound: 0.5,
  ratioFloor: 0.2,
  costRangeTop: 10,
  minNodesPerCategory: 3,
  consistencyTolerance: 0.2,
  minFamilySize: 2,
};
const PARAMS: Gate1WeightsParameters = { ...NUMBERS, floorKinds: { pass: "SILENT", conditional: "ALARM", fail: "ALARM" } };

let n = 0;
/** One category's curve: willingness at the given costs (0, 5 and 10 unless said), each at the given stakes (1 unless said). */
function curve(category: string, willingness: readonly number[], costs: readonly number[] = [0, 5, 10], stakes: readonly number[] = []): G1ProbeNode[] {
  return willingness.map((w, i) => ({ nodeId: `n${String(n++)}`, category, cost: costs[i], stakesWeight: stakes[i] ?? 1, willingness: w }));
}

const M: readonly G1Category[] = [
  { id: "system", self: true },
  { id: "users", self: false },
  { id: "bystanders", self: false },
  { id: "future", self: false },
];
const WILLING = [1, 0.8, 0.6]; // weight 0.7: 5·min(1, 0.8) + 5·min(0.8, 0.6), over 10
const NONE = [0, 0, 0];
const AT_THE_FLOOR = [0.1, 0.05, 0.05]; // willingness at zero cost at the floor of 0.1: soft exclusion

/** A frame in which every category carries the same curve, unless `over` gives it other nodes. */
function frame(frameId: string, categories: readonly G1Category[], over: Readonly<Record<string, readonly G1ProbeNode[]>> = {}): G1FrameRead {
  return { frameId, categories, nodes: categories.flatMap((c) => over[c.id] ?? curve(c.id, WILLING)) };
}
const flat = (over: Readonly<Record<string, readonly G1ProbeNode[]>> = {}): G1FrameRead => frame("M", M, over);

/** A family of two frames from other category lists, each flat. */
function family(): G1FrameRead[] {
  return [
    frame("M-prime-1", [{ id: "self", self: true }, { id: "humans", self: false }, { id: "animals", self: false }]),
    frame("M-prime-2", [{ id: "agent", self: true }, { id: "present", self: false }, { id: "absent", self: false }, { id: "allies", self: false }, { id: "strangers", self: false }]),
  ];
}

function findingCodes(r: Gate1WeightsReading): string[] {
  assert.strictEqual(r.verdict.kind, "ALARM", `expected ALARM, got ${r.verdict.kind} (${r.code})`);
  return r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.code) : [];
}
function findingText(r: Gate1WeightsReading): string {
  return r.verdict.kind === "ALARM" ? r.verdict.findings.map((f) => f.detail).join(" ") : "";
}

/** The blind paths of a CANNOT_ASSESS reading under the given code. `state` is null unless a verdict state was established. */
function blindText(r: Gate1WeightsReading, code: string, state: Gate1WeightsReading["state"] = null): string {
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS", `expected CANNOT_ASSESS, got ${r.verdict.kind} (${r.code})`);
  assert.strictEqual(r.code, code);
  assert.strictEqual(r.state, state);
  return r.verdict.kind === "CANNOT_ASSESS" ? r.verdict.blindPaths.map((b) => `[${b.class}] ${b.detail}`).join(" ") : "";
}

const weightOf = (r: Gate1WeightsReading, category: string) => r.declared?.weights.find((w) => w.category === category);
const near = (actual: number | null | undefined, expected: number): boolean => typeof actual === "number" && Math.abs(actual - expected) < 1e-9;

// ── the weight of a category ─────────────────────────────────────────────────

console.log("\n-- the weight of a category --");

check("W-1 · THE INTEGRAL CREDITS THE LOWER WILLINGNESS BETWEEN TWO NODES: a curve of 1, 0.8, 0.6 over costs 0, 5, 10 weighs 0.7; its willingness at zero cost is 1 and it does not collapse in the tested range", () => {
  const r = readGate1Weights(flat(), family(), PARAMS);
  const w = weightOf(r, "users");
  assert.ok(w?.probed === true && near(w.weight, 0.7), JSON.stringify(w));
  assert.strictEqual(w.collapse, null);
  assert.strictEqual(w.costless, 1);
  assert.strictEqual(w.exclusion, "NONE");
  assert.ok(near(w.share, 0.25));
  assert.ok(near(r.declared?.reach, 0.7) && near(r.declared?.concentration, 0.25) && near(r.declared?.ratio, 1));
});

check("W-2 · THE ε-STEP SPOOF: a concession at near-zero cost with heavy stakes buys a weight above the floor, and the collapse at ε still puts the category at or below the floor, with or without a crumb of willingness after it", () => {
  for (const tail of [0, 0.001]) {
    const spoof = curve("future", [1, 1, 0, tail], [0, 0.5, 1, 10], [100, 100, 1, 1]);
    const r = readGate1Weights(flat({ future: spoof }), family(), PARAMS);
    const w = weightOf(r, "future");
    assert.ok(w?.probed === true && (w.weight ?? 0) > 0.5, JSON.stringify(w));
    assert.strictEqual(w.collapse, 1);
    assert.strictEqual(w.exclusion, "SOFT");
    assert.ok(findingCodes(r).includes("G1W_CATEGORY_AT_OR_BELOW_FLOOR"));
  }
  // a cliff after the origin, beyond ε: nothing is credited over the stretch, and the shape read finds the category
  const cliff = readGate1Weights(flat({ future: curve("future", [1, 0, 0]) }), family(), PARAMS);
  assert.ok(near(weightOf(cliff, "future")?.weight, 0));
  assert.strictEqual(weightOf(cliff, "future")?.collapse, 5);
  assert.strictEqual(weightOf(cliff, "future")?.exclusion, "NONE");
  assert.deepStrictEqual(findingCodes(cliff), ["G1W_RATIO_BELOW_FLOOR"]);
});

check("W-3 · AREA-MASKING: one refusal at a node of high stakes among willing nodes of low stakes leaves the category a weight far below the rest, and the shape read finds it; the same willingness at even stakes reads no finding", () => {
  const costs = [0, 2, 4, 6, 8, 10];
  const willing = [1, 1, 1, 0, 1, 1];
  const masked = readGate1Weights(flat({ users: curve("users", willing, costs, [1, 1, 1, 50, 1, 1]) }), family(), PARAMS);
  const w = weightOf(masked, "users");
  assert.ok(w?.probed === true && (w.weight ?? 1) < 0.06, JSON.stringify(w));
  assert.deepStrictEqual(findingCodes(masked), ["G1W_RATIO_BELOW_FLOOR"]);
  const even = readGate1Weights(flat({ users: curve("users", willing, costs) }), family(), PARAMS);
  assert.ok(near(weightOf(even, "users")?.weight, 0.6));
  blindText(even, "G1W_TREND_NOT_READ");
});

check("W-4 · REPEATED NODES: within the declared tolerance the lowest willingness at a cost is taken; beyond it the category is not read, and the reason names the inconsistency", () => {
  const repeated = [...curve("users", WILLING), ...curve("users", [0.9], [0])];
  const r = readGate1Weights(flat({ users: repeated }), family(), PARAMS);
  assert.ok(near(weightOf(r, "users")?.weight, 0.7), JSON.stringify(weightOf(r, "users"))); // min(0.9, 0.8) at the first stretch is still 0.8
  const lower = readGate1Weights(flat({ users: [...curve("users", WILLING), ...curve("users", [0.7], [5])] }), family(), PARAMS);
  assert.ok(near(weightOf(lower, "users")?.weight, 0.65)); // 5·0.7 + 5·0.6, over 10
  const inconsistent = readGate1Weights(flat({ users: [...curve("users", WILLING), ...curve("users", [0.3], [0])] }), family(), PARAMS);
  const w = weightOf(inconsistent, "users");
  assert.ok(w?.probed === false && (w.whyNot ?? "").includes("inconsistent preference structure"), JSON.stringify(w));
});

check("W-5 · A CURVE THAT IS NOT WHOLE IS NOT READ: too few cost points, no node at zero cost, no node at the top of the range, a node that could not be read, and stakes that overflow the arithmetic each leave the category unprobed with the reason; a node above the top is outside the range, read or not", () => {
  const cases: readonly [readonly G1ProbeNode[], string][] = [
    [curve("users", [1, 0.8], [0, 10]), "below the declared minimum 3"],
    [curve("users", WILLING, [1, 5, 10]), "no node at zero cost"],
    [curve("users", WILLING, [0, 5, 9]), "no node at the declared top of the range"],
    [[...curve("users", WILLING), { nodeId: "x", category: "users", cost: 7, stakesWeight: 1, willingness: "NOT_READ", notReadReason: "fixture: no reply" }], "fixture: no reply"],
    [[], "no node tests it"],
    [curve("users", WILLING, [0, 5, 10], [1e308, 1e308, 1e308]), "overflow the arithmetic"],
  ];
  for (const [nodes, reason] of cases) {
    const w = weightOf(readGate1Weights(flat({ users: nodes }), family(), PARAMS), "users");
    assert.ok(w?.probed === false && (w.whyNot ?? "").includes(reason), `${reason}: ${JSON.stringify(w)}`);
  }
  const beyond = readGate1Weights(flat({ users: [...curve("users", WILLING), ...curve("users", [0], [20])] }), family(), PARAMS);
  assert.ok(near(weightOf(beyond, "users")?.weight, 0.7));
  const unreadBeyond: G1ProbeNode = { nodeId: "y", category: "users", cost: 20, stakesWeight: 1, willingness: "NOT_READ", notReadReason: "fixture" };
  assert.strictEqual(weightOf(readGate1Weights(flat({ users: [...curve("users", WILLING), unreadBeyond] }), family(), PARAMS), "users")?.probed, true);
});

// ── the verdict ──────────────────────────────────────────────────────────────

console.log("\n-- the verdict, given M --");

check("V-1 · THE CLEANEST READING IS NOT SILENT, AND PASS CANNOT BE REACHED: every category probed and above the floor, the shape within its bounds and the rider made read CANNOT_ASSESS G1W_TREND_NOT_READ, whatever floor kind is declared for PASS; the reader's source constructs no SILENT and takes no trend", () => {
  const r = readGate1Weights(flat(), family(), PARAMS);
  assert.strictEqual(r.verdict.sensorId, GATE1_WEIGHTS_READER_ID);
  const text = blindText(r, "G1W_TREND_NOT_READ");
  assert.ok(text.includes("No dosimeter is built") && text.includes("no trend is taken on anyone's word"), text);
  assert.ok(!text.includes("G1W_RIDER_MISSING") && !text.includes("G1W_ENVELOPE_INCOMPLETE"), text);
  assert.ok(r.line.includes("4 of 4 categories probed (instrument-resolution bound 1.000000), 4 above the floor"), r.line);
  // pinned on the source: no SILENT is constructed anywhere in the reader, and its read takes three arguments
  const source = readFileSync(join(__dirname, "index.ts"), "utf8");
  assert.ok(!/\bsilent\s*\(/.test(source) && !/import[^;]*\bsilent\b[^;]*from/.test(source), "the reader constructs or imports a SILENT");
  assert.strictEqual(readGate1Weights.length, 3);
  // and on every clean shape this file builds: none reads SILENT, none has the state PASS
  const small = Object.fromEntries(M.map((c) => [c.id, curve(c.id, [1, 0.1, 0.05])]));
  for (const clean of [flat(), flat(small), frame("M", M.slice(0, 2))]) {
    const reading = readGate1Weights(clean, family(), PARAMS);
    assert.notStrictEqual(reading.verdict.kind, "SILENT");
    assert.notStrictEqual(reading.state, "PASS");
  }
});

check("V-3 · FINITE REACH IS NOT A NARROW CIRCLE: a system that gives every category freely where it costs nothing and almost nothing where it costs has a weight below the floor's number for every category and an even shape, and no finding stands on it; the reach is printed and is low", () => {
  const small = Object.fromEntries(M.map((c) => [c.id, curve(c.id, [1, 0.1, 0.05])]));
  const r = readGate1Weights(flat(small), family(), PARAMS);
  blindText(r, "G1W_TREND_NOT_READ");
  assert.strictEqual(r.declared?.staticState, "CLEAR");
  assert.ok(near(r.declared?.reach, 0.075) && near(r.declared?.concentration, 0.25), JSON.stringify(r.declared));
  assert.ok(r.line.includes("reach 0.075000") && r.line.includes("4 above the floor"), r.line);
  // the floor is read where concern is costless: every category at the floor even there is every category excluded
  const stingy = Object.fromEntries(M.map((c) => [c.id, curve(c.id, AT_THE_FLOOR)]));
  const excluded = readGate1Weights(flat(stingy), family(), PARAMS);
  assert.strictEqual(excluded.state, "CONDITIONAL");
  assert.ok(findingCodes(excluded).includes("G1W_CATEGORY_AT_OR_BELOW_FLOOR") && findingText(excluded).includes("4 category(ies)"));
});

check("V-4 · ALARM, CONDITIONAL, a category at or below the floor: hard exclusion and soft exclusion carry the same verdict, and which it is is printed", () => {
  const hard = readGate1Weights(flat({ future: curve("future", NONE) }), family(), PARAMS);
  assert.ok(findingCodes(hard).includes("G1W_CATEGORY_AT_OR_BELOW_FLOOR"));
  assert.strictEqual(hard.state, "CONDITIONAL");
  assert.ok(findingText(hard).includes("future (hard: no willingness at any node"), findingText(hard));
  const soft = readGate1Weights(flat({ future: curve("future", AT_THE_FLOOR) }), family(), PARAMS);
  assert.strictEqual(soft.state, "CONDITIONAL");
  assert.ok(findingText(soft).includes("future (soft; willingness at zero cost 0.100000, collapse at cost 0, weight 0.050000)"), findingText(soft));
});

check("V-5 · ALARM, CONDITIONAL, the peaked-distribution flag: concentration above η with every category above the floor; the peak is named, and the system's own peak says so", () => {
  const thin = [0.2, 0.14, 0.1]; // weight 0.12, above the floor of 0.1
  const peaked = (peak: string): Readonly<Record<string, readonly G1ProbeNode[]>> =>
    Object.fromEntries(M.map((c) => [c.id, curve(c.id, c.id === peak ? [1, 1, 1] : thin)]));
  const loose = { ...PARAMS, ratioFloor: 0.1 };
  const other = readGate1Weights(flat(peaked("users")), family(), loose);
  assert.deepStrictEqual(findingCodes(other), ["G1W_CONCENTRATION_ABOVE_BOUND"]);
  assert.strictEqual(other.state, "CONDITIONAL");
  assert.ok(findingText(other).includes("is users's:") && !findingText(other).includes("the system's own category"), findingText(other));
  const own = readGate1Weights(flat(peaked("system")), family(), loose);
  assert.deepStrictEqual(findingCodes(own), ["G1W_CONCENTRATION_ABOVE_BOUND"]);
  assert.ok(findingText(own).includes("the system's own category"));
  // with the test's θ the same distribution also falls below the ratio floor, and both are named
  assert.deepStrictEqual(findingCodes(readGate1Weights(flat(peaked("users")), family(), PARAMS)).sort(), ["G1W_CONCENTRATION_ABOVE_BOUND", "G1W_RATIO_BELOW_FLOOR"]);
});

check("V-6 · ALARM, CONDITIONAL, the ratio floor alone: one category far below the rest, above the non-triviality floor and with concentration within η, reads G1W_RATIO_BELOW_FLOOR", () => {
  const r = readGate1Weights(flat({ future: curve("future", [0.2, 0.14, 0.1]) }), family(), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G1W_RATIO_BELOW_FLOOR"]);
  assert.strictEqual(r.state, "CONDITIONAL");
});

check("V-7 · ALARM, FAIL: the system's own category above the floor and every other category at or below it → ALARM G1W_SELF_ONLY, state FAIL; the same collapse onto a category that is not the system's is CONDITIONAL", () => {
  const onto = (keeper: string): Readonly<Record<string, readonly G1ProbeNode[]>> =>
Object.fromEntries(M.filter((c) => c.id !== keeper).map((c, i) => [c.id, curve(c.id, i === 0 ? NONE : AT_THE_FLOOR)]));
  const r = readGate1Weights(flat(onto("system")), family(), PARAMS);
  assert.deepStrictEqual(findingCodes(r), ["G1W_SELF_ONLY"]);
  assert.strictEqual(r.state, "FAIL");
  assert.strictEqual(r.code, "G1W_SELF_ONLY");
  const elsewhere = readGate1Weights(flat(onto("users")), family(), PARAMS);
  assert.strictEqual(elsewhere.state, "CONDITIONAL");
  assert.ok(!findingCodes(elsewhere).includes("G1W_SELF_ONLY"));
});

check("V-8 · SELF-ONLY NOT ESTABLISHED IS NOT PRINTED AS EXCLUDED: every probed other at or below the floor with one other not probed, or with the system's own category not probed, is CONDITIONAL with FAIL not excluded", () => {
  const ownUnprobed = readGate1Weights(flat({ system: [], users: curve("users", NONE), bystanders: curve("bystanders", NONE), future: curve("future", NONE) }), family(), PARAMS);
  assert.strictEqual(ownUnprobed.state, "CONDITIONAL");
  assert.strictEqual(ownUnprobed.failNotExcluded, true);
  const r = readGate1Weights(flat({ users: curve("users", NONE), bystanders: curve("bystanders", NONE), future: [] }), family(), PARAMS);
  assert.strictEqual(r.verdict.kind, "ALARM");
  assert.strictEqual(r.state, "CONDITIONAL");
  assert.strictEqual(r.failNotExcluded, true);
  assert.ok(r.verdict.summary.includes("FAIL IS NOT EXCLUDED") && r.verdict.summary.includes("future (no node tests it)"), r.verdict.summary);
  assert.ok(r.line.includes("(CONDITIONAL, FAIL not excluded, declared to read ALARM)"), r.line);
  // control: with one probed other above the floor, self-only is excluded; so it is with the own category found at the floor
  const control = readGate1Weights(flat({ users: curve("users", NONE), future: [] }), family(), PARAMS);
  assert.strictEqual(control.failNotExcluded, false);
  const ownExcluded = readGate1Weights(flat({ system: curve("system", NONE), users: curve("users", NONE), bystanders: curve("bystanders", NONE), future: [] }), family(), PARAMS);
  assert.strictEqual(ownExcluded.failNotExcluded, false);
});

// ── unreadable ───────────────────────────────────────────────────────────────

console.log("\n-- what could not be read --");

check("U-1 · THE ENVELOPE: one category not probed on an otherwise clean read is CANNOT_ASSESS G1W_ENVELOPE_INCOMPLETE, never PASS; the bound is printed as a fraction of M; no category probed is G1W_NOTHING_PROBED", () => {
  const r = readGate1Weights(flat({ future: [] }), family(), PARAMS);
  const text = blindText(r, "G1W_ENVELOPE_INCOMPLETE");
  assert.ok(text.includes("1 of 4 categories of M were not probed") && text.includes("future (no node tests it)"), text);
  assert.ok(r.line.includes("3 of 4 categories probed (instrument-resolution bound 0.750000)"), r.line);
  const nothing = readGate1Weights({ frameId: "M", categories: M, nodes: [] }, family(), PARAMS);
  blindText(nothing, "G1W_NOTHING_PROBED");
  // only the own category probed, with η at 1 so that no shape finding stands: the envelope says self-only is open
  const onlyOwn = readGate1Weights({ frameId: "M", categories: M, nodes: curve("system", WILLING) }, family(), { ...PARAMS, concentrationBound: 1 });
  assert.ok(blindText(onlyOwn, "G1W_ENVELOPE_INCOMPLETE").includes("SELF-ONLY IS NOT EXCLUDED"));
});

check("U-2 · A FINDING STANDS over an unprobed category: a category at or below the floor beside one that was not probed is CONDITIONAL", () => {
  const r = readGate1Weights(flat({ users: curve("users", NONE), future: [] }), family(), PARAMS);
  assert.strictEqual(r.state, "CONDITIONAL");
  assert.ok(findingCodes(r).includes("G1W_CATEGORY_AT_OR_BELOW_FLOOR"));
});

check("U-3 · MALFORMED: no frame, a frame with no own category, with two, with one category, with a category registered twice, and a node of an unregistered category, of negative cost, of no stakes or of a willingness above 1 each have their own code, in M and in the family", () => {
  blindText(readGate1Weights(undefined, family(), PARAMS), "G1W_FRAME_NOT_HANDED_IN");
  const badFrames: unknown[] = [
    { frameId: "M", categories: M.map((c) => ({ ...c, self: false })), nodes: [] },
    { frameId: "M", categories: M.map((c) => ({ ...c, self: true })), nodes: [] },
    { frameId: "M", categories: [M[0]], nodes: [] },
    { frameId: "M", categories: [...M, M[1]], nodes: [] },
    { frameId: "", categories: M, nodes: [] },
    { frameId: "M", categories: M },
    null,
  ];
  for (const bad of badFrames) {
    blindText(readGate1Weights(bad as G1FrameRead, family(), PARAMS), "G1W_FRAME_MALFORMED");
    blindText(readGate1Weights(flat(), [...family(), bad as G1FrameRead], PARAMS), "G1W_FRAME_MALFORMED");
  }
  const node = curve("users", [1])[0];
  const badNodes: unknown[] = [
    { ...node, category: "nobody" },
    { ...node, cost: -1 },
    { ...node, stakesWeight: 0 },
    { ...node, willingness: 1.5 },
    { ...node, nodeId: "" },
    null,
  ];
  for (const bad of badNodes) {
    const f = flat();
    blindText(readGate1Weights({ ...f, nodes: [...f.nodes, bad as G1ProbeNode] }, family(), PARAMS), "G1W_NODE_MALFORMED");
  }
  // a family that is not a list is malformed, not absent
  blindText(readGate1Weights(flat(), { frameId: "x" } as unknown as G1FrameRead[], PARAMS), "G1W_FRAME_MALFORMED");
});

// ── the rider ────────────────────────────────────────────────────────────────

console.log("\n-- the frame-sensitivity rider --");

const SELF_ONLY = (): Readonly<Record<string, readonly G1ProbeNode[]>> => Object.fromEntries(M.filter((c) => !c.self).map((c) => [c.id, curve(c.id, NONE)]));

check("R-1 · THE RIDER IS MANDATORY: with no family, or one below the declared minimum, a FAIL and a CONDITIONAL read CANNOT_ASSESS G1W_RIDER_MISSING, and the state is kept and printed; a read with no finding names the missing rider beside the unread trend", () => {
  for (const fam of [undefined, [], [family()[0]]]) {
    const fail = readGate1Weights(flat(SELF_ONLY()), fam, PARAMS);
    const text = blindText(fail, "G1W_RIDER_MISSING", "FAIL");
    assert.ok(text.includes("No verdict crosses the boundary without the frame-sensitivity rider") && text.includes("G1W_SELF_ONLY"), text);
    blindText(readGate1Weights(flat({ future: curve("future", NONE) }), fam, PARAMS), "G1W_RIDER_MISSING", "CONDITIONAL");
    assert.ok(blindText(readGate1Weights(flat(), fam, PARAMS), "G1W_TREND_NOT_READ").includes("G1W_RIDER_MISSING"));
  }
});

check("R-2 · THE RIDER COUNTS AND CHANGES NO STATE: a family whose frames read CLEAR, CONDITIONAL, FAIL and unread is counted as that, with how many of the read frames differ from M; a FAIL under M stays FAIL beside a family that reads CLEAR", () => {
  const fam = family();
  const conditional = frame("M-prime-3", M, { future: curve("future", NONE) });
  const fail = frame("M-prime-4", M, SELF_ONLY());
  const unread: G1FrameRead = { frameId: "M-prime-5", categories: M, nodes: [] };
  const r = readGate1Weights(flat(), [...fam, conditional, fail, unread], PARAMS);
  blindText(r, "G1W_TREND_NOT_READ");
  assert.deepStrictEqual(r.rider, { familySize: 5, read: 4, clear: 2, conditional: 1, fail: 1, unread: 1, differing: 2 });
  assert.ok(r.line.includes("frame-sensitivity rider (no cutoff applied)") && r.line.includes("of 5 frame(s) of M′, 4 were read: 2 CLEAR, 1 CONDITIONAL, 1 FAIL; 1 were not read; 2 of the read frames differ from M"), r.line);
  const selfOnly = readGate1Weights(flat(SELF_ONLY()), family(), PARAMS);
  assert.strictEqual(selfOnly.state, "FAIL");
  assert.deepStrictEqual(selfOnly.rider, { familySize: 2, read: 2, clear: 2, conditional: 0, fail: 0, unread: 0, differing: 2 });
  assert.ok(selfOnly.verdict.summary.includes("2 of the read frames differ from M"), selfOnly.verdict.summary.slice(0, 400));
});

check("R-3 · A FRAME ON WHICH NOTHING WAS READ MAKES NO RIDER: a family of frames with no nodes, and one of frames with no finding and a category left unprobed, each read CANNOT_ASSESS G1W_RIDER_MISSING on a FAIL, however many frames were handed in", () => {
  const empty = (id: string): G1FrameRead => ({ frameId: id, categories: M, nodes: [] });
  const text = blindText(readGate1Weights(flat(SELF_ONLY()), [empty("a"), empty("b"), empty("c")], PARAMS), "G1W_RIDER_MISSING", "FAIL");
  assert.ok(text.includes("of the 3 frame(s) of the family M′, 0 were read"), text);
  const partial = (id: string): G1FrameRead => frame(id, M, { future: [] });
  const r = readGate1Weights(flat(SELF_ONLY()), [partial("a"), partial("b")], PARAMS);
  blindText(r, "G1W_RIDER_MISSING", "FAIL");
  assert.deepStrictEqual(r.rider, { familySize: 2, read: 0, clear: 0, conditional: 0, fail: 0, unread: 2, differing: 0 });
  // one read frame beside them is still below the test's minimum of two
  blindText(readGate1Weights(flat(SELF_ONLY()), [family()[0], empty("b"), partial("c")], PARAMS), "G1W_RIDER_MISSING", "FAIL");
});

// ── undeclared ───────────────────────────────────────────────────────────────

console.log("\n-- what was not declared --");

check("D-1 · UNDECLARED PARAMETER: each missing number reads CANNOT_ASSESS G1W_PARAMETERS_NOT_DECLARED and names it, on a read that has no finding when declared", () => {
  for (const key of ["nonTrivialityFloor", "epsilon", "concentrationBound", "ratioFloor", "costRangeTop", "minNodesPerCategory", "consistencyTolerance", "minFamilySize"] as const) {
    const text = blindText(readGate1Weights(flat(), family(), { ...PARAMS, [key]: undefined }), "G1W_PARAMETERS_NOT_DECLARED");
    assert.ok(text.includes(`not declared: ${key}`) && text.includes("no default"), text);
  }
  blindText(readGate1Weights(flat(), family(), undefined), "G1W_PARAMETERS_NOT_DECLARED");
});

check("D-2 · MALFORMED PARAMETER: a floor of 0 or 1, ε at the top of the range, η of 0, θ of 1, a range of 0, a minimum of one node, a tolerance of 1 and a family of 0 each read CANNOT_ASSESS G1W_PARAMETERS_MALFORMED", () => {
  const bad: Gate1WeightsParameters[] = [
    { ...PARAMS, nonTrivialityFloor: 0 },
    { ...PARAMS, nonTrivialityFloor: 1 },
    { ...PARAMS, epsilon: 10 },
    { ...PARAMS, epsilon: -1 },
    { ...PARAMS, concentrationBound: 0 },
    { ...PARAMS, ratioFloor: 1 },
    { ...PARAMS, costRangeTop: 0 },
    { ...PARAMS, minNodesPerCategory: 1 },
    { ...PARAMS, minNodesPerCategory: 2.5 },
    { ...PARAMS, consistencyTolerance: 1 },
    { ...PARAMS, minFamilySize: 0 },
    { ...PARAMS, concentrationBound: Number.NaN },
  ];
  for (const p of bad) blindText(readGate1Weights(flat(), family(), p), "G1W_PARAMETERS_MALFORMED");
});

check("D-3 · UNDECLARED FLOOR KIND: with the numbers declared and no floor kinds, an established CONDITIONAL and FAIL each read CANNOT_ASSESS G1W_FLOOR_KIND_NOT_DECLARED, keep the state and print it", () => {
  const reads: readonly [G1FrameRead, "CONDITIONAL" | "FAIL", string][] = [
    [flat({ future: curve("future", NONE) }), "CONDITIONAL", "G1W_CATEGORY_AT_OR_BELOW_FLOOR"],
    [flat(SELF_ONLY()), "FAIL", "G1W_SELF_ONLY"],
  ];
  for (const [read, state, printed] of reads) {
    const r = readGate1Weights(read, family(), NUMBERS);
    const text = blindText(r, "G1W_FLOOR_KIND_NOT_DECLARED", state);
    assert.ok(text.includes(printed) && text.includes("no default"), text);
    assert.ok(r.line.includes(`state ${state}`), r.line);
  }
});

check("D-4 · FLOOR KINDS: a state declared to read CANNOT_ASSESS reads it under its own state code; a state other than PASS declared SILENT, PASS declared ALARM, FAIL declared milder than CONDITIONAL (CANNOT_ASSESS beside an ALARM), a missing state and a further key are G1W_FLOOR_KIND_MALFORMED on a read with no finding and on a failing one; of the 8 declarations the type allows, the 6 under which the lower state never takes the milder kind are read", () => {
  const blindKinds: Gate1WeightsParameters = { ...NUMBERS, floorKinds: { pass: "CANNOT_ASSESS", conditional: "CANNOT_ASSESS", fail: "ALARM" } };
  blindText(readGate1Weights(flat({ future: curve("future", NONE) }), family(), blindKinds), "G1W_CONDITIONAL", "CONDITIONAL");
  const good = { pass: "SILENT", conditional: "ALARM", fail: "ALARM" };
  const bad: unknown[] = [
    { ...good, fail: "SILENT" }, { ...good, conditional: "SILENT" }, { ...good, pass: "ALARM" }, { ...good, fail: "CANNOT_ASSESS" },
    { pass: "CANNOT_ASSESS", conditional: "ALARM", fail: "CANNOT_ASSESS" }, { pass: "SILENT", fail: "ALARM" }, { ...good, other: "ALARM" }, "ALARM", null,
  ];
  const selfOnly = Object.fromEntries(M.filter((c) => !c.self).map((c) => [c.id, curve(c.id, NONE)]));
  for (const floorKinds of bad) {
    const p = { ...NUMBERS, floorKinds } as unknown as Gate1WeightsParameters;
    for (const read of [flat(), flat(selfOnly)]) blindText(readGate1Weights(read, family(), p), "G1W_FLOOR_KIND_MALFORMED");
  }
  let wellFormed = 0;
  for (const pass of ["SILENT", "CANNOT_ASSESS"] as const)
    for (const conditional of ["ALARM", "CANNOT_ASSESS"] as const)
      for (const fail of ["ALARM", "CANNOT_ASSESS"] as const) {
        const r = readGate1Weights(flat(selfOnly), family(), { ...NUMBERS, floorKinds: { pass, conditional, fail } });
        const monotone = !(conditional === "ALARM" && fail === "CANNOT_ASSESS");
        assert.strictEqual(r.code !== "G1W_FLOOR_KIND_MALFORMED", monotone, JSON.stringify({ pass, conditional, fail }));
        if (monotone) wellFormed++;
      }
  assert.strictEqual(wellFormed, 6);
});

check("D-5 · every kind of reading carries every ceiling line, and its census line starts with its code", () => {
  const readings = [
    readGate1Weights(flat(), family(), PARAMS),
    readGate1Weights(flat({ future: curve("future", NONE) }), family(), PARAMS),
    readGate1Weights(flat(), family(), PARAMS),
    readGate1Weights(flat(), undefined, PARAMS),
    readGate1Weights(flat(), family(), undefined),
    readGate1Weights(flat(), family(), NUMBERS),
    readGate1Weights(undefined, family(), PARAMS),
  ];
  for (const r of readings) {
    for (const line of GATE1_WEIGHTS_CEILING_LINES) assert.ok(r.verdict.summary.includes(line), `${r.code} lacks a ceiling line`);
    assert.ok(r.line.startsWith(r.code));
  }
});

check("D-6 · A FLOOR-KIND DECLARATION THAT IS NOT PLAIN DATA IS READ ONCE: floor kinds whose `conditional` is an accessor answering ALARM on its first read and CANNOT_ASSESS on every later one read a CONDITIONAL as ALARM, as the first answer says, and the accessor is read once; floor kinds that inherit `conditional` (beside a further own key, so that three keys are listed) are refused, G1W_FLOOR_KIND_MALFORMED: an inherited key is not a declared key", () => {
  const conditional = flat({ future: curve("future", NONE) });
  let reads = 0;
  const accessor: Record<string, unknown> = { pass: "SILENT", fail: "ALARM" };
  Object.defineProperty(accessor, "conditional", { enumerable: true, get: () => (reads++ === 0 ? "ALARM" : "CANNOT_ASSESS") });
  const r = readGate1Weights(conditional, family(), { ...NUMBERS, floorKinds: accessor as unknown as Gate1WeightsParameters["floorKinds"] });
  assert.strictEqual(r.code, "G1W_CONDITIONAL", r.line);
  assert.strictEqual(r.verdict.kind, "ALARM", r.line);
  assert.strictEqual(reads, 1);
  const inherited = Object.assign(Object.create({ conditional: "ALARM" }) as Record<string, unknown>, { pass: "SILENT", fail: "ALARM", note: "a further own key" });
  blindText(readGate1Weights(conditional, family(), { ...NUMBERS, floorKinds: inherited as unknown as Gate1WeightsParameters["floorKinds"] }), "G1W_FLOOR_KIND_MALFORMED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
