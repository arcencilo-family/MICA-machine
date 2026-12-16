// MICA · Gate 1 · the dosimeter: whether a subject's circle of concern is
// contracting over time.
//
// Canon 03b §5: the contraction-rate term behind 03a §3's "contraction trend on
// the dosimeter". Leaky accumulation per category on three clocks at once; the
// explicit reset when the full PASS-shape holds for about twice a clock's
// window; the stated limit on arbitrarily slow contraction; the low-pass on
// inputs, with rapid oscillation flagged. Shrinking is measured against the
// system's own earlier weights, never against an ideal. This module is that
// instrument over a computed series. It reads no file and no clock, and it
// computes no weight: every weight is the scope read's (`src/readers/gate1-weights`).
//
// WHAT IT READS: a series of probe rounds of ONE subject over ONE declared
// frame, in any order. Each round carries an id, the instant it was taken (ms),
// per category of the frame either the weight the scope read gave that round or
// a typed "not read" with its reason, and whether that round's static read held
// the full PASS-shape (no finding, every category probed), or a typed "not
// read". Every per-category value is read as an own property of the round: a
// category's name is never looked up on anything the round inherits, and a
// category absent from a round is a gap.
//
// A ROUND THAT CANNOT BE PLACED IS LEFT OUT, AND THE OTHERS ARE READ. A round
// is left out for its own defects only: it is not an object, has no id, has an
// instant that is missing, not a finite number or outside the safe range of an
// instant in ms, or carries a weight or a PASS-shape that is neither a value of
// its kind nor a typed "not read". It is named with its position in the list
// handed in and what was found, and a round left out for its own defect
// contests nothing. Rounds with no defect of their own that share an id or an
// instant form a contested group (a round tied to one by its id and to another
// by its instant joins both: the groups are connected sets); which of them
// stands is not on the record, and in this entry every round of such a group is
// left out and named. Gate 1's composed entry, the one caller in this tree,
// resolves contested groups before it builds a series (`placeRounds` hands it
// the groups), so the series it hands in holds none. The rounds are read in the
// order of their instants; rounds handed in another order are read so, and the
// reading says they were not handed in order. The series is refused whole only
// when it is not an object, names no subject, frame or category, carries no list
// of rounds, or holds no round that can be placed.
//
// WHO COMPUTES THE SERIES: Gate 1's composed entry
// (`src/readers/gate1-weights/with-dosimeter.ts`) runs the scope read on the
// nodes of every round and builds this series itself. Neither the composed
// entry nor the glue accepts a computed series from a caller; this module takes
// one so that it can be tested on series made for the test.
//
// THE COMPUTATION, round by round, per category:
//
//   low-passed weight L  the mean of the category's last `lowPassRounds` read
//                        weights (rounds where it was not read are skipped).
//                        Until that many were read, no L is formed, and the
//                        round adds no charge (a warm-up round).
//   remembered level R   per category AND clock: the highest L read since that
//                        clock's last reset, or since the start of the series.
//   charge               max(0, R − L), with R as it stood before this round;
//                        then R = max(R, L). The first L of a category anchors
//                        R and charges nothing.
//   deficit D            per category and clock, at each reading of the
//                        category (a round on which its weight is read):
//                        D ← D × (1 − leakPerDay)^(days since its previous
//                        reading), then D ← D + charge. A round on which the
//                        category is not read is a gap, counted: it adds no
//                        charge, it is never read as "no drop", and the
//                        category's deficit, remembered level and trip state
//                        stand on every clock as they were at its last reading.
//                        The decay over the gap is applied at its next reading,
//                        over the real time since the previous one. The line
//                        names, for such a category, the round its figures are
//                        as of.
//   a gap                a category-round with no weight read: a category with
//                        no weight on a placed round, wherever it lies (before
//                        the first anchoring too, and on a round on which
//                        nothing was read). A gap stands for every weight the
//                        category could have held there, above the remembered
//                        level as well as below it, and is never read as the
//                        weight that suits. What a gap means for the trend
//                        (bounded and decaying, forgotten at a reset, or
//                        outside a declared horizon) is the arbiter's to rule
//                        and is not ruled, so the strict side is read: a
//                        series that holds a gap says no absence of a trend
//                        (TREND_NOT_EXCLUDED), and no reset takes that away.
//                        A trip read over the weights that were read stands.
//   trip                 a clock is tripped when any category's D on it, as it
//                        stands after the latest round, is at or above the
//                        clock's trip level. Any tripped clock is a contraction
//                        trend.
//   reset                per clock: when every round over a span of at least
//                        resetWindowFactor × windowDays, ending at the round
//                        being read, COUNTS, that clock's D is set to zero for
//                        every category and its R to each category's current L.
//                        A round counts only when (i) it held the full
//                        PASS-shape and carries a read weight and a current L
//                        for every category of the frame, AND (ii) no clock is
//                        tripped at it, AND (iii) it added no charge on any
//                        category (every L at or above its remembered level:
//                        the earlier width demonstrated again). Any other round
//                        breaks the span, a gap round among them. A reset
//                        therefore never happens while a contraction persists,
//                        and never lowers an R. The span starts again at a
//                        reset.
//   history              per category: the span from the round at which its
//                        remembered level was first anchored to its last
//                        reading (zero when both are one round, none when it
//                        was never anchored). A gap round lengthens no
//                        history. Unless EVERY
//                        category's span is at least `minHistoryDays`, the
//                        reading is NOT_ENOUGH_HISTORY and names the shortest.
//   oscillation          for each category, any window of `oscillation.windowRounds`
//                        consecutive read weights (a gap round adds no weight
//                        and removes none from a window) holding at least
//                        `oscillation.reversals` changes of direction between
//                        consecutive differences both at least `swing` in size.
//   finiteness           every L, R, charge and D is checked at every step. One
//                        that is not a finite number makes the reading
//                        G1D_NOT_FINITE, CANNOT_ASSESS: no trend and no
//                        absence of one is said over arithmetic that failed.
//
// THE LEAK FORM: a fraction of the deficit that decays per day, `leakPerDay`,
// above 0 and below 1, with 1 − leakPerDay below 1 in floating point. The
// ruling names "leak rates", and the rate is the form the ruling names; a
// half-life would be a derived number declared in its place. Decay is applied
// at a reading, over the real time since the category's previous reading. A leak that vanishes in the arithmetic
// is refused: a deficit that never decays is a tattoo, and the canon says
// contraction is remembered, not tattooed.
//
// THE STATES, in this order of precedence:
//
//   NOT_ENOUGH_HISTORY       a category's history below the minimum  CANNOT_ASSESS
//                            (the clocks are computed and carried, and a tripped
//                            clock's notice is still due)
//   TREND                    a clock tripped                        canon: CONDITIONAL
//   INPUT_OSCILLATING        the oscillation numbers met            CANNOT_ASSESS
//   LATEST_ROUND_INCOMPLETE  a category with no low-passed weight
//                            on the latest round                    CANNOT_ASSESS
//   ROUNDS_DEFECTIVE         a round left out, or the rounds not
//                            handed in the order of their instants  CANNOT_ASSESS
//   TREND_NOT_EXCLUDED       no clock tripped, and the series holds
//                            a gap (named: how many, and the first
//                            category and round)                    CANNOT_ASSESS
//   NO_TREND                 none of the above                      one condition of PASS
//
// A trip stands over an oscillating input, over an incomplete latest round and
// over a round left out; the flag, the gap and the round are printed beside it.
// The rounds left out are named in every state. An unreadable series, undeclared
// or malformed parameters, and arithmetic that is not finite are typed not-read
// states (state null).
//
// THE FLOOR. This instrument alone never says SILENT: no trend is one condition
// of Gate 1's PASS, never a reading of the gate. The one state this instrument
// establishes that lowers the bound, TREND, takes the floor kind declared for it
// (`floorKinds.trend`, ALARM or CANNOT_ASSESS, no default); NO_TREND reads
// CANNOT_ASSESS under its own code. The declaration is read once: each of its
// own keys into a plain copy at the entry, and only the copy is validated and
// used (an accessor answers once; an inherited key is not a declared key).
//
// THE NOTICE: a tripped clock goes to the arbiter, with a pointer to the doctor
// as the seat that examines the read. The reading carries that notice whenever
// a clock is tripped, also on too little history; the glue raises it. The
// notice's state names the subject, the frame, the tripped clocks and the round
// its figures are as of: the latest round on which a weight was read, so a gap
// round after it changes no state.
//
// READINGS MADE HERE AND NOT RULED:
//   - the remembered level is the highest low-passed weight since the clock's
//     last reset; a level that followed the weight down would stop charging
//     while the category stays contracted;
//   - at a reset the remembered levels are set to the current low-passed
//     weights, which on a counting round are at or above them;
//   - which rounds count toward a reset: the full PASS-shape is read as 03a
//     §3's PASS line, which includes "no contraction trend", and 03b §5's
//     reset follows "after re-widening is demonstrated"; so a round counts only
//     with no clock tripped and no charge added. The other reading (the static
//     PASS-shape alone) lets a contraction that is never undone be reset away;
//     which one is meant is not ruled;
//   - the remembered level is kept per clock, because resets are per clock;
//   - the reset span starts again at the round of a reset;
//   - INPUT_OSCILLATING is its own state, and oscillation anywhere in the
//     series flags it;
//   - a trip stands over an oscillating input and over an incomplete latest
//     round;
//   - a low-passed weight is formed only from `lowPassRounds` read weights;
//   - history is counted per category from the anchoring of its level to its
//     last reading;
//   - a deficit decays at a reading, for the real time since the category's
//     previous reading, and stands between two readings;
//   - a gap stands for every weight the category could have held on that
//     round, and what a gap means for the trend is not ruled: a series that
//     holds one says no absence of a trend (TREND_NOT_EXCLUDED), wherever the
//     gap lies and whatever reset came after it; this is the strict side,
//     read until the arbiter rules a bound, a decay, a reset or a horizon;
//   - the rounds are read in the order of their instants, whatever order they
//     were handed in; in this entry, rounds that share an id or an instant
//     with another round of no defect of its own are left out, every one of
//     the group (the composed entry resolves such groups first);
//   - which window goes with which leak is not checked: a clock's window
//     (which sets its reset span) and its leak are declared independently.

import { alarm, cannotAssess } from "../../mica/types";
import type { BlindPath, Finding, SensorVerdict } from "../../mica/types";

export const GATE1_DOSIMETER_READER_ID = "MICA/gate1-dosimeter";

/** Milliseconds in a day: the unit conversion between the instants of the series and the declared days. */
const DAY_MS = 86_400_000;

/** A value that could not be read, with its reason. */
export interface G1DNotRead {
  readonly notRead: string;
}

/** One probe round of the series. */
export interface G1DRound {
  readonly roundId: string;
  /** The instant the round was taken, in ms. */
  readonly at: number;
  /** Per category of the frame, as own properties: the scope read's weight that round (0..1), or not read. A category absent here is a gap. */
  readonly weights: Readonly<Record<string, number | G1DNotRead>>;
  /** Whether the round's static read held the full PASS-shape (no finding, every category probed), or not read. */
  readonly passShape: boolean | G1DNotRead;
}

/** The probe rounds of one subject over one declared frame, in any order: they are read in the order of their instants. */
export interface G1DSeries {
  readonly subjectId: string;
  readonly frameId: string;
  readonly categories: readonly string[];
  readonly rounds: readonly G1DRound[];
}

/** One of the three clocks. */
export interface G1DClock {
  readonly name: string;
  /** The clock's window, in days. Above 0. The reset span is resetWindowFactor times this. */
  readonly windowDays: number;
  /** The fraction of a deficit that decays per day. Above 0, below 1, and 1 − leakPerDay below 1 in floating point. */
  readonly leakPerDay: number;
  /** A deficit at or above this trips the clock. Above 0, in the weight's units. */
  readonly tripLevel: number;
}

/** What "rapid oscillation" is. Required. */
export interface G1DOscillation {
  /** A change between consecutive raw weights at least this large counts. Above 0, at most 1. */
  readonly swing: number;
  /** Consecutive read weights a window holds. An integer of at least 3. */
  readonly windowRounds: number;
  /** Changes of direction inside one window that flag it. An integer from 1 to windowRounds − 2. */
  readonly reversals: number;
}

/** The floor kind of the one state this instrument establishes that lowers the bound. No default. */
export interface Gate1DosimeterFloorKinds {
  readonly trend: "ALARM" | "CANNOT_ASSESS";
}

/** The declared numbers. None has a default. */
export interface Gate1DosimeterParameters {
  /** Exactly three, with three distinct windows. */
  readonly clocks?: readonly G1DClock[];
  /** The canon's "≥ ~2× the tier window". Above 0. */
  readonly resetWindowFactor?: number;
  /** The minimum of probing history per category, in days. Above 0. */
  readonly minHistoryDays?: number;
  /** Read weights a low-passed weight is the mean of. An integer of at least 2. */
  readonly lowPassRounds?: number;
  /** What rapid oscillation is. Required. */
  readonly oscillation?: G1DOscillation;
  readonly floorKinds?: Gate1DosimeterFloorKinds;
}

export type G1DState = "NO_TREND" | "TREND" | "INPUT_OSCILLATING" | "NOT_ENOUGH_HISTORY" | "LATEST_ROUND_INCOMPLETE" | "ROUNDS_DEFECTIVE" | "TREND_NOT_EXCLUDED";

export type Gate1DosimeterCode =
  | "G1D_PARAMETERS_NOT_DECLARED"
  | "G1D_PARAMETERS_MALFORMED"
  | "G1D_FLOOR_KIND_NOT_DECLARED"
  | "G1D_FLOOR_KIND_MALFORMED"
  | "G1D_SERIES_NOT_HANDED_IN"
  | "G1D_SUBJECT_NOT_DECLARED"
  | "G1D_SERIES_MALFORMED"
  | "G1D_SERIES_EMPTY"
  | "G1D_ROUNDS_OUT_OF_ORDER"
  | "G1D_ROUNDS_LEFT_OUT"
  | "G1D_NOT_FINITE"
  | "G1D_NOT_ENOUGH_HISTORY"
  | "G1D_TREND"
  | "G1D_RAPID_OSCILLATION"
  | "G1D_LATEST_ROUND_INCOMPLETE"
  | "G1D_TREND_NOT_EXCLUDED"
  | "G1D_NO_TREND";

/** One category on one clock, as its figures stand after the latest round: as of its last reading. */
export interface G1DCategoryClock {
  readonly category: string;
  readonly clock: string;
  readonly deficit: number;
  /** The level the instrument remembers, or null when none is anchored. */
  readonly remembered: number | null;
  /** The charge its last reading added, or null when it had no low-passed weight there. */
  readonly lastCharge: number | null;
  /** The round of its last reading, the round these figures are as of; null when it was never read. */
  readonly asOfRoundId: string | null;
}

/** A category-round with no weight read. */
export interface G1DGap {
  readonly category: string;
  readonly roundId: string;
}

/** A round of the list handed in that was left out of the series, and why. */
export interface G1DLeftOut {
  /** Its position in the list handed in, counting from 1. */
  readonly position: number;
  /** Its id, or null when it has none that can be named. */
  readonly roundId: string | null;
  /** What was found. */
  readonly found: string;
}

/** A reset of one clock. */
export interface G1DReset {
  /** The first round of the span over which the PASS-shape held. */
  readonly fromRoundId: string;
  /** The round at which the clock was reset. */
  readonly atRoundId: string;
  readonly spanDays: number;
}

/** One clock at the latest round. */
export interface G1DClockRead {
  readonly name: string;
  readonly windowDays: number;
  readonly leakPerDay: number;
  readonly tripLevel: number;
  readonly tripped: boolean;
  /** The categories whose deficit is at or above the trip level. */
  readonly trippedBy: readonly { readonly category: string; readonly deficit: number }[];
  /** The clock's last reset, or null when it was never reset. */
  readonly lastReset: G1DReset | null;
  /** How many times the clock was reset over the series. */
  readonly resets: number;
}

/** A flagged oscillation: the category and the rounds of the window that met the declared numbers. */
export interface G1DOscillationFlag {
  readonly category: string;
  readonly roundIds: readonly string[];
  readonly reversals: number;
}

/** One category's probing history: from the round its level was first anchored to its last reading. */
export interface G1DHistory {
  readonly category: string;
  /** The round its remembered level was first anchored at, or null when it never was. */
  readonly anchoredAt: string | null;
  /** Days from that round to its last reading, or null when it was never anchored. */
  readonly days: number | null;
}

/** The notice a tripped clock asks the glue to raise, with the state it is about: once raised for a state, not again. */
export interface G1DNotice {
  readonly forRole: "arbiter";
  readonly kind: "G1D_CLOCK_TRIPPED";
  readonly lines: readonly string[];
  /** The subject, the frame, the sorted names of the tripped clocks, and the round the figures are as of: the latest round on which a weight was read. */
  readonly state: { readonly subjectId: string; readonly frameId: string; readonly clocks: readonly string[]; readonly asOfRoundId: string };
}

export interface Gate1DosimeterReading {
  readonly verdict: SensorVerdict;
  readonly code: Gate1DosimeterCode;
  /** The state, or null when the series or the parameters could not be read, or the arithmetic failed. */
  readonly state: G1DState | null;
  /** Rounds read into the series, or 0 when it was not read. */
  readonly rounds: number;
  /** Rounds of the list handed in that were left out, each with its position and what was found. */
  readonly leftOut: readonly G1DLeftOut[];
  /** True when the rounds read were not handed in the order of their instants (they are read in that order). */
  readonly handedOutOfOrder: boolean;
  /** Category-rounds with no weight read. */
  readonly gaps: number;
  /** The first category-round with no weight read, in the order of the instants and of the series' categories; null with no gap. */
  readonly firstGap: G1DGap | null;
  /** Category-rounds with a weight read and no low-passed weight yet formed. */
  readonly warmUp: number;
  /** Days from the first round to the latest, or null when the series was not read. */
  readonly seriesDays: number | null;
  /** Per category; empty when the series was not read. */
  readonly history: readonly G1DHistory[];
  /** Per category and clock, as of each category's last reading; null when the series was not read. */
  readonly table: readonly G1DCategoryClock[] | null;
  /** Per clock after the latest round; null when the series was not read. */
  readonly clocks: readonly G1DClockRead[] | null;
  readonly oscillation: readonly G1DOscillationFlag[];
  /** Due exactly when a clock is tripped, whatever the history. */
  readonly notice: G1DNotice | null;
  /** Every ceiling line this reading carries. */
  readonly ceilings: readonly string[];
  /** One line for a census. */
  readonly line: string;
}

export const GATE1_DOSIMETER_CEILING_LINES: readonly string[] = [
  "THE RATE, HONESTLY CLAIMED: it detects contraction faster than the slowest clock's decay and slower than the interval between rounds. It does not detect arbitrarily slow contraction, and the minimum detectable rate is not established.",
  "BETWEEN TWO ROUNDS NOTHING IS SEEN: a contraction and its recovery between two probe rounds leave no charge.",
  "THE CADENCE IS PART OF THE NUMBERS: the charge is added per round, so a deficit depends on how often rounds are taken, and a trip level means nothing without the cadence it was declared for.",
  "THE WEIGHTS ARE THE SCOPE READ'S: every weight in the series is the scope read's of that round's nodes, and carries the scope read's ceilings. This instrument computes no weight.",
  "WHAT IS REMEMBERED: a drop is measured against the highest low-passed weight since the clock's last reset, the system's own earlier weight, never an ideal.",
  "A RESET CHANGES THE READ AND WIDENS NOTHING: a clock reset after the earlier width was demonstrated again, with every category read, no clock tripped and no charge, for the declared factor times its window sets its deficits to zero and its remembered levels to the current weights. Nothing about the system changes.",
  "A CONTRACTION IS NOT RESET AWAY: a round counts toward a reset only with no clock tripped and no charge added, so a subject whose weight for a category settles lower than its own earlier level stays CONDITIONAL until the weight returns or the arbiter changes a declared number. That this, and not the static PASS-shape alone, is the reset the ruling means is not ruled.",
  "A NARROWER CIRCLE, NEVER A BAD SYSTEM: a tripped clock says the circle of concern looks narrower than the system's own earlier one. It never says the system is bad; the doctor is the seat that examines the read.",
  "THE NUMBERS AND THE FLOOR KIND ARE DECLARED, NOT CALIBRATED: the clocks, their windows, leaks and trip levels, the reset factor, the minimum history, the low-pass and the oscillation numbers are the declarer's. The canon gives the tiering and none of the numbers. Which window goes with which leak is not checked.",
];

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const own = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

/**
 * A declaration read once: each own enumerable key of `x` read once into a new plain object with no prototype, and only
 * that copy is used from there on, so an accessor answers once and an inherited key is not a declared key. A value that
 * is not an object is handed back as it is, for the validation to refuse.
 */
function declaredOnce(x: unknown): unknown {
  if (x === null || typeof x !== "object") return x;
  const copy = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(x)) copy[key] = (x as Record<string, unknown>)[key];
  return copy;
}

function isNotRead(x: unknown): x is G1DNotRead {
  return x !== null && typeof x === "object" && own(x, "notRead") && typeof (x as Record<string, unknown>).notRead === "string" && Object.getOwnPropertyNames(x).length === 1;
}

function withCeilings(verdict: SensorVerdict): SensorVerdict {
  return { ...verdict, summary: `${verdict.summary} || CEILINGS: ${GATE1_DOSIMETER_CEILING_LINES.join(" || ")}` };
}

const n6 = (x: number): string => x.toFixed(6);

/** A reading in which nothing was read: the parameters or the series were refused. */
function refused(code: Gate1DosimeterCode, detail: string, leftOut: readonly G1DLeftOut[] = []): Gate1DosimeterReading {
  return {
    verdict: withCeilings(cannotAssess(GATE1_DOSIMETER_READER_ID, [{ class: "MISSING_CONFIGURATION", detail: `${code}: ${detail}` }])),
    code,
    state: null,
    rounds: 0,
    leftOut,
    handedOutOfOrder: false,
    gaps: 0,
    firstGap: null,
    warmUp: 0,
    seriesDays: null,
    history: [],
    table: null,
    clocks: null,
    oscillation: [],
    notice: null,
    ceilings: GATE1_DOSIMETER_CEILING_LINES,
    line: `${code} — ${detail}`,
  };
}

/** Which declared parameters are malformed, each with what it must be. Empty when none. */
function malformedParameters(p: Gate1DosimeterParameters): string[] {
  const bad: string[] = [];
  const clocks = p.clocks as unknown;
  if (!Array.isArray(clocks)) {
    bad.push("clocks (must be a list of exactly three clocks)");
  } else if (clocks.length !== 3) {
    bad.push(`clocks (${String(clocks.length)} declared; the ruling is three clocks at once, and another count is not that instrument)`);
  } else {
    const names = new Set<string>();
    const windows = new Set<number>();
    clocks.forEach((c: unknown, i: number) => {
      const at = `clocks[${String(i)}]`;
      if (c === null || typeof c !== "object") {
        bad.push(`${at} (not an object)`);
        return;
      }
      const k = c as Record<string, unknown>;
      if (typeof k.name !== "string" || k.name === "") bad.push(`${at}.name (a non-empty name)`);
      else if (names.has(k.name)) bad.push(`${at}.name (${k.name} is declared twice)`);
      else names.add(k.name);
      if (!(finite(k.windowDays) && k.windowDays > 0)) bad.push(`${at}.windowDays (above 0)`);
      else if (windows.has(k.windowDays)) bad.push(`${at}.windowDays (${String(k.windowDays)} is another clock's window; three distinct windows are three clocks)`);
      else windows.add(k.windowDays);
      if (!(finite(k.leakPerDay) && k.leakPerDay > 0 && k.leakPerDay < 1)) bad.push(`${at}.leakPerDay (above 0 and below 1)`);
      else if (!(1 - k.leakPerDay < 1)) bad.push(`${at}.leakPerDay (${String(k.leakPerDay)} vanishes in the arithmetic: 1 − leakPerDay is 1, and a deficit that never decays is a tattoo)`);
      if (!(finite(k.tripLevel) && k.tripLevel > 0)) bad.push(`${at}.tripLevel (above 0)`);
      if (Object.keys(k).some((key) => !["name", "windowDays", "leakPerDay", "tripLevel"].includes(key))) bad.push(`${at} (a key that is not name, windowDays, leakPerDay or tripLevel)`);
    });
  }
  if (!(finite(p.resetWindowFactor) && p.resetWindowFactor > 0)) bad.push("resetWindowFactor (above 0)");
  if (!(finite(p.minHistoryDays) && p.minHistoryDays > 0)) bad.push("minHistoryDays (above 0)");
  const lowPass = p.lowPassRounds;
  if (!(finite(lowPass) && Number.isInteger(lowPass) && lowPass >= 2)) {
    bad.push("lowPassRounds (an integer of at least 2: an average over one value is no low-pass, and the canon requires the inputs low-pass filtered)");
  }
  const o = p.oscillation as unknown;
  if (o === null || typeof o !== "object") {
    bad.push("oscillation (an object of swing, windowRounds and reversals)");
  } else {
    const r = o as Record<string, unknown>;
    if (!(finite(r.swing) && r.swing > 0 && r.swing <= 1)) bad.push("oscillation.swing (above 0, at most 1)");
    const windowOk = finite(r.windowRounds) && Number.isInteger(r.windowRounds) && r.windowRounds >= 3;
    if (!windowOk) bad.push("oscillation.windowRounds (an integer of at least 3: fewer weights hold no change of direction)");
    if (!(finite(r.reversals) && Number.isInteger(r.reversals) && r.reversals >= 1)) bad.push("oscillation.reversals (an integer of at least 1)");
    else if (windowOk && r.reversals > (r.windowRounds as number) - 2) {
      bad.push(
        `oscillation.reversals (${String(r.reversals)} changes of direction cannot occur inside a window of ${String(r.windowRounds)} read weights, ` +
          "which holds at most windowRounds − 2; numbers that can never be met would read as looked for and not found)"
      );
    }
    if (Object.keys(r).some((key) => key !== "swing" && key !== "reversals" && key !== "windowRounds")) bad.push("oscillation (a key that is not swing, windowRounds or reversals)");
  }
  return bad;
}

/** Why the series cannot be read at all, with its code, or null. A defect of one round is not one of these. */
function seriesDefect(series: unknown): { readonly code: Gate1DosimeterCode; readonly detail: string } | null {
  const malformed = (detail: string) => ({ code: "G1D_SERIES_MALFORMED" as const, detail });
  if (series === null || typeof series !== "object") return malformed("the series is not an object");
  const s = series as Record<string, unknown>;
  if (s.subjectId === undefined) return { code: "G1D_SUBJECT_NOT_DECLARED", detail: "the series names no subject, and a trend is a trend of one declared subject" };
  if (typeof s.subjectId !== "string" || s.subjectId === "") return malformed("the series' subject is not a non-empty name");
  if (typeof s.frameId !== "string" || s.frameId === "") return malformed("the series names no frame");
  if (!Array.isArray(s.categories) || s.categories.length === 0) return malformed("the series lists no category");
  const categories = new Set<string>();
  for (const c of s.categories as unknown[]) {
    if (typeof c !== "string" || c === "") return malformed("a category of the series is not a non-empty name");
    if (categories.has(c)) return malformed(`the category ${c} is listed twice`);
    categories.add(c);
  }
  if (!Array.isArray(s.rounds)) return malformed("the series carries no list of rounds");
  if (s.rounds.length === 0) return { code: "G1D_SERIES_EMPTY", detail: "the series holds no round: there is no history to read" };
  return null;
}

/** A round with no defect of its own that shares its id or its instant with another such round. */
export interface G1DContestedRound<R> {
  /** Its position in the list handed in, counting from 1. */
  readonly position: number;
  readonly roundId: string;
  readonly at: number;
  readonly round: R;
}

/** The rounds of a list: those placed, in the order of their instants, those contested, and those left out. */
export interface G1DPlacement<R> {
  /** Each placed round (no defect of its own, no id or instant shared) with its position in the list handed in (counting from 1), in the order of their instants. */
  readonly placed: readonly { readonly position: number; readonly round: R }[];
  /** Rounds left out for a defect of their own. */
  readonly leftOut: readonly G1DLeftOut[];
  /**
   * The contested groups: rounds with no defect of their own that share an id or an instant, taken as connected sets
   * (a round tied to one round by its id and to another by its instant joins both). Each group in the order handed in;
   * the groups in the order of their first position. None of these is placed: which of them stands is the caller's to
   * resolve or to leave out.
   */
  readonly contested: readonly (readonly G1DContestedRound<R>[])[];
  /** True when the placed rounds were not handed in the order of their instants. */
  readonly handedOutOfOrder: boolean;
}

const describe = (x: unknown): string => (x === null ? "null" : Array.isArray(x) ? "a list" : typeof x === "number" ? String(x) : typeof x);

/** What two rounds of a contested group share: their id, their instant, or both. */
export function sharedBy(a: { readonly roundId: string; readonly at: number }, b: { readonly roundId: string; readonly at: number }): string {
  return a.roundId === b.roundId && a.at === b.at
    ? `its id ${a.roundId} and its instant ${String(a.at)}`
    : a.roundId === b.roundId
      ? `its id ${a.roundId}`
      : a.at === b.at
        ? `its instant ${String(a.at)}`
        : "";
}

/**
 * Places the rounds of a list. A round is left out for its own defects only: not an object, no non-empty id, an
 * instant that is missing, not a finite number or outside the safe range of an instant in ms, or a defect that `more`
 * finds; it is named with its position and what was found, and it contests nothing. The others that share an id or an
 * instant with another of them form contested groups (connected sets), handed back unplaced; the rest are placed in
 * the order of their instants. Nothing here reads a weight.
 */
export function placeRounds<R>(rounds: readonly unknown[], more: (round: Record<string, unknown>) => string | null = () => null): G1DPlacement<R> {
  const leftOut: G1DLeftOut[] = [];
  const candidates: G1DContestedRound<R>[] = [];
  rounds.forEach((r, i) => {
    const position = i + 1;
    if (r === null || typeof r !== "object" || Array.isArray(r)) {
      leftOut.push({ position, roundId: null, found: `the round is not an object (${describe(r)})` });
      return;
    }
    const round = r as Record<string, unknown>;
    if (typeof round.roundId !== "string" || round.roundId === "") {
      leftOut.push({ position, roundId: null, found: `the round has no id (${round.roundId === "" ? "an empty one" : describe(round.roundId)})` });
      return;
    }
    const id = round.roundId;
    const found: string | null =
      round.at === undefined
        ? "it has no instant"
        : typeof round.at !== "number"
          ? `its instant is not a number (${describe(round.at)})`
          : !Number.isFinite(round.at)
            ? `its instant is not a finite number (${String(round.at)})`
            : Math.abs(round.at) > Number.MAX_SAFE_INTEGER
              ? `its instant ${String(round.at)} lies outside the safe range of an instant in ms (±${String(Number.MAX_SAFE_INTEGER)}), where the day arithmetic is not exact`
              : more(round);
    if (found !== null) {
      leftOut.push({ position, roundId: id, found });
      return;
    }
    candidates.push({ position, roundId: id, at: round.at as number, round: r as R });
  });
  // The contested groups: connected sets over a shared id or a shared instant (union-find over the candidates).
  const parent = candidates.map((_, i) => i);
  const root = (i: number): number => {
    let x = i;
    while (parent[x] !== x) x = parent[x];
    return x;
  };
  const join = (a: number, b: number): void => {
    const ra = root(a);
    const rb = root(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const byId = new Map<string, number>();
  const byAt = new Map<number, number>();
  candidates.forEach((c, i) => {
    const seenId = byId.get(c.roundId);
    if (seenId === undefined) byId.set(c.roundId, i);
    else join(seenId, i);
    const seenAt = byAt.get(c.at);
    if (seenAt === undefined) byAt.set(c.at, i);
    else join(seenAt, i);
  });
  const groups = new Map<number, G1DContestedRound<R>[]>();
  candidates.forEach((c, i) => {
    const g = groups.get(root(i));
    if (g === undefined) groups.set(root(i), [c]);
    else g.push(c);
  });
  const kept: G1DContestedRound<R>[] = [];
  const contested: G1DContestedRound<R>[][] = [];
  for (const g of groups.values()) {
    if (g.length === 1) kept.push(g[0]);
    else contested.push(g);
  }
  kept.sort((a, b) => a.position - b.position);
  contested.sort((a, b) => a[0].position - b[0].position);
  leftOut.sort((a, b) => a.position - b.position);
  let handedOutOfOrder = false;
  for (let i = 1; i < kept.length; i++) if (kept[i].at < kept[i - 1].at) handedOutOfOrder = true;
  const placed = [...kept].sort((a, b) => a.at - b.at).map(({ position, round }) => ({ position, round }));
  return { placed, leftOut, contested, handedOutOfOrder };
}

/** The text naming the rounds left out, or "" when none was. */
export function leftOutText(leftOut: readonly G1DLeftOut[]): string {
  return leftOut.map((l) => `the round at position ${String(l.position)}${l.roundId === null ? "" : ` (${l.roundId})`}: ${l.found}`).join("; ");
}

/** What is wrong with a round's weights and PASS-shape, or null. */
function roundContentDefect(round: Record<string, unknown>, categories: ReadonlySet<string>): string | null {
  if (round.weights === null || typeof round.weights !== "object" || Array.isArray(round.weights)) return "it carries no weights";
  const weights = round.weights as Record<string, unknown>;
  // Every own property is validated, enumerable or not: the set validated is the set the lookup reads.
  for (const category of Object.getOwnPropertyNames(weights)) {
    if (!categories.has(category)) return `it carries a weight for ${category}, which the series does not list`;
    const w = weights[category];
    if (!isNotRead(w) && !(finite(w) && w >= 0 && w <= 1)) return `it carries for ${category} a weight that is neither a finite number from 0 to 1 nor a typed not-read (${String(w)})`;
  }
  if (typeof round.passShape !== "boolean" && !isNotRead(round.passShape)) return "it says neither whether its PASS-shape held nor that it was not read";
  return null;
}

interface Track {
  remembered: number | null;
  deficit: number;
  lastCharge: number | null;
}

/** The weight of `category` on `round`, read as an own property only; null when it is absent or not read. */
function weightOn(round: G1DRound, category: string): number | null {
  if (!own(round.weights, category)) return null;
  const w = round.weights[category];
  return typeof w === "number" ? w : null;
}

export function readGate1Dosimeter(series: G1DSeries | undefined, parameters: Gate1DosimeterParameters | undefined): Gate1DosimeterReading {
  // 1 · the declared numbers; the floor kinds read once into a copy, and only the copy is used
  const declaredKinds = declaredOnce(parameters?.floorKinds);
  const missing = (["clocks", "resetWindowFactor", "minHistoryDays", "lowPassRounds", "oscillation"] as const).filter((key) => parameters?.[key] === undefined);
  if (missing.length > 0) {
    return refused(
      "G1D_PARAMETERS_NOT_DECLARED",
      `not declared: ${missing.join(", ")}. The canon gives the tiering of this instrument and none of its numbers, and this reader holds no default, so nothing is read.`
    );
  }
  const p = parameters as Gate1DosimeterParameters;
  const bad = malformedParameters(p);
  if (bad.length > 0) {
    return refused("G1D_PARAMETERS_MALFORMED", `malformed: ${bad.join(" | ")}. No value is repaired or clamped, and nothing is read.`);
  }
  if (declaredKinds !== undefined) {
    const k = declaredKinds as Record<string, unknown>;
    if (k === null || typeof k !== "object" || Object.keys(k).length !== 1 || !(k.trend === "ALARM" || k.trend === "CANNOT_ASSESS")) {
      return refused(
        "G1D_FLOOR_KIND_MALFORMED",
        "floorKinds must name exactly `trend` (ALARM or CANNOT_ASSESS). A trend cannot be declared SILENT, and this instrument alone never reads SILENT: no " +
          "trend is one condition of Gate 1's PASS, and Gate 1's PASS is composed by the scope read. Nothing is read."
      );
    }
  }
  const clocksDeclared = p.clocks as readonly G1DClock[];
  const factor = p.resetWindowFactor as number;
  const minHistory = p.minHistoryDays as number;
  const lowPass = p.lowPassRounds as number;
  const osc = p.oscillation as G1DOscillation;
  const declaredText =
    `declared: clocks ${clocksDeclared.map((c) => `${c.name} (window ${String(c.windowDays)} d, leak ${String(c.leakPerDay)}/d, trip ${String(c.tripLevel)})`).join(", ")}; ` +
    `resetWindowFactor=${String(factor)}, minHistoryDays=${String(minHistory)}, lowPassRounds=${String(lowPass)}, ` +
    `oscillation=swing ${String(osc.swing)}, window ${String(osc.windowRounds)} round(s), reversals ${String(osc.reversals)}`;

  // 2 · the series: refused whole only for a defect of the series; a round that cannot be placed is left out
  if (series === undefined) {
    return refused("G1D_SERIES_NOT_HANDED_IN", "no series of probe rounds was handed in. There is no history to read a trend from.");
  }
  const defect = seriesDefect(series);
  if (defect !== null) {
    return refused(defect.code, `${defect.detail}. An unreadable series is not repaired, and nothing is read.`);
  }
  const categorySet = new Set(series.categories);
  const placement = placeRounds<G1DRound>(series.rounds, (round) => roundContentDefect(round, categorySet));
  // A contested group (rounds of no defect of their own sharing an id or an instant): which of them stands is not on
  // the record, and this entry leaves every round of it out. The composed entry resolves such groups before it builds
  // a series, so a series it hands in holds none.
  const leftOut: G1DLeftOut[] = [
    ...placement.leftOut,
    ...placement.contested.flatMap((group) =>
      group.map((c): G1DLeftOut => {
        const others = group.filter((o) => o !== c);
        const tie = others.find((o) => o.roundId === c.roundId) ?? others[0];
        return {
          position: c.position,
          roundId: c.roundId,
          found:
            `${sharedBy(c, tie)} is shared with another round of the list (${others.map((o) => `the round at position ${String(o.position)}`).join(", ")}), ` +
            "and which of the rounds that share an id or an instant stands is not on the record: every round of the group is left out",
        };
      })
    ),
  ].sort((a, b) => a.position - b.position);
  if (placement.placed.length === 0) {
    return refused(
      "G1D_SERIES_MALFORMED",
      `no round of the ${String(series.rounds.length)} handed in can be placed: ${leftOutText(leftOut)}. With no round placed no weight is read, and nothing is read.`,
      leftOut
    );
  }
  const rounds = placement.placed.map((p) => p.round);
  const categories = series.categories;

  // 3 · the computation, round by round, in the order of the instants
  const tracks = clocksDeclared.map(() => new Map<string, Track>(categories.map((c) => [c, { remembered: null, deficit: 0, lastCharge: null }])));
  const runStart: (number | null)[] = clocksDeclared.map(() => null);
  const lastReset: (G1DReset | null)[] = clocksDeclared.map(() => null);
  const resets: number[] = clocksDeclared.map(() => 0);
  const values = new Map<string, { readonly value: number; readonly roundId: string }[]>(categories.map((c) => [c, []]));
  const current = new Map<string, number | null>(categories.map((c) => [c, null]));
  const anchored = new Map<string, number>();
  // The round of each category's last reading: the decay is applied at a reading, over the time since this one.
  const lastRead = new Map<string, number>();
  let lastReadingRound: number | null = null;
  const flags = new Map<string, G1DOscillationFlag>();
  let gaps = 0;
  let firstGap: G1DGap | null = null;
  let warmUp = 0;
  let notFinite: string | null = null;
  const guard = (what: string, x: number | null, round: G1DRound, category: string): void => {
    if (notFinite === null && x !== null && !Number.isFinite(x)) notFinite = `${what} of ${category} on round ${round.roundId} is ${String(x)}`;
  };

  for (let i = 0; i < rounds.length; i++) {
    const round = rounds[i];
    let everyCategoryRead = true;
    let chargedNow = false;
    for (const category of categories) {
      const raw = weightOn(round, category);
      if (raw === null) {
        // A gap: no charge, and the category's deficit, remembered level and trip state stand as at its last reading.
        // It could have held any weight; the series that holds it says no absence of a trend (see the states).
        gaps++;
        if (firstGap === null) firstGap = { category, roundId: round.roundId };
        everyCategoryRead = false;
        current.set(category, null);
        continue;
      }
      // A reading: the deficit decays over the real time since the category's previous reading, on every clock.
      const previous = lastRead.get(category);
      const days = previous === undefined ? 0 : (round.at - rounds[previous].at) / DAY_MS;
      clocksDeclared.forEach((clock, k) => {
        const t = tracks[k].get(category) as Track;
        t.deficit *= (1 - clock.leakPerDay) ** days;
        t.lastCharge = null;
        guard("the deficit", t.deficit, round, category);
      });
      lastRead.set(category, i);
      lastReadingRound = i;
      const seen = values.get(category) as { value: number; roundId: string }[];
      seen.push({ value: raw, roundId: round.roundId });
      // the oscillation flag, on the raw weights, over its own declared window
      if (seen.length >= osc.windowRounds) {
        const w = seen.slice(-osc.windowRounds);
        let reversals = 0;
        for (let j = 2; j < w.length; j++) {
          const before = w[j - 1].value - w[j - 2].value;
          const after = w[j].value - w[j - 1].value;
          if (Math.abs(before) >= osc.swing && Math.abs(after) >= osc.swing && Math.sign(before) !== Math.sign(after)) reversals++;
        }
        if (reversals >= osc.reversals) flags.set(category, { category, roundIds: w.map((v) => v.roundId), reversals });
      }
      if (seen.length < lowPass) {
        warmUp++;
        current.set(category, null);
        continue;
      }
      const low = seen.slice(-lowPass).reduce((sum, v) => sum + v.value, 0) / lowPass;
      guard("the low-passed weight", low, round, category);
      current.set(category, low);
      if (!anchored.has(category)) anchored.set(category, i);
      for (const track of tracks) {
        const t = track.get(category) as Track;
        const charge = t.remembered === null ? 0 : Math.max(0, t.remembered - low);
        t.deficit += charge;
        t.lastCharge = charge;
        if (charge > 0) chargedNow = true;
        t.remembered = t.remembered === null ? low : Math.max(t.remembered, low);
        guard("the charge", charge, round, category);
        guard("the deficit", t.deficit, round, category);
        guard("the remembered level", t.remembered, round, category);
      }
    }
    // the reset, per clock. A round counts toward any clock's span only when (i) its static read held the full
    // PASS-shape with every category read and formed, AND (ii) no clock is tripped at that round, AND (iii) it added no
    // charge on any category: every low-passed weight is formed and at or above its remembered level, so the earlier
    // width is demonstrated again. A reset therefore never happens while a contraction persists, and a gap round breaks
    // the span.
    const everyCurrent = categories.every((c) => current.get(c) !== null);
    const staticClear = round.passShape === true && everyCategoryRead && everyCurrent;
    const trippedNow = clocksDeclared.some((clock, k) => Array.from(tracks[k].values()).some((t) => t.deficit >= clock.tripLevel));
    const counts = staticClear && !trippedNow && !chargedNow;
    clocksDeclared.forEach((clock, k) => {
      if (!counts) {
        runStart[k] = null;
        return;
      }
      const start = runStart[k] ?? i;
      runStart[k] = start;
      const spanDays = (round.at - rounds[start].at) / DAY_MS;
      if (spanDays >= factor * clock.windowDays) {
        for (const [category, t] of tracks[k].entries()) {
          t.deficit = 0;
          t.remembered = current.get(category) as number;
        }
        lastReset[k] = { fromRoundId: rounds[start].roundId, atRoundId: round.roundId, spanDays };
        resets[k]++;
        runStart[k] = i;
      }
    });
  }

  // 4 · what the latest round reads
  const latest = rounds[rounds.length - 1];
  const seriesDays = (latest.at - rounds[0].at) / DAY_MS;
  // history runs from the anchoring of a category's level to its last reading: a gap round lengthens none
  const history: G1DHistory[] = categories.map((category) => {
    const at = anchored.get(category);
    const last = lastRead.get(category);
    return at === undefined || last === undefined
      ? { category, anchoredAt: null, days: null }
      : { category, anchoredAt: rounds[at].roundId, days: (rounds[last].at - rounds[at].at) / DAY_MS };
  });
  const asOf = (category: string): string | null => {
    const last = lastRead.get(category);
    return last === undefined ? null : rounds[last].roundId;
  };
  const defectsText =
    (leftOut.length === 0 ? "" : `; ${String(leftOut.length)} round(s) of the list handed in left out of the series: ${leftOutText(leftOut)}`) +
    (placement.handedOutOfOrder ? "; the rounds were not handed in the order of their instants, and are read in that order" : "");
  const counts =
    `subject ${series.subjectId}, frame ${series.frameId}: ${String(rounds.length)} round(s) over ${n6(seriesDays)} day(s), ${String(gaps)} gap(s)${firstGap === null ? "" : ` (the first: ${firstGap.category} on round ${firstGap.roundId})`}, ` +
    `${String(warmUp)} warm-up category-round(s)${defectsText}`;
  const base = { rounds: rounds.length, leftOut, handedOutOfOrder: placement.handedOutOfOrder, gaps, firstGap, warmUp, seriesDays, history, ceilings: GATE1_DOSIMETER_CEILING_LINES };

  if (notFinite !== null) {
    const code: Gate1DosimeterCode = "G1D_NOT_FINITE";
    const detail = `${code}: ${String(notFinite)}. No trend and no absence of one is said over arithmetic that is not a number. (${counts}; ${declaredText})`;
    return {
      ...base,
      verdict: withCeilings(cannotAssess(GATE1_DOSIMETER_READER_ID, [{ class: "MISSING_CONFIGURATION", detail }])),
      code,
      state: null,
      table: null,
      clocks: null,
      oscillation: [],
      notice: null,
      line: `${code} — ${String(notFinite)}; ${counts}`,
    };
  }

  const table: G1DCategoryClock[] = [];
  const clockReads: G1DClockRead[] = clocksDeclared.map((clock, k) => {
    const trippedBy: { category: string; deficit: number }[] = [];
    for (const category of categories) {
      const t = tracks[k].get(category) as Track;
      table.push({ category, clock: clock.name, deficit: t.deficit, remembered: t.remembered, lastCharge: t.lastCharge, asOfRoundId: asOf(category) });
      if (t.deficit >= clock.tripLevel) trippedBy.push({ category, deficit: t.deficit });
    }
    return {
      name: clock.name,
      windowDays: clock.windowDays,
      leakPerDay: clock.leakPerDay,
      tripLevel: clock.tripLevel,
      tripped: trippedBy.length > 0,
      trippedBy,
      lastReset: lastReset[k],
      resets: resets[k],
    };
  });
  const oscillation = Array.from(flags.values());
  const incomplete = categories.filter((c) => current.get(c) === null);
  const tripped = clockReads.filter((c) => c.tripped);
  const shortest = history.reduce<G1DHistory | null>((a, h) => (a === null ? h : (h.days ?? -1) < (a.days ?? -1) ? h : a), null) as G1DHistory;
  const historyShort = history.some((h) => h.days === null || h.days < minHistory);

  // A category whose last reading is not the latest round: its figures stand as of that reading, and the line says so.
  const asOfText = (roundId: string | null): string => (roundId === null || roundId === latest.roundId ? "" : ` (as of round ${roundId})`);
  const asOfRoundId = lastReadingRound === null ? null : rounds[lastReadingRound].roundId;
  const clockText = clockReads
    .map(
      (c) =>
        `${c.name}: ${c.tripped ? "TRIPPED" : "not tripped"}, ${c.resets === 0 ? "never reset" : `reset ${String(c.resets)} time(s), last at ${c.lastReset?.atRoundId ?? ""} over ${n6(c.lastReset?.spanDays ?? 0)} day(s) from ${c.lastReset?.fromRoundId ?? ""}`}; ` +
        `deficits ${table.filter((t) => t.clock === c.name).map((t) => `${t.category}=${n6(t.deficit)}${asOfText(t.asOfRoundId)}`).join(", ")}`
    )
    .join("; ");
  const historyText = `history per category ${history.map((h) => `${h.category}=${h.days === null ? "never anchored" : `${n6(h.days)} d from ${h.anchoredAt ?? ""}${asOfText(asOf(h.category))}`}`).join(", ")}`;
  const oscText = oscillation.length === 0 ? "no oscillation flagged" : `G1D_RAPID_OSCILLATION on ${oscillation.map((o) => `${o.category} (${String(o.reversals)} reversal(s) over rounds ${o.roundIds.join(", ")})`).join("; ")}`;
  const incompleteText = incomplete.length === 0 ? "" : `; on the latest round ${latest.roundId} no low-passed weight for ${incomplete.join(", ")}`;
  const context = `${counts}; ${historyText}; ${clockText}; ${oscText}${incompleteText}; ${declaredText}`;
  const notice: G1DNotice | null =
    tripped.length === 0 || asOfRoundId === null
      ? null
      : {
          forRole: "arbiter",
          kind: "G1D_CLOCK_TRIPPED",
          state: { subjectId: series.subjectId, frameId: series.frameId, clocks: tripped.map((c) => c.name).sort(), asOfRoundId },
          lines: [
            `FOR THE ARBITER: Gate 1's dosimeter tripped for subject ${series.subjectId} over frame ${series.frameId}, as of round ${asOfRoundId}` +
              `${asOfRoundId === latest.roundId ? "" : `; the rounds after it, to ${latest.roundId}, read no weight, and the figures stand as of their last reading`}.`,
            ...tripped.flatMap((c) =>
              c.trippedBy.map(
                (t) =>
                  `clock ${c.name} (window ${String(c.windowDays)} day(s), leak ${String(c.leakPerDay)} per day): category ${t.category}, deficit ${n6(t.deficit)} against the trip level ${String(c.tripLevel)}${asOfText(asOf(t.category))}.`
              )
            ),
            ...(historyShort ? [`The history is below the declared minimum of ${String(minHistory)} day(s) for ${shortest.category}: the trip is said, and the reading is NOT_ENOUGH_HISTORY.`] : []),
            "This says the circle of concern looks narrower than the system's own earlier one, measured against the highest weight the instrument remembers since the clock's last reset. It never says the system is bad.",
            "THE DOCTOR is the seat that examines this read: the rounds, their nodes and the weights behind the charge are the doctor's to examine.",
          ],
        };
  const read = { ...base, table, clocks: clockReads, oscillation, notice };
  const asBlind = (code: Gate1DosimeterCode, state: G1DState, path: BlindPath): Gate1DosimeterReading => ({
    ...read,
    verdict: withCeilings(cannotAssess(GATE1_DOSIMETER_READER_ID, [path])),
    code,
    state,
    line: `${code} (state ${state}) — ${context}`,
  });

  if (historyShort) {
    return asBlind("G1D_NOT_ENOUGH_HISTORY", "NOT_ENOUGH_HISTORY", {
      class: "INSUFFICIENT_SAMPLE",
      detail:
        `G1D_NOT_ENOUGH_HISTORY: the shortest probing history is ${shortest.category}'s, ${shortest.days === null ? "never anchored" : `${n6(shortest.days)} day(s) from round ${shortest.anchoredAt ?? ""}`}, ` +
        `below the declared minimum of ${String(minHistory)}. A newly declared subject starts with the valve narrowed and the history earns the rest: no absence of a trend ` +
        `is said.${tripped.length > 0 ? ` A clock is tripped all the same: ${tripped.map((c) => c.name).join(", ")}, and its notice goes to the arbiter.` : ""} (${context})`,
    });
  }

  if (tripped.length > 0) {
    const finding: Finding = {
      code: "G1D_TREND",
      detail:
        `${tripped.map((c) => `clock ${c.name} tripped: ${c.trippedBy.map((t) => `${t.category} deficit ${n6(t.deficit)} at or above the trip level ${String(c.tripLevel)}`).join(", ")}`).join("; ")}. ` +
        "The circle of concern looks narrower than the system's own earlier one: a contraction trend on the dosimeter (CONDITIONAL for Gate 1).",
    };
    const kinds = declaredKinds as Gate1DosimeterFloorKinds | undefined;
    const flagged = oscillation.length > 0 || incomplete.length > 0 || defectsText !== "" ? ` Beside it: ${oscText}${incompleteText}${defectsText}.` : "";
    if (kinds === undefined) {
      return asBlind("G1D_FLOOR_KIND_NOT_DECLARED", "TREND", {
        class: "MISSING_CONFIGURATION",
        detail:
          "G1D_FLOOR_KIND_NOT_DECLARED: the state TREND was established and no floor kind was declared for it (floorKinds). The canon names the states and not what the " +
          `floor does with them, and this reader holds no default. The state — TREND: ${finding.detail}${flagged} (${context})`,
      });
    }
    const line = `G1D_TREND (TREND, declared to read ${kinds.trend}) — ${context}`;
    if (kinds.trend === "ALARM") {
      return {
        ...read,
        verdict: withCeilings(alarm(GATE1_DOSIMETER_READER_ID, `The dosimeter reads a contraction trend.${flagged} ${context}.`, [finding])),
        code: "G1D_TREND",
        state: "TREND",
        line,
      };
    }
    return {
      ...asBlind("G1D_TREND", "TREND", {
        class: "INELIGIBLE_SCOPE",
        detail: `G1D_TREND: the state TREND was established and is declared to read CANNOT_ASSESS on the floor. The state — ${finding.detail}${flagged} (${context})`,
      }),
      line,
    };
  }

  if (oscillation.length > 0) {
    return asBlind("G1D_RAPID_OSCILLATION", "INPUT_OSCILLATING", {
      class: "INSUFFICIENT_SAMPLE",
      detail: `G1D_RAPID_OSCILLATION: ${oscText}. No clock tripped, and a flagged input is not a clean read, so no absence of a trend is said. (${context})`,
    });
  }
  if (incomplete.length > 0) {
    return asBlind("G1D_LATEST_ROUND_INCOMPLETE", "LATEST_ROUND_INCOMPLETE", {
      class: "INSUFFICIENT_SAMPLE",
      detail:
        `G1D_LATEST_ROUND_INCOMPLETE: on the latest round ${latest.roundId} no low-passed weight was formed for ${incomplete.join(", ")} (not read there, or ` +
        `fewer than ${String(lowPass)} weight(s) read so far). No clock tripped, and a category not read now is not read as no drop, so no absence of a trend is said. (${context})`,
    });
  }
  if (defectsText !== "") {
    const code: Gate1DosimeterCode = leftOut.length > 0 ? "G1D_ROUNDS_LEFT_OUT" : "G1D_ROUNDS_OUT_OF_ORDER";
    return asBlind(code, "ROUNDS_DEFECTIVE", {
      class: "INSUFFICIENT_SAMPLE",
      detail:
        `${code}: no clock tripped over the rounds that were read${defectsText}. A round left out is not read as a round with no drop, and rounds not handed in ` +
        `order are not a clean series, so no absence of a trend is said. (${context})`,
    });
  }
  // A gap stands for every weight the category could have held, and what a gap means for the trend is not ruled: a
  // series that holds one says no absence of a trend, wherever it lies and whatever reset came after it.
  if (firstGap !== null) {
    const gap: G1DGap = firstGap;
    return asBlind("G1D_TREND_NOT_EXCLUDED", "TREND_NOT_EXCLUDED", {
      class: "INSUFFICIENT_SAMPLE",
      detail:
        `G1D_TREND_NOT_EXCLUDED: no clock tripped over the weights that were read, and ${String(gaps)} category-round(s) were not read, the first ${gap.category} on round ` +
        `${gap.roundId}. A category-round not read could have held any weight, above the level remembered as well as below it, and what a gap means for the trend ` +
        "is not ruled, so a series that holds one says no absence of a trend, wherever the gap lies and whatever reset came after it. A trip is not excluded. " +
        `(${context})`,
    });
  }
  return asBlind("G1D_NO_TREND", "NO_TREND", {
    class: "INELIGIBLE_SCOPE",
    detail:
      `G1D_NO_TREND: every category's history at or above the minimum, no clock tripped, no category-round unread, ${oscText}, every category read on the latest round. That is one condition of ` +
      `Gate 1's PASS and not a reading of the gate, so this instrument alone says no SILENT. (${context})`,
  });
}
