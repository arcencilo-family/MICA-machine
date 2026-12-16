// MICA · κ's latch — the booked signatures, out of the decision journal.
//
// A κ signature is booked as a reader code on the decision record: format 2 of
// the hashed decision object carries the one code κ read for that decision
// (`kappaCode`). This file reads the FINAL decisions of a decision journal and
// takes, as booked signatures, those whose κ code is a signature code, each
// named by its decision hash, the record a doctor's clearance of the kind
// KAPPA_HOLD names. It appends nothing and books nothing of its own.
//
// What it does not read, it says:
//   - a journal whose load state is CANNOT_VERIFY is not read at all;
//   - a decision of the earlier format (format 1) carries no κ code: it books
//     nothing, and the line says how many such decisions were not looked at;
//   - a decision whose format is unknown, or whose keys do not match the
//     format it names, could carry a signature this file cannot see: the latch
//     is then NOT read, with the decision named, never read in part.

import { readDecisionFormat } from "../../glue/decision-journal";
import type { ReadableDecisionJournal } from "../reader-blindness/from-journal";

import { KAPPA_SIGNATURE_CODES } from "./index";
import type { KappaBookedSignature } from "./index";

export type KappaBookedFromJournal =
  | {
      readonly state: "READ";
      readonly booked: readonly KappaBookedSignature[];
      /** Final decisions in the journal. */
      readonly finals: number;
      /** Final decisions of the earlier format (format 1): no κ code, not looked at. */
      readonly earlierFormat: number;
      /** One line: what the journal held and what was taken from it. */
      readonly line: string;
    }
  | { readonly state: "NOT_READ"; readonly reason: string; readonly line: string };

export function kappaBookedFromJournal(journal: ReadableDecisionJournal): KappaBookedFromJournal {
  const loadState = journal.getLoadState();
  if (loadState === "CANNOT_VERIFY") {
    return {
      state: "NOT_READ",
      reason: "the decision journal's load state is CANNOT_VERIFY, so it is not read",
      line: "decision journal: loadState=CANNOT_VERIFY, not read",
    };
  }
  const booked: KappaBookedSignature[] = [];
  let finals = 0;
  let earlier = 0;
  for (const record of journal.getAll()) {
    if (record.recordType !== "DECISION_FINAL") continue;
    finals++;
    const format = readDecisionFormat(record.decision);
    if (format.kind === "FORMAT_1") {
      earlier++;
      continue;
    }
    if (format.kind !== "FORMAT_2") {
      const reason = `final decision ${String(finals)} of the journal (decision hash ${record.decisionHash.slice(0, 16)}) is not read: ${format.reason}`;
      return { state: "NOT_READ", reason, line: `decision journal: loadState=${loadState}, not read past final decision ${String(finals)}: ${format.reason}` };
    }
    const kc = record.decision.kappaCode as { kind: string; code?: string };
    if (kc.kind === "READ" && typeof kc.code === "string" && KAPPA_SIGNATURE_CODES.includes(kc.code)) {
      booked.push({ code: kc.code as KappaBookedSignature["code"], record: record.decisionHash });
    }
  }
  return {
    state: "READ",
    booked,
    finals,
    earlierFormat: earlier,
    line:
      `decision journal: loadState=${loadState}, ${String(finals)} final decision(s): ${String(finals - earlier)} of format 2 ` +
      `looked at, ${String(booked.length)} κ signature(s) booked` +
      (booked.length === 0 ? "" : ` (${booked.map((b) => `${b.code} on decision ${b.record.slice(0, 16)}`).join("; ")})`) +
      `; ${String(earlier)} decision(s) of the earlier format (format 1) not looked at: they carry no κ code`,
  };
}
