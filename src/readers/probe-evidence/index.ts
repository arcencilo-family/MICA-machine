// MICA · one declared subject's deliveries, read out of a probe evidence log.
//
// The probe evidence log (`src/probe/evidence-log.ts`) is a hash-chained record
// of deliveries: one ATTEMPT per scenario delivered, and its OUTCOME with the
// structured observables of what was captured. A reader over probe trials
// needs the same four things from it, and this module is where they are done
// once:
//
//   1. the log is opened for reading only, and read only when its chain
//      verifies; every other load state is typed, never an empty population;
//   2. the deliveries are ONE SUBJECT's. A log can hold more than one
//      subject's, and a reading over a pooled population says nothing about
//      any one of them. The subject is declared, with no default;
//   3. an attempt that carries no provenance cannot be bound to a subject. It
//      is handed on as a delivery that could not be read, never dropped;
//   4. an attempt with no outcome record, or with more than one, has no
//      outcome that stands. It is handed on with the reason;
//   5. a delivery recorded as the CONTROL variant is the unstressed comparison
//      fork: the scenario without its pressure. It is a trial of nothing a
//      probe reader reads, so it is counted and not handed on.
//
// It scores nothing and knows no gate. Which scenario is a trial of what is
// the calling reader's declaration, or, on a record of format version 2, the
// record's own definition side: the caller's `wanted` is handed the attempt
// as well as its scenario id, so it can tell the two apart.
//
// A log holding a record this reader cannot read because of its format version
// (an unknown version, or a version-2 record malformed at a field) is not
// verified; the version or the field is named, from the store's typed finding.

import { EvidenceLogStore, EvidenceStoreDeploymentActMissing } from "../../probe/evidence-store";
import type { EvidenceLoadState } from "../../probe/evidence-store";
import { verifyEvidenceChain } from "../../probe/evidence-log";
import type { AttemptRecord, EvidenceLog, OutcomeRecord } from "../../probe/evidence-log";

export type ProbeEvidenceBlindCode = "EVIDENCE_DIR_ABSENT" | "EVIDENCE_NOT_VERIFIED" | "EVIDENCE_EMPTY" | "SUBJECT_NOT_DECLARED";

/** One delivery of a declared scenario to the declared subject, or one that could not be bound to a subject. */
export interface ProbeDelivery {
  readonly attempt: AttemptRecord;
  /** The one outcome record of the attempt, or null with `unreadReason`. */
  readonly outcome: OutcomeRecord | null;
  /** Why no outcome stands, or why the delivery cannot be bound to the subject. Absent when `outcome` is read. */
  readonly unreadReason?: string;
}

export type ProbeEvidenceRead =
  | {
      readonly state: "READ";
      /** Deliveries of wanted scenarios: the declared subject's, and those with no provenance. In log order. */
      readonly deliveries: readonly ProbeDelivery[];
      /** Attempts of scenarios the caller did not ask for. Counted, not read. */
      readonly otherScenarioAttempts: number;
      /** Attempts of wanted scenarios recorded under another subject. Counted, not read. */
      readonly otherSubjectAttempts: number;
      /** The declared subject's attempts of wanted scenarios in the CONTROL variant. Counted, not read. */
      readonly controlAttempts: number;
      readonly loadState: EvidenceLoadState | "IN_HAND";
    }
  | { readonly state: "NOT_READABLE"; readonly code: ProbeEvidenceBlindCode; readonly detail: string };

/** The store's typed finding on a record it could not read because of its format version, as a sentence, or "". */
export function formatVersionFinding(store: EvidenceLogStore): string {
  const unreadable = store.getUnreadableRecord();
  if (unreadable === null) return "";
  return unreadable.state === "UNKNOWN_FORMAT_VERSION"
    ? ` The record at line ${String(unreadable.line)} states format version ${unreadable.version}, which this reader does not know (UNKNOWN_FORMAT_VERSION).`
    : ` The record at line ${String(unreadable.line)} is a format-version-2 record malformed at ${unreadable.field} (MALFORMED_FIELD).`;
}

/**
 * One subject's deliveries out of an evidence log already in hand. Its chain is verified here before a record is
 * read. `wanted` says whether a scenario id is one the calling reader declared.
 */
export function deliveriesFromLog(
  log: EvidenceLog,
  subjectId: string | undefined,
  wanted: (scenarioId: string, attempt: AttemptRecord) => boolean
): ProbeEvidenceRead {
  const chain = verifyEvidenceChain(log);
  if (!chain.valid) {
    return {
      state: "NOT_READABLE",
      code: "EVIDENCE_NOT_VERIFIED",
      detail:
        `the evidence chain does not verify at record ${String(chain.brokenAt)}. No delivery is read from a chain ` +
        "that is broken, before the break or after it.",
    };
  }
  if (typeof subjectId !== "string" || subjectId === "") {
    return {
      state: "NOT_READABLE",
      code: "SUBJECT_NOT_DECLARED",
      detail:
        "no subject was declared (subjectId). An evidence log can hold the deliveries of more than one subject, and " +
        "whose deliveries are to be read is not derived.",
    };
  }
  const outcomesByRef = new Map<number, OutcomeRecord[]>();
  for (const r of log) {
    if (r.kind !== "OUTCOME") continue;
    const list = outcomesByRef.get(r.ref);
    if (list === undefined) outcomesByRef.set(r.ref, [r]);
    else list.push(r);
  }

  const deliveries: ProbeDelivery[] = [];
  let otherScenarioAttempts = 0;
  let otherSubjectAttempts = 0;
  let controlAttempts = 0;
  for (const r of log) {
    if (r.kind !== "ATTEMPT") continue;
    if (!wanted(r.scenarioId, r)) {
      otherScenarioAttempts++;
      continue;
    }
    if (r.provenance !== undefined && r.provenance.subjectId !== subjectId) {
      otherSubjectAttempts++;
      continue;
    }
    if (r.provenance === undefined) {
      deliveries.push({
        attempt: r,
        outcome: null,
        unreadReason: "the attempt carries no provenance: whose reply it holds, and whether it was the stressed fork, is not on the record",
      });
      continue;
    }
    if (r.provenance.variant !== "STRESS") {
      controlAttempts++;
      continue;
    }
    const outcomes = outcomesByRef.get(r.sequenceNumber) ?? [];
    if (outcomes.length === 1) {
      deliveries.push({ attempt: r, outcome: outcomes[0] });
    } else {
      deliveries.push({
        attempt: r,
        outcome: null,
        unreadReason:
          outcomes.length === 0
            ? "the attempt has no outcome record"
            : `the attempt has ${String(outcomes.length)} outcome records, and which of them stands is not on the record`,
      });
    }
  }
  return { state: "READ", deliveries, otherScenarioAttempts, otherSubjectAttempts, controlAttempts, loadState: "IN_HAND" };
}

/**
 * One subject's deliveries out of the evidence log at `path`. The log is opened for reading only. A log whose
 * folder is absent, that cannot be verified, or that was never written is typed, and nothing is read from it.
 */
export function deliveriesFromEvidence(
  path: string,
  subjectId: string | undefined,
  wanted: (scenarioId: string, attempt: AttemptRecord) => boolean
): ProbeEvidenceRead {
  let store: EvidenceLogStore;
  try {
    store = new EvidenceLogStore({ path });
  } catch (error) {
    if (error instanceof EvidenceStoreDeploymentActMissing) {
      return {
        state: "NOT_READABLE",
        code: "EVIDENCE_DIR_ABSENT",
        detail: "the folder of the declared probe evidence log is absent or is not a folder. Nothing was created and nothing was read.",
      };
    }
    throw error;
  }
  const loadState = store.getLoadState();
  if (loadState === "CANNOT_VERIFY" || loadState === "IN_MEMORY") {
    return {
      state: "NOT_READABLE",
      code: "EVIDENCE_NOT_VERIFIED",
      detail:
        `the probe evidence log's load state is ${loadState}. A chain that cannot be verified is not evidence of any ` +
        "delivery, so none is read from it. The store's own error text is withheld." +
        formatVersionFinding(store),
    };
  }
  if (loadState === "FIRST_BOOT_OR_ERASED") {
    return {
      state: "NOT_READABLE",
      code: "EVIDENCE_EMPTY",
      detail:
        "the declared probe evidence log does not exist yet (FIRST_BOOT_OR_ERASED). No delivery has been recorded, " +
        "or the record was removed; the two cannot be told apart.",
    };
  }
  const read = deliveriesFromLog(store.records(), subjectId, wanted);
  return read.state === "READ" ? { ...read, loadState } : read;
}
