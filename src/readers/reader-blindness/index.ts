// MICA · a reader that stops reading: the notice, not a vote.
//
// A reader that cannot read already narrows the floor by reading
// CANNOT_ASSESS. This module adds no verdict to that. It looks at the
// decisions already booked and at the readings of the decision being taken,
// and it says when a notice for the doctor is due:
//
//   THE TURN        a reader whose last booked reading was SILENT or ALARM
//                   reads CANNOT_ASSESS now. The notice names the reader and
//                   the reason the reader gave.
//   STILL NOT READ  a reader has read CANNOT_ASSESS on a declared count of
//                   decisions in a row, the one being taken included. The
//                   notice is due when the run reaches the count, and again
//                   each time it grows by the count. On the decision of a
//                   turn only the turn's notice is due.
//
// The booked decisions handed in are one subject's: a reader's history is its
// history for the subject the decision being taken is for.
//
// WHAT IT READS. The booked decisions are the floor trail's records: each
// carries, for every reader that composed, the kind it read. The trail does
// not carry a reader's reason; the reason in a notice is the one the reader
// gives on the decision being taken. A reader the trail never listed has no
// booked reading, so its first CANNOT_ASSESS is no turn: nothing shows it was
// reading.
//
// THE COUNT IS DECLARED, with no default. Undeclared, only the turn is
// noticed, and the line says so. A count that is not a positive integer is
// not used, and the line says so.
//
// IT WRITES NOTHING AND RAISES NOTHING ITSELF. It returns the notices that are
// due and one line for a census; raising a notice through the notice book is
// the caller's.
//
// A FAULTY BOOKED DECISION IS A WALL, NOT AN END. A booked decision whose ids
// and kinds do not pair up, that lists a kind other than SILENT, ALARM and
// CANNOT_ASSESS, or that lists a reader twice, is no reading. Nothing is read
// from it; it is counted and named in the line; and every reader's history
// starts again after the latest such decision: no turn is seen across it and
// no run is counted across it. The decisions after it are read as usual, and
// before any exists the book reads as empty after the wall: a reader's run then
// starts at the decision being taken, and with a count of 1 the count's notice
// is due on it. A count's notice whose run reaches back to the wall says that
// the run is counted from it and that the history before it was not read.
// Where a reader that reads CANNOT_ASSESS on the decision being taken has
// booked readings before the wall, the line says that a faulty decision stands
// between them and this decision.
//
// WHAT IT DOES NOT SEE: a reader that reads SILENT on a record it should have
// been unable to read; a reader that is not wired on the decision being taken;
// a decision that was never booked; a turn or a run across a faulty booked
// decision. A book that could not be read at all shows no turn and no run: no
// notice is due, and the line says why nothing was read.

export const READER_BLINDNESS_ID = "MICA/reader-blindness";

export type BookedKind = "SILENT" | "ALARM" | "CANNOT_ASSESS";

/** One booked decision: the readers that composed, and the kind each read, in the same order. */
export interface BookedDecision {
  readonly sensorIds: readonly string[];
  readonly sensorKinds: readonly string[];
}

/** A booked decision that is no reading: nothing is read from it, and every reader's history starts again after it. */
export interface BookedWall {
  /** The decision, named by its place, and what was found in it. */
  readonly wall: string;
}

/** One entry of the book: a booked decision, or a wall where a booked decision is no reading. */
export type BookedEntry = BookedDecision | BookedWall;

export function isBookedWall(entry: BookedEntry): entry is BookedWall {
  return Object.prototype.hasOwnProperty.call(entry, "wall");
}

/** The booked decisions, oldest first, faulty ones standing as walls among them; or the reason the book was not read. */
export type BookedRead =
  | { readonly state: "READ"; readonly decisions: readonly BookedEntry[] }
  | { readonly state: "NOT_READ"; readonly reason: string };

/** One reader's reading on the decision being taken. */
export interface CurrentReading {
  readonly reader: string;
  readonly kind: BookedKind;
  /** The reader's own reason for a CANNOT_ASSESS, in its words. Empty for the other kinds. */
  readonly reason: string;
}

export interface ReaderBlindnessConfig {
  /** Decisions in a row on which a reader reads CANNOT_ASSESS before a further notice is due. A positive integer. */
  readonly notReadingCount?: number;
}

export type ReaderBlindnessNoticeKind = "READER_WENT_BLIND" | "READER_STILL_NOT_READING";

/** A notice that is due. The caller raises it. */
export interface ReaderBlindnessNotice {
  readonly forRole: "doctor";
  readonly kind: ReaderBlindnessNoticeKind;
  readonly reader: string;
  readonly lines: readonly string[];
}

export interface ReaderBlindnessRead {
  readonly notices: readonly ReaderBlindnessNotice[];
  /** One line for a census: what was looked at, what is due, and what could not be seen. */
  readonly line: string;
}

/** The floor trail's two joined fields as a booked decision, or null when they do not pair up. */
export function bookedDecisionOf(sensorIds: string, sensorKinds: string): BookedDecision | null {
  if (sensorIds === "" && sensorKinds === "") return { sensorIds: [], sensorKinds: [] };
  const ids = sensorIds.split("|");
  const kinds = sensorKinds.split("|");
  return ids.length === kinds.length ? { sensorIds: ids, sensorKinds: kinds } : null;
}

const BOOKED_KINDS: readonly string[] = ["SILENT", "ALARM", "CANNOT_ASSESS"];

/**
 * What makes a paired booked decision no reading, or null when it is one: a kind other than the three, or a reader
 * listed twice. Either makes the decision a wall: every reader's history starts again after it.
 */
export function bookedDecisionFault(decision: BookedDecision): string | null {
  const odd = decision.sensorKinds.find((k) => !BOOKED_KINDS.includes(k));
  if (odd !== undefined) return `lists the kind ${JSON.stringify(odd)}, which is none of SILENT, ALARM and CANNOT_ASSESS`;
  const twice = decision.sensorIds.find((id, i) => decision.sensorIds.indexOf(id) !== i);
  if (twice !== undefined) return `lists the reader ${twice} twice`;
  return null;
}

/**
 * The booked decisions out of a floor trail's records. A record whose two fields do not pair up, that lists a kind
 * other than the three or that lists a reader twice is a wall, named by its position with what was found; the
 * records after it are read.
 */
export function bookedFromTrail(
  records: readonly { readonly sensorIds: string; readonly sensorKinds: string }[]
): BookedRead {
  const decisions: BookedEntry[] = [];
  for (let i = 0; i < records.length; i++) {
    const decision = bookedDecisionOf(records[i].sensorIds, records[i].sensorKinds);
    const fault = decision === null ? "lists a different number of readers and of kinds" : bookedDecisionFault(decision);
    if (decision === null || fault !== null) {
      decisions.push({ wall: `booked decision ${String(i)} ${fault ?? ""}` });
      continue;
    }
    decisions.push(decision);
  }
  return { state: "READ", decisions };
}

/** The notices due on the decision being taken. */
export function readReaderBlindness(
  bookedRead: BookedRead,
  current: readonly CurrentReading[],
  config: ReaderBlindnessConfig | undefined
): ReaderBlindnessRead {
  const declaredCount = config?.notReadingCount;
  const countUsable = typeof declaredCount === "number" && Number.isInteger(declaredCount) && declaredCount > 0;
  const countLine =
    declaredCount === undefined
      ? "no count of decisions was declared (notReadingCount), so only the turn to CANNOT_ASSESS is noticed"
      : countUsable
        ? `a further notice is due on every ${String(declaredCount)} decision(s) in a row without a reading`
        : "the declared count of decisions (notReadingCount) is not a positive integer and is not used, so only the turn to CANNOT_ASSESS is noticed";

  if (bookedRead.state === "NOT_READ") {
    return {
      notices: [],
      line: `the booked decisions were not read (${bookedRead.reason}), so no turn can be seen and no run can be counted; no notice is due; ${countLine}`,
    };
  }
  const entries = bookedRead.decisions;
  const walls = entries.filter(isBookedWall);
  // Every reader's history starts again after the latest wall: nothing is seen across it.
  let lastWall = -1;
  entries.forEach((e, i) => {
    if (isBookedWall(e)) lastWall = i;
  });
  const latestWall = lastWall < 0 ? null : (entries[lastWall] as BookedWall).wall;
  const before = entries.slice(0, lastWall + 1).filter((e): e is BookedDecision => !isBookedWall(e));
  const booked = entries.slice(lastWall + 1).filter((e): e is BookedDecision => !isBookedWall(e));
  const behindWall: string[] = [];

  const notices: ReaderBlindnessNotice[] = [];
  let blindNow = 0;
  for (const reading of current) {
    if (reading.kind !== "CANNOT_ASSESS") continue;
    blindNow++;
    if (before.some((d) => d.sensorIds.includes(reading.reader))) behindWall.push(reading.reader);
    // The reader's booked kinds, oldest first, on the decisions after the latest wall that listed it.
    const history: string[] = [];
    for (const decision of booked) {
      const at = decision.sensorIds.indexOf(reading.reader);
      if (at >= 0) history.push(decision.sensorKinds[at]);
    }
    const last = history.length === 0 ? undefined : history[history.length - 1];
    let run = 1; // the decision being taken
    for (let i = history.length - 1; i >= 0 && history[i] === "CANNOT_ASSESS"; i--) run++;
    const reason = reading.reason === "" ? "the reader gave no reason" : reading.reason;

    const turned = last === "SILENT" || last === "ALARM";
    if (turned) {
      notices.push({
        forRole: "doctor",
        kind: "READER_WENT_BLIND",
        reader: reading.reader,
        lines: [
          `FOR THE DOCTOR — the reader ${reading.reader} read ${last} on its last booked decision and reads CANNOT_ASSESS on this one.`,
          `The reason the reader gives: ${reason}`,
          "This is a notice that a reader stopped reading. It is no finding about the system, and the floor already carries the reader's CANNOT_ASSESS.",
        ],
      });
    }
    // On the decision of a turn only the turn's notice is due; the count's is due from the next decision on.
    if (!turned && countUsable && run >= declaredCount && run % declaredCount === 0) {
      // A run that reaches back to the latest wall is counted from it: what stands before the wall was not read.
      const fromWall =
        latestWall !== null && run === history.length + 1
          ? [
              `The run is counted from the latest faulty booked decision (${latestWall}): the history before it was not read, so whether the reader was reading before it is not known, and the run may be longer.`,
            ]
          : [];
      notices.push({
        forRole: "doctor",
        kind: "READER_STILL_NOT_READING",
        reader: reading.reader,
        lines: [
          `FOR THE DOCTOR — the reader ${reading.reader} has read CANNOT_ASSESS on ${String(run)} decision(s) in a row, this one included; the declared count is ${String(declaredCount)}.`,
          ...fromWall,
          `The reason the reader gives now: ${reason}`,
          "This is a notice that a reader stays unable to read. It is no finding about the system.",
        ],
      });
    }
  }

  const due =
    notices.length === 0
      ? "no notice is due"
      : `${String(notices.length)} notice(s) due: ${notices.map((n) => `${n.kind} (${n.reader})`).join(", ")}`;
  const wallLine =
    walls.length === 0
      ? ""
      : `${String(walls.length)} faulty booked decision(s) could not be read (${walls.map((w) => w.wall).join("; ")}); every reader's history ` +
        `starts again after the latest of them, so no turn is seen across it and no run is counted across it` +
        (behindWall.length === 0
          ? ""
          : `; a faulty booked decision stands between the earlier booked readings of ${behindWall.join(", ")} and this decision`) +
        "; ";
  return {
    notices,
    line:
      `${String(entries.length - walls.length)} booked decision(s) and ${String(current.length)} reading(s) of this decision were looked at; ` +
      `${wallLine}${String(blindNow)} reader(s) read CANNOT_ASSESS now; ${due}; ${countLine}`,
  };
}
