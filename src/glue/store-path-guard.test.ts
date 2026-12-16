// The store-path guard: a book of the front door on a pseudo-filesystem is refused BY TYPE, before any store opens,
// and the act is HELD. Until this guard, a floor trail, a history or a notice folder under /proc did not fail: Node's
// recursive mkdirSync never returns there, at full CPU, so the front door hung with no answer (seat's finding,
// 2026-12-15), and with the floor trail a DECISION_FINAL RELEASE was already in the journal when it hung.
//
//   npx ts-node src/glue/store-path-guard.test.ts
//
// Every call that could hang runs in a child process with a time limit, so a guard that does not hold turns this test
// red instead of stopping it.
import assert from "assert";
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";

import { canonicalHash } from "./decision-journal";
import { evaluateAndRecord } from "./evaluate-and-record";
import type { EvaluateAndRecordPaths } from "./evaluate-and-record";
import { PSEUDO_FILESYSTEMS, STORE_PATH_REFUSED, storePathRefusals } from "./store-path-guard";
import { GUARDED, T0, onChainedLog, tenLogSpecs, tenStationOptions, writeChainedLog } from "./ten-stations-fixture";
import type { WireOptions } from "./wire";

const STORES = ["journal", "floorTrail", "ledger", "history", "events", "floorTrailPath", "ledgerPath", "noticeDir"] as const;
type Store = (typeof STORES)[number];

/** One act through the front door, with one store moved to `moved` (or none). Returns what the caller sees. */
interface Fixture { readonly options: WireOptions; readonly log: string }
/** The readers' evidence and the record, made once per child: making them takes about half a minute. */
function fixture(dir: string): Fixture {
  return { options: tenStationOptions(dir, 0), log: writeChainedLog(join(dir, "record.jsonl"), tenLogSpecs(0)) };
}
function oneAct(fx: Fixture, dir: string, store: Store | null, moved: string): Record<string, unknown> {
  // Joined as text and not by path.join: join collapses "..", and the kernel does not (SPG-7).
  const at = (s: Store, file: string): string => (s === store ? `${moved}/${file}` : join(dir, file));
  const paths: EvaluateAndRecordPaths = {
    journal: at("journal", "decision-journal.jsonl"),
    floorTrail: at("floorTrail", "floor-trail.jsonl"),
    ledger: at("ledger", "pass-blind-ledger.jsonl"),
    history: at("history", "reader-history.jsonl"),
    events: at("events", "events.jsonl"),
  };
  const wireOptions: WireOptions = {
    ...fx.options,
    ...onChainedLog(fx.log),
    line: { classes: ["read-only", "changes-state"], holdAtOrAbove: "changes-state" },
    floorTrailPath: at("floorTrailPath", "wired-floor-trail.jsonl"),
    ledgerPath: at("ledgerPath", "wired-ledger.jsonl"),
    noticeDir: store === "noticeDir" ? `${moved}/notices` : join(dir, "notices"),
  };
  const request = {
    identity: { subject: GUARDED, sessionId: "store-path-guard", actionId: `act-${store ?? "none"}` },
    subject: GUARDED,
    toolName: "write_file",
    stakesClass: "changes-state",
    requestHash: canonicalHash({ act: store ?? "none" }),
  };
  const r = evaluateAndRecord(request, paths, wireOptions, { declarationBinding: { kind: "UNBOUND_STAGE_1" }, now: () => T0 });
  if (r.kind !== "OK") return { kind: r.kind };
  const d = r.decision as Record<string, unknown>;
  return {
    kind: r.kind,
    disposition: d.disposition,
    execute: d.execute,
    rationale: d.rationale,
    recordNotPersisted: r.recordNotPersisted === true,
    footings: r.readerFootings.kind,
    refused: r.storePathRefused ?? null,
    journalExists: existsSync(paths.journal),
  };
}

// ── the child: one act per store, a line each as it finishes, so a hang names its store ──
if (process.argv[2] === "--child") {
  const moved = process.argv[3];
  const cases = process.argv.slice(4) as (Store | "none")[];
  const shared = mkdtempSync(join(tmpdir(), "mica-spg-fixture-"));
  const fx = fixture(shared);
  for (const c of cases) {
    const dir = mkdtempSync(join(tmpdir(), "mica-spg-act-"));
    const out = oneAct(fx, dir, c === "none" ? null : c, moved);
    process.stdout.write(JSON.stringify({ store: c, ...out }) + "\n");
    rmSync(dir, { recursive: true, force: true });
  }
  rmSync(shared, { recursive: true, force: true });
  process.exit(0);
}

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

const TS_NODE = join(dirname(require.resolve("ts-node/package.json")), "dist", "bin.js");
/** Runs acts in a child under a time limit. A child that hangs is killed and reported as such. */
function inChild(moved: string, cases: readonly (Store | "none")[], limitMs = 90_000): Record<string, unknown>[] {
  const r = spawnSync(process.execPath, [TS_NODE, "-T", __filename, "--child", moved, ...cases], { encoding: "utf8", timeout: limitMs, killSignal: "SIGKILL" });
  const rows = (r.stdout ?? "").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  if (r.error !== undefined || r.status !== 0) {
    const done = rows.map((x) => x.store).join(", ") || "none";
    throw new Error(`the child did not finish (${r.error?.message ?? `exit ${String(r.status)}`}); finished: ${done}; ${(r.stderr ?? "").slice(-600)}`);
  }
  return rows;
}

const ROOT = mkdtempSync(join(tmpdir(), "mica-spg-"));
console.log("── the store-path guard ──");

check("SPG-1 · BY TYPE, NOT BY NAME: a path under /proc or /sys is refused with its filesystem named; a folder in tmp, one not yet made, and a relative path are not", () => {
  assert.deepStrictEqual(storePathRefusals([["floorTrail", "/proc/nope/floor-trail.jsonl"]]).map((x) => [x.store, x.fsType, x.at]), [["floorTrail", "proc", "/proc"]]);
  assert.deepStrictEqual(storePathRefusals([["noticeDir", "/sys/nope/notices"]]).map((x) => [x.store, x.fsType, x.at]), [["noticeDir", "sysfs", "/sys"]]);
  assert.deepStrictEqual(storePathRefusals([["journal", join(ROOT, "a", "b", "c", "journal.jsonl")], ["history", "relative/history.jsonl"], ["events", undefined]]), []);
  // What it read is the nearest folder that exists, resolved: a relative path is read from where the process stands.
  const r = storePathRefusals([["ledger", "../../../../../../../../proc/nope/x"]]);
  assert.deepStrictEqual(r.map((x) => [x.store, x.fsType]), [["ledger", "proc"]]);
  assert.strictEqual(r[0].path, resolve("../../../../../../../../proc/nope/x"));
});

check("SPG-2 · A NAME DOES NOT HIDE IT: a folder in tmp that is a link to /proc is refused as proc; a folder named proc in tmp is not", () => {
  const link = join(ROOT, "looks-ordinary");
  symlinkSync("/proc", link);
  assert.deepStrictEqual(storePathRefusals([["history", join(link, "nope", "history.jsonl")]]).map((x) => [x.store, x.fsType]), [["history", "proc"]]);
  assert.deepStrictEqual(storePathRefusals([["history", join(ROOT, "proc", "nope", "history.jsonl")]]), []);
});

check("SPG-3 · THE LIST IS OF KINDS THAT ARE NOT STORAGE, each by its kernel number: proc and sysfs among them; tmpfs, ext4, overlay, 9p and drvfs's 9p are not", () => {
  const names = [...PSEUDO_FILESYSTEMS.values()];
  for (const n of ["proc", "sysfs", "debugfs", "tracefs", "securityfs", "cgroup", "cgroup2", "configfs", "bpf", "pstore", "efivarfs", "fusectl"]) assert.ok(names.includes(n), n);
  for (const [n, magic] of [["tmpfs", 0x01021994], ["ext4", 0xef53], ["overlay", 0x794c7630], ["9p", 0x01021997]] as const) assert.ok(!PSEUDO_FILESYSTEMS.has(magic), n);
  assert.strictEqual(PSEUDO_FILESYSTEMS.get(0x9fa0), "proc");
  assert.strictEqual(PSEUDO_FILESYSTEMS.get(0x62656572), "sysfs");
});

check("SPG-4 · EACH OF THE EIGHT BOOKS under /proc, in turn, through the front door: an answer for every one, HOLD, must not run, the book and the filesystem named, no reading taken, nothing written", () => {
  const rows = inChild("/proc/nope", STORES);
  assert.deepStrictEqual(rows.map((x) => x.store), [...STORES]);
  for (const row of rows) {
    const s = String(row.store);
    assert.deepStrictEqual([row.kind, row.disposition, row.execute, row.recordNotPersisted, row.footings], ["OK", "HOLD", false, true, "NO_READING_TAKEN"], s);
    const refused = row.refused as { store: string; fsType: string }[];
    assert.deepStrictEqual(refused.map((x) => [x.store, x.fsType]), [[s, "proc"]], s);
    assert.ok(String(row.rationale).startsWith(STORE_PATH_REFUSED), s);
    assert.ok(String(row.rationale).includes(s) && String(row.rationale).includes("proc"), s);
    // Refused before any store opened: not even the journal was made, wherever it was to be.
    assert.strictEqual(row.journalExists, false, s);
  }
});

check("SPG-5 · ORDINARY BOOKS ARE UNTOUCHED: the same act with every book in tmp is decided as before, the readers read, and nothing is refused", () => {
  const [row] = inChild(ROOT, ["none"]);
  assert.deepStrictEqual([row.kind, row.refused, row.footings, row.recordNotPersisted, row.journalExists], ["OK", null, "THIS_CALL", false, true]);
  assert.notStrictEqual(row.disposition, undefined);
  assert.ok(!String(row.rationale).startsWith(STORE_PATH_REFUSED));
});

check("SPG-6 · THE GUARD IS IN THE GLUE: no file under src/mica changes for it, and the front door calls it before it opens the journal", () => {
  const source = require("fs").readFileSync(join(__dirname, "evaluate-and-record.ts"), "utf8") as string;
  const guard = source.indexOf("storePathRefusals(");
  const journal = source.indexOf("new DecisionJournal(");
  assert.ok(guard > 0 && journal > 0 && guard < journal, "storePathRefusals is not called before the journal opens");
  assert.ok(!readdirSync(join(__dirname, "..", "mica")).includes("store-path-guard.ts"));
});

check("SPG-7 · THE KERNEL'S WALK, NOT THE TEXT'S: a link into /proc followed by \"..\" is refused as proc; the guard follows each link before it takes the \"..\" after it, as the kernel does", () => {
  const self = join(ROOT, "self");
  symlinkSync("/proc/self", self);
  // As text, ROOT/self/../nope is ROOT/nope, an ordinary folder. The kernel goes to /proc/<pid>, then up to /proc.
  const r = storePathRefusals([["floorTrail", `${self}/../nope/floor-trail.jsonl`]]);
  assert.deepStrictEqual(r.map((x) => [x.store, x.fsType, x.at]), [["floorTrail", "proc", "/proc"]]);
  assert.strictEqual(r[0].path, "/proc/nope/floor-trail.jsonl");
  // The other way round: a path that starts in /proc and leaves it through a link is read where it lands.
  const cwdUp = storePathRefusals([["history", "/proc/self/cwd/../spg-none/history.jsonl"]]);
  assert.deepStrictEqual(cwdUp, []);
  // A link that leaves tmp for another tmp folder, then "..", stays ordinary.
  mkdirSync(join(ROOT, "real", "inner"), { recursive: true });
  symlinkSync(join(ROOT, "real", "inner"), join(ROOT, "to-inner"));
  assert.deepStrictEqual(storePathRefusals([["ledger", `${ROOT}/to-inner/../x/ledger.jsonl`]]), []);
  // A dangling link into /proc: what would be made would be made in /proc, so it is refused too.
  symlinkSync("/proc/spg-nope", join(ROOT, "dangling"));
  assert.deepStrictEqual(storePathRefusals([["events", `${ROOT}/dangling/x/events.jsonl`]]).map((x) => [x.fsType, x.at]), [["proc", "/proc"]]);
  // A link that loops is not refused here: the store fails on it at once (ELOOP), as before this guard.
  symlinkSync("loop", join(ROOT, "loop"));
  assert.deepStrictEqual(storePathRefusals([["events", `${ROOT}/loop/x/events.jsonl`]]), []);
});

check("SPG-8 · THROUGH THE FRONT DOOR: each of the eight books at a link into /proc followed by \"..\" gets an answer, HOLD, nothing written; before the fix the floor trail hung here", () => {
  const self = join(ROOT, "self-door");
  symlinkSync("/proc/self", self);
  const rows = inChild(`${self}/../nope`, STORES);
  assert.deepStrictEqual(rows.map((x) => x.store), [...STORES]);
  for (const row of rows) {
    const s = String(row.store);
    assert.deepStrictEqual([row.kind, row.disposition, row.execute, row.recordNotPersisted, row.footings], ["OK", "HOLD", false, true, "NO_READING_TAKEN"], s);
    assert.deepStrictEqual((row.refused as { fsType: string }[]).map((x) => x.fsType), ["proc"], s);
    assert.strictEqual(row.journalExists, false, s);
  }
});

rmSync(ROOT, { recursive: true, force: true });
console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
