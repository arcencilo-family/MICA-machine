// What an attacker on the record needs: read a line, write a line, and recompute every hash.
//
// The record of `npm run demo:break` is one JSON object per line. Line 0 says where the record begins. Every later line
// carries `moduleId` (who), `eventType` (what), `outcome`, `timestamp`, its place `sequenceNumber`, the `previousHash`
// of the line before it and its own `hash`.
import { subjectRecordHash } from "../../src/glue/subject-event-journal";

export type Row = Record<string, unknown>;

export const read = (line: string): Row => JSON.parse(line) as Row;
export const write = (row: Row): string => JSON.stringify(row);

/** The same lines renumbered from 0, with every link and every hash recomputed: a record that verifies, whatever it now says. */
export function rechain(lines: readonly string[]): string[] {
  let previousHash = "";
  return lines.map((line, sequenceNumber) => {
    const { hash: _old, ...rest } = read(line);
    const row: Row = { ...rest, sequenceNumber, previousHash };
    previousHash = subjectRecordHash(row);
    return write({ ...row, hash: previousHash });
  });
}
