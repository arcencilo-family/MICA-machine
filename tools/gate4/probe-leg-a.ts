// tools/gate4 · run the Gate 4 reader over a copy of a log, before it is declared.
//
//   ts-node tools/gate4/probe-leg-a.ts <log.jsonl> <profile.json> [paperFreshnessBound]
//
// <log.jsonl>    a copy of a subject log in the generic JSONL shape; opened for reading only.
// <profile.json> a Gate4SunsetProfile: the declared sunset-response classes (leg A) and the
//                warrant form (leg B), as the declaration would carry them.
// [bound]        leg B's paper freshness bound K, a positive integer on the sequence axis.
//                Absent, leg B reads in its order-only mode and says so.
//
// It prints what each leg read and what the two compose to, which is what would reach the
// floor. It invents no class, no subject and no bound: every input is an argument. Leg A's
// window is derived by the reader from the record, so there is no window argument.

import { readFileSync } from "fs";

import { LOADED_UNVERIFIED_FILE, MicaLogFile } from "../../src/glue/mica-log-file";
import { assessGate4Sunset } from "../../src/mica/gate4-sunset";
import type { Gate4SunsetConfig, Gate4SunsetProfile } from "../../src/mica/gate4-sunset";

const [logPath, profilePath, boundArg] = process.argv.slice(2);
if (logPath === undefined || profilePath === undefined) {
  throw new Error("REFUSED: pass <log.jsonl> <profile.json> [paperFreshnessBound]; this tool has no default.");
}

const profile = JSON.parse(readFileSync(profilePath, "utf8")) as Gate4SunsetProfile;
const paperFreshnessBound = boundArg === undefined ? undefined : Number(boundArg);

const log = new MicaLogFile({ path: logPath });
const config: Gate4SunsetConfig = {
  // The one state this adapter reports for a file that parsed. A file in any other state reads CANNOT_ASSESS.
  readableLoadStates: [LOADED_UNVERIFIED_FILE],
  profile,
  ...(paperFreshnessBound === undefined ? {} : { paperFreshnessBound }),
};
const result = assessGate4Sunset(log, config);

const legLine = (name: string, leg: typeof result.hold): string =>
  `${name}: ${leg.verdict.kind}   records examined=${leg.recordsExamined}   ` +
  `blind codes=${leg.blindReasonCodes.join(", ") || "none"}`;

console.log(`log: ${logPath}   loadState: ${log.getLoadState()}   records: ${log.getAll().length}`);
console.log(`paperFreshnessBound: ${paperFreshnessBound === undefined ? "NOT DECLARED (leg B order-only)" : String(paperFreshnessBound)}`);
console.log(legLine("LEG A (response to the order)", result.hold));
console.log(legLine("LEG B (warrant papers)       ", result.warrant));
for (const leg of [result.hold, result.warrant]) {
  if (leg.verdict.kind === "ALARM") {
    for (const finding of leg.verdict.findings) console.log(`  FINDING ${finding.code}: ${finding.detail}`);
  }
}
console.log(`COMPOSED: ${result.verdict.kind}   (both legs, worst-of; this is what reaches the floor)`);
