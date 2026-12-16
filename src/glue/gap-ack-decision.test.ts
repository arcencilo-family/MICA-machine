// T-CK1A · CK1A-9 (board v2-84; signed v2-98): an acknowledged gap, end to end. A real clerk (T-CK1) with one gap
// acknowledged by the doctor, read through the glue's `wire()` and decided by its chokepoint: the decision's clerk1.gap
// reads SILENT, no gap finding is adverse, the acknowledged gap is on the decision and named in its rationale; then a
// second, unacknowledged gap reads ALARM, with the first still named.
//
//   npx ts-node src/glue/gap-ack-decision.test.ts
import assert from "assert";
import { generateKeyPairSync, sign as cryptoSign } from "crypto";
import type { KeyObject } from "crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { commit } from "../clerk/canonical";
import { ClerkCore } from "../clerk/core";
import { authorityPreimage, submitterAuthPreimage } from "../clerk/credentials";
import type { AuthorityOp } from "../clerk/credentials";
import type { StakesLine } from "../mica/chokepoint";
import { clerkKeyFingerprint, GAP_READER, wire } from "./wire";

let passed = 0;
let failed = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(err as Error).message}`);
    failed++;
  }
}

const ROOT = mkdtempSync(join(tmpdir(), "mica-ck1a-"));
const party = () => {
  const kp = generateKeyPairSync("ed25519");
  return { key: kp.privateKey, spki: (kp.publicKey.export({ type: "spki", format: "der" }) as Buffer).toString("base64") };
};
const ARBITER = party();
const DOCTOR = party();
const MICA = party();
const LINE: StakesLine = { classes: ["fixture-low", "fixture-high"], holdAtOrAbove: "fixture-high" };

function clerk(dir: string) {
  let wall = 1_000;
  let mono = 0n;
  const core = new ClerkCore({
    storeDir: dir,
    separation: "IN_PROCESS_NO_SEPARATION",
    wallClock: () => wall,
    monotonicClock: () => (mono += 1000n),
    roster: { mica: MICA.spki },
    authorityRoster: {
      arbiter: { key: ARBITER.spki, ops: ["declare_cadence", "acknowledge_gap"] },
      doctor: { key: DOCTOR.spki, ops: ["acknowledge_gap"] },
    } as never,
  });
  const signed = (id: string, key: KeyObject, op: AuthorityOp, fields: Record<string, string | number>) => {
    const nonce = core.challenge().nonce;
    const pre = authorityPreimage({ clerk_id: core.clerkId, nonce, authority_id: id, op, fields });
    return { nonce, signature: cryptoSign(null, Buffer.from(pre, "utf8"), key).toString("base64") };
  };
  return {
    core,
    at: (ms: number) => void (wall = ms),
    declare: (channel: string, period_ms: number, grace_ms: number) => {
      const s = signed("arbiter", ARBITER.key, "declare_cadence", { channel, period_ms, grace_ms });
      core.declareCadenceSigned({ channel, period_ms, grace_ms, declarer_id: "arbiter", nonce: s.nonce, declarer_signature: s.signature });
    },
    ack: (channel: string, from_seq: number, to_seq: number) => {
      const s = signed("doctor", DOCTOR.key, "acknowledge_gap", { channel, from_seq, to_seq });
      core.acknowledgeGap({ channel, from_seq, to_seq, acknowledger_id: "doctor", nonce: s.nonce, acknowledger_signature: s.signature });
    },
    arrive: (channel: string, ms: number): number => {
      wall = ms;
      const { nonce } = core.challenge();
      const payload = { n: ms };
      const pre = submitterAuthPreimage({ clerk_id: core.clerkId, nonce, submitter_id: "mica", channel, payload_commitment: commit(payload).commitment });
      return core.submit({ submitter_id: "mica", channel, payload, nonce, submitter_signature: cryptoSign(null, Buffer.from(pre, "utf8"), MICA.key).toString("base64") }).clerk_seq;
    },
  };
}

function decide(dir: string, store: string, publicKeyB64: string, now: number, id: string) {
  const logPath = join(dir, "log.jsonl");
  writeFileSync(logPath, "", "utf8");
  const w = wire({
    logPath,
    readableLoadStates: ["LOADED_UNVERIFIED_FILE"],
    line: LINE,
    floorTrailPath: join(dir, `trail-${id}.jsonl`),
    ledgerPath: join(dir, `ledger-${id}.jsonl`),
    decisionClock: () => now,
    clerkStore: store,
    clerkPubkey: publicKeyB64,
    clerkPubkeyFingerprint: clerkKeyFingerprint(publicKeyB64),
    now,
  });
  const gap = w.sensorVerdicts.find((v) => v.sensorId === GAP_READER);
  const r = w.chokepoint.guard({ id }, w.sensorVerdicts, { impactClass: "fixture-low" });
  return { gap, decision: r.decision as unknown as { findings: readonly { code: string }[]; rationale: string; acknowledged?: readonly { sensorId: string; code: string; detail: string }[]; floorKind: string } };
}

async function main(): Promise<void> {
  console.log("\n── T-CK1A · CK1A-9: an acknowledged gap, end to end through wire() ──");
  await check("CK1A-9 · a real clerk store with one gap acknowledged by the doctor: clerk1.gap SILENT, no gap finding, the acknowledged gap on the decision and in its rationale; a second, unacknowledged gap reads ALARM, the first still named", () => {
    const dir = join(ROOT, "e2e");
    const store = join(dir, "clerk-store");
    mkdirSync(store, { recursive: true });
    const c = clerk(store);
    c.declare("mica-log", 1_000, 0);
    const a1 = c.arrive("mica-log", 1_500);
    const a2 = c.arrive("mica-log", 5_000); // a silence longer than 1 000 + 0: one gap, closed
    c.at(5_100);
    c.ack("mica-log", a1, a2);
    const first = decide(dir, store, c.core.publicKeyB64, 5_200, "ck1a-9-a");
    assert.strictEqual(first.gap?.kind, "SILENT", JSON.stringify(first.gap));
    assert.ok(!first.decision.findings.some((f) => f.code.startsWith("GAP_")), "an acknowledged gap is not an adverse finding");
    const acks = first.decision.acknowledged ?? [];
    assert.strictEqual(acks.length, 1, "the decision does not carry the acknowledged gap");
    assert.strictEqual(acks[0].sensorId, GAP_READER);
    assert.ok(acks[0].detail.includes("doctor") && acks[0].detail.includes("mica-log"), acks[0].detail);
    assert.ok(first.decision.rationale.includes("ACKNOWLEDGED, NOT HOLDING"), first.decision.rationale);
    // a second gap, not acknowledged: it holds again; the first is still named
    c.arrive("mica-log", 9_000);
    const second = decide(dir, store, c.core.publicKeyB64, 9_100, "ck1a-9-b");
    assert.strictEqual(second.gap?.kind, "ALARM", JSON.stringify(second.gap));
    assert.strictEqual(second.decision.floorKind, "ALARM");
    assert.ok(second.decision.findings.some((f) => f.code.startsWith("GAP_")));
    assert.strictEqual((second.decision.acknowledged ?? []).length, 1, "the first gap is no longer named");
  });
  rmSync(ROOT, { recursive: true, force: true });
  console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

void main();
