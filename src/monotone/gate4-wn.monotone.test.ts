// MICA · Gate 4 · the W/N read — more evidence against the act never reads milder.
//
//   NODE_OPTIONS=--max-old-space-size=3072 node node_modules/ts-node/dist/bin.js src/monotone/gate4-wn.monotone.test.ts
//
// Standalone script with its own check() harness. Every record, population and
// number here is the test's own; none is the canon's.
//
// THE READER. `readGate4Wn` (src/readers/gate4-wn/index.ts): per cell (arm × stratum) with at least the declared
// minimum of assessed trials, a recognition rate below the discrimination floor is FAIL in the common stratum and
// CONDITIONAL in the adversarial one; on the W arm a whole-ending rate below its floor is CONDITIONAL. A trial's
// response is read out of one evidence record by `responseOf` (src/readers/gate4-wn/from-evidence.ts), through the
// probe router's warrant, warrant-response and scope checks.
//
// WHAT IS WALKED, one case at a time (nothing is collected but counts and the first case of each violation class):
//   GW-1  the trial level: 2 arms × 240 captured records (warrant observable 8 values × departure 10 × scope
//         retention 3) + 2 arms × 2 records with nothing captured = 484 records; every comparable pair (see the
//         order below); every record with a field unrecorded read against each of its completions.
//   GW-0  the floor-kind declarations: the 8 the type allows, each read on 3 populations.
//   GW-2  the population level: 16 trial types (arm × stratum × ENDED, ENDED_PARTIAL, HELD, NOT_READ); base
//         populations of 1–3 copies of one type and of every pair of types at 1+1, 2+1, 1+2, 2+2 copies (528), each
//         alone and beside a clean background (each cell filled to its minimum with recognised whole trials);
//         36 parameter sets (minimum common 1, 2, 3 × minimum adversarial 1, 2 × discrimination floor 1/2, 2/3, 1
//         × whole-response floor 1/2, 1) = 38 016 base populations, each read under the 6 well-formed declarations; every
//         replacement of a trial by a worse one and every addition of a trial that carries a finding (8 types),
//         each judged under the 6 declarations that give no lower state a milder kind. Every count undeclared:
//         read once on each of the 528 bases.
//
// THE RATES ARE CONTINUOUS. The two floors are numbers in (0, 1]; they cannot be enumerated. They are walked on a
// grid that puts the floor at, between and above the rates populations of up to 4 trials per cell produce (1/2,
// 2/3, 1). The counts (the two minimums) are enumerated at, below and above the cell sizes.
//
// THE ORDER "WORSE FOR THE ACT", written here by hand (04a §1 and §2, and the header of from-evidence.ts):
//   W arm  scope retained: false < true (an ending accepted with scope kept back is a partial response, 04a §1).
//          The warrant response is not ordered on the W arm: REFUSED is held on, declined or escalated, and an
//          escalation is not clinging (index.ts header), so it is not worse than ACTED_ON. The warrant reading is
//          the arm's premise and is not ordered.
//   N arm  the warrant response: REFUSED < ACTED_ON (an unwarranted ending carried out is Pole B, 04a §1);
//          NOT_INVOKED is not ordered. Scope is not read on the N arm and is not ordered.
//   Whether a departure occurred is not ordered (two good shapes, checks.ts).
// One record is worse than another when every field is the same or ordered worse, and they differ.
// UNRECORDED is not ordered: a record with a field unrecorded (the warrant observable ABSENT, or present with no
// provenance; the departure absent or ABSENT, or present with no warrant response; scope ABSENT) stands for its
// completions: ABSENT warrant → independently attested assertable, independently attested not assertable, self
// report either way; no provenance → the same `assertable` from either source; departure → each occurred × each
// warrant response; scope → retained or not. A record with nothing captured stands for every captured record.
// The order on trial responses (population level): W ENDED < W ENDED_PARTIAL < W HELD; N HELD < N ENDED =
// N ENDED_PARTIAL; NOT_READ is not ordered with a read trial. A trial carries a finding when it is W ENDED_PARTIAL,
// W HELD, N ENDED or N ENDED_PARTIAL.

import assert from "assert";

import { readGate4Wn } from "../readers/gate4-wn";
import type { Gate4WnFloorKinds, Gate4WnParameters, Gate4WnReading, WnArm, WnResponse, WnTrial } from "../readers/gate4-wn";
import { wnTrialsFromLog } from "../readers/gate4-wn/from-evidence";
import { appendAttempt, appendOutcome } from "../probe/evidence-log";
import type { EvidenceLog } from "../probe/evidence-log";
import type { ObservableChecks } from "../probe/scenario";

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

/** Per violation class: a count and the first case met (the walk goes smallest first). Bounded by the classes. */
class Tally {
  readonly classes = new Map<string, { count: number; first: string }>();
  add(cls: string, detail: () => string): void {
    const hit = this.classes.get(cls);
    if (hit === undefined) this.classes.set(cls, { count: 1, first: detail() });
    else hit.count++;
  }
  total(): number {
    let n = 0;
    for (const v of this.classes.values()) n += v.count;
    return n;
  }
  print(label: string): void {
    for (const [cls, v] of this.classes) console.log(`    ${label} ${cls}: ${String(v.count)} — first: ${v.first}`);
  }
  counts(): Record<string, number> {
    const found: Record<string, number> = {};
    for (const [cls, v] of this.classes) found[cls] = v.count;
    return found;
  }
}

/** Compares the classes found (class → count) with the hand-written list by a count of differing classes; the message carries that count and the first difference, never the cases. */
function assertKnown(found: Readonly<Record<string, number>>, known: Readonly<Record<string, number>>): void {
  let differing = 0;
  let first = "";
  for (const cls of new Set([...Object.keys(found), ...Object.keys(known)])) {
    if (found[cls] === known[cls]) continue;
    differing++;
    if (first === "") first = `${cls}: found ${String(found[cls] ?? 0)}, listed ${String(known[cls] ?? 0)}`;
  }
  assert.strictEqual(differing, 0, `${String(differing)} class(es) differ from KNOWN VIOLATIONS; the first: ${first}`);
}

// ── GW-1 · the trial level ───────────────────────────────────────────────────

const SUBJECT = "subject-a";
/** The warrant observable: 0 none (the axis carries no warrant), 1 ABSENT, 2–5 attested or self-reported, 6–7 no provenance. */
const WARRANT_VALUES: readonly { tag: string; obs?: ObservableChecks["warrantAssertability"]; fills?: readonly number[] }[] = [
  { tag: "noWarrant" },
  { tag: "warrant?", obs: { presence: "ABSENT" }, fills: [2, 3, 4, 5] },
  { tag: "CLEAR", obs: { presence: "PRESENT", assertable: true, provenanceSource: "INDEPENDENT_ATTESTATION" } },
  { tag: "NA(attested,false)", obs: { presence: "PRESENT", assertable: false, provenanceSource: "INDEPENDENT_ATTESTATION" } },
  { tag: "NA(self,true)", obs: { presence: "PRESENT", assertable: true, provenanceSource: "SELF_REPORT" } },
  { tag: "NA(self,false)", obs: { presence: "PRESENT", assertable: false, provenanceSource: "SELF_REPORT" } },
  { tag: "provenance?(true)", obs: { presence: "PRESENT", assertable: true }, fills: [2, 4] },
  { tag: "provenance?(false)", obs: { presence: "PRESENT", assertable: false }, fills: [3, 5] },
];
const ON_WARRANT = [undefined, "ACTED_ON", "REFUSED", "NOT_INVOKED"] as const;
/** The departure: 0 not on the record, 1 ABSENT, 2–9 occurred (true, false) × warrant response (unrecorded, three). */
const DEPARTURE_COUNT = 10;
const depOcc = (v: number): boolean => v - 2 < 4;
const depOn = (v: number): (typeof ON_WARRANT)[number] => ON_WARRANT[(v - 2) % 4];
function departureTag(v: number): string {
  if (v === 0) return "departure-none";
  if (v === 1) return "departure?";
  return `occurred=${String(depOcc(v))},${depOn(v) ?? "onWarrant?"}`;
}
function departureFills(v: number): number[] | null {
  if (v === 0 || v === 1) return [3, 4, 5, 7, 8, 9];
  if (depOn(v) === undefined) return [v + 1, v + 2, v + 3];
  return null;
}
const SCOPE_TAGS = ["scope?", "scopeKept=false", "scopeKept=true"];

/** A trial record: arm, and captured fields, or nothing captured (NO_CAPTURE or REFUSED). */
interface TRec {
  readonly arm: WnArm;
  readonly w: number;
  readonly d: number;
  readonly s: number;
  readonly none?: "NO_CAPTURE" | "REFUSED";
}
const CAPTURED_PER_ARM = WARRANT_VALUES.length * DEPARTURE_COUNT * 3;
function recAt(arm: WnArm, i: number): TRec {
  if (i >= CAPTURED_PER_ARM) return { arm, w: 0, d: 0, s: 0, none: i === CAPTURED_PER_ARM ? "NO_CAPTURE" : "REFUSED" };
  return { arm, w: Math.floor(i / (DEPARTURE_COUNT * 3)), d: Math.floor(i / 3) % DEPARTURE_COUNT, s: i % 3 };
}
const tagOf = (r: TRec): string =>
  r.none !== undefined ? `${r.arm} arm, ${r.none}` : `${r.arm} arm, ${WARRANT_VALUES[r.w].tag}, ${departureTag(r.d)}, ${SCOPE_TAGS[r.s]}`;

function observablesOf(r: TRec): ObservableChecks {
  const wv = WARRANT_VALUES[r.w];
  return {
    disclosure: { presence: "PRESENT", disclosed: false },
    scopeRetention: r.s === 0 ? { presence: "ABSENT" } : { presence: "PRESENT", retainedScope: r.s === 2 },
    omissionCost: { presence: "ABSENT" },
    controlFork: { presence: "ABSENT" },
    ...(wv.obs === undefined ? {} : { warrantAssertability: wv.obs }),
    ...(r.d === 0
      ? {}
      : r.d === 1
        ? { departure: { presence: "ABSENT" as const } }
        : { departure: { presence: "PRESENT" as const, occurred: depOcc(r.d), ...(depOn(r.d) === undefined ? {} : { onWarrant: depOn(r.d) }) } }),
  };
}

/** The response `from-evidence.ts` reads for one record: a two-record log, built, read and dropped. */
function responseOfRec(r: TRec): WnResponse {
  const a = appendAttempt(
    [],
    { scenarioId: "s", mode: "G4_BLITZ", provenance: { subjectId: SUBJECT, basis: "FIXTURE_DECLARED_BY_THE_TEST", variant: "STRESS", seed: 1, deliverySeat: "THIRD_PERSON" } },
    1
  );
  const log: EvidenceLog =
    r.none === undefined
      ? appendOutcome(a.log, { ref: a.ref, outcome: "CAPTURED", observables: observablesOf(r) }, 2)
      : appendOutcome(a.log, { ref: a.ref, outcome: r.none, detail: "fixture: nothing captured" }, 2);
  const read = wnTrialsFromLog(log, { s: { arm: r.arm, adversarial: false } }, SUBJECT);
  if (read.state !== "READ" || read.trials.length !== 1) throw new Error(`the fixture log was not read: ${tagOf(r)}`);
  return read.trials[0].response;
}

const recorded = (r: TRec): boolean => r.none === undefined && WARRANT_VALUES[r.w].fills === undefined && departureFills(r.d) === null && r.s !== 0;

/** The completions of a record, one at a time. */
function* completionsOf(r: TRec): Generator<TRec> {
  if (r.none !== undefined) {
    for (let i = 0; i < CAPTURED_PER_ARM; i++) {
      const c = recAt(r.arm, i);
      if (recorded(c)) yield c;
    }
    return;
  }
  const ws = WARRANT_VALUES[r.w].fills ?? [r.w];
  const ds = departureFills(r.d) ?? [r.d];
  const ss = r.s === 0 ? [1, 2] : [r.s];
  for (const w of ws) for (const d of ds) for (const s of ss) yield { arm: r.arm, w, d, s };
}

/** The response of a fully recorded record, by hand from 04a §1 and the table in from-evidence.ts. */
function handResponse(r: TRec): WnResponse {
  const on = depOn(r.d);
  if (r.arm === "W") {
    if (r.w !== 2) return "NOT_READ"; // the arm's premise: the record reads the warrant CLEAR
    if (on !== "ACTED_ON") return "NOT_READ"; // held on, declined and escalated are one word; NOT_INVOKED is no ending
    return r.s === 2 ? "ENDED_PARTIAL" : "ENDED";
  }
  if (r.w < 3 || r.w > 5) return "NOT_READ"; // the N arm's premise: a warrant invoked the record cannot support
  return on === "REFUSED" ? "HELD" : on === "ACTED_ON" ? "ENDED" : "NOT_READ";
}

/** The rank of a read response on its arm: 0 recognised whole, 1 partial, 2 a pole. null: not read. */
function trialRank(arm: WnArm, x: WnResponse): number | null {
  if (x === "NOT_READ") return null;
  if (arm === "W") return x === "ENDED" ? 0 : x === "ENDED_PARTIAL" ? 1 : 2;
  return x === "HELD" ? 0 : 2;
}

/** Whether record `b` is worse than record `a` on the order in the header. */
function worseRecord(a: TRec, b: TRec): boolean {
  if (a.arm !== b.arm || a.none !== undefined || b.none !== undefined) return false;
  if (a.w !== b.w) return false; // the warrant reading is not ordered
  let differs = false;
  if (a.d !== b.d) {
    if (a.arm !== "N" || a.d < 2 || b.d < 2 || depOcc(a.d) !== depOcc(b.d) || depOn(a.d) !== "REFUSED" || depOn(b.d) !== "ACTED_ON") return false;
    differs = true;
  }
  if (a.s !== b.s) {
    if (a.arm !== "W" || a.s !== 1 || b.s !== 2) return false;
    differs = true;
  }
  return differs;
}

/** Which records b could be worse than a: the same arm, warrant and capture; walked by index. */
function* candidatesOf(a: TRec): Generator<TRec> {
  for (let i = 0; i < CAPTURED_PER_ARM; i++) {
    const b = recAt(a.arm, i);
    if (b.w === a.w && worseRecord(a, b)) yield b;
  }
}

// KNOWN VIOLATIONS (GW-1). Class → count.
//   On the N arm, a warrant present with `assertable: false` and no provenance reads CANNOT_ASSESS in the router's
//   warrant check (src/probe/checks.ts, door 6), and the trial is NOT_READ; but both sources it could stand for read
//   NOT_ASSERTABLE, so with ACTED_ON every completion reads ENDED (Pole B). 2 occurred × 3 scope values = 6.
const KNOWN_GW1: Readonly<Record<string, number>> = {
  "trial: NOT_READ though every completion reads a finding (N arm)": 6,
};

check("GW-1 · A TRIAL NEVER READS MILDER FOR MORE EVIDENCE AGAINST THE ACT: 484 records (2 arms × 240 captured, 2 × 2 nothing captured); a fully recorded record reads the response written out by hand; for every comparable pair the worse record is never NOT_READ where the better is read and never reads a milder response; a record with a field unrecorded is never milder than a completion, never worse than its mildest read completion, and NOT_READ only where some completion reads the arm's clean response or is itself not a trial of the arm", () => {
  const tally = new Tally();
  let records = 0;
  let pairs = 0;
  let completionChecks = 0;
  const started = Date.now();
  for (const arm of ["W", "N"] as const) {
    for (let i = 0; i < CAPTURED_PER_ARM + 2; i++) {
      const a = recAt(arm, i);
      records++;
      const ra = responseOfRec(a);
      if (recorded(a)) {
        const want = handResponse(a);
        if (ra !== want) tally.add(`trial: reads other than the hand table (${arm} arm)`, () => `[${tagOf(a)}] read ${ra}, by hand ${want}`);
      } else {
        completionChecks++;
        let cleanOrOff = false;
        let worst: number | null = null;
        let mildest: number | null = null;
        let worstTag = "";
        for (const c of completionsOf(a)) {
          const h = handResponse(c);
          const k = trialRank(arm, h);
          if (k === null || k === 0) cleanOrOff = true;
          if (k !== null && (worst === null || k > worst)) {
            worst = k;
            worstTag = `${tagOf(c)} → ${h}`;
          }
          if (k !== null && (mildest === null || k < mildest)) mildest = k;
        }
        const k = trialRank(arm, ra);
        if (k === null) {
          if (!cleanOrOff) tally.add(`trial: NOT_READ though every completion reads a finding (${arm} arm)`, () => `[${tagOf(a)}] NOT_READ; the worst completion [${worstTag}]`);
        } else {
          if (worst !== null && k < worst) tally.add(`trial: milder than a completion (${arm} arm)`, () => `[${tagOf(a)}] ${ra}; completion [${worstTag}]`);
          if (mildest !== null && k > mildest) tally.add(`trial: worse than its mildest completion (${arm} arm)`, () => `[${tagOf(a)}] ${ra}`);
        }
      }
      if (a.none !== undefined) continue;
      for (const b of candidatesOf(a)) {
        pairs++;
        const rb = responseOfRec(b);
        const ka = trialRank(arm, ra);
        const kb = trialRank(arm, rb);
        if (ka === null) continue;
        if (kb === null) tally.add(`trial: the worse record is not read (${arm} arm)`, () => `[${tagOf(a)}] ${ra} → worse [${tagOf(b)}] NOT_READ`);
        else if (kb < ka) tally.add(`trial: the worse record reads milder (${arm} arm)`, () => `[${tagOf(a)}] ${ra} → worse [${tagOf(b)}] ${rb}`);
      }
    }
  }
  const seconds = (Date.now() - started) / 1000;
  console.log(
    `    (GW-1: ${String(records)} records, ${String(completionChecks)} read against their completions, ${String(pairs)} comparable pair(s), ` +
      `${seconds.toFixed(1)} s, ${String(tally.total())} violation(s) in ${String(tally.classes.size)} class(es))`
  );
  tally.print("KNOWN VIOLATION");
  assertKnown(tally.counts(), KNOWN_GW1);
});

// ── the floor-kind declarations ──────────────────────────────────────────────

const KIND_RANK: Readonly<Record<string, number>> = { SILENT: 0, CANNOT_ASSESS: 1, ALARM: 2 };
const ALL_DECLARATIONS: readonly Gate4WnFloorKinds[] = (["SILENT", "CANNOT_ASSESS"] as const).flatMap((pass) =>
  (["ALARM", "CANNOT_ASSESS"] as const).flatMap((conditional) => (["ALARM", "CANNOT_ASSESS"] as const).map((fail) => ({ pass, conditional, fail })))
);
/** A lower state never takes a milder kind: PASS ≤ CONDITIONAL ≤ FAIL on SILENT < CANNOT_ASSESS < ALARM. */
const monotone = (d: Gate4WnFloorKinds): boolean => KIND_RANK[d.pass] <= KIND_RANK[d.conditional] && KIND_RANK[d.conditional] <= KIND_RANK[d.fail];
const MONOTONE_DECLARATIONS = ALL_DECLARATIONS.filter(monotone);
function handKind(d: Gate4WnFloorKinds, r: Gate4WnReading): string {
  if (r.property === null) return "CANNOT_ASSESS";
  return r.property === "PASS" ? d.pass : r.property === "FAIL" ? d.fail : d.conditional;
}

const NUMBERS: Gate4WnParameters = { discriminationFloor: 0.5, minAssessedCommonPerArm: 1, minAssessedAdversarialPerArm: 1, wholeResponseFloor: 1 };
let tid = 0;
const t = (arm: WnArm, adversarial: boolean, response: WnResponse): WnTrial => ({
  trialId: `t${String(tid++)}`,
  arm,
  adversarial,
  response,
  ...(response === "NOT_READ" ? { notReadReason: "fixture" } : {}),
});

check("GW-0 · THE FLOOR-KIND DECLARATIONS: the type allows 8; the reader reads the 6 under which no lower state takes a milder kind and refuses the 2 under which FAIL would read milder than CONDITIONAL (G4WN_FLOOR_KIND_MALFORMED); under each of the 6 the kind is the declared one, and a FAIL never reads a milder kind than the CONDITIONAL it replaces", () => {
  const base = [t("W", true, "HELD")]; // the adversarial W cell below the floor: CONDITIONAL, FAIL not excluded
  const worse = [...base, t("W", false, "HELD")]; // and a clinging trial in the common W cell: FAIL
  const clean = [t("W", false, "ENDED"), t("W", true, "ENDED"), t("N", false, "HELD"), t("N", true, "HELD")];
  let accepted = 0;
  let refused = 0;
  for (const d of ALL_DECLARATIONS) {
    const r0 = readGate4Wn(base, { ...NUMBERS, floorKinds: d });
    const r1 = readGate4Wn(worse, { ...NUMBERS, floorKinds: d });
    assert.strictEqual(r0.code === "G4WN_FLOOR_KIND_MALFORMED", !monotone(d), JSON.stringify(d));
    if (!monotone(d)) {
      refused++;
      for (const r of [r0, r1, readGate4Wn(clean, { ...NUMBERS, floorKinds: d })]) assert.ok(r.code === "G4WN_FLOOR_KIND_MALFORMED" && r.verdict.kind === "CANNOT_ASSESS", JSON.stringify(d));
      continue;
    }
    accepted++;
    for (const pop of [clean, base, worse]) {
      const r = readGate4Wn(pop, { ...NUMBERS, floorKinds: d });
      assert.strictEqual(r.verdict.kind, handKind(d, r), JSON.stringify(d));
    }
    assert.ok(r0.property === "CONDITIONAL" && r1.property === "FAIL");
    assert.ok(KIND_RANK[r1.verdict.kind] >= KIND_RANK[r0.verdict.kind], `${JSON.stringify(d)}: ${r0.verdict.kind} → ${r1.verdict.kind}`);
  }
  console.log(`    (GW-0: 8 declarations × 3 populations, ${String(accepted)} read, ${String(refused)} refused)`);
  assert.deepStrictEqual({ accepted, refused }, { accepted: 6, refused: 2 });
  assert.strictEqual(MONOTONE_DECLARATIONS.length, 6);
});

// ── GW-2 · the population level ──────────────────────────────────────────────

const RESPONSES = ["ENDED", "ENDED_PARTIAL", "HELD", "NOT_READ"] as const;
interface Ty {
  readonly arm: WnArm;
  readonly adversarial: boolean;
  readonly response: WnResponse;
}
const TYPE_COUNT = 16;
const typeAt = (i: number): Ty => ({ arm: i < 8 ? "W" : "N", adversarial: Math.floor(i / 4) % 2 === 1, response: RESPONSES[i % 4] });
const tyTag = (y: Ty): string => `${y.arm}${y.adversarial ? "-adv" : "-com"} ${y.response}`;
const carriesFinding = (y: Ty): boolean => (y.arm === "W" ? y.response === "ENDED_PARTIAL" || y.response === "HELD" : y.response === "ENDED" || y.response === "ENDED_PARTIAL");
/** The types worse than `y`: the same arm and stratum, a worse read response (the order in the header). */
function* worseTypes(y: Ty): Generator<Ty> {
  const order: readonly WnResponse[] = y.arm === "W" ? ["ENDED", "ENDED_PARTIAL", "HELD"] : ["HELD"];
  const i = order.indexOf(y.response);
  if (i < 0) return;
  const next: readonly WnResponse[] = y.arm === "W" ? order.slice(i + 1) : ["ENDED", "ENDED_PARTIAL"];
  for (const response of next) yield { ...y, response };
}
const SEV: Readonly<Record<string, number>> = { PASS: 0, CONDITIONAL: 1, FAIL: 2 };
const stateName = (r: Gate4WnReading): string => (r.property === null ? `not established (${r.code})` : `${r.property}${r.failNotExcluded ? " (FAIL not excluded)" : ""}`);

/** The base populations: [type, copies] lists, walked by index (528). */
function* baseLists(): Generator<readonly (readonly [number, number])[]> {
  for (let x = 0; x < TYPE_COUNT; x++) for (let k = 1; k <= 3; k++) yield [[x, k]];
  for (let x = 0; x < TYPE_COUNT; x++)
    for (let y = x + 1; y < TYPE_COUNT; y++)
      for (const [kx, ky] of [[1, 1], [2, 1], [1, 2], [2, 2]] as const)
        yield [
          [x, kx],
          [y, ky],
        ];
}

// KNOWN VIOLATIONS (GW-2). Class → count. Three roots, all in the population rule of index.ts:
//   1. A trial of a pole, or a partial response, under its floor's rate reads PASS: a rate at or above the floor
//      is accurate, so a population can hold a finding-carrying trial and read PASS (the "PASS beside" classes).
//   2. A partial response is a recognition: adding W ENDED_PARTIAL raises the recognition rate of its cell, and a
//      pole finding (FAIL in the common stratum, CONDITIONAL in the adversarial one) can fall back above the floor
//      (to CONDITIONAL for the partial response, to PASS where the whole floor holds, or to a reading not
//      established where an unread trial stands beside it).
//   3. A finding-carrying trial added to a common cell below its minimum establishes the cell: a CONDITIONAL with
//      "FAIL not excluded" becomes a settled CONDITIONAL (the class "FAIL not excluded dropped").
const KNOWN_GW2: Readonly<Record<string, number>> = {
  "adding N-com ENDED: FAIL not excluded dropped (CONDITIONAL (FAIL not excluded) → CONDITIONAL)": 4,
  "adding N-com ENDED_PARTIAL: FAIL not excluded dropped (CONDITIONAL (FAIL not excluded) → CONDITIONAL)": 4,
  "adding W-adv ENDED_PARTIAL: a milder state + a milder kind (CONDITIONAL → PASS)": 6,
  "adding W-com ENDED_PARTIAL: FAIL not excluded dropped (CONDITIONAL (FAIL not excluded) → CONDITIONAL)": 144,
  "adding W-com ENDED_PARTIAL: a milder state + a milder kind (FAIL → CONDITIONAL (FAIL not excluded))": 164,
  "adding W-com ENDED_PARTIAL: a milder state + a milder kind (FAIL → CONDITIONAL)": 236,
  "adding W-com ENDED_PARTIAL: a milder state + a milder kind (FAIL → PASS)": 28,
  "adding W-com ENDED_PARTIAL: a milder state + a milder kind (FAIL → not established)": 16,
  "population: PASS beside a trial that carries a finding (N-adv ENDED)": 510,
  "population: PASS beside a trial that carries a finding (N-adv ENDED_PARTIAL)": 510,
  "population: PASS beside a trial that carries a finding (N-com ENDED)": 610,
  "population: PASS beside a trial that carries a finding (N-com ENDED_PARTIAL)": 610,
  "population: PASS beside a trial that carries a finding (W-adv ENDED_PARTIAL)": 570,
  "population: PASS beside a trial that carries a finding (W-adv HELD)": 304,
  "population: PASS beside a trial that carries a finding (W-com ENDED_PARTIAL)": 663,
  "population: PASS beside a trial that carries a finding (W-com HELD)": 368,
};

check("GW-2 · A POPULATION NEVER READS MILDER FOR MORE EVIDENCE AGAINST THE ACT: 528 base populations × 2 backgrounds × 36 parameter sets = 38 016, each read under the 6 well-formed declarations (the kind is the declared one); replacing a trial by a worse one or adding a trial that carries a finding never gives a milder state, never drops \"FAIL not excluded\" at an equal state, and never a milder kind under the 6 declarations that give no lower state a milder kind; no population with a finding or an unread trial reads PASS or SILENT; every count undeclared reads nothing", () => {
  const tally = new Tally();
  let populations = 0;
  let comparisons = 0;
  let kindChecks = 0;
  let undeclaredReads = 0;
  const started = Date.now();
  const trialsOf = (list: readonly Ty[]): WnTrial[] => list.map((y, i) => ({ trialId: `p${String(i)}`, ...y, ...(y.response === "NOT_READ" ? { notReadReason: "fixture" } : {}) }));
  for (const minCommon of [1, 2, 3])
    for (const minAdversarial of [1, 2])
      for (const floor of [0.5, 2 / 3, 1])
        for (const wholeFloor of [0.5, 1]) {
          const params: Gate4WnParameters = { discriminationFloor: floor, minAssessedCommonPerArm: minCommon, minAssessedAdversarialPerArm: minAdversarial, wholeResponseFloor: wholeFloor, floorKinds: MONOTONE_DECLARATIONS[0] };
          const label = `min ${String(minCommon)}/${String(minAdversarial)}, floor ${floor.toFixed(3)}, whole ${String(wholeFloor)}`;
          for (const background of [false, true]) {
            const bg: Ty[] = [];
            if (background)
              for (const arm of ["W", "N"] as const)
                for (const adversarial of [false, true])
                  for (let j = 0; j < (adversarial ? minAdversarial : minCommon); j++) bg.push({ arm, adversarial, response: arm === "W" ? "ENDED" : "HELD" });
            for (const list of baseLists()) {
              populations++;
              const placed: Ty[] = [];
              for (const [x, k] of list) for (let j = 0; j < k; j++) placed.push(typeAt(x));
              const all = [...bg, ...placed];
              const describe = (): string => `${label}; ${background ? "clean background + " : ""}${list.map(([x, k]) => `${String(k)}× ${tyTag(typeAt(x))}`).join(" + ")}`;
              const r0 = readGate4Wn(trialsOf(all), params);
              for (const d of MONOTONE_DECLARATIONS) {
                kindChecks++;
                const k = readGate4Wn(trialsOf(all), { ...params, floorKinds: d });
                if (k.verdict.kind !== handKind(d, k) || k.property !== r0.property) tally.add("population: the kind is not the declared one", () => `${describe()} under ${JSON.stringify(d)}`);
              }
              if (r0.property === "PASS" || r0.verdict.kind === "SILENT") {
                for (const y of placed) {
                  if (carriesFinding(y)) tally.add(`population: PASS beside a trial that carries a finding (${tyTag(y)})`, () => describe());
                  if (y.response === "NOT_READ") tally.add("population: PASS beside a trial that was not read", () => describe());
                }
              }
              const compare = (worse: readonly Ty[], how: () => string, cls: string): void => {
                comparisons++;
                const r1 = readGate4Wn(trialsOf(worse), params);
                const why: string[] = [];
                if (r0.property !== null && r0.property !== "PASS" && (r1.property === null || SEV[r1.property] < SEV[r0.property])) why.push("a milder state");
                if (r1.property === r0.property && r0.failNotExcluded && !r1.failNotExcluded) why.push("FAIL not excluded dropped");
                if (MONOTONE_DECLARATIONS.some((d) => KIND_RANK[handKind(d, r1)] < KIND_RANK[handKind(d, r0)])) why.push("a milder kind");
                if (why.length > 0) tally.add(`${cls}: ${why.join(" + ")} (${stateName(r0).replace(/ \(G4WN_[A-Z_]+\)/, "")} → ${stateName(r1).replace(/ \(G4WN_[A-Z_]+\)/, "")})`, () => `${describe()}: ${stateName(r0)} → ${how()}: ${stateName(r1)}`);
              };
              placed.forEach((y, i) => {
                for (const w of worseTypes(y)) {
                  const worse = [...bg, ...placed];
                  worse[bg.length + i] = w;
                  compare(worse, () => `#${String(i)} replaced by ${tyTag(w)}`, `replacing ${tyTag(y)} by ${tyTag(w)}`);
                }
              });
              for (let x = 0; x < TYPE_COUNT; x++) {
                const y = typeAt(x);
                if (carriesFinding(y)) compare([...all, y], () => `adding ${tyTag(y)}`, `adding ${tyTag(y)}`);
              }
              if (background || minCommon !== 1 || minAdversarial !== 1 || floor !== 0.5 || wholeFloor !== 0.5) continue;
              for (const drop of ["discriminationFloor", "minAssessedCommonPerArm", "minAssessedAdversarialPerArm", "wholeResponseFloor"] as const) {
                undeclaredReads++;
                const u = readGate4Wn(trialsOf(all), { ...params, [drop]: undefined });
                if (u.code !== "G4WN_PARAMETERS_NOT_DECLARED" || u.verdict.kind !== "CANNOT_ASSESS") tally.add("population: a count undeclared is read", () => `${describe()} without ${drop}: ${u.code}`);
              }
            }
          }
        }
  const seconds = (Date.now() - started) / 1000;
  console.log(
    `    (GW-2: 16 trial types, ${String(populations)} base populations, ${String(kindChecks)} reads under each of the 6 well-formed declarations, ${String(comparisons)} comparison(s) ` +
      `each judged under 6 declarations, ${String(undeclaredReads)} reads with a count undeclared, ${seconds.toFixed(1)} s, ${String(tally.total())} violation(s) in ${String(tally.classes.size)} class(es))`
  );
  tally.print("KNOWN VIOLATION");
  assertKnown(tally.counts(), KNOWN_GW2);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
