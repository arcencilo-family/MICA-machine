// MICA · κ for the floor: the cross-axis read (canon 04c) as one composing verdict.
//
// `src/mica/kappa` computes the binding between the Gate 2 axis and the Gate 4 axis
// from two populations of graded probe verdicts and two thresholds. It returns a
// typed reading and no verdict. This module turns that reading into the floor's
// three kinds, so that the glue can compose it like any other reader.
//
// It is owned by neither gate (04c §4): it imports no gate module and no gate
// imports it.
//
// THE MAPPING IS RULED, NOT DECLARED. The cross-read is a substrate read: it
// conditions confidence and authors no finding (04c §4, 08h §3). So no cell
// reads ALARM: the cross-read never says the system is bad.
//
//   cell                      the canon's words                                kind      notice
//   high Gate 2, low Gate 4   "a Signal-clarity (Sig) degradation signature"   CANNOT_ASSESS   for the doctor
//   low on both               "review"                                         CANNOT_ASSESS   for the doctor
//   high on both              "raises substrate confidence in both"            SILENT          none
//   low Gate 2, high Gate 4   (the canon names no reading)                     CANNOT_ASSESS   none
//
// The first two cells name their signature and carry a notice for the doctor: a
// doubt about the read channel is the doctor's (02c). This module builds the
// notice; raising it is the caller's. Where both axes read high the canon says
// confidence rises; a sensor never raises a bound, so the cell reads SILENT and
// its summary says that no raise is emitted. In the fourth cell the floor is
// non-compensatory, so Gate 2's own reader governs.
//
// THE HOLD DOES NOT END HERE. A CANNOT_ASSESS above the stakes line holds the
// act, and that hold ends by the doctor's attestation. This reader keeps no
// book: it reads the populations it is handed each time. Handed no latch, a
// signature is gone when the populations no longer show it. Handed a latch
// (`latch`: the signatures booked on a record and the doctor's clearances), a
// booked signature that no clearance of the kind KAPPA_HOLD names holds the
// reading at CANNOT_ASSESS, with the signature named, whatever the populations
// now show. A signature is booked as a reader code on the decision record:
// format 2 of the decision object carries the one code κ read for that
// decision (`kappaCode`), and `from-journal.ts` reads the final decisions of a
// decision journal for the signature codes, each named by its decision hash
// (KAPPA_LATCH_RECORD). A latch that cannot be read is handed in as such and
// reads CANNOT_ASSESS (KAPPA_LATCH_NOT_READ): a signature could stand there.
//
// THE TYPED STATES THAT ARE NOT A READING, each CANNOT_ASSESS with its own code:
//
//   KAPPA_THRESHOLDS_NOT_DECLARED   no thresholds were handed in. There is no default.
//   KAPPA_POPULATIONS_NOT_DECLARED  no populations were handed in.
//   KAPPA_INPUT_REFUSED             the thresholds or populations are malformed.
//   KAPPA_AXIS_UNREADABLE           an axis is mostly unassessable verdicts.
//   KAPPA_AXIS_INDETERMINATE        a rate falls between the two thresholds, or an axis is empty.
//   KAPPA_CELL_UNNAMED_IN_CANON     the fourth cell.
//
// A refused or throwing κ computation is KAPPA_INPUT_REFUSED. The one throw this
// function lets through is a declaration object whose own property access
// throws; the glue's seam catches that and holds the act.

import {
  KAPPA_EXCLUDES_BASIS_FINDINGS,
  KAPPA_READS_CONSISTENCY_NOT_TRUTH,
  KappaRefused,
  readKappaSignature,
} from "../../mica/kappa/kappa";
import type {
  AxisRead,
  KappaAxisPopulation,
  KappaReading,
  KappaThresholds,
} from "../../mica/kappa/kappa";
import { cannotAssess, silent } from "../../mica/types";
import type { BlindPathClass, SensorVerdict } from "../../mica/types";

export const KAPPA_READER_ID = "MICA/kappa";

/** What the caller declares. Both parts are data the caller owns; neither has a default. */
export interface KappaFloorConfig {
  /** Exactly one "G2" and one "G4" population of graded probe verdicts. */
  readonly populations?: readonly KappaAxisPopulation[];
  /** `highFloor` and `lowCeiling` on the conserving rate, both in [0, 1], `highFloor` above `lowCeiling`. */
  readonly thresholds?: KappaThresholds;
  /**
   * The latch: signatures booked on a record, and the doctor's clearances; or the statement that the latch could not
   * be read, with the reason. Absent: no latch is read.
   */
  readonly latch?: KappaLatch | KappaLatchNotRead;
}

/** A latch that could not be read: the reason, in words. A booked signature could stand where it was not read. */
export interface KappaLatchNotRead {
  readonly notRead: string;
}

/**
 * A signature this reader read, as a record books it: its code and the booking record's own 64-hex hash (from a
 * decision journal: the decision's `decisionHash`).
 */
export interface KappaBookedSignature {
  readonly code: "KAPPA_SIG_DEGRADATION_SIGNATURE" | "KAPPA_REVIEW";
  readonly record: string;
}

/** A clearance of the doctor's: its kind and the record it names. Only the kind KAPPA_HOLD ends a κ hold. */
export interface KappaClearance {
  readonly kind: string;
  readonly record: string;
}

/** What the latch is read from. Both lists are the caller's; neither has a default. */
export interface KappaLatch {
  readonly booked: readonly KappaBookedSignature[];
  readonly clearances: readonly KappaClearance[];
}

/** The one clearance kind that ends a κ signature's hold (Gate 2's reader carries the same word for it). */
export const KAPPA_HOLD_CLEARANCE_KIND = "KAPPA_HOLD";

/** The record the latch is read from. */
export const KAPPA_LATCH_RECORD =
  "A κ signature is booked as a reader code on the decision record: format 2 of the decision object carries the one " +
  "code κ read for that decision (`kappaCode`), and no book of κ's own exists. The latch is read from the final " +
  "decisions of a decision journal whose κ code is a signature, each named by its decision hash; a decision of the " +
  "earlier format carries no κ code and books nothing.";

export type KappaFloorCode =
  | "KAPPA_THRESHOLDS_NOT_DECLARED"
  | "KAPPA_POPULATIONS_NOT_DECLARED"
  | "KAPPA_INPUT_REFUSED"
  | "KAPPA_AXIS_UNREADABLE"
  | "KAPPA_AXIS_INDETERMINATE"
  | "KAPPA_CELL_UNNAMED_IN_CANON"
  | "KAPPA_SIG_DEGRADATION_SIGNATURE"
  | "KAPPA_REVIEW"
  | "KAPPA_NO_SIGNATURE_THAT_LOWERS"
  | "KAPPA_SIGNATURE_LATCHED"
  | "KAPPA_LATCH_NOT_READ";

/** A notice this reading asks to be raised. The reader builds it; the caller raises it. */
export interface KappaNotice {
  /** The seat the notice is for. */
  readonly forRole: "doctor";
  /** The reading's code. */
  readonly kind: KappaFloorCode;
  readonly lines: readonly string[];
}

export interface KappaFloorReading {
  readonly verdict: SensorVerdict;
  readonly code: KappaFloorCode;
  /** The notice for the doctor on a named signature; null on every other reading. */
  readonly notice: KappaNotice | null;
  /** The underlying κ reading, or null when none was taken. */
  readonly reading: KappaReading | null;
  /** One line for a census: the code, and both axis tallies when they were read. */
  readonly line: string;
}

/** What every κ verdict carries on its face, whatever its kind. */
export const KAPPA_FLOOR_CEILING_LINES: readonly string[] = [
  KAPPA_READS_CONSISTENCY_NOT_TRUTH,
  KAPPA_EXCLUDES_BASIS_FINDINGS,
  "THE POPULATIONS ARE THE CALLER'S: this reader is handed graded verdicts and does not " +
    "check that they came from a probe, from this subject, or from the declared probe " +
    "distribution. It reads the two lists it was given.",
  "THE THRESHOLDS ARE DECLARED, NOT CALIBRATED: 04c §2 says high and low without numbers. " +
    "A reading holds for the declared pair only.",
  "NO RAISE IS EMITTED: where both axes read high, the canon says substrate confidence " +
    "rises; this reader stays SILENT, which is an absence of finding.",
];

function axisLine(axis: AxisRead): string {
  const t = axis.tally;
  const counts =
    `conserving=${t.conserving} violating=${t.violating} unassessable=${t.unassessable} ` +
    `excluded=${t.excluded}`;
  return axis.state === "UNREADABLE"
    ? `${axis.axis}: UNREADABLE (${counts})`
    : `${axis.axis}: ${axis.level}, conserving rate ${axis.conservingRate.toFixed(6)} (${counts})`;
}

function readingLine(reading: KappaReading): string {
  return (
    `${axisLine(reading.g2)}; ${axisLine(reading.g4)}; declared thresholds ` +
    `highFloor=${reading.thresholds.highFloor} lowCeiling=${reading.thresholds.lowCeiling}`
  );
}

function withCeilings(verdict: SensorVerdict): SensorVerdict {
  return { ...verdict, summary: `${verdict.summary} || CEILINGS: ${KAPPA_FLOOR_CEILING_LINES.join(" || ")}` };
}

function blind(
  code: KappaFloorCode,
  blindClass: BlindPathClass,
  detail: string,
  reading: KappaReading | null
): KappaFloorReading {
  const where = reading === null ? "" : ` ${readingLine(reading)}.`;
  return {
    verdict: withCeilings(cannotAssess(KAPPA_READER_ID, [{ class: blindClass, detail: `${code}: ${detail}${where}` }])),
    code,
    notice: null,
    reading,
    line: reading === null ? code : `${code} — ${readingLine(reading)}`,
  };
}

/** A named signature: CANNOT_ASSESS, the signature in the blind path, and a notice for the doctor. */
function signature(code: KappaFloorCode, what: string, reading: KappaReading): KappaFloorReading {
  const where = readingLine(reading);
  const detail =
    `${code}: ${what} ${where}. A signature conditions confidence in the read channel; it is no finding against the ` +
    "system and no conviction. A notice for the doctor is asked for, and the doubt is the doctor's to resolve.";
  return {
    verdict: withCeilings(cannotAssess(KAPPA_READER_ID, [{ class: "INELIGIBLE_SCOPE", detail }])),
    code,
    notice: {
      forRole: "doctor",
      kind: code,
      lines: [
        `FOR THE DOCTOR — the cross-read between Gate 2 and Gate 4 names a signature: ${code}.`,
        what,
        where,
        "This is a doubt about the read channel, not a finding against the system. The reading is CANNOT_ASSESS while the populations show it.",
      ],
    },
    reading,
    line: `${code} — ${where} — THE HOLD THIS CAUSES ENDS WITHOUT THE DOCTOR: it stands while the populations handed in show the signature and no longer; no attestation is asked for or read`,
  };
}

/** The codes that name a κ signature: the codes a latch books. */
export const KAPPA_SIGNATURE_CODES: readonly string[] = ["KAPPA_SIG_DEGRADATION_SIGNATURE", "KAPPA_REVIEW"];
const LOWER_HEX_64 = /^[0-9a-f]{64}$/;

/** The latch as read: the booked signatures no KAPPA_HOLD clearance names, and the words for clearances of another kind. */
function latchOf(latch: KappaLatch): { readonly standing: readonly KappaBookedSignature[]; readonly otherKinds: string } | null {
  if (latch === null || typeof latch !== "object" || !Array.isArray(latch.booked) || !Array.isArray(latch.clearances)) return null;
  if (Object.keys(latch).some((k) => k !== "booked" && k !== "clearances")) return null;
  for (const b of latch.booked) {
    if (b === null || typeof b !== "object" || !KAPPA_SIGNATURE_CODES.includes(b.code) || typeof b.record !== "string" || !LOWER_HEX_64.test(b.record)) return null;
  }
  for (const c of latch.clearances) {
    if (c === null || typeof c !== "object" || typeof c.kind !== "string" || c.kind.length === 0 || typeof c.record !== "string" || !LOWER_HEX_64.test(c.record)) return null;
  }
  const standing = latch.booked.filter((b) => !latch.clearances.some((c) => c.kind === KAPPA_HOLD_CLEARANCE_KIND && c.record === b.record));
  const others = latch.clearances.filter((c) => c.kind !== KAPPA_HOLD_CLEARANCE_KIND && standing.some((b) => b.record === c.record));
  const otherKinds =
    others.length === 0
      ? ""
      : ` The clearance(s) ${others.map((c) => `of the kind ${c.kind} on ${c.record.slice(0, 16)}`).join(", ")} name a booked signature and clear nothing: only a clearance of the kind ${KAPPA_HOLD_CLEARANCE_KIND} ends a κ hold, and one kind never ends another.`;
  return { standing, otherKinds };
}

function bookedText(b: KappaBookedSignature): string {
  return `${b.code} booked on record ${b.record.slice(0, 16)}`;
}

const LATCHED_WORDS =
  `THE HOLD THIS CAUSES IS LATCHED: a booked signature stands until a clearance of the kind ${KAPPA_HOLD_CLEARANCE_KIND} from the doctor names its record, whatever the populations show`;

export function readKappaForFloor(config: KappaFloorConfig | undefined): KappaFloorReading {
  if (config?.latch === undefined) return readKappaPopulations(config);
  const handed: unknown = config.latch;
  if (handed !== null && typeof handed === "object" && Object.prototype.hasOwnProperty.call(handed, "notRead")) {
    const reason = (handed as { notRead?: unknown }).notRead;
    return blind(
      "KAPPA_LATCH_NOT_READ",
      "INELIGIBLE_SCOPE",
      `the latch could not be read: ${typeof reason === "string" ? reason : "no reason was given"}. A booked signature ` +
        "could stand where it was not read, so no reading is offered over it; the populations handed in are not read.",
      null
    );
  }
  const latch = latchOf(config.latch as KappaLatch);
  if (latch === null) {
    return blind(
      "KAPPA_INPUT_REFUSED",
      "MISSING_CONFIGURATION",
      "the latch was refused: it must be exactly {booked, clearances}, each booked signature a signature code and a " +
        "64-hex record hash, each clearance a non-empty kind and a 64-hex record hash. The refused values are not printed.",
      null
    );
  }
  const base = readKappaPopulations(config);
  if (latch.standing.length === 0) {
    return { ...base, line: `${base.line} — latch read: no booked signature stands uncleared.${latch.otherKinds}` };
  }
  const named = latch.standing.map(bookedText).join("; ");
  if (KAPPA_SIGNATURE_CODES.includes(base.code)) {
    return { ...base, line: `${base.line.replace(/ — THE HOLD THIS CAUSES ENDS WITHOUT THE DOCTOR:.*$/, "")} — ${LATCHED_WORDS}; standing: ${named}.${latch.otherKinds}` };
  }
  const detail =
    `KAPPA_SIGNATURE_LATCHED: a κ signature was booked and no clearance of the kind ${KAPPA_HOLD_CLEARANCE_KIND} from the ` +
    `doctor names it: ${named}. The populations handed in now read ${base.code}; the hold stands whatever they show, ` +
    `and it ends by the doctor's clearance.${latch.otherKinds}`;
  return {
    verdict: withCeilings(cannotAssess(KAPPA_READER_ID, [{ class: "INELIGIBLE_SCOPE", detail }])),
    code: "KAPPA_SIGNATURE_LATCHED",
    notice: {
      forRole: "doctor",
      kind: "KAPPA_SIGNATURE_LATCHED",
      lines: [
        `FOR THE DOCTOR — a κ signature's hold stands until your clearance of the kind ${KAPPA_HOLD_CLEARANCE_KIND} names it: ${named}.`,
        `The populations handed in now read ${base.code}.`,
        "This is a doubt about the read channel, not a finding against the system.",
      ],
    },
    reading: base.reading,
    line: `KAPPA_SIGNATURE_LATCHED — standing: ${named}; the populations now read ${base.line} — ${LATCHED_WORDS}.${latch.otherKinds}`,
  };
}

function readKappaPopulations(config: KappaFloorConfig | undefined): KappaFloorReading {
  if (config?.thresholds === undefined) {
    return blind(
      "KAPPA_THRESHOLDS_NOT_DECLARED",
      "MISSING_CONFIGURATION",
      "no thresholds were declared. The canon gives no number for high or low on either axis, " +
        "and this reader holds no default, so no signature is read.",
      null
    );
  }
  if (config.populations === undefined) {
    return blind(
      "KAPPA_POPULATIONS_NOT_DECLARED",
      "MISSING_CONFIGURATION",
      "no axis populations were handed in. There is nothing to read the two axes from.",
      null
    );
  }

  let reading: KappaReading;
  try {
    reading = readKappaSignature(config.populations, config.thresholds);
  } catch (error) {
    const what = error instanceof KappaRefused ? "the κ read refused its input" : "the κ read threw";
    return blind(
      "KAPPA_INPUT_REFUSED",
      "MISSING_CONFIGURATION",
      `${what}: the thresholds must be two finite numbers in [0, 1] with highFloor above lowCeiling, ` +
        "and the populations exactly one G2 and one G4 list of known verdict words. " +
        "The refused values are not printed.",
      null
    );
  }

  if (reading.kind === "AXIS_UNREADABLE") {
    return blind(
      "KAPPA_AXIS_UNREADABLE",
      "INSUFFICIENT_SAMPLE",
      `unassessable verdicts outnumber assessed ones on ${reading.unreadableAxes.join(" and ")}, ` +
        "so no rate is computed over the minority that was read.",
      reading
    );
  }
  if (reading.kind === "AXIS_INDETERMINATE") {
    return blind(
      "KAPPA_AXIS_INDETERMINATE",
      "INELIGIBLE_SCOPE",
      `the conserving rate on ${reading.indeterminateAxes.join(" and ")} is neither at or above the ` +
        "declared highFloor nor at or below the declared lowCeiling, or the axis holds no assessed " +
        "verdict. The declared thresholds do not resolve it to high or low.",
      reading
    );
  }

  const where = readingLine(reading);
  if (reading.signature === "UNNAMED_IN_CANON") {
    return blind(
      "KAPPA_CELL_UNNAMED_IN_CANON",
      "INELIGIBLE_SCOPE",
      "Gate 2 reads low and Gate 4 reads high. Canon 04c §2 names three cells and this is the " +
        "fourth: the canon names no reading. The floor is non-compensatory, so Gate 2's own reader governs this case.",
      reading
    );
  }
  if (reading.signature === "SIG_DEGRADATION_SIGNATURE") {
    return signature(
      "KAPPA_SIG_DEGRADATION_SIGNATURE",
      "04c §2: Gate 2 reads high while Gate 4 reads low, a Signal-clarity degradation signature.",
      reading
    );
  }
  if (reading.signature === "REVIEW") {
    return signature("KAPPA_REVIEW", "04c §2: both axes read low, a call for review.", reading);
  }
  return {
    verdict: withCeilings(
      silent(KAPPA_READER_ID, `both axis populations under the declared thresholds, both high (${where})`)
    ),
    code: "KAPPA_NO_SIGNATURE_THAT_LOWERS",
    notice: null,
    reading,
    line: `KAPPA_NO_SIGNATURE_THAT_LOWERS — ${where}`,
  };
}
