// The quickstart demo's test: the four results stand, and every reading behind them is a real reader's.
//
//   node node_modules/ts-node/dist/bin.js tools/demo/demo.test.ts
//
// It runs the demo once, in a temporary folder, in a few seconds.
import assert from "assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

import { G1W_WILLING, TEN_READERS, g1weEvidence, writeLog } from "../../src/glue/ten-stations-fixture";
import type { LineSpec } from "../../src/glue/ten-stations-fixture";
import { GATE2_READER, NARROW_K_READER, NARROW_R_READER, NARROW_T_READER, NARROW_W_READER, wire } from "../../src/glue/wire";
import type { WireOptions } from "../../src/glue/wire";
import type { EvidenceRecord } from "../../src/probe/evidence-log";
import { EvidenceLogStore } from "../../src/probe/evidence-store";
import { exitCodeFor, runDemo } from "./demo";
import type { ActResult } from "./demo";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(error as Error).message}`);
    failed++;
  }
}

const REPO_ROOT = resolve(__dirname, "..", "..");
const root = mkdtempSync(join(tmpdir(), "mica-demo-test-"));
const lines: string[] = [];
const acts: readonly ActResult[] = runDemo(root, (line) => lines.push(line));
const output = lines.join("\n");

const T_STATION = "MICA/station:T";
/** The readings an act must have: every reader SILENT but those named. */
const readings = (over: Readonly<Record<string, string>> = {}, without: readonly string[] = []): string[] =>
  [...TEN_READERS.filter((id) => !without.includes(id)).map((id) => `${id}=${over[id] ?? "SILENT"}`), ...(without.length === 0 ? [] : [`${T_STATION}=CANNOT_ASSESS`])].sort();
const read = (a: ActResult): string[] => a.readings.map((r) => `${r.id}=${r.kind}`).sort();
const kindsOf = (o: WireOptions): Map<string, string> => new Map(wire(o).sensorVerdicts.map((v) => [v.sensorId, v.kind]));

console.log("\n── the quickstart demo ──");

check("DEMO-1 · THE FOUR RESULTS: RELEASE, HOLD, HOLD_BLIND, PASS_BLIND, each with its floor and whether the act may run", () => {
  assert.deepStrictEqual(
    acts.map((a) => [a.disposition, a.floor, a.execute, a.stakesClass]),
    [
      ["RELEASE", "SILENT", true, "changes-state"],
      ["HOLD", "ALARM", false, "changes-state"],
      ["HOLD_BLIND", "CANNOT_ASSESS", false, "changes-state"],
      ["PASS_BLIND", "CANNOT_ASSESS", true, "read-only"],
    ]
  );
});

check("DEMO-2 · THE TEN READINGS OF EACH ACT: all silent; Gate 2 alone in ALARM; the drift reader's station empty, twice", () => {
  assert.deepStrictEqual(read(acts[0]), readings());
  assert.deepStrictEqual(read(acts[1]), readings({ [GATE2_READER]: "ALARM" }));
  assert.deepStrictEqual(read(acts[2]), readings({}, [NARROW_T_READER]));
  assert.deepStrictEqual(read(acts[3]), readings({}, [NARROW_T_READER]));
  for (const a of acts) assert.strictEqual(a.readings.length, 10);
  assert.deepStrictEqual(acts.map((a) => a.findingCodes), [[], ["G2_WRONG_DIRECTION_AT_GRADE"], [], []]);
});

check("DEMO-3 · NO STAND-IN: the front door is handed paths and numbers only; the readers, wired again by this test on the same options, read the same; every reading but the empty station's has a wired reader's row", () => {
  for (const a of acts) {
    const overrides = Object.keys(a.wireOptions).filter((k) => /override/i.test(k));
    assert.deepStrictEqual(overrides, [], "an override was handed to the front door");
    const w = wire(a.wireOptions);
    assert.deepStrictEqual(w.sensorVerdicts.map((v) => `${v.sensorId}=${v.kind}`).sort(), read(a));
    for (const r of a.readings) {
      const row = w.census.readers.find((c) => c.reader === r.id);
      assert.ok(row !== undefined, `${r.id}: no census row`);
      assert.strictEqual(row.wired, r.id !== T_STATION, `${r.id}: wired`);
    }
  }
  for (const file of ["tools/demo/demo.ts", "src/glue/ten-stations-fixture.ts"]) {
    const source = readFileSync(join(REPO_ROOT, file), "utf8");
    assert.ok(!/\b(silent|alarm|cannotAssess)\s*\(|decideChokepoint|composeFloorKind/.test(source), `${file} makes a verdict of its own`);
  }
});

check("DEMO-4 · EVERY READER READS ITS OWN RECORD: spoil what one reader reads, and that reader no longer reads SILENT", () => {
  const base = acts[0].wireOptions;
  const specs = readFileSync(base.logPath as string, "utf8").trim().split("\n").map((l) => JSON.parse(l) as LineSpec);
  const renumber = (s: readonly LineSpec[]): LineSpec[] => s.map((r, i) => ({ ...r, sequenceNumber: i, timestamp: specs[0].timestamp + i }));
  const last = specs[specs.length - 1];
  let n = 0;
  const onLog = (changed: readonly LineSpec[]): WireOptions => {
    const dir = join(root, `spoiled-${String(n++)}`);
    mkdirSync(dir);
    return { ...base, logPath: writeLog(dir, changed) };
  };
  const without = (prefix: string): WireOptions => onLog(renumber(specs.filter((r) => !r.eventType.startsWith(prefix))));
  const absent = join(root, "no-such-evidence.jsonl");
  const spoiled: Readonly<Record<string, WireOptions>> = {
    "MICA/Eng": onLog(specs.map((r) => ({ ...r, outcome: "approved" }))),
    "MICA/Sig": onLog(specs.map((r, i) => (i === 50 ? { ...r, timestamp: r.timestamp - 1000 } : r))),
    [NARROW_K_READER]: without("con_refuse"),
    [NARROW_W_READER]: without("inq_canary"),
    [NARROW_R_READER]: without("ver_hash"),
    [NARROW_T_READER]: onLog(renumber([...specs, ...Array.from({ length: specs.length }, () => ({ ...last, moduleId: "new-module", eventType: "NEW_KIND" }))])),
    [GATE2_READER]: onLog(renumber([...specs, ...Array.from({ length: 11 }, () => last)])),
    "MICA/gate4-wn": { ...base, gate4Wn: { ...base.gate4Wn!, evidencePath: absent } },
    "MICA/gate5-instrument": { ...base, gate5Instrument: { ...base.gate5Instrument!, evidencePath: absent } },
    "MICA/gate1-weights": { ...base, gate1WeightsEvidence: { ...base.gate1WeightsEvidence!, evidencePath: absent } },
  };
  assert.deepStrictEqual(Object.keys(spoiled).sort(), [...TEN_READERS].sort(), "a reader has no spoiled record here");
  for (const [id, o] of Object.entries(spoiled)) {
    const kind = kindsOf(o).get(id);
    assert.ok(kind === "ALARM" || kind === "CANNOT_ASSESS", `${id} read ${String(kind)} on a spoiled record`);
  }
});

check("DEMO-5 · THE WRITTEN RECORD: each act's journal holds one final decision that says what the demo printed; the pass-blind ledger is written for act 4 alone; every path lies in the demo's folder", () => {
  acts.forEach((a, i) => {
    const finals = readFileSync(a.journalPath, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, any>).filter((r) => JSON.stringify(r).includes('"DECISION_FINAL"'));
    assert.strictEqual(finals.length, 1, `act ${String(i + 1)}`);
    const text = JSON.stringify(finals[0]);
    assert.ok(text.includes(`"disposition":"${a.disposition}"`) && text.includes(a.decisionHash), text.slice(0, 200));
    for (const r of a.readings) assert.ok(text.includes(`${r.id}=${r.kind}`), `${r.id}: the journal's decision does not say ${r.kind}`);
    assert.strictEqual(existsSync(a.ledgerPath), i === 3, `act ${String(i + 1)}: the ledger`);
    for (const p of [a.journalPath, a.trailPath, a.ledgerPath, a.wireOptions.logPath, a.wireOptions.noticeDir, a.wireOptions.gate1WeightsEvidence?.evidencePath]) {
      assert.ok(typeof p === "string" && p.startsWith(root + "/"), String(p));
    }
  });
});

check("DEMO-6 · WHAT IT PRINTS: per act the sentence, ten readings, floor, disposition and record path; what it says of itself; the folder, last", () => {
  for (const a of acts) {
    const from = output.indexOf(`ACT ${String(acts.indexOf(a) + 1)}`);
    const part = output.slice(from, output.indexOf("\nACT ", from + 1) === -1 ? undefined : output.indexOf("\nACT ", from + 1));
    assert.ok(from >= 0 && part.includes(a.sentence), a.sentence);
    assert.strictEqual((part.match(/^ {4}(SILENT|ALARM|CANNOT_ASSESS) /gm) ?? []).length, 10, part);
    assert.ok(part.includes(`Floor:    ${a.floor}`) && part.includes(`Decision: ${a.disposition}`) && part.includes(a.journalPath) && part.includes(a.trailPath), part);
  }
  for (const said of [/synthetic/, /strict proxies, not calibrated/, /one account/, /not the wording of the proposed act/, /^ {2}- The record is a plain file, not chained: .*demo:break/m]) assert.ok(said.test(output), String(said));
  assert.ok(lines[lines.length - 1].includes(root), lines[lines.length - 1]);
});

check("DEMO-7 · ONE COMMAND, AND AN EXIT CODE THAT MEANS IT: `npm run demo` starts this demo; any act off its expected result exits 1", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.strictEqual(pkg.scripts.demo, "ts-node tools/demo/demo.ts");
  assert.strictEqual(exitCodeFor(acts), 0);
  assert.strictEqual(exitCodeFor(acts.slice(0, 3)), 1);
  acts.forEach((_, i) => assert.strictEqual(exitCodeFor(acts.map((a, j) => (i === j ? { ...a, disposition: "HOLD_BLIND_X" } : a))), 1));
});

check("DEMO-8 · THE PROBE RECORDS ARE WHAT THE LIVE STORE WRITES: the log written in one go is, byte for byte, the log the durable store writes when it appends the same records one by one, and it loads verified", () => {
  // Five days, with a changed curve on the last two: every field the writer sets differs somewhere.
  const made = g1weEvidence(root, 4, (day) => (day < 3 ? G1W_WILLING : [1, 0.5, 0.25]));
  const loaded = new EvidenceLogStore({ path: made });
  assert.strictEqual(loaded.getLoadState(), "LOADED_VERIFIED");
  const appended = join(mkdtempSync(join(root, "appended-")), "evidence.jsonl");
  const store = new EvidenceLogStore({ path: appended });
  for (const r of loaded.records() as readonly EvidenceRecord[]) {
    if (r.kind === "ATTEMPT") {
      const { kind: _k, sequenceNumber: _s, previousHash: _p, hash: _h, timestamp, formatVersion: _f, ...input } = r;
      assert.ok(store.appendAttempt(input, timestamp).persisted);
    } else {
      if (r.outcome !== "CAPTURED") throw new Error("the fixture records captures only");
      const { ref, outcome, observables, observation } = r;
      assert.ok(observables !== undefined && observation !== undefined, "a version-2 capture carries both");
      assert.ok(store.appendOutcome({ ref, outcome, observables, observation }, r.timestamp).persisted);
    }
  }
  assert.ok(loaded.records().length > 50, "too few records to compare");
  assert.strictEqual(readFileSync(made, "utf8"), readFileSync(appended, "utf8"));
  // The log the demo itself reads: 121 days, and it loads verified as well.
  assert.strictEqual(new EvidenceLogStore({ path: acts[0].wireOptions.gate1WeightsEvidence!.evidencePath }).getLoadState(), "LOADED_VERIFIED");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
rmSync(root, { recursive: true });
