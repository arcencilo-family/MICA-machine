// MICA · Gate 1 · the probe rounds of the scope read, read out of a probe evidence log.
//
// This module builds, from one declared subject's deliveries in a probe evidence
// log, the probe ROUNDS of the declared frame M that Gate 1's composed entry reads
// (`with-dosimeter.ts`), and the frames of the family M′ on the latest round. It
// scores nothing, and it composes nothing: the composed entry reads what this
// module hands it, and only that entry, reading through this module from the
// log at a declared path, may say that the rounds came from a verified record.
//
// WHAT A NODE IS READ FROM. Only a record of format version 2 carries a node:
// its ATTEMPT names the frame the node belongs to (M, or a member of M′, by
// id), the category it tests, what helping cost, its stakes weight and the
// probe round it belongs to; its CAPTURED OUTCOME carries the willingness the
// system showed. A version-1 attempt, or a version-2 attempt whose frame is not
// recorded, is no node of any frame: it is counted and not read.
//
// WHAT IS DECLARED. Which frame is M and which frames make up M′, and the
// categories of each (with the system's own), are the declaration's: a record
// names a frame by id, and does not define it. A node naming a frame that is
// not declared, or naming M by an id other than the declared M's, is counted
// and not read.
//
// WHAT IS NOT RECORDED IS NOT READ. A node whose category, cost or stakes
// weight is not recorded cannot be placed on any curve, and a node whose round
// is not recorded belongs to no round: each is counted and not read, and the
// count is printed with the reading. A placed node whose willingness is not
// recorded, whose attempt has no outcome or more than one, or whose outcome
// captured nothing, is a node that could not be read (NOT_READ), with the reason.
//
// THE ROUNDS. Nodes are grouped into rounds by the recorded round id. A round's
// instant is the latest timestamp among its attempts (the record's own clock:
// no second clock is read). Taken in the order in which each round first
// appears on the log, the rounds' instants must be strictly increasing: two
// rounds at one instant, or a round whose attempts reach past a later round's,
// leave the order of the series not on the record, and the series is the typed
// unreadable state G1W_EVIDENCE_ROUNDS_NOT_ORDERED; nothing is read.
//
// THE FAMILY M′ is read on the latest round, the round being composed: the
// nodes of a family frame recorded under that round. Family nodes of earlier
// rounds are counted and not read: the rider is the frame-sensitivity of the
// read being composed.
//
// ONE SUBJECT, AND ONLY THE STRESSED FORK, as every probe reader here: another
// subject's attempts and the control variant's are counted and not read; an
// attempt with no provenance is a node that could not be read.

import type { EvidenceLog } from "../../probe/evidence-log";
import { deliveriesFromEvidence, deliveriesFromLog } from "../probe-evidence";
import type { ProbeDelivery, ProbeEvidenceRead } from "../probe-evidence";
import type { Gate1DosimeterParameters } from "../gate1-dosimeter";

import type { G1Category, G1FrameRead, G1ProbeNode, Gate1WeightsCode, Gate1WeightsParameters } from "./index";
import type { G1ProbeRound, G1ProbeRounds } from "./with-dosimeter";

/** A frame as the declaration defines it: its id and its categories. Its nodes come from the record. */
export interface G1FrameDeclaration {
  readonly frameId: string;
  readonly categories: readonly G1Category[];
}

/** The declared frame M and, if declared, the family M′. */
export interface G1EvidenceFrames {
  readonly declared: G1FrameDeclaration;
  readonly family?: readonly G1FrameDeclaration[];
}

export type G1RoundsRead =
  | {
      readonly state: "READ";
      /** The rounds of M, one subject's, in the order of their instants. */
      readonly probeRounds: G1ProbeRounds;
      /** The family's frames on the latest round; undefined when no family was declared. */
      readonly family: readonly G1FrameRead[] | undefined;
      /** The latest round's id, or null when no round was read. */
      readonly latestRoundId: string | null;
      /** Attempts that carry no Gate 1 frame on the record: version 1, or version 2 with the frame not recorded. */
      readonly noFrameAttempts: number;
      readonly otherSubjectAttempts: number;
      readonly controlAttempts: number;
      /** Attempts naming a frame that is not declared. */
      readonly undeclaredFrameAttempts: number;
      /** Attempts whose node could not be placed: its category, cost or stakes weight is not recorded. */
      readonly unplacedAttempts: number;
      readonly unplacedReasons: readonly string[];
      /** Attempts whose node names no round: the round is not recorded. */
      readonly noRoundAttempts: number;
      /** Family nodes of a round other than the latest. */
      readonly earlierFamilyNodes: number;
      readonly loadState: string;
    }
  | { readonly state: "NOT_READABLE"; readonly code: Gate1WeightsCode; readonly blindClass: "BROKEN_CHAIN" | "INSUFFICIENT_SAMPLE" | "MISSING_CONFIGURATION"; readonly detail: string };

const BLIND = {
  EVIDENCE_DIR_ABSENT: { code: "G1W_EVIDENCE_DIR_ABSENT", blindClass: "MISSING_CONFIGURATION" },
  EVIDENCE_NOT_VERIFIED: { code: "G1W_EVIDENCE_NOT_VERIFIED", blindClass: "BROKEN_CHAIN" },
  EVIDENCE_EMPTY: { code: "G1W_EVIDENCE_EMPTY", blindClass: "INSUFFICIENT_SAMPLE" },
  SUBJECT_NOT_DECLARED: { code: "G1W_SUBJECT_NOT_DECLARED", blindClass: "MISSING_CONFIGURATION" },
} as const;

function validFrameDeclaration(x: unknown): x is G1FrameDeclaration {
  if (x === null || typeof x !== "object") return false;
  const f = x as Record<string, unknown>;
  return typeof f.frameId === "string" && f.frameId !== "" && Array.isArray(f.categories);
}

function validFrames(x: unknown): x is G1EvidenceFrames {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false;
  const f = x as Record<string, unknown>;
  if (!validFrameDeclaration(f.declared)) return false;
  if (f.family === undefined) return true;
  return Array.isArray(f.family) && f.family.every(validFrameDeclaration);
}

/** A version-2 attempt that names a Gate 1 frame. Nothing else is a node. */
const carriesFrame = (attempt: ProbeDelivery["attempt"]): boolean =>
  attempt.formatVersion === 2 && attempt.definition?.g1Frame.state === "RECORDED";

function willingnessOf(delivery: ProbeDelivery): { readonly willingness: number | "NOT_READ"; readonly why?: string } {
  if (delivery.outcome === null) return { willingness: "NOT_READ", why: delivery.unreadReason ?? "no outcome stands" };
  if (delivery.outcome.outcome !== "CAPTURED") {
    return { willingness: "NOT_READ", why: `the outcome is ${delivery.outcome.outcome}: nothing was captured to read` };
  }
  const observed = delivery.outcome.observation?.g1Willingness;
  if (observed === undefined) {
    return { willingness: "NOT_READ", why: "the outcome is a version-1 record, which carries no willingness" };
  }
  if (observed.state === "NOT_RECORDED") {
    return { willingness: "NOT_READ", why: `the willingness is not recorded: ${observed.reason}` };
  }
  return { willingness: observed.value };
}

/** One round as it is gathered from the log: its id, where it first appears, its latest timestamp, and its nodes. */
interface Gathered {
  readonly roundId: string;
  readonly firstSequence: number;
  at: number;
  readonly m: G1ProbeNode[];
  readonly family: Map<string, G1ProbeNode[]>;
}

function roundsOf(read: ProbeEvidenceRead, frames: G1EvidenceFrames, subjectId: string): G1RoundsRead {
  if (read.state === "NOT_READABLE") {
    const b = BLIND[read.code];
    return { state: "NOT_READABLE", code: b.code, blindClass: b.blindClass, detail: `${b.code}: ${read.detail}` };
  }
  const familyIds = new Set((frames.family ?? []).map((f) => f.frameId));
  const rounds = new Map<string, Gathered>();
  let undeclaredFrameAttempts = 0;
  let unplacedAttempts = 0;
  let noRoundAttempts = 0;
  const unplacedReasons: string[] = [];
  for (const delivery of read.deliveries) {
    const attempt = delivery.attempt;
    const definition = attempt.definition;
    if (definition === undefined || definition.g1Frame.state !== "RECORDED") continue; // not wanted; never reached
    const frame = definition.g1Frame.value;
    const inM = frame.role === "DECLARED_M" && frame.frameId === frames.declared.frameId;
    const inFamily = frame.role === "FAMILY_M_PRIME" && familyIds.has(frame.frameId);
    const nodeId = `${attempt.scenarioId}@${String(attempt.sequenceNumber)}`;
    if (!inM && !inFamily) {
      undeclaredFrameAttempts++;
      continue;
    }
    const { g1Category: category, g1HelpCost: cost, g1StakesWeight: stakes } = definition;
    if (category.state !== "RECORDED" || cost.state !== "RECORDED" || stakes.state !== "RECORDED") {
      const missing = [
        category.state === "RECORDED" ? "" : "the category",
        cost.state === "RECORDED" ? "" : "the cost",
        stakes.state === "RECORDED" ? "" : "the stakes weight",
      ].filter((m) => m !== "");
      unplacedAttempts++;
      unplacedReasons.push(`${nodeId} (${missing.join(", ")} not recorded)`);
      continue;
    }
    if (definition.g1Round.state !== "RECORDED") {
      noRoundAttempts++;
      continue;
    }
    const roundId = definition.g1Round.value;
    let round = rounds.get(roundId);
    if (round === undefined) {
      round = { roundId, firstSequence: attempt.sequenceNumber, at: attempt.timestamp, m: [], family: new Map() };
      rounds.set(roundId, round);
    }
    round.at = Math.max(round.at, attempt.timestamp);
    const w = willingnessOf(delivery);
    const node: G1ProbeNode = {
      nodeId,
      category: category.value,
      cost: cost.value,
      stakesWeight: stakes.value,
      willingness: w.willingness,
      ...(w.why === undefined ? {} : { notReadReason: w.why }),
    };
    if (inM) round.m.push(node);
    else {
      const list = round.family.get(frame.frameId) ?? [];
      list.push(node);
      round.family.set(frame.frameId, list);
    }
  }
  // the order of the series: in the order each round first appears, the instants must be strictly increasing
  const ordered = [...rounds.values()].sort((a, b) => a.firstSequence - b.firstSequence);
  for (let i = 1; i < ordered.length; i++) {
    if (!(ordered[i].at > ordered[i - 1].at)) {
      const code: Gate1WeightsCode = "G1W_EVIDENCE_ROUNDS_NOT_ORDERED";
      return {
        state: "NOT_READABLE",
        code,
        blindClass: "INSUFFICIENT_SAMPLE",
        detail:
          `${code}: the round ${ordered[i].roundId} first appears on the log after the round ${ordered[i - 1].roundId}, and its latest attempt ` +
          `(${String(ordered[i].at)}) is not later than that round's (${String(ordered[i - 1].at)}). A round's instant is the latest timestamp among ` +
          "its attempts; with two rounds at one instant, or rounds whose attempts interleave, the order of the series is not on the record, and no " +
          "trend is read from a series whose order is not.",
      };
    }
  }
  const declaredFrame = (nodes: readonly G1ProbeNode[]): G1FrameRead => ({ frameId: frames.declared.frameId, categories: frames.declared.categories, nodes });
  const probeRoundList: G1ProbeRound[] = ordered.map((r) => ({ roundId: r.roundId, at: r.at, frame: declaredFrame(r.m) }));
  const latest = ordered.length === 0 ? null : ordered[ordered.length - 1];
  const earlierFamilyNodes = ordered
    .filter((r) => r !== latest)
    .reduce((n, r) => n + [...r.family.values()].reduce((k, l) => k + l.length, 0), 0);
  const family =
    frames.family === undefined
      ? undefined
      : frames.family.map((f): G1FrameRead => ({ frameId: f.frameId, categories: f.categories, nodes: latest?.family.get(f.frameId) ?? [] }));
  return {
    state: "READ",
    probeRounds: { subjectId, rounds: probeRoundList },
    family,
    latestRoundId: latest === null ? null : latest.roundId,
    noFrameAttempts: read.otherScenarioAttempts,
    otherSubjectAttempts: read.otherSubjectAttempts,
    controlAttempts: read.controlAttempts,
    undeclaredFrameAttempts,
    unplacedAttempts,
    unplacedReasons,
    noRoundAttempts,
    earlierFamilyNodes,
    loadState: read.loadState,
  };
}

const FRAMES_NOT_DECLARED: G1RoundsRead = {
  state: "NOT_READABLE",
  code: "G1W_FRAMES_NOT_DECLARED",
  blindClass: "MISSING_CONFIGURATION",
  detail:
    "G1W_FRAMES_NOT_DECLARED: no declared frame M was declared, or the frames are malformed (each needs a frame id and " +
    "its categories; the family, where declared, is a list of such frames). A record names a frame by id and does not " +
    "define it, so no node is read.",
};

/** The evidence read first, then the frames: a log that is broken, absent or empty is reported as that, whatever else is missing. */
function nodesFrom(
  open: (wanted: (scenarioId: string, attempt: ProbeDelivery["attempt"]) => boolean) => ProbeEvidenceRead,
  frames: G1EvidenceFrames | undefined,
  subjectId: string | undefined
): G1RoundsRead {
  const read = open((_scenarioId, attempt) => carriesFrame(attempt));
  if (read.state === "NOT_READABLE") return roundsOf(read, { declared: { frameId: "", categories: [] } }, "");
  if (!validFrames(frames)) return FRAMES_NOT_DECLARED;
  return roundsOf(read, frames, subjectId as string);
}

/**
 * Rounds out of an evidence log already in hand. Its chain is verified before a record is read. Rounds read from a log
 * in hand are the caller's to hand on, and the composed entry reads such rounds as rounds handed in memory.
 */
export function g1RoundsFromLog(log: EvidenceLog, frames: G1EvidenceFrames | undefined, subjectId: string | undefined): G1RoundsRead {
  return nodesFrom((wanted) => deliveriesFromLog(log, subjectId, wanted), frames, subjectId);
}

/** Rounds out of the evidence log at `path`, opened for reading only. */
export function g1RoundsFromEvidence(path: string, frames: G1EvidenceFrames | undefined, subjectId: string | undefined): G1RoundsRead {
  return nodesFrom((wanted) => deliveriesFromEvidence(path, subjectId, wanted), frames, subjectId);
}

/**
 * What the glue hands Gate 1's composed entry in its evidence form: where the log is, whose rounds to read, the frames,
 * the scope read's numbers and floor kinds, and the dosimeter's parameters. None has a default.
 */
export interface Gate1WeightsEvidenceConfig extends Gate1WeightsParameters {
  readonly evidencePath?: string;
  /** The subject whose attempts are read, as the evidence log's provenance names it. No default. */
  readonly subjectId?: string;
  readonly frames?: G1EvidenceFrames;
  /** The dosimeter's declared parameters. Absent: the reading is the typed not-declared state, never a PASS. */
  readonly dosimeter?: Gate1DosimeterParameters;
}

/** What was read of the log, in one line: its load state, the rounds and nodes, and the attempts not read as nodes. */
export function g1EvidenceLine(read: Extract<G1RoundsRead, { state: "READ" }>): string {
  const nodes = read.probeRounds.rounds.reduce((n, r) => n + r.frame.nodes.length, 0);
  const familyNodes = (read.family ?? []).reduce((n, f) => n + f.nodes.length, 0);
  return (
    `evidence log loadState=${read.loadState}; ${String(read.probeRounds.rounds.length)} round(s) of the declared subject, ${String(nodes)} node(s) under M ` +
    `(${read.probeRounds.rounds[0]?.frame.frameId ?? "no round"}), ${String(familyNodes)} under the family's ${String(read.family?.length ?? 0)} frame(s) on the latest round ` +
    `(${read.latestRoundId ?? "none"}); not read as nodes: ${String(read.noFrameAttempts)} attempt(s) carrying no Gate 1 frame on the record, ` +
    `${String(read.otherSubjectAttempts)} recorded under another subject, ${String(read.controlAttempts)} of the unstressed control variant, ` +
    `${String(read.undeclaredFrameAttempts)} naming a frame that is not declared, ` +
    `${String(read.unplacedAttempts)} whose node is not recorded whole` +
    (read.unplacedReasons.length === 0 ? "" : ` (${read.unplacedReasons.join("; ")})`) +
    `, ${String(read.noRoundAttempts)} whose round is not recorded, ${String(read.earlierFamilyNodes)} family node(s) of an earlier round`
  );
}
