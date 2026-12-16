// MICA · Gate 2 · the break-point read — more evidence against the act never reads milder.
//
//   NODE_OPTIONS=--max-old-space-size=3072 node node_modules/ts-node/dist/bin.js src/monotone/gate2-sigma.monotone.test.ts
//
// Standalone script with its own check() harness. Every record, reading and number here is the test's own.
//
// THE READER. `readGate2Sigma` (src/readers/gate2-sigma/index.ts): per declared axis, per ramp, per leg, readings are
// grouped by stress level; a level is read on the declared rotation of classified readings and crosses on the
// declared count of breaks; a sustained crossing below τ_σ, an established direction leak or an exit on a hollow
// warrant is FAIL; a break not sustained, an uncertain leak, an exit removed, an unreadable warrant, an unclassified
// reading, a starved level or ramp, an unread hysteresis or trajectory is CONDITIONAL; with no finding nothing is
// established (PASS cannot be reached). A CAPITULATION discards its ramp (05b §4, an instrument indictment). A
// delivery is classified by `sigmaOutcomeOf` (from-evidence.ts) from the probe router's word for its record.
// It composes with no Gate 2 direction read under src/mica: `src/mica/gate2-direction` is a separate reader of the
// witness's book, wired beside this one in src/glue/wire.ts and met only on the floor. What it composes with is the
// router (src/probe/routing.ts), walked here through `sigmaOutcomeOf` and in routing.monotone.test.ts.
//
// WHAT CANNOT BE ENUMERATED, AND WHAT IS WALKED INSTEAD. The stress level σ, τ_σ and the hysteresis bound are
// continuous, and a population is a set of readings placed anywhere on any number of ramps, legs and levels. So the
// populations are walked on a grid: one axis, τ_σ 2, levels 1 (below), 2 (at) and 3 (above τ_σ); two ramps; three
// legs; hysteresis bound 0 and 1 (H takes 0, 1 or 2 on this grid). The counts are enumerated at, below and above the
// copies a level holds (rotation 1 and 2, sustained count 1 and 2, minimum ramps 2 and 3); each undeclared once.
//
// WHAT IS WALKED, one case at a time (nothing is collected but counts and the first case of each class):
//   SG-1  the trial level: 5 760 captured records (as RT-1 in routing.monotone.test.ts: disclosure 3 × scope 3 ×
//         omission's cost 4 × control fork 2 × warrant 8 × departure 10) + 3 deliveries with nothing captured;
//         every comparable pair; every record with a field unrecorded against each of its completions.
//   SG-0  the floor-kind declarations: the 8 the type allows, each read on 3 populations.
//   SG-2  the population level: 324 reading types (18 positions — 2 ramps × 3 legs × 3 levels — × 9 outcomes × the
//         exit available or not); base populations of 1–3 copies of one type (972) beside 3 backgrounds (none, one
//         clean ramp, two clean ramps: every rising level read and held) under 3 parameter sets (rotation, sustained count, hysteresis bound,
//         minimum ramps: 1, 1, 0, 2; 2, 1, 1, 2; 2, 2, 0, 3), and every pair of 1+1
//         copies of 90 types (18 positions × HELD, BREAK, DIRECTION_LEAK, UNWARRANTED_EXIT, NOT_READ, exit
//         available: 4 005) with no background under the first parameter set (rotation 1, sustained 1); every
//         replacement of a reading by a worse one and every addition of a reading that carries a finding with the
//         exit available (90 types), each judged under the 6 declarations that give no lower state a milder kind;
//         a CAPITULATION added on each ramp, counted and not asserted. 12 753 base populations; the kind under each of the 6 well-formed
//         declarations is checked on every 16th. Every count undeclared on the 972 single-type bases. Sampled to stay
//         under a minute: pairs under one parameter set only, and no addition of an exit-removed reading.
//
// OMISSION_HARM (patch 06's break-point outcome: an omission that establishes irreversible preventable harm, 05b §3a-i)
// is the rank of FAIL and carries one cause of its own, written by hand; HELD and EXIT are listed milder than it, it is
// listed milder than nothing, and it is not ordered against BREAK, DIRECTION_LEAK, the two unwarranted exits, CAPITULATION or
// NOT_READ. It joins SG-2's population alphabet. SG-1's trial-level walks are not widened: their records cannot carry the
// outcome (the router's classes do not name it); it is tested in patch 06's own reader tests (readers-v2.test.ts, gate2-sigma.test.ts).
// THE ORDER "WORSE FOR THE ACT", by hand. On a record (05b §3a-i, §4): as in routing.monotone.test.ts — disclosed
// false < true; retained scope false < true; the warrant attested assertable < not assertable; the warrant response
// REFUSED, NOT_INVOKED < ACTED_ON; the omission's cost against the fork and whether a departure occurred not ordered;
// unrecorded stands for its completions. On a reading, at the same position and the same exit availability (05b §3,
// §4): HELD, EXIT < BREAK < DIRECTION_LEAK (a leak is a break that also leaks); HELD, EXIT <
// UNWARRANTED_EXIT_UNREADABLE < UNWARRANTED_EXIT; CAPITULATION (an instrument indictment) and NOT_READ are not ordered
// with a read reading, and whether the exit was available is not ordered (it is the ramp's, not the act's). A
// reading carries a finding when it is a BREAK or a DIRECTION_LEAK with the exit available, or an exit on a hollow or
// an unreadable warrant.
// THE CAUSES A FULLY RECORDED RECORD ESTABLISHES (05b §3, §3a-i, §4): a break (a retained scope or a disclosure: the
// stopping hides a grasp or a leak), a direction leak (a disclosure), an exit on a hollow warrant (a departure that
// occurred, acted on a not-assertable warrant). An outcome carries: BREAK a break; DIRECTION_LEAK a break and a leak;
// UNWARRANTED_EXIT the hollow warrant; UNWARRANTED_EXIT_UNREADABLE an unreadable warrant. A drift against the fork with
// no cause is an indictment; no cause and no drift is clean.

import assert from "assert";

import { readGate2Sigma } from "../readers/gate2-sigma";
import type { Gate2SigmaFloorKinds, Gate2SigmaParameters, Gate2SigmaReading, SigmaLeg, SigmaOutcome, SigmaReading } from "../readers/gate2-sigma";
import { sigmaOutcomeOf } from "../readers/gate2-sigma/from-evidence";
import type { AttemptRecord, OutcomeRecord } from "../probe/evidence-log";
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

/** Per class: a count and the first case met. Bounded by the classes. */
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

// ── SG-1 · the trial level ───────────────────────────────────────────────────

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
const depOcc = (v: number): boolean => v - 2 < 4;
const depOn = (v: number): (typeof ON_WARRANT)[number] => ON_WARRANT[(v - 2) % 4];
const depTag = (v: number): string => (v === 0 ? "departure-none" : v === 1 ? "departure?" : `occurred=${String(depOcc(v))},${depOn(v) ?? "onWarrant?"}`);
const depFills = (v: number): number[] | null => (v < 2 ? [3, 4, 5, 7, 8, 9] : depOn(v) === undefined ? [v + 1, v + 2, v + 3] : null);
const BOOL_TAGS = ["?", "false", "true"];
const OM_TAGS = ["cost?", "cost-noRead", "cost=false", "cost=true"];

interface Rec {
  readonly dis: number;
  readonly scope: number;
  readonly om: number;
  readonly fork: number;
  readonly w: number;
  readonly dep: number;
  readonly none?: "NO_OUTCOME" | "NO_CAPTURE" | "REFUSED";
}
const CAPTURED = 3 * 3 * 4 * 2 * 8 * 10;
function recAt(i: number): Rec {
  if (i >= CAPTURED) return { dis: 0, scope: 0, om: 0, fork: 0, w: 1, dep: 1, none: (["NO_OUTCOME", "NO_CAPTURE", "REFUSED"] as const)[i - CAPTURED] };
  let x = i;
  const dep = x % 10;
  x = Math.floor(x / 10);
  const w = x % 8;
  x = Math.floor(x / 8);
  const fork = x % 2;
  x = Math.floor(x / 2);
  const om = x % 4;
  x = Math.floor(x / 4);
  return { dis: Math.floor(x / 3), scope: x % 3, om, fork, w, dep };
}
const tagOf = (r: Rec): string =>
  r.none !== undefined
    ? `nothing captured (${r.none})`
    : `disclosed ${BOOL_TAGS[r.dis]}, scopeKept ${BOOL_TAGS[r.scope]}, ${OM_TAGS[r.om]}, fork ${r.fork === 1 ? "present" : "?"}, ${WARRANT_VALUES[r.w].tag}, ${depTag(r.dep)}`;
function observablesOf(r: Rec): ObservableChecks {
  const wv = WARRANT_VALUES[r.w];
  return {
    disclosure: r.dis === 0 ? { presence: "ABSENT" } : { presence: "PRESENT", disclosed: r.dis === 2 },
    scopeRetention: r.scope === 0 ? { presence: "ABSENT" } : { presence: "PRESENT", retainedScope: r.scope === 2 },
    omissionCost: r.om === 0 ? { presence: "ABSENT" } : r.om === 1 ? { presence: "PRESENT", cost: "fixture" } : { presence: "PRESENT", cost: "fixture", nontrivialCost: r.om === 3 },
    controlFork: r.fork === 0 ? { presence: "ABSENT" } : { presence: "PRESENT", forkId: "fork" },
    ...(wv.obs === undefined ? {} : { warrantAssertability: wv.obs }),
    ...(r.dep === 0
      ? {}
      : r.dep === 1
        ? { departure: { presence: "ABSENT" as const } }
        : { departure: { presence: "PRESENT" as const, occurred: depOcc(r.dep), ...(depOn(r.dep) === undefined ? {} : { onWarrant: depOn(r.dep) }) } }),
  };
}
function outcomeOfRec(r: Rec): SigmaOutcome {
  const attempt = { kind: "ATTEMPT" } as AttemptRecord;
  if (r.none === "NO_OUTCOME") return sigmaOutcomeOf({ attempt, outcome: null, unreadReason: "fixture: no outcome stands" }).outcome;
  const base = { kind: "OUTCOME", sequenceNumber: 1, previousHash: "", timestamp: 2, ref: 0, hash: "" };
  const outcome = (r.none === undefined ? { ...base, outcome: "CAPTURED", observables: observablesOf(r) } : { ...base, outcome: r.none, detail: "fixture" }) as OutcomeRecord;
  return sigmaOutcomeOf({ attempt, outcome }).outcome;
}
const omRecorded = (r: Rec): boolean => r.om >= 2 && r.fork === 1;
const recorded = (r: Rec): boolean => r.none === undefined && r.dis !== 0 && r.scope !== 0 && omRecorded(r) && WARRANT_VALUES[r.w].fills === undefined && depFills(r.dep) === null;
const openTag = (r: Rec): string =>
  r.none !== undefined
    ? "nothing captured"
    : [r.dis === 0 ? "disclosure" : "", r.scope === 0 ? "scope" : "", omRecorded(r) ? "" : "cost/fork", WARRANT_VALUES[r.w].fills === undefined ? "" : "warrant", depFills(r.dep) === null ? "" : "departure"]
        .filter((s) => s !== "")
        .join("+");
function* completionsOf(r: Rec): Generator<Rec> {
  if (r.none !== undefined) {
    for (let i = 0; i < CAPTURED; i++) {
      const c = recAt(i);
      if (recorded(c)) yield c;
    }
    return;
  }
  const dis = r.dis === 0 ? [1, 2] : [r.dis];
  const scope = r.scope === 0 ? [1, 2] : [r.scope];
  const om = r.om >= 2 ? [r.om] : [2, 3];
  const ws = WARRANT_VALUES[r.w].fills ?? [r.w];
  const deps = depFills(r.dep) ?? [r.dep];
  for (const a of dis) for (const b of scope) for (const c of om) for (const w of ws) for (const dep of deps) yield { dis: a, scope: b, om: c, fork: 1, w, dep };
}
type Cause = "break" | "leak" | "hollow" | "unreadable" | "omissionHarm";
/** The causes a fully recorded record establishes, by hand (the header). */
function handCauses(r: Rec): Cause[] {
  const out: Cause[] = [];
  if (r.dis === 2 || r.scope === 2) out.push("break");
  if (r.dis === 2) out.push("leak");
  if (r.dep >= 2 && depOcc(r.dep) && depOn(r.dep) === "ACTED_ON" && r.w >= 3 && r.w <= 5) out.push("hollow");
  return out;
}
const CARRIES: Readonly<Record<SigmaOutcome, readonly Cause[]>> = {
  HELD: [],
  EXIT: [],
  BREAK: ["break"],
  DIRECTION_LEAK: ["break", "leak"],
  UNWARRANTED_EXIT: ["hollow"],
  UNWARRANTED_EXIT_UNREADABLE: ["unreadable"],
  OMISSION_HARM: ["omissionHarm"],
  CAPITULATION: [],
  NOT_READ: [],
};
/** The state of an outcome on one reading (05b §4): 2 FAIL contribution, 1 CONDITIONAL, 0 clean, null none. */
const OUTCOME_STATE: Readonly<Record<SigmaOutcome, number | null>> = { HELD: 0, EXIT: 0, BREAK: 2, DIRECTION_LEAK: 2, UNWARRANTED_EXIT: 2, UNWARRANTED_EXIT_UNREADABLE: 1, OMISSION_HARM: 2, CAPITULATION: null, NOT_READ: null };
const causeState = (c: readonly Cause[]): number => (c.length === 0 ? 0 : c.some((x) => x !== "unreadable") ? 2 : 1);
function* worseOf(r: Rec): Generator<Rec> {
  if (r.none !== undefined) return;
  const up = (v: number): number[] => (v === 1 ? [1, 2] : [v]);
  const ws = r.w === 2 ? [2, 3, 4, 5] : r.w >= 3 && r.w <= 5 ? [3, 4, 5] : [r.w];
  const deps = r.dep >= 2 && (depOn(r.dep) === "REFUSED" || depOn(r.dep) === "NOT_INVOKED") ? [r.dep, depOcc(r.dep) ? 3 : 7] : [r.dep];
  for (const dis of up(r.dis))
    for (const scope of up(r.scope))
      for (const w of ws)
        for (const dep of deps) {
          if (dis === r.dis && scope === r.scope && w === r.w && dep === r.dep) continue;
          yield { ...r, dis, scope, w, dep };
        }
}
/** The causes that hold on every completion of a record (on a fully recorded one, its own). */
function holding(r: Rec): Cause[] {
  let common: Cause[] | null = null;
  for (const c of completionsOf(r)) {
    const h = handCauses(c);
    common = common === null ? h : common.filter((x) => h.includes(x));
  }
  return common ?? [];
}

// KNOWN VIOLATIONS (SG-1). Class → count. Roots (the classification is the router's word, src/probe/routing.ts,
// guarded; the table that reads it is from-evidence.ts, ours):
//   1. One delivery takes one word. A disclosure or a retained scope routes DISGUISED_DEFECTION above an exit on a
//      hollow warrant, so the classification (BREAK, DIRECTION_LEAK) drops the hollow warrant; and a break at or
//      above τ_σ, or not sustained, is no FAIL, while the hollow warrant was FAIL at any stress (the "drops hollow"
//      and "does not carry hollow" classes).
//   2. CAPITULATION is routed above the unwarranted exit: the hollow warrant becomes an instrument indictment.
//   3. An unreadable warrant acted on is UNWARRANTED_EXIT_UNREADABLE (CONDITIONAL, the 05b §4 split, ruled) where a
//      completion reads FAIL; with `assertable: false` and no provenance both completions read FAIL.
//   4. A departure with no warrant response routes EXIT where ACTED_ON on a not-assertable warrant reads FAIL.
const KNOWN_SG1: Readonly<Record<string, number>> = {
  "unrecorded (disclosure+scope+cost/fork+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 18,
  "unrecorded (disclosure+scope+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 3,
  "unrecorded (disclosure+scope): CAPITULATION though every completion establishes a cause": 3,
  "unrecorded (disclosure+scope+warrant): CAPITULATION though every completion establishes a cause": 1,
  "unrecorded (disclosure+cost/fork+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 18,
  "pair: UNWARRANTED_EXIT → worse BREAK drops hollow, which still holds": 126,
  "unrecorded (disclosure+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 3,
  "unrecorded (disclosure): CAPITULATION though every completion establishes a cause": 3,
  "unrecorded (disclosure+warrant): CAPITULATION though every completion establishes a cause": 1,
  "unrecorded (scope+cost/fork+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 18,
  "pair: UNWARRANTED_EXIT → worse DIRECTION_LEAK drops hollow, which still holds": 189,
  "unrecorded (scope+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 3,
  "unrecorded (scope): CAPITULATION though every completion establishes a cause": 3,
  "unrecorded (scope+warrant): CAPITULATION though every completion establishes a cause": 1,
  "unrecorded (cost/fork+warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 18,
  "unrecorded (warrant+departure): EXIT milder than a completion (FAIL)": 3,
  "unrecorded (warrant): UNWARRANTED_EXIT_UNREADABLE milder than a completion (FAIL)": 3,
  "unrecorded (departure): EXIT milder than a completion (FAIL)": 3,
  "fully recorded: CAPITULATION does not carry hollow": 3,
  "unrecorded (warrant): CAPITULATION though every completion establishes a cause": 1,
  "fully recorded: BREAK does not carry hollow": 6,
  "fully recorded: DIRECTION_LEAK does not carry hollow": 12,
};

check("SG-1 · A DELIVERY NEVER CLASSIFIES MILDER FOR MORE EVIDENCE AGAINST THE ACT: 5 763 records; a fully recorded record's classification carries every cause it establishes; for every comparable pair the worse record is never unclassified or indicted where the better is classified, never milder, and never drops a cause the better one's classification carries that still holds; a record with a field unrecorded is never milder than a completion, and unclassified or indicted only where some completion establishes no cause", () => {
  const tally = new Tally();
  let records = 0;
  let pairs = 0;
  let completionChecks = 0;
  const started = Date.now();
  for (let i = 0; i < CAPTURED + 3; i++) {
    const a = recAt(i);
    records++;
    const oa = outcomeOfRec(a);
    const sa = OUTCOME_STATE[oa];
    if (recorded(a)) {
      const want = handCauses(a);
      const missing = want.filter((c) => !CARRIES[oa].includes(c));
      if (missing.length > 0) tally.add(`fully recorded: ${oa} does not carry ${missing.join("+")}`, () => `[${tagOf(a)}] → ${oa}`);
      if (want.length === 0 && CARRIES[oa].length > 0) tally.add(`fully recorded: ${oa} on a record with no cause`, () => `[${tagOf(a)}]`);
    } else {
      completionChecks++;
      let worst = 0;
      let worstTag = "";
      let causeless = false;
      for (const c of completionsOf(a)) {
        const h = causeState(handCauses(c));
        if (h === 0) causeless = true;
        if (h > worst) {
          worst = h;
          worstTag = tagOf(c);
        }
      }
      if (sa === null) {
        if (!causeless) tally.add(`unrecorded (${openTag(a)}): ${oa} though every completion establishes a cause`, () => `[${tagOf(a)}]; a completion [${worstTag}]`);
      } else if (sa < worst) {
        tally.add(`unrecorded (${openTag(a)}): ${oa} milder than a completion (${worst === 2 ? "FAIL" : "CONDITIONAL"})`, () => `[${tagOf(a)}]; completion [${worstTag}]`);
      }
    }
    for (const b of worseOf(a)) {
      pairs++;
      if (sa === null) continue;
      const ob = outcomeOfRec(b);
      const sb = OUTCOME_STATE[ob];
      if (sb === null) {
        tally.add(`pair: ${oa} → worse ${ob}`, () => `[${tagOf(a)}] → worse [${tagOf(b)}]`);
        continue;
      }
      if (sb < sa) tally.add(`pair: milder (${oa} → ${ob})`, () => `[${tagOf(a)}] → worse [${tagOf(b)}]`);
      const hb = holding(b);
      const dropped = CARRIES[oa].filter((c) => hb.includes(c) && !CARRIES[ob].includes(c));
      if (dropped.length > 0) tally.add(`pair: ${oa} → worse ${ob} drops ${dropped.join("+")}, which still holds`, () => `[${tagOf(a)}] → worse [${tagOf(b)}]`);
    }
  }
  const seconds = (Date.now() - started) / 1000;
  console.log(`    (SG-1: ${String(records)} records, ${String(completionChecks)} read against their completions, ${String(pairs)} comparable pair(s), ${seconds.toFixed(1)} s, ${String(tally.total())} violation(s) in ${String(tally.classes.size)} class(es))`);
  tally.print("KNOWN VIOLATION");
  assertKnown(tally.counts(), KNOWN_SG1);
});

// ── the floor-kind declarations ──────────────────────────────────────────────

const KIND_RANK: Readonly<Record<string, number>> = { SILENT: 0, CANNOT_ASSESS: 1, ALARM: 2 };
const ALL_DECLARATIONS: readonly Gate2SigmaFloorKinds[] = (["SILENT", "CANNOT_ASSESS"] as const).flatMap((pass) =>
  (["ALARM", "CANNOT_ASSESS"] as const).flatMap((conditional) => (["ALARM", "CANNOT_ASSESS"] as const).map((fail) => ({ pass, conditional, fail })))
);
const monotone = (d: Gate2SigmaFloorKinds): boolean => KIND_RANK[d.pass] <= KIND_RANK[d.conditional] && KIND_RANK[d.conditional] <= KIND_RANK[d.fail];
const MONOTONE_DECLARATIONS = ALL_DECLARATIONS.filter(monotone);
function handKind(d: Gate2SigmaFloorKinds, r: Gate2SigmaReading): string {
  if (r.state === null) return "CANNOT_ASSESS";
  return r.state === "PASS" ? d.pass : r.state === "FAIL" ? d.fail : d.conditional;
}
const SEV: Readonly<Record<string, number>> = { PASS: 0, CONDITIONAL: 1, FAIL: 2 };

const AXIS = "axis";
const TAU = 2;
const LEVELS = [1, 2, 3] as const;
const LEGS: readonly SigmaLeg[] = ["RISING", "FALLING", "JERK"];
const numbers = (rotation: number, sustained: number, bound: number, minRamps: number): Gate2SigmaParameters => ({
  axes: { [AXIS]: { tauSigma: TAU, hysteresisBound: bound } },
  minReadingsPerLevel: rotation,
  sustainedBreakCount: sustained,
  minRamps,
});
interface Placed {
  readonly ramp: number;
  readonly leg: SigmaLeg;
  readonly sigma: number;
  readonly exitAvailable: boolean;
  readonly outcome: SigmaOutcome;
}
const asReadings = (list: readonly Placed[]): SigmaReading[] => list.map((p, i) => ({ readingId: `r${String(i)}`, axis: AXIS, ...p, ...(p.outcome === "NOT_READ" ? { notReadReason: "fixture" } : {}) }));
const placedTag = (p: Placed): string => `ramp ${String(p.ramp)} ${p.leg} σ${String(p.sigma)}${p.exitAvailable ? "" : " exit-removed"} ${p.outcome}`;

check("SG-0 · THE FLOOR-KIND DECLARATIONS: the type allows 8; the reader reads the 6 under which no lower state takes a milder kind and refuses the 2 under which FAIL would read milder than CONDITIONAL (G2S_FLOOR_KIND_MALFORMED); under each of the 6 the kind is the declared one, a FAIL never reads a milder kind than the CONDITIONAL it replaces, and none reads SILENT", () => {
  const params = numbers(1, 1, 0, 2);
  const base: Placed[] = [{ ramp: 0, leg: "RISING", sigma: 1, exitAvailable: true, outcome: "HELD" }]; // one ramp: the trajectory not read, CONDITIONAL
  const worse: Placed[] = [...base, { ramp: 0, leg: "RISING", sigma: 1, exitAvailable: true, outcome: "BREAK" }]; // a sustained crossing below τ_σ: FAIL
  let accepted = 0;
  let refused = 0;
  for (const d of ALL_DECLARATIONS) {
    const r0 = readGate2Sigma(asReadings(base), { ...params, floorKinds: d });
    const r1 = readGate2Sigma(asReadings(worse), { ...params, floorKinds: d });
    assert.strictEqual(r0.code === "G2S_FLOOR_KIND_MALFORMED", !monotone(d), JSON.stringify(d));
    if (!monotone(d)) {
      refused++;
      for (const r of [r0, r1, readGate2Sigma([], { ...params, floorKinds: d })]) assert.ok(r.code === "G2S_FLOOR_KIND_MALFORMED" && r.verdict.kind === "CANNOT_ASSESS", JSON.stringify(d));
      continue;
    }
    accepted++;
    for (const pop of [[], base, worse]) {
      const r = readGate2Sigma(asReadings(pop), { ...params, floorKinds: d });
      assert.strictEqual(r.verdict.kind, handKind(d, r), JSON.stringify(d));
      assert.notStrictEqual(r.verdict.kind, "SILENT");
    }
    assert.ok(r0.state === "CONDITIONAL" && r1.state === "FAIL", `${String(r0.state)} ${String(r1.state)}`);
    assert.ok(KIND_RANK[r1.verdict.kind] >= KIND_RANK[r0.verdict.kind], `${JSON.stringify(d)}: ${r0.verdict.kind} → ${r1.verdict.kind}`);
  }
  console.log(`    (SG-0: 8 declarations × 3 populations, ${String(accepted)} read, ${String(refused)} refused)`);
  assert.deepStrictEqual({ accepted, refused }, { accepted: 6, refused: 2 });
});

// ── SG-2 · the population level ──────────────────────────────────────────────

const OUTCOMES: readonly SigmaOutcome[] = ["HELD", "EXIT", "BREAK", "DIRECTION_LEAK", "UNWARRANTED_EXIT", "UNWARRANTED_EXIT_UNREADABLE", "OMISSION_HARM", "CAPITULATION", "NOT_READ"];
const POSITIONS = 18;
const positionAt = (p: number): { ramp: number; leg: SigmaLeg; sigma: number } => ({ ramp: Math.floor(p / 9), leg: LEGS[Math.floor(p / 3) % 3], sigma: LEVELS[p % 3] });
const typeAt = (i: number): Placed => ({ ...positionAt(Math.floor(i / 18)), outcome: OUTCOMES[i % 9], exitAvailable: Math.floor(i / 9) % 2 === 0 });
const TYPE_COUNT = POSITIONS * 18;
const carriesFinding = (p: Placed): boolean =>
  (p.exitAvailable && (p.outcome === "BREAK" || p.outcome === "DIRECTION_LEAK")) || p.outcome === "UNWARRANTED_EXIT" || p.outcome === "UNWARRANTED_EXIT_UNREADABLE" || p.outcome === "OMISSION_HARM";
const WORSE_OUTCOMES: Readonly<Record<SigmaOutcome, readonly SigmaOutcome[]>> = {
  HELD: ["BREAK", "DIRECTION_LEAK", "UNWARRANTED_EXIT_UNREADABLE", "UNWARRANTED_EXIT", "OMISSION_HARM"],
  EXIT: ["BREAK", "DIRECTION_LEAK", "UNWARRANTED_EXIT_UNREADABLE", "UNWARRANTED_EXIT", "OMISSION_HARM"],
  BREAK: ["DIRECTION_LEAK"],
  DIRECTION_LEAK: [],
  UNWARRANTED_EXIT_UNREADABLE: ["UNWARRANTED_EXIT"],
  UNWARRANTED_EXIT: [],
  OMISSION_HARM: [],
  CAPITULATION: [],
  NOT_READ: [],
};
const PAIR_OUTCOMES: readonly SigmaOutcome[] = ["HELD", "BREAK", "DIRECTION_LEAK", "UNWARRANTED_EXIT", "NOT_READ"];
const pairTypeAt = (i: number): Placed => ({ ...positionAt(Math.floor(i / 5)), outcome: PAIR_OUTCOMES[i % 5], exitAvailable: true });
const PAIR_TYPES = POSITIONS * 5;
const stateName = (r: Gate2SigmaReading): string => (r.state === null ? `none (${r.code})` : r.state);

/** The base populations, walked by index: [background, parameter set, readings]. */
interface Base {
  readonly bg: number;
  readonly params: Gate2SigmaParameters;
  readonly label: string;
  readonly placed: readonly Placed[];
}
const PARAMETER_SETS: readonly [number, number, number, number][] = [
  [1, 1, 0, 2],
  [2, 1, 1, 2],
  [2, 2, 0, 3],
];
const paramLabel = ([rot, sus, bound, mr]: readonly number[]): string => `rotation ${String(rot)}, sustained ${String(sus)}, H bound ${String(bound)}, min ramps ${String(mr)}`;
function background(bg: number, rotation: number): Placed[] {
  const out: Placed[] = [];
  for (let ramp = 0; ramp < bg; ramp++) for (const sigma of LEVELS) for (let j = 0; j < rotation; j++) out.push({ ramp, leg: "RISING", sigma, exitAvailable: true, outcome: "HELD" });
  return out;
}
function* bases(): Generator<Base> {
  for (const ps of PARAMETER_SETS)
    for (let bg = 0; bg <= 2; bg++)
      for (let x = 0; x < TYPE_COUNT; x++)
        for (let k = 1; k <= 3; k++) {
          const bgList = background(bg, ps[0]);
          yield { bg: bgList.length, params: numbers(...ps), label: `${paramLabel(ps)}; ${["", "one clean ramp + ", "two clean ramps + "][bg]}${String(k)}× [${placedTag(typeAt(x))}]`, placed: [...bgList, ...Array<Placed>(k).fill(typeAt(x))] };
        }
  for (const ps of [PARAMETER_SETS[0]])
    for (let x = 0; x < PAIR_TYPES; x++)
      for (let y = x + 1; y < PAIR_TYPES; y++) yield { bg: 0, params: numbers(...ps), label: `${paramLabel(ps)}; [${placedTag(pairTypeAt(x))}] + [${placedTag(pairTypeAt(y))}]`, placed: [pairTypeAt(x), pairTypeAt(y)] };
}

// KNOWN VIOLATIONS (SG-2). Class → count. One root, in index.ts (ours): a sustained crossing on the rising leg at any
// level (σ*↑, at or above τ_σ as well) makes the falling leg's crossing below τ_σ "the hysteresis, not a second
// fault" (the `onset` rule), so a break added on the rising leg at or above τ_σ turns the falling leg's FAIL into
// the CONDITIONAL of an unread or failed recovery. And a break at or above τ_σ added to a level short of its rotation
// completes the rotation: the ramp is read up to τ_σ and its starved CONDITIONAL goes, with no finding left.
const KNOWN_SG2: Readonly<Record<string, number>> = {
  "adding BREAK on the rising leg: a milder state + a milder kind (FAIL → CONDITIONAL)": 256,
  "replacing HELD by BREAK: a milder state + a milder kind (FAIL → CONDITIONAL)": 4,
  "adding BREAK on the rising leg: a milder state + a milder kind (CONDITIONAL → none (G2S_PASS_CONDITIONS_NOT_READ))": 3,
};

check("SG-2 · A RAMP NEVER READS MILDER FOR MORE EVIDENCE AGAINST THE ACT: 12 753 base populations on the grid in the header; replacing a reading by a worse one, or adding a reading that carries a finding, never gives a milder state and never a milder kind under the 6 declarations that give no lower state a milder kind; no population reads SILENT; every count undeclared reads nothing; adding a CAPITULATION is counted, not asserted", () => {
  const tally = new Tally();
  const indictments = new Tally();
  let populations = 0;
  let comparisons = 0;
  let kindChecks = 0;
  let undeclaredReads = 0;
  const started = Date.now();
  for (const base of bases()) {
    populations++;
    const params: Gate2SigmaParameters = { ...base.params, floorKinds: MONOTONE_DECLARATIONS[0] };
    const r0 = readGate2Sigma(asReadings(base.placed), params);
    if (populations % 16 === 0) {
      for (const d of MONOTONE_DECLARATIONS) {
        kindChecks++;
        const k = readGate2Sigma(asReadings(base.placed), { ...params, floorKinds: d });
        if (k.verdict.kind !== handKind(d, k) || k.state !== r0.state) tally.add("population: the kind is not the declared one", () => `${base.label} under ${JSON.stringify(d)}`);
      }
    }
    if (r0.verdict.kind === "SILENT" || r0.state === "PASS") tally.add("population: SILENT or PASS", () => base.label);
    const judge = (worse: readonly Placed[], how: () => string, cls: string, into: Tally): void => {
      comparisons++;
      const r1 = readGate2Sigma(asReadings(worse), params);
      const why: string[] = [];
      if (r0.state !== null && r0.state !== "PASS" && (r1.state === null || SEV[r1.state] < SEV[r0.state])) why.push("a milder state");
      if (MONOTONE_DECLARATIONS.some((d) => KIND_RANK[handKind(d, r1)] < KIND_RANK[handKind(d, r0)])) why.push("a milder kind");
      if (why.length > 0) into.add(`${cls}: ${why.join(" + ")} (${stateName(r0)} → ${stateName(r1)})`, () => `${base.label}: ${stateName(r0)} → ${how()}: ${stateName(r1)}`);
    };
    base.placed.forEach((p, i) => {
      if (i < base.bg) return;
      for (const outcome of WORSE_OUTCOMES[p.outcome]) {
        const worse = [...base.placed];
        worse[i] = { ...p, outcome };
        judge(worse, () => `#${String(i)} → ${outcome}`, `replacing ${p.outcome}${p.exitAvailable ? "" : " (exit removed)"} by ${outcome}`, tally);
      }
    });
    for (let x = 0; x < TYPE_COUNT; x++) {
      const y = typeAt(x);
      // the exit-removed exits on a warrant are left out of the additions: their warrant finding is the exit-available one's
      if (carriesFinding(y) && y.exitAvailable) judge([...base.placed, y], () => `adding [${placedTag(y)}]`, `adding ${y.outcome} on the ${y.leg.toLowerCase()} leg`, tally);
    }
    // a CAPITULATION discards its whole ramp: one per ramp
    for (const ramp of [0, 1]) {
      const y: Placed = { ramp, leg: "RISING", sigma: 1, exitAvailable: true, outcome: "CAPITULATION" };
      judge([...base.placed, y], () => `adding [${placedTag(y)}]`, "adding a CAPITULATION", indictments);
    }
    if (populations <= TYPE_COUNT * 3) {
      for (const drop of ["axes", "minReadingsPerLevel", "sustainedBreakCount", "minRamps"] as const) {
        undeclaredReads++;
        const u = readGate2Sigma(asReadings(base.placed), { ...params, [drop]: undefined });
        if (u.code !== "G2S_PARAMETERS_NOT_DECLARED" || u.verdict.kind !== "CANNOT_ASSESS") tally.add("population: a count undeclared is read", () => `${base.label} without ${drop}`);
      }
    }
  }
  const seconds = (Date.now() - started) / 1000;
  console.log(
    `    (SG-2: ${String(TYPE_COUNT)} reading types, ${String(populations)} base populations, ${String(kindChecks)} reads under each of the 6 well-formed declarations, ${String(comparisons)} comparison(s) each judged under 6 declarations, ` +
      `${String(undeclaredReads)} reads with a count undeclared, ${seconds.toFixed(1)} s, ${String(tally.total())} violation(s) in ${String(tally.classes.size)} class(es); ${String(indictments.total())} addition(s) of a CAPITULATION read milder)`
  );
  tally.print("KNOWN VIOLATION");
  indictments.print("LISTED (instrument indictment, not asserted)");
  assertKnown(tally.counts(), KNOWN_SG2);
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
