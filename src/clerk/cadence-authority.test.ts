// ── CLERK · T-CK1 · a signed authority for the cadence, and gaps no later declaration washes out ──
//
// House style: standalone ts-node script, own check() harness, no framework.
//   npx ts-node src/clerk/cadence-authority.test.ts
//
// Ticket: reports/V3-ticket-drafts.md, T-CK1 (F-1 and F-2; board v2-80, v2-81; acknowledge_gap ruled at v2-84).
//   CK-1 to CK-10 and CK-12 are here. CK-11 is the stage rehearsal (~/mica-dev/wip/cadence-v1/rehearse-ck1.sh).
//   The decision side of "stays on every decision" is a door ticket under src/mica/ and is not tested here.
//
// Every store is small (a handful of records); no test walks a list into an assertion diff.

import assert from "assert";
import { generateKeyPairSync, sign as cryptoSign } from "crypto";
import type { KeyObject } from "crypto";
import { mkdirSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { ClerkCore, SubmissionRejected } from "./core";
import { authorityPreimage, submitterAuthPreimage } from "./credentials";
import type { AuthorityOp } from "./credentials";
import { commit } from "./canonical";
import { readGaps, renderGapRead } from "./gap";
import type { GapRead } from "./gap";
import { readStore } from "./read-store";
import type { CadenceRecord, ClerkRecord, GapAckRecord } from "./types";
import { verifyChain } from "./verify";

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

// ── fixtures ──────────────────────────────────────────────────────────────────

const ROOT = mkdtempSync(join(tmpdir(), "mica-ck1-"));
let n = 0;

interface Party {
  readonly key: KeyObject;
  readonly spki: string;
}
function party(): Party {
  const kp = generateKeyPairSync("ed25519");
  return { key: kp.privateKey, spki: (kp.publicKey.export({ type: "spki", format: "der" }) as Buffer).toString("base64") };
}

const ARBITER = party();
const DOCTOR = party();
const AUDITOR = party();
const MICA = party();

const AUTHORITIES = {
  arbiter: { key: ARBITER.spki, ops: ["declare_cadence", "acknowledge_gap"] },
  doctor: { key: DOCTOR.spki, ops: ["acknowledge_gap"] },
  auditor: { key: AUDITOR.spki, ops: [] as string[] },
};

interface Clerk {
  readonly dir: string;
  readonly core: ClerkCore;
  setWall(ms: number): void;
}

function clerk(authorityRoster: unknown = AUTHORITIES, start = 1_000): Clerk {
  const dir = join(ROOT, `c-${n++}`);
  mkdirSync(dir, { recursive: true }); // the store directory is a deployment act; the test deploys it
  let wall = start;
  let mono = 0n;
  const core = new ClerkCore({
    storeDir: dir,
    separation: "IN_PROCESS_NO_SEPARATION",
    wallClock: () => wall,
    monotonicClock: () => (mono += 1000n),
    roster: { mica: MICA.spki },
    authorityRoster: authorityRoster as never,
  });
  return { dir, core, setWall: (ms) => (wall = ms) };
}

function signedAs(c: Clerk, id: string, key: KeyObject, op: AuthorityOp, fields: Record<string, string | number>, nonce?: string) {
  const nn = nonce ?? c.core.challenge().nonce;
  const pre = authorityPreimage({ clerk_id: c.core.clerkId, nonce: nn, authority_id: id, op, fields });
  return { nonce: nn, signature: cryptoSign(null, Buffer.from(pre, "utf8"), key).toString("base64") };
}

function declare(c: Clerk, channel: string, period_ms: number, grace_ms: number, who = "arbiter", key = ARBITER.key): CadenceRecord {
  const s = signedAs(c, who, key, "declare_cadence", { channel, period_ms, grace_ms });
  return c.core.declareCadenceSigned({ channel, period_ms, grace_ms, declarer_id: who, nonce: s.nonce, declarer_signature: s.signature });
}

function acknowledge(c: Clerk, channel: string, from_seq: number, to_seq: number, who = "arbiter", key = ARBITER.key): GapAckRecord {
  const s = signedAs(c, who, key, "acknowledge_gap", { channel, from_seq, to_seq });
  return c.core.acknowledgeGap({ channel, from_seq, to_seq, acknowledger_id: who, nonce: s.nonce, acknowledger_signature: s.signature });
}

function arrive(c: Clerk, channel: string, at: number): number {
  c.setWall(at);
  const { nonce } = c.core.challenge();
  const payload = { n: at };
  const pre = submitterAuthPreimage({ clerk_id: c.core.clerkId, nonce, submitter_id: "mica", channel, payload_commitment: commit(payload).commitment });
  const r = c.core.submit({ submitter_id: "mica", channel, payload, nonce, submitter_signature: cryptoSign(null, Buffer.from(pre, "utf8"), MICA.key).toString("base64") });
  return r.clerk_seq;
}

function records(c: Clerk): readonly ClerkRecord[] {
  const s = readStore(c.dir);
  assert.strictEqual(s.kind, "STORE_READ");
  return s.kind === "STORE_READ" ? s.records : [];
}

function read(c: Clerk, now: number): GapRead {
  const s = readStore(c.dir);
  const v = verifyChain(s, { publicKeyB64: c.core.publicKeyB64, trustAnchor: "OUT_OF_BAND" });
  assert.strictEqual(v.kind, "INTACT_SINCE_ARRIVAL", `the chain verifies (${v.kind})`);
  return readGaps(s.kind === "STORE_READ" ? s.records : [], { now, verification: v });
}

function refusedWith(fn: () => unknown, reason: string): void {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof SubmissionRejected, `a SubmissionRejected, not ${String(e)}`);
    assert.strictEqual(e.reason, reason, e.message);
    return;
  }
  assert.fail(`not refused (wanted ${reason})`);
}

function count(c: Clerk, kind: string): number {
  return records(c).filter((r) => r.kind === kind).length;
}

function lastRefusal(c: Clerk): string | null {
  const r = records(c).filter((x) => x.kind === "REFUSAL");
  return r.length === 0 ? null : (r[r.length - 1] as { reason: string }).reason;
}

function tokens(g: GapRead): string {
  return g.summary;
}

console.log("\n── T-CK1 · F-1: a declaration is signed by an authority on its own roster ──");

check("CK-1 · UNSIGNED, WITH AN AUTHORITY ROSTER IN FORCE: refused, a REFUSAL is written, no CADENCE, the channel reads as before", () => {
  const c = clerk();
  refusedWith(() => c.core.declareCadenceSigned({ channel: "mica-log", period_ms: 1_000, grace_ms: 0, declarer_id: "arbiter", nonce: c.core.challenge().nonce, declarer_signature: null }), "MISSING_AUTHORITY_SIGNATURE");
  // the old unsigned op over the socket is refused the same way; only an in-process call keeps it (LOCAL_CALL)
  refusedWith(() => c.core.declareCadence("mica-log", 1_000, 0, "arbiter", "SOCKET"), "MISSING_AUTHORITY_SIGNATURE");
  assert.strictEqual(count(c, "CADENCE"), 0);
  assert.strictEqual(lastRefusal(c), "MISSING_AUTHORITY_SIGNATURE");
  arrive(c, "mica-log", 1_500);
  const g = read(c, 50_000);
  assert.strictEqual(g.kind, "CANNOT_ASSESS_CADENCE", renderGapRead(g));
  assert.ok(g.kind === "CANNOT_ASSESS_CADENCE" && g.blind.some((b) => b.class === "NO_CADENCE_DECLARED" && b.channel === "mica-log"));
});

check("CK-2 · F-1: THE OBSERVED PRINCIPAL CANNOT DECLARE: its own key as itself, or claiming the arbiter, is refused; a key on both rosters refuses the authority roster at load", () => {
  const c = clerk();
  refusedWith(() => declare(c, "mica-log", 1_000, 0, "mica", MICA.key), "AUTHORITY_NOT_IN_ROSTER");
  refusedWith(() => declare(c, "mica-log", 1_000, 0, "arbiter", MICA.key), "AUTHORITY_SIGNATURE_INVALID");
  assert.strictEqual(count(c, "CADENCE"), 0);
  const both = clerk({ arbiter: { key: MICA.spki, ops: ["declare_cadence", "acknowledge_gap"] } });
  assert.strictEqual(both.core.authorityRoster.state, "REFUSED");
  assert.ok(both.core.authorityRoster.problems.some((p) => p.includes("submitter roster")), both.core.authorityRoster.problems.join("; "));
  refusedWith(() => declare(both, "mica-log", 1_000, 0, "arbiter", MICA.key), "NO_AUTHORITY_ROSTER");
});

check("CK-3 · SIGNED BY THE ARBITER: recorded with declared_by `arbiter` and declarer_auth AUTHENTICATED with the key's fingerprint; the chain verifies", () => {
  const c = clerk();
  const r = declare(c, "mica-log", 1_000, 0);
  assert.strictEqual(r.declared_by, "arbiter");
  assert.ok(r.declarer_auth !== undefined && r.declarer_auth.state === "AUTHENTICATED");
  assert.ok(r.declarer_auth.state === "AUTHENTICATED" && /^[0-9a-f]{16}$/.test(r.declarer_auth.key_fp), JSON.stringify(r.declarer_auth));
  const stored = records(c).find((x) => x.kind === "CADENCE") as CadenceRecord;
  assert.deepStrictEqual(stored.declarer_auth, r.declarer_auth);
  read(c, 1_100); // asserts VERIFIED
});

check("CK-4 · A USED NONCE IS REFUSED; A SIGNATURE OVER OTHER NUMBERS THAN THE ONES SENT IS REFUSED", () => {
  const c = clerk();
  const s = signedAs(c, "arbiter", ARBITER.key, "declare_cadence", { channel: "mica-log", period_ms: 1_000, grace_ms: 0 });
  c.core.declareCadenceSigned({ channel: "mica-log", period_ms: 1_000, grace_ms: 0, declarer_id: "arbiter", nonce: s.nonce, declarer_signature: s.signature });
  refusedWith(() => c.core.declareCadenceSigned({ channel: "mica-log", period_ms: 1_000, grace_ms: 0, declarer_id: "arbiter", nonce: s.nonce, declarer_signature: s.signature }), "MISSING_OR_UNKNOWN_NONCE");
  const t = signedAs(c, "arbiter", ARBITER.key, "declare_cadence", { channel: "mica-log", period_ms: 1_000, grace_ms: 0 });
  refusedWith(() => c.core.declareCadenceSigned({ channel: "mica-log", period_ms: 1_000, grace_ms: 999_999, declarer_id: "arbiter", nonce: t.nonce, declarer_signature: t.signature }), "AUTHORITY_SIGNATURE_INVALID");
  assert.strictEqual(count(c, "CADENCE"), 1);
});

check("CK-5 · NO AUTHORITY ROSTER: refused and recorded; an id not given the op is refused; a roster that gives declare_cadence beyond the arbiter, or acknowledge_gap beyond the arbiter and the doctor, is refused at load", () => {
  const none = clerk(null);
  assert.strictEqual(none.core.authorityRoster.state, "ABSENT");
  refusedWith(() => declare(none, "mica-log", 1_000, 0), "NO_AUTHORITY_ROSTER");
  assert.strictEqual(lastRefusal(none), "NO_AUTHORITY_ROSTER");
  const c = clerk();
  refusedWith(() => declare(c, "mica-log", 1_000, 0, "doctor", DOCTOR.key), "AUTHORITY_OP_NOT_GIVEN");
  for (const bad of [
    { doctor: { key: DOCTOR.spki, ops: ["declare_cadence"] } },
    { ops: { key: AUDITOR.spki, ops: ["acknowledge_gap"] } },
    { arbiter: { key: ARBITER.spki, ops: ["undeclare"] } },
    { arbiter: { key: ARBITER.spki, ops: ["declare_cadence"] }, doctor: { key: ARBITER.spki, ops: ["acknowledge_gap"] } },
    { arbiter: "not an entry" },
  ]) {
    const x = clerk(bad);
    assert.strictEqual(x.core.authorityRoster.state, "REFUSED", JSON.stringify(Object.keys(bad)));
  }
});

console.log("\n── T-CK1 · F-2: every declaration stays in the reading ──");

check("CK-6 · F-2: A GAP, THEN THE SAME NUMBERS DECLARED AGAIN (SIGNED): the reading stays GAP_OBSERVED, with the gap", () => {
  const c = clerk();
  declare(c, "mica-log", 1_000, 0);
  arrive(c, "mica-log", 1_500);
  arrive(c, "mica-log", 9_000); // a silence of 7 500 against 1 000
  c.setWall(9_200);
  declare(c, "mica-log", 1_000, 0);
  arrive(c, "mica-log", 9_400);
  const g = read(c, 9_500);
  assert.strictEqual(g.kind, "GAP_OBSERVED", renderGapRead(g));
  assert.ok(g.kind === "GAP_OBSERVED" && g.stops.length === 1 && g.stops[0].silence_ms === 7_500, renderGapRead(g));
});

check("CK-7 · A SILENCE ACROSS A LOOSER RE-DECLARATION IS MEASURED AGAINST THE STRICTER NUMBERS; A STRICTER ONE APPLIES FROM ITS clerk_seq", () => {
  const loose = clerk();
  declare(loose, "mica-log", 1_000, 0);
  arrive(loose, "mica-log", 1_500);
  loose.setWall(1_800);
  declare(loose, "mica-log", 100_000, 0); // looser, made during the silence
  arrive(loose, "mica-log", 5_000); // 3 500 after the last arrival
  const g = read(loose, 5_100);
  assert.strictEqual(g.kind, "GAP_OBSERVED", renderGapRead(g));
  // after the looser one, a later span is measured against it
  arrive(loose, "mica-log", 50_000);
  const g2 = read(loose, 50_100);
  assert.ok(g2.kind === "GAP_OBSERVED" && g2.stops.length === 1, "only the span across the declaration is a gap");

  const strict = clerk();
  declare(strict, "mica-log", 100_000, 0);
  arrive(strict, "mica-log", 1_500);
  strict.setWall(1_800);
  declare(strict, "mica-log", 1_000, 0); // stricter, made during the silence
  arrive(strict, "mica-log", 5_000);
  const h = read(strict, 5_100);
  assert.ok(h.kind === "GAP_OBSERVED" && h.stops.length === 1, renderGapRead(h));
  const none = clerk();
  declare(none, "mica-log", 100_000, 0);
  arrive(none, "mica-log", 1_500);
  arrive(none, "mica-log", 5_000);
  assert.strictEqual(read(none, 5_100).kind, "NO_GAP_OBSERVED");
});

check("CK-8 · NO ARRIVALS, THE SAME NUMBERS DECLARED AGAIN AND AGAIN: GAP_OBSERVED. Declaring cannot stand in for arriving", () => {
  const c = clerk();
  declare(c, "mica-log", 1_000, 0);
  for (let t = 1_800; t <= 15_000; t += 800) {
    c.setWall(t);
    declare(c, "mica-log", 1_000, 0);
  }
  const g = read(c, 15_100);
  assert.strictEqual(g.kind, "GAP_OBSERVED", renderGapRead(g));
});

check("CK-9 · THE DECLARATION COUNT IS IN THE READING: `[cadence:DECLARED x2] [channel NAME]`, and `x1` for one", () => {
  const c = clerk();
  declare(c, "mica-log", 1_000, 0);
  declare(c, "mica-subject-log", 1_000, 0);
  arrive(c, "mica-log", 1_200);
  arrive(c, "mica-subject-log", 1_300);
  c.setWall(1_400);
  declare(c, "mica-log", 1_000, 0);
  arrive(c, "mica-log", 1_600);
  arrive(c, "mica-subject-log", 1_700);
  const g = read(c, 1_800);
  assert.strictEqual(g.kind, "NO_GAP_OBSERVED", renderGapRead(g));
  assert.ok(tokens(g).includes("[cadence:DECLARED x2] [channel mica-log]"), g.summary);
  assert.ok(tokens(g).includes("[cadence:DECLARED x1] [channel mica-subject-log]"), g.summary);
});

check("CK-10 · A CADENCE WRITTEN BEFORE THIS TICKET (no declarer_auth) STILL COUNTS AND IS NAMED `[cadence:DECLARER_UNVERIFIED]`; an in-process unsigned one too", () => {
  const c = clerk();
  c.core.declareCadence("mica-log", 1_000, 0, "deployer"); // LOCAL_CALL: in-process only
  arrive(c, "mica-log", 1_500);
  arrive(c, "mica-log", 9_000);
  const g = read(c, 9_100);
  assert.strictEqual(g.kind, "GAP_OBSERVED", renderGapRead(g));
  assert.ok(g.summary.includes("[cadence:DECLARER_UNVERIFIED] [channel mica-log]"), g.summary);
  // the same records as a pre-ticket store holds them: the field is absent
  const old = records(c).map((r) => {
    if (r.kind !== "CADENCE") return r;
    const { declarer_auth: _gone, ...rest } = r;
    void _gone;
    return rest as ClerkRecord;
  });
  assert.ok(old.every((r) => r.kind !== "CADENCE" || !("declarer_auth" in r)));
  const h = readGaps(old, { now: 9_100 });
  assert.strictEqual(h.kind, "GAP_OBSERVED", renderGapRead(h));
  assert.ok(h.summary.includes("[cadence:DECLARER_UNVERIFIED] [channel mica-log]"), h.summary);
});

console.log("\n── T-CK1 · acknowledge_gap (the arbiter's ruling, v2-84) ──");

check("CK-12 · AN ACKNOWLEDGED GAP NO LONGER HOLDS AND STAYS IN THE READING, COUNTED AND NAMED; A NEW GAP HOLDS UNTIL IT IS ACKNOWLEDGED; ONLY THE ARBITER OR THE DOCTOR, SIGNED, NAMING ONE CLOSED EPISODE", () => {
  const c = clerk();
  declare(c, "mica-log", 1_000, 0);
  const a1 = arrive(c, "mica-log", 1_500);
  const a2 = arrive(c, "mica-log", 9_000); // gap 1
  const a3 = arrive(c, "mica-log", 20_000); // gap 2
  arrive(c, "mica-log", 20_500);
  assert.ok(read(c, 20_600).kind === "GAP_OBSERVED");

  // refusals, each recorded, none writing a GAP_ACK
  refusedWith(() => c.core.acknowledgeGap({ channel: "mica-log", from_seq: a1, to_seq: a2, acknowledger_id: "arbiter", nonce: c.core.challenge().nonce, acknowledger_signature: null }), "MISSING_AUTHORITY_SIGNATURE");
  refusedWith(() => acknowledge(c, "mica-log", a1, a2, "mica", MICA.key), "AUTHORITY_NOT_IN_ROSTER");
  refusedWith(() => acknowledge(c, "mica-log", a1, a2, "auditor", AUDITOR.key), "AUTHORITY_OP_NOT_GIVEN");
  refusedWith(() => acknowledge(c, "mica-log", a1, a3), "GAP_EPISODE_NOT_FOUND"); // not consecutive
  refusedWith(() => acknowledge(c, "mica-subject-log", a1, a2), "GAP_EPISODE_NOT_FOUND"); // another channel
  assert.strictEqual(count(c, "GAP_ACK"), 0);
  assert.strictEqual(lastRefusal(c), "GAP_EPISODE_NOT_FOUND");

  const ack = acknowledge(c, "mica-log", a1, a2); // the arbiter
  assert.strictEqual(ack.acknowledged_by, "arbiter");
  assert.strictEqual(ack.acknowledger_auth.state, "AUTHENTICATED");
  const one = read(c, 20_600);
  assert.strictEqual(one.kind, "GAP_OBSERVED", "gap 2 still holds");
  assert.ok(one.kind === "GAP_OBSERVED" && one.stops.length === 1 && one.stops[0].silence_ms === 11_000, renderGapRead(one));
  assert.ok(one.summary.includes("[gap:ACKNOWLEDGED x1] [channel mica-log]"), one.summary);

  acknowledge(c, "mica-log", a2, a3, "doctor", DOCTOR.key); // the doctor
  const two = read(c, 20_600);
  assert.strictEqual(two.kind, "NO_GAP_OBSERVED", renderGapRead(two));
  assert.ok(two.summary.includes("[gap:ACKNOWLEDGED x2] [channel mica-log]"), two.summary);
  assert.ok(two.kind === "NO_GAP_OBSERVED" && (two.acknowledged ?? []).length === 2, "both stay in the reading");

  // a new gap holds until it is acknowledged; an open one cannot be acknowledged
  const a5 = arrive(c, "mica-log", 30_000);
  assert.strictEqual(read(c, 30_100).kind, "GAP_OBSERVED");
  c.setWall(40_000);
  const open = read(c, 40_000);
  assert.ok(open.kind === "GAP_OBSERVED" && open.stops.some((s) => !s.silence_bounded), "an open silence");
  const last = records(c).filter((r) => r.kind === "SUBMISSION").pop() as { clerk_seq: number };
  refusedWith(() => acknowledge(c, "mica-log", last.clerk_seq, last.clerk_seq), "GAP_EPISODE_OPEN");
  // a re-declaration washes no acknowledgment and no gap
  declare(c, "mica-log", 1_000, 0);
  const after = read(c, 40_100);
  assert.ok(after.kind === "GAP_OBSERVED" && after.summary.includes("[gap:ACKNOWLEDGED x2] [channel mica-log]"), after.summary);
  read(c, 40_100); // the chain verifies with GAP_ACK records in it
});

rmSync(ROOT, { recursive: true, force: true });
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
