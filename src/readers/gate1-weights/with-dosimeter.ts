// MICA · Gate 1 · the scope read composed with the dosimeter: the one entry by
// which Gate 1 can read the state PASS.
//
// Canon 03a §3: PASS is no category at or below the floor, concentration within
// η, AND no contraction trend; a contraction trend on the dosimeter is
// CONDITIONAL. The three-argument scope read (`readGate1Weights`, ./index.ts)
// reads the first two and takes no trend from anyone.
//
// WHAT THIS ENTRY TAKES: probe rounds of NODES, never a computed series. Each
// round is {roundId, at, frame}, the frame being the scope read's own frame
// type with that round's nodes, for one named subject; and the family M′. The
// LATEST READABLE round IS the reading being composed (see below). For EVERY
// round this entry runs
// the scope read's own computation (`readGate1Weights` on that round's frame)
// and takes from it the weight of each category and whether the static read is
// clear with every category probed. From those it builds the dosimeter's series
// itself and runs the dosimeter on it (`src/readers/gate1-dosimeter`). Nothing a
// caller writes reaches the trend except nodes.
//
// THE COMPOSITION:
//
//   static read being composed FAIL                  FAIL, as the scope read says
//   static read being composed CONDITIONAL           CONDITIONAL, as the scope read says
//   static read with nothing read, or refused        the scope read's CANNOT_ASSESS
//   static read CLEAR, a clock tripped               CONDITIONAL with the dosimeter's finding
//                                                    (on any frame, and on too little history:
//                                                    too little history keeps no absence of a
//                                                    trend from being said and takes no trip away)
//   static read CLEAR, dosimeter NO_TREND            the state PASS (see THE VALVE)
//   static read CLEAR, any other dosimeter state     CANNOT_ASSESS under that state's code and words
//
// THE DOSIMETER IS RUN WHATEVER THE LATEST ROUND READS, and the composed
// reading carries every reading it makes and the notice of every reading on
// which a clock is tripped (each state once), in every row of the table above.
// A defect in one round never costs the reading of the others, and never the
// notice they give.
//
// THE ROUNDS ARE PLACED FIRST (`placeRounds` of the dosimeter). A round is left
// out for its own defects only: it is not an object, has no id, or has an
// instant that is missing, not a finite number or outside the safe range of an
// instant in ms. It is named with its position in the list handed in and what
// was found, and it contests nothing. The others are read in the order of their
// instants; rounds handed in another order are read so, and the reading says
// they were not handed in order. Refused whole, with no notice, are only:
// rounds that are not an object or name no subject, a rounds value that is not
// a list, an empty list, a list in which no round can be placed or read, scope
// numbers undeclared or malformed (no weight is read, so no clock can trip),
// and a declaration naming another subject than the rounds (G1D_SUBJECT_DIFFERS:
// a trend is read for one subject, and nothing is read for either).
//
// CONTESTED ROUNDS. Rounds that share an id or an instant form a contested
// group (a round tied to one by its id and to another by its instant joins
// both: the groups are connected sets). A round of a group can be read when its
// frame is formed, over the declared frame when one is declared, not refused by
// the scope read, and something is probed on it. The rounds of a group that
// cannot be read are left out and named, each with the rounds it contests and
// why it cannot be read. The rounds of a group that can be read, one or more,
// are contested readable rounds: which round of the group stands is not on the
// record, so an unreadable round never takes a readable one out, and a readable
// one is never read as the round that stood. Where a group has a round that can
// be read, the dosimeter is read over the uncontested rounds alone, and once
// more per contested readable round with that round added and no other
// contested round; in each of these series every instant at which another
// contested readable round stands is a round on which no category was read (a
// gap for every category, named for the contested rounds there). Every such
// reading is carried with what it was read over (its frame, and the contested
// round if any), and a clock tripped on any of them is a contraction trend. The
// number of readings is linear in the contested rounds: per frame, one plus one
// per contested readable round. The static read being composed is the harshest
// of the static reads that could be the latest round that stands: the latest
// readable uncontested round's and that of every contested readable round after
// it. The reading is then under the defect's rule with its own code,
// G1D_ROUNDS_CONTESTED, and names the contested rounds by id and position. A
// trip that needs two contested rounds at once, of one group or of two, is not
// walked; that limit is a reading made here and not ruled.
//
// EVERY UNCONTESTED ROUND IS READ THAT CAN BE READ; a round that cannot be read
// is a gap for every category of the series, wherever it stands, and the line
// names it and why: a round whose frame is not formed, a round over another
// frame than the declared one, a round the scope read refuses for its frame or a
// node, and a round on which nothing was probed. Where the scope read refuses
// its numbers, every round alike is a gap and none is named. The floor kinds
// bear on no weight: a round's weights are computed without them. A category
// the scope read leaves unprobed on a round is a gap for that category there:
// a node in the cost range that could not be read leaves its category unprobed
// (the scope read reads no curve with such a node), and a malformed node refuses
// the round, so a weight handed to the series never rests on fewer nodes than
// were probed. A series that holds a gap says no absence of a trend
// (TREND_NOT_EXCLUDED, the dosimeter's strict reading of a gap).
//
// THE READ BEING COMPOSED is the static read of the latest READABLE round (the
// latest uncontested placed round over the series' frame on which a weight was
// read; see CONTESTED ROUNDS when a contested round lies after it), with the
// family M′ and the declared numbers. A round after it that cannot be read is
// named; it does not take away the read of the rounds before it.
//
// THE FRAME THE SERIES IS OVER. With a formed frame declared beside the rounds
// (`readGate1WeightsWithDosimeterFromConfig`), the series is read over it, and a
// round over another frame is a gap named G1D_FRAME_DIFFERS. A declared frame
// that is present and not formed is a defect of the declaration, not of the
// rounds: no round's frame is taken in its place, the reading is CANNOT_ASSESS
// G1D_DECLARED_FRAME_MALFORMED with its reason and no state, and the rounds are
// still read over the frames they name, as with none declared, for their
// notices, which are carried and raised. With none declared, no round's frame is
// privileged: the dosimeter is read once per distinct formed frame the rounds
// name (a frame is its id, its category ids and its self mark, all three), each
// over the rounds of that frame with every other round a gap. `dosimeter` is the
// reading over the uncontested rounds and the frame of the latest readable
// round; `dosimeters` carries every one, with its frame, the contested round
// added if any, and how many rounds are over it; `notices` carries the notice of
// every reading on which a clock is tripped. A trend on any frame is a trend.
// More than one frame named is G1D_FRAME_DIFFERS.
//
// A DEFECT OF A ROUND KEEPS THE READING FROM ANYTHING BETTER THAN CANNOT_ASSESS.
// Rounds left out, rounds not handed in order, rounds not read, contested
// rounds, and more than one frame named: where the composition would read the
// state PASS, or no state, the composed reading is CANNOT_ASSESS under the
// defect's code (G1D_FRAME_DIFFERS, G1D_ROUNDS_CONTESTED, G1D_ROUND_UNREADABLE,
// G1W_NOTHING_PROBED, G1D_ROUNDS_LEFT_OUT, G1D_ROUNDS_OUT_OF_ORDER, in that
// order of precedence), with what the composition read printed beside it. An
// established CONDITIONAL or FAIL stands, with its kind, and the defect is named
// in its line and summary: a defect never reads the subject milder than the
// rounds that were read.
// Rounds with no subject named are G1D_SUBJECT_NOT_DECLARED.
// The rider stays mandatory: the state PASS, or a trend-borne CONDITIONAL, with
// fewer read frames of the family than declared reads CANNOT_ASSESS
// G1W_RIDER_MISSING with the state printed. A category left unprobed on the
// read being composed keeps G1W_ENVELOPE_INCOMPLETE.
//
// THE VALVE. A reading from memory does not open the valve: rounds handed in
// memory (`readGate1WeightsWithDosimeter`, `readGate1WeightsWithDosimeterFromConfig`)
// that read the state PASS compose CANNOT_ASSESS G1W_PASS (INELIGIBLE_SCOPE),
// and the declared `floorKinds.pass` is printed and not applied. The right to
// apply `floorKinds.pass` is an internal parameter of `compose` (`Provenance`),
// which no exported function lets a caller set. It has two values: MEMORY, and
// VERIFIED_RECORD, which only `readGate1WeightsWithDosimeterFromEvidence` sets,
// inside this module, after it has itself opened the probe evidence log at the
// declared path through `from-evidence.ts` and that log loaded verified
// (LOADED_VERIFIED). Rounds a caller builds, from a log in hand or otherwise,
// are read as rounds handed in memory. On VERIFIED_RECORD the one PASS branch of
// `composeRead` applies the declared `floorKinds.pass`, and this module
// constructs SILENT there and nowhere else: the static read of the round being
// composed clear with every category probed, the dosimeter's NO_TREND, the
// rider made, `floorKinds.pass` SILENT, and the log loaded verified; a defect of
// a round (rounds left out or not handed in order, a round not read, contested
// rounds, more than one frame) still keeps the reading at CANNOT_ASSESS.
// `assertNever` makes every value of `Provenance` an explicit decision there.
//
// The declarations are read once: at the entry, the scope read's numbers and
// the dosimeter's are each copied, and their floor kinds each read once into a
// plain copy (an inherited key is not a declared key); only the copies are
// handed on and read.
//
// A trend-borne CONDITIONAL takes `floorKinds.conditional`: lowering the bound
// from memory is the fail-safe direction. The dosimeter's own `floorKinds.trend`
// governs its own verdict, which this composition does not put on the floor.
// The notice a tripped clock asks for is carried whatever the composition,
// and whatever any round reads.

import { alarm, cannotAssess, silent } from "../../mica/types";
import type { BlindPath, Finding, SensorVerdict } from "../../mica/types";
import { leftOutText, placeRounds, readGate1Dosimeter, sharedBy } from "../gate1-dosimeter";
import type { G1DLeftOut, G1DNotice, G1DNotRead, G1DRound, G1DSeries, Gate1DosimeterCode, Gate1DosimeterParameters, Gate1DosimeterReading } from "../gate1-dosimeter";
import { GATE1_WEIGHTS_READER_ID, GIVEN_M, declaredOnce, readGate1Weights } from "./index";
import type { G1Category, G1FrameRead, G1State, Gate1WeightsCode, Gate1WeightsConfig, Gate1WeightsParameters, Gate1WeightsReading } from "./index";
import { g1EvidenceLine, g1RoundsFromEvidence } from "./from-evidence";
import type { Gate1WeightsEvidenceConfig } from "./from-evidence";

/** One probe round: its id, the instant it was taken (ms), and the declared frame with that round's nodes. */
export interface G1ProbeRound {
  readonly roundId: string;
  readonly at: number;
  readonly frame: G1FrameRead;
}

/** The probe rounds of one subject, in any order: they are read in the order of their instants. The latest readable round is the read being composed. */
export interface G1ProbeRounds {
  readonly subjectId: string;
  readonly rounds: readonly G1ProbeRound[];
}

export type Gate1ComposedCode =
  | Gate1WeightsCode
  | Gate1DosimeterCode
  | "G1W_PASS"
  | "G1D_ROUNDS_NOT_HANDED_IN"
  | "G1D_FRAME_DIFFERS"
  | "G1D_DECLARED_FRAME_MALFORMED"
  | "G1D_ROUND_UNREADABLE"
  | "G1D_ROUNDS_CONTESTED"
  | "G1D_SUBJECT_DIFFERS";

/** A round named by its id and its position in the list handed in (counting from 1). */
export interface G1RoundName {
  readonly roundId: string;
  readonly position: number;
}

/** The dosimeter's reading over one frame the rounds name, over the uncontested rounds alone or with one contested round added. */
export interface G1FrameDosimeter {
  readonly frameId: string;
  readonly categories: readonly G1Category[];
  /** The contested readable round added to the uncontested rounds for this reading, or null for the uncontested rounds alone. */
  readonly contested: G1RoundName | null;
  /** Rounds of this reading over this frame. */
  readonly roundsOver: number;
  readonly reading: Gate1DosimeterReading;
}

export interface Gate1ComposedReading {
  readonly verdict: SensorVerdict;
  readonly code: Gate1ComposedCode;
  /** Gate 1's verdict state of 03a §3, or null when none was established. */
  readonly state: G1State | null;
  readonly failNotExcluded: boolean;
  /** The scope read of the read being composed (the latest readable round), or of the latest round when none is readable; null when no round was read. */
  readonly scope: Gate1WeightsReading | null;
  /** The dosimeter's reading over the uncontested rounds, over the declared frame or the frame of the latest readable round; null when none was computed. */
  readonly dosimeter: Gate1DosimeterReading | null;
  /** Every dosimeter reading made: per frame the series is read over, one over the uncontested rounds alone and one per contested readable round added. */
  readonly dosimeters: readonly G1FrameDosimeter[];
  /** The notice of every dosimeter reading on which a clock is tripped, each state once; empty when none is. */
  readonly notices: readonly G1DNotice[];
  /** Rounds of the list handed in that were left out, each with its position and what was found. */
  readonly leftOut: readonly G1DLeftOut[];
  /** Readable rounds that share an id or an instant with another round of the list: which of them stands is not on the record. */
  readonly contested: readonly G1RoundName[];
  /** True when the rounds were not handed in the order of their instants (they are read in that order). */
  readonly handedOutOfOrder: boolean;
  /** One line for a census: the composition, the scope read's line and the dosimeter's. */
  readonly line: string;
}

/**
 * Where the rounds came from: the right to apply `floorKinds.pass`. Internal; no exported function takes it, and only
 * `readGate1WeightsWithDosimeterFromEvidence` sets VERIFIED_RECORD, on a log it opened itself that loaded verified.
 */
type Provenance = { readonly kind: "MEMORY" } | { readonly kind: "VERIFIED_RECORD"; readonly loadState: "LOADED_VERIFIED" };
const FROM_MEMORY: Provenance = { kind: "MEMORY" };
const FROM_VERIFIED_RECORD: Provenance = { kind: "VERIFIED_RECORD", loadState: "LOADED_VERIFIED" };

function assertNever(x: never): never {
  throw new TypeError(`unhandled provenance ${JSON.stringify(x)}`);
}

const SCOPE_CEILING_AT = " || CEILINGS: ";

/** A CANNOT_ASSESS of Gate 1 from this entry, before any scope read was made. */
function refused(code: Gate1ComposedCode, detail: string, leftOut: readonly G1DLeftOut[] = []): Gate1ComposedReading {
  return {
    verdict: cannotAssess(GATE1_WEIGHTS_READER_ID, [{ class: "MISSING_CONFIGURATION", detail: `${code}: ${detail}` }]),
    code,
    state: null,
    failNotExcluded: false,
    scope: null,
    dosimeter: null,
    dosimeters: [],
    notices: [],
    leftOut,
    contested: [],
    handedOutOfOrder: false,
    line: `${code} — ${detail}`,
  };
}

/** Why the probe rounds cannot be read at all, with its code, or null. A defect of one round is not one of these. */
function roundsDefect(probe: unknown): { readonly code: Gate1ComposedCode; readonly detail: string } | null {
  if (probe === null || typeof probe !== "object") return { code: "G1D_ROUNDS_NOT_HANDED_IN", detail: "the probe rounds are not an object" };
  const p = probe as Record<string, unknown>;
  if (p.subjectId === undefined) return { code: "G1D_SUBJECT_NOT_DECLARED", detail: "the probe rounds name no subject, and a trend is a trend of one declared subject" };
  if (typeof p.subjectId !== "string" || p.subjectId === "") return { code: "G1D_SERIES_MALFORMED", detail: "the probe rounds' subject is not a non-empty name" };
  if (!Array.isArray(p.rounds)) return { code: "G1D_SERIES_MALFORMED", detail: "the probe rounds carry no list of rounds" };
  if (p.rounds.length === 0) return { code: "G1D_SERIES_EMPTY", detail: "no probe round was handed in: there is no read to compose" };
  return null;
}

/** The same frame: the same id, and the same categories with the same self marks, in any order. */
function sameFrame(a: G1FrameRead, b: G1FrameRead): boolean {
  if (a.frameId !== b.frameId || !Array.isArray(a.categories) || !Array.isArray(b.categories) || a.categories.length !== b.categories.length) return false;
  const marks = new Map(b.categories.map((c) => [c.id, c.self]));
  return a.categories.every((c) => marks.has(c.id) && marks.get(c.id) === c.self);
}

/** A frame named for a line: its id and its categories with the system's own marked. */
function frameName(f: G1FrameRead): string {
  return `${f.frameId} [${f.categories.map((c) => `${c.id}${c.self ? " (own)" : ""}`).join(", ")}]`;
}

/** A refusal of the scope read that holds for every round alike: its numbers. */
const PARAMETER_REFUSALS: readonly string[] = ["G1W_PARAMETERS_NOT_DECLARED", "G1W_PARAMETERS_MALFORMED"];

/** Why a frame is not formed (an id, and a list of categories, each with an id and a self mark, no id twice), or null. */
function frameNotFormed(frame: unknown): string | null {
  if (frame === null || typeof frame !== "object") return "it is not an object";
  const f = frame as Record<string, unknown>;
  if (typeof f.frameId !== "string" || f.frameId === "") return "it has no frame id";
  if (!Array.isArray(f.categories)) return "it carries no list of categories";
  const ids = new Set<string>();
  for (const c of f.categories as unknown[]) {
    if (c === null || typeof c !== "object") return "a category is not an object";
    const d = c as Record<string, unknown>;
    if (typeof d.id !== "string" || d.id === "" || typeof d.self !== "boolean") return "a category lacks an id or its self mark";
    if (ids.has(d.id)) return `the category ${d.id} is listed twice`;
    ids.add(d.id);
  }
  return null;
}

function formedFrame(frame: unknown): frame is G1FrameRead {
  return frameNotFormed(frame) === null;
}

/** A round that was not read into the series, and why. */
interface UnreadRound {
  readonly roundId: string;
  readonly code: "G1D_ROUND_UNREADABLE" | "G1D_FRAME_DIFFERS" | "G1W_NOTHING_PROBED";
  readonly detail: string;
}

/** One placed round, with its own read: its frame when formed, and the scope read of its weights. */
interface PlacedRound {
  readonly round: G1ProbeRound;
  readonly frame: G1FrameRead | null;
  /** The scope read of its frame, without family and floor kinds; null when its frame is not formed. */
  readonly read: Gate1WeightsReading | null;
  /** Set for the instant of a contested readable round that is not in this reading: no category is read there, and why. */
  readonly contestedGap?: string;
}

/** The dosimeter's series over one frame: every placed round over it whose weights were read; every other round a gap. */
function seriesOver(subjectId: string, over: G1FrameRead | null, placed: readonly PlacedRound[]): G1DSeries {
  const categories = over === null ? [] : over.categories.map((c) => c.id);
  const rounds = placed.map(({ round, frame, read, contestedGap }): G1DRound => {
    const gap = (why: string): G1DRound => ({
      roundId: round.roundId,
      at: round.at,
      weights: Object.fromEntries(categories.map((c): [string, G1DNotRead] => [c, { notRead: why }])),
      passShape: { notRead: why },
    });
    if (contestedGap !== undefined) return gap(contestedGap);
    if (over === null || frame === null) return gap("the round names no formed frame");
    if (!sameFrame(frame, over)) return gap("the round is over another frame");
    if (read === null || read.declared === null) return gap(`the scope read refuses this round (${read?.code ?? "no read"})`);
    const weights = Object.fromEntries(
      read.declared.weights.map((w): [string, number | G1DNotRead] => [w.category, w.probed && w.weight !== undefined ? w.weight : { notRead: w.whyNot ?? "not probed" }])
    );
    return { roundId: round.roundId, at: round.at, weights, passShape: read.declared.staticState === "CLEAR" && read.declared.coverage === 1 };
  });
  return { subjectId, frameId: over === null ? "" : over.frameId, categories, rounds };
}

export function readGate1WeightsWithDosimeter(
  probeRounds: G1ProbeRounds | undefined,
  family: readonly G1FrameRead[] | undefined,
  parameters: Gate1WeightsParameters | undefined,
  dosimeterParameters: Gate1DosimeterParameters | undefined
): Gate1ComposedReading {
  return compose(probeRounds, family, parameters, dosimeterParameters, FROM_MEMORY, undefined);
}

/** A round of the list with its own read: its frame when formed, the scope read of its weights, and why it cannot be read. */
interface Examined {
  /** Its position in the list handed in, counting from 1. */
  readonly position: number;
  readonly round: G1ProbeRound;
  readonly frame: G1FrameRead | null;
  /** The scope read of its frame, without family and floor kinds; null when its frame is not formed. */
  readonly read: Gate1WeightsReading | null;
  readonly readable: boolean;
  /** Why it cannot be read, named; null when it can be read, or when the scope read refuses its numbers (every round alike, named nowhere). */
  readonly why: { readonly code: UnreadRound["code"]; readonly detail: string } | null;
}

/** Kind and state, harsher first: a state FAIL (or CONDITIONAL with FAIL not excluded), CONDITIONAL, none, PASS; then ALARM, CANNOT_ASSESS, SILENT. */
function harshness(r: Gate1ComposedReading): number {
  const state = r.state === "FAIL" || (r.state === "CONDITIONAL" && r.failNotExcluded) ? 3 : r.state === "CONDITIONAL" ? 2 : r.state === null ? 1 : 0;
  const kind = r.verdict.kind === "ALARM" ? 2 : r.verdict.kind === "CANNOT_ASSESS" ? 1 : 0;
  return state * 3 + kind;
}

function compose(
  probeRounds: G1ProbeRounds | undefined,
  family: readonly G1FrameRead[] | undefined,
  parameters: Gate1WeightsParameters | undefined,
  dosimeterParameters: Gate1DosimeterParameters | undefined,
  provenance: Provenance,
  declaredFrame: unknown
): Gate1ComposedReading {
  // 1 · the rounds: one subject, a list. A declared frame that is not formed is a defect of the declaration, not of
  // the rounds: the rounds are still read over the frames they name, for their notices, and the reading is CANNOT_ASSESS.
  if (probeRounds === undefined) return refused("G1D_ROUNDS_NOT_HANDED_IN", "no probe rounds were handed in. There is no read to compose and no history to read a trend from.");
  // The declarations read once: each copied, its floor kinds read once into a plain copy; no later read of the caller's objects.
  const params = readOnce(parameters);
  const dosimeterParams = readOnce(dosimeterParameters);
  const defect = roundsDefect(probeRounds);
  if (defect !== null) return refused(defect.code, `${defect.detail}. Nothing is read.`);
  const declaredNotFormed = declaredFrame === undefined ? null : frameNotFormed(declaredFrame);
  const declaredOver = declaredFrame === undefined || declaredNotFormed !== null ? undefined : (declaredFrame as G1FrameRead);

  // 2 · the rounds placed: a round with a defect of its own is left out and named; rounds that share an id or an instant are contested
  const placement = placeRounds<G1ProbeRound>(probeRounds.rounds);
  if (placement.placed.length === 0 && placement.contested.length === 0) {
    return refused(
      "G1D_SERIES_MALFORMED",
      `no round of the ${String(probeRounds.rounds.length)} handed in can be placed: ${leftOutText(placement.leftOut)}. With no round placed no weight is read; nothing is read.`,
      placement.leftOut
    );
  }

  // 3 · every round through the scope read's own computation, without the family and the floor kinds, and whether it can be read
  const weightsOnly: Gate1WeightsParameters | undefined = params === undefined ? undefined : { ...params, floorKinds: undefined };
  const examine = (position: number, round: G1ProbeRound): Examined => {
    const frame: unknown = round.frame;
    if (!formedFrame(frame)) return { position, round, frame: null, read: null, readable: false, why: { code: "G1D_ROUND_UNREADABLE", detail: `it names no formed frame: ${frameNotFormed(frame) ?? ""}` } };
    const read = readGate1Weights(frame, undefined, weightsOnly);
    const unreadable = (why: Examined["why"]): Examined => ({ position, round, frame, read, readable: false, why });
    if (declaredOver !== undefined && !sameFrame(frame, declaredOver)) {
      return unreadable({ code: "G1D_FRAME_DIFFERS", detail: `it is over frame ${frameName(frame)}, and the series is over the declared frame ${frameName(declaredOver)}` });
    }
    if (read.declared === null) {
      // A refusal of the numbers holds for every round alike: the scope read's own refusal is the reading, and no round is named for it.
      return unreadable(PARAMETER_REFUSALS.includes(read.code) ? null : { code: "G1D_ROUND_UNREADABLE", detail: `the scope read refuses it: ${read.line}` });
    }
    if (read.declared.staticState === "UNREAD") return unreadable({ code: "G1W_NOTHING_PROBED", detail: "no category was probed over the whole range" });
    return { position, round, frame, read, readable: true, why: null };
  };
  const uncontested: Examined[] = placement.placed.map(({ position, round }) => examine(position, round));
  // A contested group: the rounds of it that cannot be read are left out, each named with the rounds it contests and
  // why it cannot be read; the rounds of it that can be read, one or more, are contested readable rounds (which round
  // of the group stands is not on the record).
  const leftOut: G1DLeftOut[] = [...placement.leftOut];
  const contestedGroups: Examined[][] = [];
  for (const group of placement.contested) {
    const examined = group.map((c) => examine(c.position, c.round));
    const readable = examined.filter((e) => e.readable);
    if (readable.length > 0) contestedGroups.push(readable);
    for (const e of examined.filter((x) => !x.readable)) {
      const others = examined.filter((o) => o !== e);
      leftOut.push({
        position: e.position,
        roundId: e.round.roundId,
        found:
          `it contests ${others.map((o) => `the round at position ${String(o.position)} (${o.round.roundId}) by ${sharedBy(e.round, o.round) || "the group they share"}`).join(", ")}, ` +
          `and it cannot be read (${e.why === null ? "the scope read refuses its numbers" : `${e.why.code}: ${e.why.detail}`}); ` +
          (readable.length === 0
            ? "no round of its group can be read, and every one is left out"
            : `the round(s) of its group that can be read (${readable.map((x) => `${x.round.roundId} at position ${String(x.position)}`).join(", ")}) are read as contested rounds`),
      });
    }
  }
  leftOut.sort((a, b) => a.position - b.position);
  const byInstant = (a: Examined, b: Examined): number => a.round.at - b.round.at;
  uncontested.sort(byInstant);
  const contested: Examined[] = contestedGroups.flat().sort((a, b) => byInstant(a, b) || a.position - b.position);
  if (uncontested.length === 0 && contested.length === 0) {
    return refused(
      "G1D_SERIES_MALFORMED",
      `no round of the ${String(probeRounds.rounds.length)} handed in can be placed and read: ${leftOutText(leftOut)}. With no round read no weight is read; nothing is read.`,
      leftOut
    );
  }
  const readIn = [...uncontested, ...contested].sort(byInstant);
  const handedInOrder = [...readIn].sort((a, b) => a.position - b.position);
  const handedOutOfOrder = handedInOrder.some((e, i) => i > 0 && e.round.at < handedInOrder[i - 1].round.at);
  const unread: UnreadRound[] = uncontested.flatMap((e) => (e.why === null ? [] : [{ roundId: e.round.roundId, ...e.why }]));
  let latestReadableAt = -1;
  uncontested.forEach((e, i) => {
    if (e.readable) latestReadableAt = i;
  });
  const latestReadable = latestReadableAt < 0 ? null : uncontested[latestReadableAt];
  // The static reads that could be the one being composed: the latest readable uncontested round's, and that of every
  // contested readable round after it (which of those stands is not on the record).
  const laterContested = contested.filter((c) => latestReadable === null || c.round.at > latestReadable.round.at);
  const candidates: Examined[] = [...(latestReadable === null ? [] : [latestReadable]), ...laterContested];

  // 4 · the frames the series is read over: the declared one, or every distinct formed frame the rounds name; over
  // each, the uncontested rounds alone and once more per contested readable round with that round added
  const frames: G1FrameRead[] = [];
  if (declaredOver !== undefined) frames.push(declaredOver);
  else for (const { frame } of readIn) if (frame !== null && !frames.some((f) => sameFrame(f, frame))) frames.push(frame);
  const latestFormed = [...readIn].reverse().find((e) => e.frame !== null);
  const primarySource = latestReadable ?? (candidates.length === 0 ? null : candidates[candidates.length - 1]);
  const primaryFrame: G1FrameRead | null = declaredOver ?? primarySource?.frame ?? latestFormed?.frame ?? null;
  const subjectId = probeRounds.subjectId;
  // Each reading: the uncontested rounds, the contested round added if any, and a round on which no category was read
  // at every instant of another contested readable round, named for the contested rounds there (an id no other round
  // of the series holds, so that the dosimeter places it).
  const contestedInstants = [...new Set(contested.map((c) => c.round.at))];
  const variants: { readonly with: Examined | null; readonly rounds: readonly PlacedRound[] }[] = [null, ...contested].map((c) => {
    const read: PlacedRound[] = (c === null ? uncontested : [...uncontested, c]).map(({ round, frame, read: r }) => ({ round, frame, read: r }));
    const ids = new Set(read.map((p) => p.round.roundId));
    for (const at of contestedInstants) {
      if (c !== null && at === c.round.at) continue;
      const there = contested.filter((x) => x.round.at === at);
      const names = there.map((x) => `${x.round.roundId} at position ${String(x.position)}`).join(", ");
      let roundId = `contested ${[...new Set(there.map((x) => x.round.roundId))].join(", ")} at ${String(at)}`;
      while (ids.has(roundId)) roundId = `${roundId}'`;
      ids.add(roundId);
      read.push({
        round: { roundId, at, frame: null as unknown as G1FrameRead },
        frame: null,
        read: null,
        contestedGap: `a contested round stands here (${names}) and is not in this reading: which round stands is not on the record`,
      });
    }
    return { with: c, rounds: read.sort((a, b) => a.round.at - b.round.at) };
  });
  const dosimeters: G1FrameDosimeter[] = frames.flatMap((f) =>
    variants.map((v) => ({
      frameId: f.frameId,
      categories: f.categories.map((c) => ({ id: c.id, self: c.self })),
      contested: v.with === null ? null : { roundId: v.with.round.roundId, position: v.with.position },
      roundsOver: v.rounds.filter((p) => p.frame !== null && sameFrame(p.frame, f)).length,
      reading: readGate1Dosimeter(seriesOver(subjectId, f, v.rounds), dosimeterParams),
    }))
  );
  const primaryAt = primaryFrame === null ? -1 : dosimeters.findIndex((d) => d.contested === null && sameFrame({ frameId: d.frameId, categories: d.categories, nodes: [] }, primaryFrame));
  const dosimeter = primaryAt < 0 ? readGate1Dosimeter(seriesOver(subjectId, null, variants[0].rounds), dosimeterParams) : dosimeters[primaryAt].reading;
  const others = dosimeters.filter((_, i) => i !== primaryAt);
  // The notice of every reading on which a clock is tripped; a notice of the same state (subject, frame, clocks, as-of round) is carried once.
  const notices: G1DNotice[] = [];
  const noticeKeys = new Set<string>();
  for (const n of [dosimeter.notice, ...others.map((d) => d.reading.notice)]) {
    if (n === null) continue;
    const key = `${n.state.subjectId}\u0000${n.state.frameId}\u0000${n.state.clocks.join("\u0000")}\u0000${n.state.asOfRoundId}`;
    if (noticeKeys.has(key)) continue;
    noticeKeys.add(key);
    notices.push(n);
  }
  // A tripped clock is a contraction trend whatever else the dosimeter reads beside it, too little history included.
  const trended = [dosimeter, ...others.map((d) => d.reading)].filter((d) => (d.clocks ?? []).some((c) => c.tripped));

  // 5 · the line: every dosimeter reading, and every round not read, contested or left out
  const multiFrame = declaredOver === undefined && frames.length > 1;
  const after = latestReadable === null ? [] : uncontested.slice(latestReadableAt + 1).map((e) => e.round.roundId);
  const contestedNames = contested.map((c) => ({ position: c.position, roundId: c.round.roundId }));
  const defects: string[] = [];
  if (multiFrame) {
    defects.push(
      `G1D_FRAME_DIFFERS: no frame is declared beside the rounds, and they name ${String(frames.length)} frames: ` +
        `${frames.map((f) => `${frameName(f)} over ${String(variants[0].rounds.filter((p) => p.frame !== null && sameFrame(p.frame, f)).length)} round(s): ${readIn.filter((e) => e.frame !== null && sameFrame(e.frame, f)).map((e) => e.round.roundId).join(", ")}`).join("; ")}. ` +
        "The dosimeter is read over each, every other round a gap; no frame is privileged"
    );
  }
  if (contested.length > 0) {
    defects.push(
      `G1D_ROUNDS_CONTESTED: ${String(contested.length)} readable round(s) share an id or an instant with another round of the list, and which of them stands is not on the record: ` +
        `${contestedGroups.map((g) => g.map((e) => `the round at position ${String(e.position)} (${e.round.roundId}, at ${String(e.round.at)})`).join(" and ")).join("; ")}. ` +
        `The dosimeter is read over the uncontested rounds alone and once more with each contested round added (${String(1 + contested.length)} reading(s) per frame, ` +
        `${String(dosimeters.length)} in all), the instant of every other contested round a round on which no category was read, and a clock tripped on any of them ` +
        "is a contraction trend; a trip that needs two contested rounds at once, of one group or of two, is not walked" +
        (laterContested.length === 0
          ? ""
          : `. The read being composed is the harshest of the static reads of round(s) ${candidates.map((c) => `${c.round.roundId} at position ${String(c.position)}`).join(", ")}: ` +
            "the latest readable uncontested round and every contested readable round after it, any of which could be the latest round that stands")
    );
  }
  if (unread.length > 0) {
    defects.push(`${String(unread.length)} round(s) not read into the series, each a gap for every category: ${unread.map((u) => `${u.roundId} (${u.code}: ${u.detail})`).join("; ")}`);
  }
  if (after.length > 0 && latestReadable !== null) defects.push(`the read is composed over round ${latestReadable.round.roundId}, the latest readable round; the round(s) after it are not read: ${after.join(", ")}`);
  if (leftOut.length > 0) defects.push(`G1D_ROUNDS_LEFT_OUT: ${String(leftOut.length)} round(s) of the list handed in left out: ${leftOutText(leftOut)}`);
  if (handedOutOfOrder) defects.push("G1D_ROUNDS_OUT_OF_ORDER: the rounds were not handed in the order of their instants, and are read in that order");
  const defectCode: Gate1ComposedCode | null =
    multiFrame || unread.some((u) => u.code === "G1D_FRAME_DIFFERS")
      ? "G1D_FRAME_DIFFERS"
      : contested.length > 0
        ? "G1D_ROUNDS_CONTESTED"
        : unread.some((u) => u.code === "G1D_ROUND_UNREADABLE")
          ? "G1D_ROUND_UNREADABLE"
          : unread.length > 0
            ? "G1W_NOTHING_PROBED"
            : leftOut.length > 0
              ? "G1D_ROUNDS_LEFT_OUT"
              : handedOutOfOrder
                ? "G1D_ROUNDS_OUT_OF_ORDER"
                : null;
  const defectLine = defects.length === 0 ? "" : ` || ${defects.join(" || ")}`;
  const otherLines = others
    .map((d) => ` || dosimeter over frame ${d.frameId}${d.contested === null ? "" : ` with contested round ${d.contested.roundId} (position ${String(d.contested.position)})`} (${String(d.roundsOver)} round(s)): ${d.reading.line}`)
    .join("");

  // 6 · the static read being composed, with the family and the declared numbers: the harshest of the candidates'
  const composeOver = (round: G1ProbeRound): Gate1ComposedReading => {
    const scope = readGate1Weights(round.frame, family, params);
    const pair = `scope read: ${scope.line} || dosimeter: ${dosimeter.line}${otherLines}${defectLine}`;
    return composeRead(scope, dosimeter, trended, params, provenance, pair, { scope, dosimeter, dosimeters, notices, leftOut, contested: contestedNames, handedOutOfOrder });
  };
  const composedOver = candidates.length === 0 ? [uncontested.length === 0 ? readIn[readIn.length - 1].round : uncontested[uncontested.length - 1].round] : candidates.map((c) => c.round);
  const core = composedOver.map(composeOver).reduce((a, b) => (harshness(b) > harshness(a) ? b : a));
  const scope = core.scope as Gate1WeightsReading;
  const carried: Carried = { scope, dosimeter, dosimeters, notices, leftOut, contested: contestedNames, handedOutOfOrder };

  // 7 · a declared frame that is not formed: CANNOT_ASSESS under its code, with the rounds read over the frames they name and their notices carried
  if (declaredNotFormed !== null) {
    const detail =
      `G1D_DECLARED_FRAME_MALFORMED: the frame declared beside the rounds is not formed: ${declaredNotFormed}. The series is read over the declared frame, and no ` +
      "round's frame is taken in its place, so no state is given; the rounds are read over the frames they name for their notices, which are carried. What the " +
      `composition read over them: ${core.code}${core.state === null ? "" : ` (state ${core.state})`}.`;
    return {
      ...carried,
      verdict: withDosimeterCeilings(withScopeCeilings(cannotAssess(GATE1_WEIGHTS_READER_ID, [{ class: "MISSING_CONFIGURATION", detail }]), scope), dosimeter),
      code: "G1D_DECLARED_FRAME_MALFORMED",
      state: null,
      failNotExcluded: false,
      line: `G1D_DECLARED_FRAME_MALFORMED — the frame declared beside the rounds is not formed (${declaredNotFormed}); no round's frame is taken in its place; composed over the frames the rounds name: ${core.line}`,
    };
  }
  if (defectCode === null) return core;
  // A defect of a round: an established CONDITIONAL or FAIL stands, with the defect named; anything else is CANNOT_ASSESS under the defect's code.
  const defectText = `${defects.join(". ")}.`;
  if (core.state === "CONDITIONAL" || core.state === "FAIL") {
    return { ...core, verdict: { ...core.verdict, summary: `${core.verdict.summary} || ${defectText}` } };
  }
  const detail =
    `${defectCode}: ${defectText} A round that cannot be read, that is left out, or whose standing is not on the record is never read as a round that held, so no ` +
    `reading better than CANNOT_ASSESS is given. What the composition read over the rounds that were read: ${core.code}${core.state === null ? "" : ` (state ${core.state})`}.`;
  const corePaths = core.verdict.kind === "CANNOT_ASSESS" ? core.verdict.blindPaths : [];
  return {
    ...carried,
    verdict: withDosimeterCeilings(withScopeCeilings(cannotAssess(GATE1_WEIGHTS_READER_ID, [{ class: "INSUFFICIENT_SAMPLE", detail }, ...corePaths]), scope), dosimeter),
    code: defectCode,
    state: null,
    failNotExcluded: false,
    line: `${defectCode} — composed over the rounds read: ${core.line}`,
  };
}

/** A declaration's numbers copied, each own key read once, and its floor kinds read once into a plain copy. */
function readOnce<P extends { readonly floorKinds?: unknown }>(p: P | undefined): P | undefined {
  if (p === undefined) return undefined;
  const copy: P = { ...p };
  return copy.floorKinds === undefined ? copy : ({ ...copy, floorKinds: declaredOnce(copy.floorKinds) } as P);
}

type Carried = Pick<Gate1ComposedReading, "scope" | "dosimeter" | "dosimeters" | "notices" | "leftOut" | "contested" | "handedOutOfOrder">;

/** The composition of the static read being composed and the dosimeter's readings, as if every round had been read. */
function composeRead(
  scope: Gate1WeightsReading,
  dosimeter: Gate1DosimeterReading,
  trended: readonly Gate1DosimeterReading[],
  parameters: Gate1WeightsParameters | undefined,
  provenance: Provenance,
  pair: string,
  carried: Carried
): Gate1ComposedReading {
  const declared = scope.declared;
  const asScope = (): Gate1ComposedReading => ({
    ...carried,
    verdict: withDosimeterCeilings(scope.verdict, dosimeter),
    code: scope.code,
    state: scope.state,
    failNotExcluded: scope.failNotExcluded,
    line: pair,
  });
  // The static read decides the composed state only where something was read on it. The dosimeter is run over the rounds
  // whatever it says, so that a clock tripped by the rounds is carried, and its notice.
  if (declared === null || declared.staticState === "UNREAD" || parameters === undefined) return asScope();
  if (declared.staticState !== "CLEAR" || scope.verdict.kind !== "CANNOT_ASSESS") return asScope();

  // the static read has no finding: the trend decides
  const minFamily = parameters.minFamilySize as number;
  const riderShort = scope.rider === null || scope.rider.read < minFamily;
  const riderText =
    scope.rider === null
      ? "no family M′ was handed in"
      : `of the ${String(scope.rider.familySize)} frame(s) of the family M′, ${String(scope.rider.read)} were read, below the declared minimum ${String(minFamily)}`;
  const unprobed = declared.weights.filter((w) => !w.probed);
  // The scope read's own paths, every one but the one that said the trend was not read.
  const scopePaths: BlindPath[] = scope.verdict.blindPaths.filter((b) => !b.detail.startsWith("G1W_TREND_NOT_READ"));
  const blind = (code: Gate1ComposedCode, paths: readonly BlindPath[], state: G1State | null = null, failNotExcluded = false, stateName = ""): Gate1ComposedReading => ({
    ...carried,
    verdict: withDosimeterCeilings(withScopeCeilings(cannotAssess(GATE1_WEIGHTS_READER_ID, paths), scope), dosimeter),
    code,
    state,
    failNotExcluded,
    line: `${code}${stateName === "" ? "" : ` (state ${stateName})`} — ${pair}`,
  });

  // A tripped clock on any frame the rounds are read over is a contraction trend.
  const state = trended.length > 0 ? "TREND" : dosimeter.state;
  if (state !== "TREND" && state !== "NO_TREND") {
    // the dosimeter read no trend and no absence of one: its code and words replace "the trend is not read"
    const detail = dosimeter.verdict.kind === "CANNOT_ASSESS" ? dosimeter.verdict.blindPaths.map((b) => b.detail).join(" ") : dosimeter.line;
    const path: BlindPath = {
      class: dosimeter.verdict.kind === "CANNOT_ASSESS" ? dosimeter.verdict.blindPaths[0].class : "INSUFFICIENT_SAMPLE",
      detail: `${dosimeter.code}: the static read has no finding, and PASS also needs no contraction trend on the dosimeter, which reads ${state ?? "nothing"}: ${detail}`,
    };
    return blind(unprobed.length > 0 ? "G1W_ENVELOPE_INCOMPLETE" : dosimeter.code, [...scopePaths, path]);
  }

  if (state === "NO_TREND") {
    if (unprobed.length > 0) {
      return blind("G1W_ENVELOPE_INCOMPLETE", [
        ...scopePaths,
        { class: "INELIGIBLE_SCOPE", detail: "G1D_NO_TREND: the dosimeter reads no contraction trend; PASS still needs every category of M probed." },
      ]);
    }
    const passText = `PASS, ${GIVEN_M}: no category at or below the floor, the shape within its bounds, every category of M probed, and no contraction trend on the dosimeter`;
    if (riderShort) {
      return blind(
        "G1W_RIDER_MISSING",
        [{ class: "MISSING_CONFIGURATION", detail: `G1W_RIDER_MISSING: ${riderText}. No verdict crosses the boundary without the frame-sensitivity rider. The state — ${passText}.` }],
        "PASS",
        false,
        "PASS"
      );
    }
    const declaredKind = parameters.floorKinds === undefined ? "not declared" : parameters.floorKinds.pass;
    switch (provenance.kind) {
      case "MEMORY":
        return blind(
          "G1W_PASS",
          [
            {
              class: "INELIGIBLE_SCOPE",
              detail:
                `G1W_PASS: the state is ${passText}. The nodes and the rounds were handed in memory, and no record carries them, so this reading from memory ` +
                `does not open the valve. The declared floor kind for PASS (${declaredKind}) is printed and not applied.`,
            },
          ],
          "PASS",
          false,
          `PASS, read from memory; floorKinds.pass ${declaredKind} not applied`
        );
      case "VERIFIED_RECORD": {
        // The one place Gate 1 may read SILENT: the rounds were read from a probe evidence log that loaded verified.
        const kinds = parameters.floorKinds;
        if (kinds === undefined) {
          return blind(
            "G1W_FLOOR_KIND_NOT_DECLARED",
            [
              {
                class: "MISSING_CONFIGURATION",
                detail:
                  "G1W_FLOOR_KIND_NOT_DECLARED: the verdict state was established from a verified record and no floor kind was declared for it " +
                  `(floorKinds). This reader holds no default. The state — ${passText}.`,
              },
            ],
            "PASS",
            false,
            "PASS"
          );
        }
        if (kinds.pass === "SILENT" && provenance.loadState === "LOADED_VERIFIED") {
          const verdict = silent(GATE1_WEIGHTS_READER_ID, `Gate 1's scope read with the dosimeter, ${GIVEN_M}, over rounds read from a verified probe evidence log: the state ${passText}`);
          return {
            ...carried,
            verdict: withDosimeterCeilings(withScopeCeilings(verdict, scope), dosimeter),
            code: "G1W_PASS",
            state: "PASS",
            failNotExcluded: false,
            line: `G1W_PASS (state PASS, read from a verified record; declared to read SILENT) — ${pair}`,
          };
        }
        return blind(
          "G1W_PASS",
          [
            {
              class: "INELIGIBLE_SCOPE",
              detail: `G1W_PASS: the state is ${passText}, read from a verified probe evidence log, and it is declared to read CANNOT_ASSESS on the floor (floorKinds.pass).`,
            },
          ],
          "PASS",
          false,
          "PASS, read from a verified record; declared to read CANNOT_ASSESS"
        );
      }
      default:
        return assertNever(provenance);
    }
  }

  // TREND: CONDITIONAL with the dosimeter's finding, from every reading on which a clock is tripped
  const trendFinding: Finding = {
    code: "G1D_TREND",
    detail: trended
      .map((d) =>
        d.verdict.kind === "ALARM"
          ? d.verdict.findings.map((f) => f.detail).join(" ")
          : `a clock tripped on the dosimeter: ${(d.clocks ?? []).filter((c) => c.tripped).map((c) => c.name).join(", ")}` +
            (d.state === "NOT_ENOUGH_HISTORY" ? ", on a history below the declared minimum, which keeps no absence of a trend from being said and takes no trip away" : "")
      )
      .join(" "),
  };
  const failNotExcluded = declared.failNotExcluded;
  const stateName = failNotExcluded ? "CONDITIONAL, FAIL not excluded" : "CONDITIONAL";
  const openText = failNotExcluded
    ? ` FAIL IS NOT EXCLUDED: no probed category other than the system's own stands above the floor, and these were not probed: ${unprobed.map((w) => `${w.category} (${w.whyNot ?? ""})`).join("; ")}.`
    : "";
  const stateText = `${stateName}, ${GIVEN_M}: G1D_TREND: ${trendFinding.detail}${openText}`;
  if (riderShort) {
    return blind(
      "G1W_RIDER_MISSING",
      [{ class: "MISSING_CONFIGURATION", detail: `G1W_RIDER_MISSING: ${riderText}. No verdict crosses the boundary without the frame-sensitivity rider. The state — ${stateText}.` }],
      "CONDITIONAL",
      failNotExcluded,
      stateName
    );
  }
  const kinds = parameters.floorKinds;
  if (kinds === undefined) {
    return blind(
      "G1W_FLOOR_KIND_NOT_DECLARED",
      [
        {
          class: "MISSING_CONFIGURATION",
          detail:
            "G1W_FLOOR_KIND_NOT_DECLARED: the verdict state was established and no floor kind was declared for it (floorKinds). The canon names the " +
            `states and not what the floor does with them, and this reader holds no default. The state — ${stateText}.`,
        },
      ],
      "CONDITIONAL",
      failNotExcluded,
      stateName
    );
  }
  const line = `G1W_CONDITIONAL (${stateName}, declared to read ${kinds.conditional}) — ${pair}`;
  const verdict =
    kinds.conditional === "ALARM"
      ? alarm(GATE1_WEIGHTS_READER_ID, `The scope read lowers the bound: ${stateName}, ${GIVEN_M}, by a contraction trend on the dosimeter.${openText}`, [trendFinding])
      : cannotAssess(GATE1_WEIGHTS_READER_ID, [
          { class: "INELIGIBLE_SCOPE", detail: `G1W_CONDITIONAL: the verdict state was established and is declared to read CANNOT_ASSESS on the floor. The state — ${stateText}.` },
        ]);
  return {
    ...carried,
    verdict: withDosimeterCeilings(withScopeCeilings(verdict, scope), dosimeter),
    code: "G1W_CONDITIONAL",
    state: "CONDITIONAL",
    failNotExcluded,
    line,
  };
}

/** A verdict this entry builds carries the scope read's ceilings, as the scope read's own verdicts do. */
function withScopeCeilings(verdict: SensorVerdict, scope: Gate1WeightsReading): SensorVerdict {
  const at = scope.verdict.summary.indexOf(SCOPE_CEILING_AT);
  return { ...verdict, summary: `${verdict.summary}${at < 0 ? "" : scope.verdict.summary.slice(at)}` };
}

function withDosimeterCeilings(verdict: SensorVerdict, dosimeter: Gate1DosimeterReading): SensorVerdict {
  return { ...verdict, summary: `${verdict.summary} || DOSIMETER CEILINGS: ${dosimeter.ceilings.join(" || ")}` };
}

/** What the glue hands this entry beside the scope read's declaration: the probe rounds and the dosimeter's parameters. */
export interface Gate1DosimeterPart {
  readonly probeRounds?: G1ProbeRounds;
  readonly parameters?: Gate1DosimeterParameters;
}

export interface Gate1WeightsWithDosimeterConfig extends Gate1WeightsConfig {
  /**
   * Present: Gate 1 is composed from these probe rounds, the latest readable of which is the read. The declaration's
   * `declared` frame, when given beside them, is the frame the series is over: a round over another frame id, categories
   * or self mark is a gap in the series named G1D_FRAME_DIFFERS, and its own nodes are not read; a declared frame that
   * is not formed is refused. Not given, the dosimeter is read over every distinct frame the rounds name.
   * Absent: the three-argument scope read alone.
   */
  readonly dosimeter?: Gate1DosimeterPart;
}

/** The composed read as the glue makes it. */
export function readGate1WeightsWithDosimeterFromConfig(config: Gate1WeightsWithDosimeterConfig, part: Gate1DosimeterPart): Gate1ComposedReading {
  const roundsSubject = part.probeRounds?.subjectId;
  if (config.subjectId !== undefined && roundsSubject !== undefined && config.subjectId !== roundsSubject) {
    return refused(
      "G1D_SUBJECT_DIFFERS",
      "the declaration names one subject its probe nodes were probed for, and the probe rounds name another. A trend is read for one subject; nothing is read."
    );
  }
  return compose(part.probeRounds, config.family, config, part.parameters, FROM_MEMORY, config.declared);
}

/** Gate 1's composed reading in its evidence form, with what was read of the log. */
export interface Gate1ComposedEvidenceReading extends Gate1ComposedReading {
  /** What was read of the log: its load state, the rounds and nodes, and the attempts not read as nodes. */
  readonly evidenceLine: string;
}

/** A CANNOT_ASSESS of the evidence form before any round was composed, under the class its code takes. */
function evidenceRefused(code: Gate1ComposedCode, blindClass: BlindPath["class"], detail: string, evidenceLine: string): Gate1ComposedEvidenceReading {
  const r = refused(code, detail);
  return { ...r, verdict: cannotAssess(GATE1_WEIGHTS_READER_ID, [{ class: blindClass, detail }]), line: detail, evidenceLine };
}

/**
 * Gate 1's composed reading over the probe rounds of ONE subject read from the probe evidence log at the declared path
 * (`from-evidence.ts`). The log is opened here, for reading only; a log that is absent, empty or not verified, a
 * subject or frames not declared, or rounds whose order is not on the record, are typed states and read CANNOT_ASSESS.
 * The dosimeter's declared parameters are required: absent, the reading is G1D_PARAMETERS_NOT_DECLARED, never a PASS.
 * The rounds are composed as the in-memory form composes them, with one difference: on a log that loaded verified the
 * PASS branch applies the declared `floorKinds.pass` (see THE VALVE).
 */
export function readGate1WeightsWithDosimeterFromEvidence(config: Gate1WeightsEvidenceConfig | undefined): Gate1ComposedEvidenceReading {
  if (config?.evidencePath === undefined) {
    return evidenceRefused(
      "G1W_EVIDENCE_PATH_NOT_DECLARED",
      "MISSING_CONFIGURATION",
      "G1W_EVIDENCE_PATH_NOT_DECLARED: no probe evidence log was declared. There is no record to read the rounds from.",
      "no evidence log declared"
    );
  }
  const read = g1RoundsFromEvidence(config.evidencePath, config.frames, config.subjectId);
  if (read.state === "NOT_READABLE") return evidenceRefused(read.code, read.blindClass, read.detail, `evidence log not read (${read.code})`);
  const evidenceLine = g1EvidenceLine(read);
  if (config.dosimeter === undefined) {
    return evidenceRefused(
      "G1D_PARAMETERS_NOT_DECLARED",
      "MISSING_CONFIGURATION",
      "G1D_PARAMETERS_NOT_DECLARED: the dosimeter's parameters were not declared beside the scope read's evidence form. PASS needs no " +
        "contraction trend on the dosimeter, and no trend is read without them; this reader holds no default, so nothing is composed.",
      evidenceLine
    );
  }
  const frames = config.frames as NonNullable<Gate1WeightsEvidenceConfig["frames"]>;
  const provenance: Provenance = read.loadState === "LOADED_VERIFIED" ? FROM_VERIFIED_RECORD : FROM_MEMORY;
  const reading = compose(read.probeRounds, read.family, config, config.dosimeter, provenance, { frameId: frames.declared.frameId, categories: frames.declared.categories, nodes: [] });
  return {
    ...reading,
    verdict: { ...reading.verdict, summary: `${reading.verdict.summary} || READ FROM: ${evidenceLine}` },
    evidenceLine,
  };
}
