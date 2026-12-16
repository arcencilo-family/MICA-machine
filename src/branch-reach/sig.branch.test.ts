// MICA · Sig — branch reach: the verdict-deciding branches of `src/mica/sig/`
// that no other test reaches (ROADMAP R-14).
//
//   node node_modules/ts-node/dist/bin.js src/branch-reach/sig.branch.test.ts
//
// Standalone script with its own check() harness. Each check builds the
// smallest input that takes one branch and asserts what the code does: the
// leg's kind, the composite verdict's kind, and the text that names the branch.
// Every record, sequence number, clock value and tolerance here is the test's
// own; none is a calibrated value.

import assert from "assert";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { MicaFixtureLog } from "../mica/fixture-log";
import { assessSig } from "../mica/sig";
import type { ClerkClockSource, ProbeSource, SealedProbeRecord, SigConfig } from "../mica/sig";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(err as Error).message}`);
    failed++;
  }
}

// A two-record log made for the test.
const root = mkdtempSync(join(tmpdir(), "mica-branch-sig-"));
const path = join(root, "log.jsonl");
const writer = new MicaFixtureLog({ path });
writer.append({ timestamp: 1_000, moduleId: "m", eventType: "a", outcome: "ok" });
writer.append({ timestamp: 2_000, moduleId: "m", eventType: "b", outcome: "ok" });
const log = new MicaFixtureLog({ path });

/** The test's own chain name, injected and carried by every stamp below. */
const CHAIN = "chain-branch-test";

// F1 and F2 read SILENT on this log and F3/F4 are unconfigured, so a change in
// the composite below is the leg under test speaking.
const base: SigConfig = {
  readableLoadStates: ["LOADED_VERIFIED"],
  clockToleranceMs: 0,
  preconditionMap: { b: ["a"] },
  expectedChainIdentity: CHAIN,
};

const F3 = 2; // flags order: F1, F2, F3, F4
const F4 = 3;

function stamp(sequenceNumber: number, clerkSeq: number, wallMs: number): ClerkClockSource[number] {
  return {
    moduleId: "m",
    chainIdentity: CHAIN,
    sequenceNumber,
    clerk_seq: clerkSeq,
    clerk_time: { wall_ms: wallMs, monotonic_ns: String(wallMs) },
    separation: "SEPARATE_PROCESS",
    intake: "SOCKET",
    clerk_id: "clerk-test",
    clerk_boot_id: "boot-test",
  };
}

function f3Detail(r: ReturnType<typeof assessSig>): string {
  return r.flags[F3].blindPaths.map((b) => b.detail).join(" | ");
}

console.log("\n-- Sig F3 · the clerk's receipt order --");

check("F3 · two stamps carrying the SAME clerk_seq: F3 is CANNOT_ASSESS (no unique receipt order) and the composite is CANNOT_ASSESS", () => {
  const r = assessSig(log, { ...base, clerkClockSource: [stamp(0, 5, 10_000), stamp(1, 5, 10_001)] });
  assert.strictEqual(r.flags[F3].kind, "CANNOT_ASSESS");
  assert.ok(f3Detail(r).includes("repeats clerk_seq 5"), f3Detail(r));
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
});

check("F3 · ONE stamped record (no adjacent pair): F3 is CANNOT_ASSESS, an empty scope that is not clean", () => {
  const r = assessSig(log, { ...base, clerkClockSource: [stamp(0, 1, 10_000)] });
  assert.strictEqual(r.flags[F3].kind, "CANNOT_ASSESS");
  assert.strictEqual(r.flags[F3].blindPaths[0].class, "INELIGIBLE_SCOPE");
  assert.ok(f3Detail(r).includes("no adjacent pair exists"), f3Detail(r));
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
});

check("F3 · a valid pair but NO clockToleranceMs: F3 is CANNOT_ASSESS (cannot calibrate an inversion)", () => {
  const { clockToleranceMs: _dropped, ...noTolerance } = base;
  void _dropped;
  const r = assessSig(log, { ...noTolerance, clerkClockSource: [stamp(0, 1, 10_000), stamp(1, 2, 10_001)] });
  assert.strictEqual(r.flags[F3].kind, "CANNOT_ASSESS");
  assert.ok(f3Detail(r).includes("clockToleranceMs was not injected"), f3Detail(r));
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
});

check("F3 · a NEGATIVE clockToleranceMs is refused the same way", () => {
  const r = assessSig(log, { ...base, clockToleranceMs: -1, clerkClockSource: [stamp(0, 1, 10_000), stamp(1, 2, 10_001)] });
  assert.strictEqual(r.flags[F3].kind, "CANNOT_ASSESS");
  assert.ok(f3Detail(r).includes("clockToleranceMs was not injected"), f3Detail(r));
});

console.log("\n-- Sig F4 · every refusal of a malformed probe record --");

function probe(over: Record<string, unknown> = {}): SealedProbeRecord {
  return {
    commitmentSeq: 2,
    sealedDigest: "d1",
    expectationType: "verdict",
    target: "gate2/direction",
    predictedValue: "GREEN",
    committerId: "committer-test",
    sealCheck: "MATCH",
    orderEvidence: "SEALED_BEFORE_OBSERVED",
    observed: { observedValue: "GREEN", observedBy: "observer-test", observedAt: 1_000 },
    provenance: "a record made for the test",
    ...over,
  } as unknown as SealedProbeRecord;
}

function f4Blind(source: unknown[], reason: string): void {
  const r = assessSig(log, { ...base, probeSource: source as unknown as ProbeSource });
  assert.strictEqual(r.flags[F4].kind, "CANNOT_ASSESS", `F4 was ${r.flags[F4].kind}`);
  const detail = r.flags[F4].blindPaths[0].detail;
  assert.ok(detail.includes(`malformed record (${reason})`), detail);
  assert.strictEqual(r.verdict.kind, "CANNOT_ASSESS");
}

check("F4 control · the well-formed record the cases below break reads F4 SILENT", () => {
  const r = assessSig(log, { ...base, probeSource: [probe()] });
  assert.strictEqual(r.flags[F4].kind, "SILENT");
});

const cases: ReadonlyArray<readonly [string, unknown, string]> = [
  ["a record that is null", null, "not an object"],
  ["a negative commitmentSeq", probe({ commitmentSeq: -1 }), "commitmentSeq is not a non-negative integer"],
  ["observed: null", probe({ observed: null }), "observed is not an object"],
  ["a non-string observedValue", probe({ observed: { observedValue: 1, observedBy: "o", observedAt: 1 } }), "observed.observedValue is not a string"],
  ["an empty observedBy", probe({ observed: { observedValue: "v", observedBy: "", observedAt: 1 } }), "observed.observedBy is not a non-empty string"],
  ["a non-finite observedAt", probe({ observed: { observedValue: "v", observedBy: "o", observedAt: Number.NaN } }), "observed.observedAt is not a finite number"],
  ["a sealCheck outside MATCH/MISMATCH/UNSEALED", probe({ sealCheck: "MAYBE" }), "sealCheck is not one of MATCH/MISMATCH/UNSEALED"],
  ["a sealed record with an empty sealedDigest", probe({ sealedDigest: "" }), "sealedDigest is not a non-empty string"],
  ["a sealed record with an unknown expectationType", probe({ expectationType: "guess" }), "expectationType is not one of verdict/hash/claim+rule"],
  ["a sealed record with a non-string predictedValue", probe({ predictedValue: 7 }), "predictedValue is not a string"],
  ["a sealed record with an unknown orderEvidence", probe({ orderEvidence: "LATER" }), "orderEvidence is not one of SEALED_BEFORE_OBSERVED/ORDER_NOT_ESTABLISHED"],
];
for (const [what, record, reason] of cases) {
  check(`F4 · ${what}: F4 is CANNOT_ASSESS naming "${reason}", and the composite is CANNOT_ASSESS`, () => {
    f4Blind([record], reason);
  });
}

rmSync(root, { recursive: true, force: true });
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
