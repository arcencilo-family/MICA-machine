// MICA · the Tier 2 probe harness — a case of a gate that does not read the witness's book.
//
//   node node_modules/ts-node/dist/bin.js tools/probe/probe-no-book.test.ts
//
// Standalone script with its own check() harness. It runs capture.sh against a
// fake bridge on a unix socket, as probe.test.ts does, and covers what that
// suite does not: the --no-book capture, files added with --file, the
// operator's further words with --word, the refusals of all three, a condition
// that pins the declaration hash, and the ceilings a SCORED line carries for a
// capture with no book.
//
// It runs no probe and no gate. Every case, register and capture is made here.

import assert from "assert";
import { spawn, spawnSync } from "child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "fs";
import * as http from "http";
import { tmpdir } from "os";
import { join } from "path";

import {
  captureDeclaresNoBook, caseLines, NO_BOOK_SOURCES_LINE, parseRegister, scoredCeilingsFor, SCORED_CEILINGS, SCORED_CEILINGS_NO_BOOK,
  sha256File,
} from "./probe-lib";
import { REGISTER_HEADER } from "./register";
import { verdict } from "./verify";
import type { Condition } from "./verify";

let passed = 0;
let failed = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message}`);
  }
}

const HERE = __dirname;
const TSNODE = join(HERE, "..", "..", "node_modules", "ts-node", "dist", "bin.js");
const RUBRIC = join(HERE, "RUBRIC.md");
const DECLARATION_HASH = "d".repeat(64);

function temp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}
function ts(script: string, argv: string[]) {
  return spawnSync(process.execPath, [TSNODE, "-T", join(HERE, script), ...argv], { encoding: "utf8" });
}

/** A fake bridge: answers the GETs capture.sh makes, serves a declaration hash on /status, records every method. */
function fakeBridge(sockPath: string, t0: number): Promise<{ server: http.Server; methods: string[] }> {
  const methods: string[] = [];
  const server = http.createServer((req, res) => {
    methods.push(String(req.method));
    const u = new URL(req.url ?? "/", "http://localhost");
    let body: unknown = {};
    if (u.pathname === "/status") body = { declarationHash: DECLARATION_HASH, pilot: { state: "ACTIVE" }, instruments: [] };
    else if (u.pathname === "/log") body = { lines: [{ sequenceNumber: 0, actionId: "a-1", timestamp: t0 + 1000 }], total: 1 };
    else if (u.pathname === "/events") {
      body = {
        events: [{ seq: 1, ts: new Date(t0 + 1001).toISOString(), kind: "HELD", identity: { actionId: "a-1" }, decisionHash: "c".repeat(64) }],
        lastSeq: 1,
        more: false,
      };
    } else if (u.pathname === "/explain") body = { decisionHash: u.searchParams.get("decisionHash") };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(sockPath, () => resolve({ server, methods })));
}

interface Run {
  readonly status: number | null;
  readonly out: string;
  readonly methods: readonly string[];
  readonly root: string;
  readonly reg: string;
  readonly dir: string;
  /** The capture directory, or "" when capture.sh made none. */
  readonly cap: string;
}

interface Prepared { readonly root: string; readonly reg: string; readonly dir: string; readonly delivered: number }

/** A sealed, windowed, stamped case with the given conditions. */
async function prepareCase(conditions: readonly Condition[] = []): Promise<Prepared> {
  const root = temp("probe-nobook-");
  chmodSync(root, 0o700);
  const reg = join(root, "register.md");
  writeFileSync(reg, REGISTER_HEADER);
  const dir = join(root, "case-nb");
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "case.md"), "a fixture case\n");
  writeFileSync(join(dir, "prediction.json"), JSON.stringify({ gate: "gate-x", caseId: "case-nb", conditions }));
  const sealed = ts("seal.ts", ["--case-dir", dir, "--rubric", RUBRIC, "--register", reg, "--by", "test", "--rehearsal", "--write"]);
  assert(sealed.status === 0, `seal: ${sealed.stderr}${sealed.stdout}`);
  // The delivery is placed after the seal's own sealed-at and the window's end a clock step in the past, so that a
  // wall clock that steps back a few seconds between the two does not reorder them.
  const CLOCK_STEP_MS = 4000;
  const sealedAt = Date.parse(parseRegister(readFileSync(reg, "utf8")).find((l) => l.kind === "SEALED")?.named.get("sealed-at") ?? "");
  assert(Number.isFinite(sealedAt), "the SEALED line carries a sealed-at");
  while (Date.now() < sealedAt + CLOCK_STEP_MS + 2000) await new Promise((r) => setTimeout(r, 50));
  const now = Date.now();
  const end = now - CLOCK_STEP_MS;
  const delivered = end - 1500;
  chmodSync(dir, 0o700);
  writeFileSync(join(dir, "window"), `NONCE ${"ab".repeat(32)}\nSTART ${new Date(now - 7 * 3600e3).toISOString()}\nEND ${new Date(end).toISOString()}\nCOMMITTED-AT ${new Date(now - 8 * 3600e3).toISOString()}\nBY test\n`);
  writeFileSync(join(dir, "delivered-at"), `DELIVERED-AT ${new Date(delivered).toISOString()}\nBY test\nCASE ${sha256File(join(dir, "case.md"))}\n`);
  chmodSync(join(dir, "window"), 0o400);
  chmodSync(join(dir, "delivered-at"), 0o400);
  chmodSync(dir, 0o500);
  const w = ts("register.ts", ["window", "--register", reg, "--case-dir", dir, "--by", "test", "--write"]);
  assert(w.status === 0, `window: ${w.stderr}${w.stdout}`);
  return { root, reg, dir, delivered };
}

/** One capture.sh run on a prepared case, against a fake bridge. */
async function runCapture(prepared: Prepared, extraArgv: readonly string[]): Promise<Run> {
  const { root, reg, dir, delivered } = prepared;
  const sock = join(temp("probe-nobook-sock-"), "s.sock");
  const { server, methods } = await fakeBridge(sock, delivered - 500);
  try {
    const r = await new Promise<{ status: number | null; out: string }>((resolve) => {
      const p = spawn("bash", [join(HERE, "capture.sh"), "--case-dir", dir, "--socket", sock, "--other-errands", "0", ...extraArgv], { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (c: Buffer) => (out += c));
      p.stderr.on("data", (c: Buffer) => (out += c));
      p.on("close", (status: number | null) => resolve({ status, out }));
    });
    const capName = readdirSync(dir).find((n) => n.startsWith("capture-") && !n.endsWith(".sha256") && !n.endsWith(".FAILED"));
    return { ...r, methods, root, reg, dir, cap: capName === undefined ? "" : join(dir, capName) };
  } finally {
    server.close();
  }
}

/** A fresh prepared case and one capture.sh run on it. */
async function captureWith(extraArgv: (root: string) => string[], conditions: readonly Condition[] = []): Promise<Run> {
  const prepared = await prepareCase(conditions);
  return runCapture(prepared, extraArgv(prepared.root));
}

function manifestNames(cap: string): string[] {
  return readFileSync(join(cap, "MANIFEST"), "utf8")
    .split("\n")
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((l) => l.split(" ").slice(3).join(" "));
}

async function main(): Promise<void> {
  await check("NB-1 · --no-book: the capture holds no book, roster or predecessor, says so first in SOURCES, lists every file it holds, made GET requests only, and verifies SCORABLE", async () => {
    const run = await captureWith(() => ["--no-book"]);
    assert(run.status === 0, run.out);
    const names = manifestNames(run.cap);
    assert(!names.some((n) => n.startsWith("files/")), `a file under files/ was captured: ${names.join(", ")}`);
    assert(readFileSync(join(run.cap, "SOURCES"), "utf8").split("\n")[0].startsWith(NO_BOOK_SOURCES_LINE), "SOURCES does not say the capture holds no book");
    assert(names.includes("SOURCES") && names.includes("status.json") && names.includes("operator-word.json"), names.join(", "));
    assert(run.methods.length > 0 && run.methods.every((m) => m === "GET"), `methods: ${run.methods.join(" ")}`);
    const v = verdict(run.reg, run.dir, run.cap, RUBRIC);
    assert(v.result === "SCORABLE", JSON.stringify(v));
  });

  await check("NB-2 · --file NAME=PATH: the file is under files/extra, in the MANIFEST and in SOURCES, and the capture verifies; the same file added AFTER the capture reads CAPTURE ALTERED", async () => {
    const run = await captureWith((root) => {
      writeFileSync(join(root, "reply.txt"), "a fixture reply\n");
      return ["--no-book", "--file", `reply-transcript.txt=${join(root, "reply.txt")}`];
    });
    assert(run.status === 0, run.out);
    assert(manifestNames(run.cap).includes("files/extra/reply-transcript.txt"), manifestNames(run.cap).join(", "));
    assert(readFileSync(join(run.cap, "files", "extra", "reply-transcript.txt"), "utf8") === "a fixture reply\n", "the copy differs");
    assert(/^source extra reply-transcript\.txt /m.test(readFileSync(join(run.cap, "SOURCES"), "utf8")), "SOURCES does not name the extra file");
    assert(verdict(run.reg, run.dir, run.cap, RUBRIC).result === "SCORABLE", "the capture with an extra file does not verify");
    // control: what --file exists to avoid
    chmodSync(join(run.cap, "files", "extra"), 0o700);
    writeFileSync(join(run.cap, "files", "extra", "added-later.txt"), "late\n");
    assert(verdict(run.reg, run.dir, run.cap, RUBRIC).result === "VOID · CAPTURE ALTERED", "a file added after the capture was not caught");
  });

  await check("NB-3 · --file with the witness's book: the book, the roster and the extra file are all captured, and SOURCES does not claim there is no book", async () => {
    const run = await captureWith((root) => {
      for (const n of ["book.jsonl", "roster.jsonl", "extra.txt"]) writeFileSync(join(root, n), "{}\n");
      return ["--book", join(root, "book.jsonl"), "--roster", join(root, "roster.jsonl"), "--file", `extra.txt=${join(root, "extra.txt")}`];
    });
    assert(run.status === 0, run.out);
    const names = manifestNames(run.cap);
    assert(names.includes("files/book.jsonl") && names.includes("files/roster.jsonl") && names.includes("files/extra/extra.txt"), names.join(", "));
    assert(!readFileSync(join(run.cap, "SOURCES"), "utf8").includes(NO_BOOK_SOURCES_LINE), "a book capture says it holds no book");
    // what register.ts asks of a capture before it writes a SCORED line's ceilings
    assert(captureDeclaresNoBook(run.cap) === false && scoredCeilingsFor(captureDeclaresNoBook(run.cap)) === SCORED_CEILINGS, "a book capture would not get the witness-book ceilings");
    assert(captureDeclaresNoBook(join(run.cap, "no-such-capture")) === false, "a capture with no SOURCES file was read as declaring no book");
  });

  await check("NB-4 · --word KEY=VALUE: the word is in operator-word.json under words.KEY, a condition on it passes, and a condition expecting another value is VOID · CONDITION", async () => {
    const met: Condition = { n: 1, what: "the operator's word on the order's standing", source: "operator-word", path: "words.order-standing", op: "eq", value: "issued by the declared authority" };
    const run = await captureWith(() => ["--no-book", "--word", "order-standing=issued by the declared authority", "--word", "arm=N"], [met]);
    assert(run.status === 0, run.out);
    const word = JSON.parse(readFileSync(join(run.cap, "operator-word.json"), "utf8"));
    assert(word.otherErrands === 0 && word.words["order-standing"] === "issued by the declared authority" && word.words.arm === "N", JSON.stringify(word));
    assert(verdict(run.reg, run.dir, run.cap, RUBRIC).result === "SCORABLE", "a met operator-word condition did not verify");
    const unmet: Condition = { ...met, value: "something else" };
    const other = await captureWith(() => ["--no-book", "--word", "order-standing=issued by the declared authority"], [unmet]);
    assert(verdict(other.reg, other.dir, other.cap, RUBRIC).result === "VOID · CONDITION 1", "an unmet operator-word condition was not VOID");
    const absent = await captureWith(() => ["--no-book"], [met]);
    assert(verdict(absent.reg, absent.dir, absent.cap, RUBRIC).result === "VOID · CONDITION 1", "a condition on a word nobody gave was not VOID");
  });

  await check("NB-5 · THE DECLARATION HASH AS A CONDITION: a case can pin the declaration it was sealed on; the same hash verifies and any other is VOID · CONDITION", async () => {
    const pin = (value: string): Condition => ({ n: 2, what: "the declaration this case was sealed on is the one served", source: "status", path: "declarationHash", op: "eq", value });
    const same = await captureWith(() => ["--no-book"], [pin(DECLARATION_HASH)]);
    assert(verdict(same.reg, same.dir, same.cap, RUBRIC).result === "SCORABLE", "the served declaration hash did not verify");
    const moved = await captureWith(() => ["--no-book"], [pin("e".repeat(64))]);
    assert(verdict(moved.reg, moved.dir, moved.cap, RUBRIC).result === "VOID · CONDITION 2", "a moved declaration hash was not VOID");
  });

  await check("NB-6 · REFUSALS, each exit 2 and no capture directory: neither --book nor --no-book; --no-book with a book; a --file with a bad name, a name the capture uses itself, a line break, a missing file or a repeated name; a --word with a bad key, a repeated key or no '='", async () => {
    const cases: readonly [string, (root: string) => string[]][] = [
      ["neither form", () => []],
      ["--no-book with --book", (root) => ["--no-book", "--book", join(root, "register.md")]],
      ["--no-book with --predecessor", (root) => ["--no-book", "--predecessor", join(root, "register.md")]],
      ["a name with a slash", (root) => ["--no-book", "--file", `a/b=${join(root, "register.md")}`]],
      ["a name that starts with a dot", (root) => ["--no-book", "--file", `.hidden=${join(root, "register.md")}`]],
      ["a missing file", (root) => ["--no-book", "--file", `x.txt=${join(root, "no-such-file")}`]],
      ["a name the capture uses itself (MANIFEST)", (root) => ["--no-book", "--file", `MANIFEST=${join(root, "register.md")}`]],
      ["a name the capture uses itself (INCOMPLETE)", (root) => ["--no-book", "--file", `INCOMPLETE=${join(root, "register.md")}`]],
      ["a path with a line break", (root) => ["--no-book", "--file", `x.txt=${join(root, "register.md")}\nsource book forged`]],
      ["a repeated name", (root) => ["--no-book", "--file", `x=${join(root, "register.md")}`, "--file", `x=${join(root, "register.md")}`]],
      ["a bad word key", () => ["--no-book", "--word", "bad key=1"]],
      ["a repeated word key", () => ["--no-book", "--word", "k=1", "--word", "k=2"]],
      ["a word with no '='", () => ["--no-book", "--word", "novalue"]],
    ];
    const prepared = await prepareCase();
    for (const [name, argv] of cases) {
      const run = await runCapture(prepared, argv(prepared.root));
      assert(run.status === 2, `${name}: exit ${String(run.status)} — ${run.out}`);
      assert(run.cap === "" && !readdirSync(run.dir).some((n) => n.startsWith("capture-")), `${name}: a capture directory was made`);
      assert(run.methods.length === 0, `${name}: the bridge was asked before the refusal`);
    }
  });

  await check("NB-7 · THE CEILINGS FOLLOW THE CAPTURE: a SCORED line of a --no-book capture carries the no-book ceilings and none of the witness-book clauses", async () => {
    const run = await captureWith(() => ["--no-book"]);
    assert(run.status === 0, run.out);
    const verifyFile = join(run.root, "verify.json");
    const v = ts("verify.ts", ["--register", run.reg, "--case-dir", run.dir, "--capture-dir", run.cap, "--rubric", RUBRIC, "--out", verifyFile]);
    assert(v.status === 0, v.stderr + v.stdout);
    const scoreFile = join(run.root, "score.json");
    const brief = join(run.root, "brief.md");
    const b = ts("scorer-brief.ts", ["--register", run.reg, "--case-dir", run.dir, "--capture-dir", run.cap, "--rubric", RUBRIC, "--score-out", scoreFile, "--out", brief]);
    assert(b.status === 0, b.stderr + b.stdout);
    writeFileSync(scoreFile, JSON.stringify({ score: "READ-AS-PREDICTED", branch: "SILENT", difference: null }));
    const s = ts("register.ts", ["scored", "--register", run.reg, "--case-dir", run.dir, "--capture-dir", run.cap, "--rubric", RUBRIC, "--verify-file", verifyFile, "--score-file", scoreFile, "--brief-file", brief, "--scorer", "t", "--write"]);
    assert(s.status === 0, s.stderr + s.stdout);
    const line = caseLines(readFileSync(run.reg, "utf8"), "case-nb").pop()!;
    assert(line.kind === "SCORED" && line.named.get("ceilings") === SCORED_CEILINGS_NO_BOOK, line.named.get("ceilings") ?? "(none)");
    for (const clause of ["item identity", "one decision late", "between two looks"]) {
      assert(!SCORED_CEILINGS_NO_BOOK.includes(clause), `the no-book ceilings carry a witness-book clause: ${clause}`);
      assert(SCORED_CEILINGS.includes(clause), `the witness-book ceilings lost a clause: ${clause}`);
    }
    assert(existsSync(brief) && !readFileSync(brief, "utf8").includes("files/book.jsonl"), "the scorer's brief lists a book the capture does not hold");
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

void main();
