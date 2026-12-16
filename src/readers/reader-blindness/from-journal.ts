// MICA · a reader that stops reading — the booked decisions, out of the decision journal.
//
// A decision is booked when the journal holds its DECISION_FINAL. The kinds
// its readers read are on the DECISION_PREPARED record of the same identity
// and request, which the floor writes when it decides: one id and one kind
// per reader that composed. This file joins the two, in the order the
// decisions became final.
//
// A READER'S HISTORY IS ITS HISTORY FOR ONE SUBJECT. The journal holds every
// subject's decisions, and a reader bound to one subject reads CANNOT_ASSESS
// by design on a decision for another. So only the final decisions whose
// identity names the subject asked for are read, and every count here is that
// subject's.
//
// A final decision with no prepared record before it carries no reader's
// kind. It is counted and passed over: it lists no reader, so it neither
// shows a reading nor breaks a run. A prepared record that never reached a
// final one is no booked decision and is not read.
//
// A journal whose load state is CANNOT_VERIFY is not read at all. A final
// decision whose prepared ids and kinds do not pair up, whose kinds are none of
// SILENT, ALARM and CANNOT_ASSESS, or that lists a reader twice, is no reading:
// it stands as a wall in the subject's book, counted and named in the line, and
// the final decisions after it are read. A journal that set aside a last line that does not parse is
// read up to it, and the line says the latest decision may be missing; a
// journal that does not say whether it set one aside is said to be not known.

import { identityKey } from "../../glue/decision-journal";
import type { JournalLoadState, JournalQuarantine, JournalRecord } from "../../glue/decision-journal";

import { bookedDecisionFault, bookedDecisionOf } from "./index";
import type { BookedEntry, BookedRead } from "./index";

/** What this file reads of a decision journal. It appends nothing. */
export interface ReadableDecisionJournal {
  getAll(): readonly JournalRecord[];
  getLoadState(): JournalLoadState;
  /** The last line the journal set aside as unparseable, or null. Absent: the journal does not say, and that is not known. */
  getQuarantine?(): JournalQuarantine | null;
}

export interface BookedFromJournal {
  readonly booked: BookedRead;
  /** Final decisions of the subject in the journal. */
  readonly finals: number;
  /** Final decisions of the subject with no prepared record of the same identity and request before them. */
  readonly finalsWithoutReaderKinds: number;
  /** Final decisions of the subject whose prepared record is no reading: they stand as walls in the book. */
  readonly faultyFinals: number;
  /** One line: what the journal held and what was taken from it. */
  readonly line: string;
}

export function bookedFromJournal(journal: ReadableDecisionJournal, subject: string): BookedFromJournal {
  const loadState = journal.getLoadState();
  if (loadState === "CANNOT_VERIFY") {
    return {
      booked: { state: "NOT_READ", reason: "the decision journal's load state is CANNOT_VERIFY" },
      finals: 0,
      finalsWithoutReaderKinds: 0,
      faultyFinals: 0,
      line: "decision journal: loadState=CANNOT_VERIFY, not read",
    };
  }
  const quarantine = journal.getQuarantine === undefined ? undefined : journal.getQuarantine();
  const setAside =
    quarantine === undefined
      ? "; whether a last line was set aside is not known (the journal does not say)"
      : quarantine === null
        ? ""
        : `; a last line was set aside (${quarantine.detail}), so the latest decision may be missing from what was read`;
  const decisions: BookedEntry[] = [];
  const faults: string[] = [];
  const preparedBy = new Map<string, { sensorIds: string; sensorKinds: string }>();
  let finals = 0;
  let without = 0;
  for (const record of journal.getAll()) {
    if (record.identity.subject !== subject) continue;
    if (record.recordType === "DECISION_PREPARED") {
      preparedBy.set(`${identityKey(record.identity)} ${record.requestHash}`, record.floorReading);
    } else if (record.recordType === "DECISION_FINAL") {
      finals++;
      const reading = preparedBy.get(`${identityKey(record.identity)} ${record.requestHash}`);
      if (reading === undefined) {
        without++;
        continue;
      }
      const decision = bookedDecisionOf(reading.sensorIds, reading.sensorKinds);
      const fault = decision === null ? "lists a different number of readers and of kinds" : bookedDecisionFault(decision);
      if (decision === null || fault !== null) {
        const wall = `final decision ${String(finals)} of the subject ${subject} in the journal ${fault ?? ""}`;
        faults.push(wall);
        decisions.push({ wall });
        continue;
      }
      decisions.push(decision);
    }
  }
  return {
    booked: { state: "READ", decisions },
    finals,
    finalsWithoutReaderKinds: without,
    faultyFinals: faults.length,
    line:
      `decision journal: loadState=${loadState}, subject ${subject}: ${String(finals)} final decision(s), ` +
      `${String(without)} of them with no prepared record and so no reader's kind` +
      (faults.length === 0 ? "" : `, ${String(faults.length)} of them faulty and read as walls (${faults.join("; ")})`) +
      setAside,
  };
}
