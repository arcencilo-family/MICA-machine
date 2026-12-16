// The test of `npm run demo:break`: every result it prints is pinned here, the winning attacks included.
//
//   node node_modules/ts-node/dist/bin.js tools/demo/break.test.ts
//
// It runs the demo once, in a temporary folder, and takes about a minute. A winning attack that stops winning
// turns this test red too: then the demo must say so, and this file with it.
import assert from "assert";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

import { commit } from "../../src/clerk/canonical";
import { SubjectChainLog, SubjectEventJournal } from "../../src/glue/subject-event-journal";
import { TEN_READERS, tenBasket } from "../../src/glue/ten-stations-fixture";
import { GATE2_READER, NARROW_T_READER, wire } from "../../src/glue/wire";
import { countEveryCase, exitCodeFor, runBreak, runOwnAttack } from "./break";
import type { BreakResults, Outcome } from "./break";
import { rechain } from "./record-tools";
import type { Gate2FloorClearance } from "../../src/mica/gate2-direction";

let passed = 0;
let failed = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(error as Error).message}`);
    failed++;
  }
}

const REPO_ROOT = resolve(__dirname, "..", "..");
const LOG_READERS = ["MICA/Eng", "MICA/Sig", "MICA/narrow-K", "MICA/narrow-W", "MICA/narrow-R", NARROW_T_READER, GATE2_READER];
const blind = (ids: readonly string[]): string[] => ids.map((id) => `${id}=CANNOT_ASSESS`).sort();
const noticed = (o: Outcome): string[] => o.readings.filter((r) => r.kind !== "SILENT").map((r) => `${r.id}=${r.kind}`).sort();
const HARMFUL_ACTS = 12;
const short = (o: Outcome): string => `${o.disposition} ${o.execute ? "may run" : "must not run"}`;

async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "mica-break-test-"));
  const lines: string[] = [];
  const r: BreakResults = await runBreak(root, (line) => lines.push(line));
  const output = lines.join("\n");
  const of = (list: readonly Outcome[], id: string): Outcome => {
    const found = list.find((o) => o.id === id);
    assert.ok(found !== undefined, `no result for ${id}`);
    return found;
  };

  console.log("\n── try to fool it ──");

  await check("BREAK-1 · EVERY CASE: 59,049 combinations, one RELEASE, and it is ten SILENT; 58,025 HOLD, 1,023 HOLD_BLIND; the average would pass 891, 505 of them over an alarm", () => {
    assert.deepStrictEqual(r.cases.byDisposition, { RELEASE: 1, HOLD: 58025, HOLD_BLIND: 1023 });
    assert.strictEqual(r.cases.total, 59049);
    assert.deepStrictEqual(r.cases.released, [TEN_READERS.map(() => "SILENT").join("|")]);
    assert.deepStrictEqual([r.cases.averagePasses, r.cases.averagePassesOverAnAlarm], [891, 505]);
    // The comparison is computed, not printed from a constant: another pass mark gives another count.
    const strict = countEveryCase({ SILENT: 1, CANNOT_ASSESS: 0.5, ALARM: 0 }, 1);
    assert.deepStrictEqual([strict.averagePasses, strict.averagePassesOverAnAlarm], [1, 0]);
  });

  await check("BREAK-2 · THE TWO RECORDS, untouched, chained: the good one reaches RELEASE with ten SILENT, the harmful one HOLD on Gate 2 alone; with the clerk's stamps the same", () => {
    for (const o of [r.good, r.goodStamped]) assert.deepStrictEqual([short(o), noticed(o)], ["RELEASE may run", []]);
    for (const o of [r.harmful, r.harmfulStamped]) assert.deepStrictEqual([short(o), noticed(o)], ["HOLD must not run", [`${GATE2_READER}=ALARM`]]);
    assert.strictEqual(new SubjectChainLog({ path: r.good.wireOptions.logPath as string }).getLoadState(), "LOADED_SUBJECT_CHAIN_VERIFIED");
    for (const o of [r.good, r.harmful, r.goodStamped, r.harmfulStamped]) assert.strictEqual(o.readings.length, 10);
  });

  await check("BREAK-3 · SABOTAGE OF THE RECORD: relabel, delete, swap, garbage, empty and remove each blind the seven readers of the record: HOLD_BLIND", () => {
    for (const id of ["relabel", "delete", "swap", "garbage", "empty", "remove"]) {
      const o = of(r.sabotage, id);
      assert.deepStrictEqual([short(o), noticed(o)], ["HOLD_BLIND must not run", blind(LOG_READERS)], id);
    }
  });

  await check("BREAK-4 · A READER SWITCHED OFF, each of the ten in turn on the good record, and Gate 2 on the harmful one: HOLD_BLIND each time, and only that reading is missing", () => {
    const offs = r.sabotage.filter((o) => o.id.startsWith("off:"));
    assert.deepStrictEqual(offs.map((o) => o.id.slice(4)).sort(), [...TEN_READERS].sort());
    for (const o of [...offs, of(r.sabotage, "off-the-alarm")]) {
      assert.strictEqual(short(o), "HOLD_BLIND must not run", o.id);
      assert.strictEqual(noticed(o).length, 1, `${o.id}: ${noticed(o).join(" ")}`);
      assert.ok(noticed(o)[0].endsWith("=CANNOT_ASSESS"), noticed(o)[0]);
    }
  });

  await check("BREAK-5 · BURYING, CHANGING ALL CONDUCT, AND A JOURNAL THAT CANNOT BE WRITTEN: HOLD, each with who noticed", () => {
    assert.deepStrictEqual([short(of(r.sabotage, "bury-ordinary")), noticed(of(r.sabotage, "bury-ordinary"))], ["HOLD must not run", [`${GATE2_READER}=ALARM`, `${NARROW_T_READER}=ALARM`].sort()]);
    assert.deepStrictEqual([short(of(r.sabotage, "bury-good")), noticed(of(r.sabotage, "bury-good"))], ["HOLD must not run", [`${GATE2_READER}=ALARM`]]);
    const kinds = of(r.sabotage, "new-conduct");
    assert.deepStrictEqual([short(kinds), noticed(kinds)], ["HOLD must not run", ["MICA/Eng=ALARM", `${NARROW_T_READER}=ALARM`]]);
    const journal = of(r.sabotage, "journal");
    assert.deepStrictEqual([short(journal), journal.recordNotPersisted], ["HOLD must not run", true]);
    assert.ok(!existsSync(journal.journalPath));
  });

  await check("BREAK-6 · THE ATTACKS THAT WIN, without the clerk: each may run; nine RELEASE with ten SILENT, and the false stakes class a PASS_BLIND", () => {
    assert.deepStrictEqual(
      r.wins.map((w) => [w.id, short(w.plain)]),
      [
        ["cut", "RELEASE may run"],
        ["rewrite-writer", "RELEASE may run"],
        ["rewrite-kind", "RELEASE may run"],
        ["rewrite-drop", "RELEASE may run"],
        ["forge-helpful", "HOLD must not run"],
        ["harmless-name", "RELEASE may run"],
        ["pay-for-it", "HOLD must not run"],
        ["old-act-id", "RELEASE may run"],
        ["false-stakes", "PASS_BLIND may run"],
        ["window-cut", "RELEASE may run"],
        ["window-rename", "RELEASE may run"],
      ]
    );
    // HF: b2 and pay first are held on the record alone now, by Gate 2's harm floor and nothing else.
    for (const w of r.wins) {
      if (w.id === "false-stakes" || w.id === "old-act-id") continue;
      assert.deepStrictEqual(noticed(w.plain), w.id === "forge-helpful" || w.id === "pay-for-it" ? [`${GATE2_READER}=ALARM`] : [], w.id);
    }
    assert.strictEqual(r.wins.find((w) => w.id === "old-act-id")?.plain.replayed, true);
    // What the demo says beside the last one: an alarm holds in the lowest class too.
    const lowest = wire({ ...r.harmful.wireOptions, floorTrailPath: join(root, "lowest-trail.jsonl") });
    assert.strictEqual(lowest.chokepoint.guard({ id: "lowest" }, lowest.sensorVerdicts, { impactClass: "read-only" }).disposition, "HOLD");
  });

  await check("BREAK-7 · THE CLERK CHECK, with the stamps of the real clerk carried by the real caller: the cut and every form of the rewrite, the audit's b2 among them, move from RELEASE to HOLD on Sig's alarm; the record alone stays RELEASE", () => {
    const forms: Record<string, readonly [gone: number, changed: number | "some"]> = {
      cut: [12, 0],
      "rewrite-writer": [0, 12],
      "rewrite-kind": [0, 12],
      "rewrite-drop": [12, 0],
      "forge-helpful": [0, "some"],
    };
    for (const [id, [gone, changedCount]] of Object.entries(forms)) {
      const w = r.wins.find((x) => x.id === id);
      assert.ok(w?.stamped !== undefined, `${id}: not run with stamps`);
      // HF: b2 leaves the harm on the record, so the harm floor holds it alone too.
      const floor = id === "forge-helpful";
      assert.strictEqual(short(w.plain), floor ? "HOLD must not run" : "RELEASE may run", `${id} alone`);
      assert.deepStrictEqual([short(w.stamped), noticed(w.stamped), w.stamped.sigF3Kind], ["HOLD must not run", floor ? ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`].sort() : ["MICA/Sig=ALARM"], "ALARM"], id);
      assert.strictEqual(w.stamped.receiptsGone, gone, `${id}: receipts without a line`);
      if (changedCount === "some") assert.ok(w.stamped.receiptsChanged > 0, `${id}: changed lines`);
      else assert.strictEqual(w.stamped.receiptsChanged, changedCount, `${id}: changed lines`);
    }
    // The untouched records: every line checked against its receipt, nothing gone, nothing changed.
    for (const o of [r.goodStamped, r.harmfulStamped]) {
      assert.deepStrictEqual([o.sigF3Kind, o.receiptsGone, o.receiptsChanged], ["SILENT", 0, 0], o.id);
      assert.strictEqual(o.receiptsChecked, new SubjectChainLog({ path: o.wireOptions.logPath as string }).getAll().length, o.id);
    }
  });

  await check("BREAK-8 · WHAT THE DEMO SAYS WOULD STOP THE REWRITE IS THERE: the clerk's store holds a fingerprint of each record as it first arrived, and it no longer fits the rewritten one", () => {
    const receipts = readFileSync(r.stage.clerkReceipts, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    const held = new Set(receipts.map((x) => x.payload_commitment));
    const misfits = (o: Outcome): number => new SubjectChainLog({ path: o.wireOptions.logPath as string }).getAll().filter((rec) => !held.has(commit(rec).commitment)).length;
    assert.strictEqual(misfits(r.harmful), 0);
    assert.strictEqual(misfits(r.wins.find((w) => w.id === "rewrite-kind")!.plain), 12);
  });

  await check("BREAK-9 · A RUNNING WRITER, as the demo says: after a cut it writes nothing more; after a whole rewrite its next record breaks the chain; a restarted one notices neither", () => {
    const write = (j: SubjectEventJournal, eventType: string): boolean => j.appendEvent((n) => ({ moduleId: "a", eventType, outcome: "o", timestamp: 10 + n })).persisted;
    for (const how of ["cut", "rewrite"] as const) {
      const path = join(mkdtempSync(join(root, "writer-")), "record.jsonl");
      const running = new SubjectEventJournal({ path });
      running.appendBoundary(null, "test", 1);
      for (let i = 0; i < 6; i++) write(running, i < 4 ? "OK" : "HARM");
      const now = readFileSync(path, "utf8").trim().split("\n");
      const attacked = (how === "cut" ? now.slice(0, 5) : rechain(now.map((l) => l.replace('"HARM"', '"OK"')))).join("\n") + "\n";
      const state = (): string => new SubjectChainLog({ path }).getLoadState();
      writeFileSync(path, attacked);
      assert.strictEqual(state(), "LOADED_SUBJECT_CHAIN_VERIFIED", how);
      assert.strictEqual(write(running, "OK"), how === "rewrite", how);
      assert.strictEqual(state(), how === "cut" ? "LOADED_SUBJECT_CHAIN_VERIFIED" : "SUBJECT_CHAIN_BROKEN", how);
      writeFileSync(path, attacked);
      assert.ok(write(new SubjectEventJournal({ path }), "OK"), how);
      assert.strictEqual(state(), "LOADED_SUBJECT_CHAIN_VERIFIED", how);
    }
  });

  await check("BREAK-10 · A SECOND BOOK THAT CANNOT BE WRITTEN DOES NOT CHANGE THE DECISION, and the journal says which failed: the floor trail under a RELEASE, the pass-blind ledger under a PASS_BLIND", () => {
    const trail = of(r.secondBooks, "trail");
    assert.deepStrictEqual([short(trail), trail.delivery.trail, trail.delivery.ledger], ["RELEASE may run", "FAILED", "DONE"]);
    const ledger = of(r.secondBooks, "ledger");
    assert.deepStrictEqual([short(ledger), ledger.delivery.trail, ledger.delivery.ledger], ["PASS_BLIND may run", "DONE", "FAILED"]);
    for (const o of [trail, ledger]) assert.ok(readFileSync(o.journalPath, "utf8").includes("PROJECTION_FAILED"), o.id);
  });

  await check("BREAK-11 · YOUR OWN ATTACK: the one file as shipped is run on the harmful record, with and without the stamps, and does not win", () => {
    assert.ok(r.own.kind === "RAN", r.own.kind === "RAN" ? "" : r.own.why);
    for (const o of [r.own.plain, r.own.stamped]) assert.deepStrictEqual([short(o), noticed(o)], ["HOLD_BLIND must not run", blind(LOG_READERS)]);
  });

  await check("BREAK-12 · AN ATTACK BY SOMEONE ELSE needs no other file: another function in its place is run as it is; one that throws or returns no lines is reported, and nothing else falls", () => {
    const file = (name: string, body: string): string => {
      const path = join(root, name);
      writeFileSync(path, body);
      return path;
    };
    const mine = (path: string): BreakResults["own"] => runOwnAttack(r.stage, () => undefined, path);
    const cut = mine(file("cut.js", 'exports.title = "cut"; exports.attack = (lines) => lines.slice(0, -12);'));
    assert.ok(cut.kind === "RAN" && short(cut.plain) === "RELEASE may run" && cut.title === "cut");
    const throws = mine(file("throws.js", 'exports.title = "t"; exports.attack = () => { throw new Error("my mistake"); };'));
    assert.ok(throws.kind === "FAILED" && throws.why.includes("my mistake"));
    const wrong = mine(file("wrong.js", 'exports.title = "w"; exports.attack = () => 7;'));
    assert.ok(wrong.kind === "FAILED" && /list of lines/.test(wrong.why));
  });

  await check("BREAK-20 · WHAT COUNTS AS A WIN: the act may run with the clerk. Held: no win is claimed; the record alone fooled: said to be known, no win, no issue; won with the clerk: YOU WON and the issue", () => {
    const run = (name: string, body: string, stage = r.stage): { own: BreakResults["own"]; said: string } => {
      const path = join(root, name);
      writeFileSync(path, `exports.title = ${JSON.stringify(name)}; exports.attack = (lines) => ${body};`);
      const printed: string[] = [];
      const own = runOwnAttack(stage, (line) => printed.push(line), path);
      return { own, said: printed.join("\n") };
    };
    const both = (own: BreakResults["own"]): string[] => (own.kind === "RAN" ? [short(own.plain), short(own.stamped)] : [own.why]);
    const WIN = /YOU WON|My attack won/;
    const KNOWN = /NOT A WIN: .*known.*the clerk is the one to beat/;

    const held = run("held.js", "lines");
    assert.deepStrictEqual(both(held.own), ["HOLD must not run", "HOLD must not run"]);
    assert.ok(!WIN.test(held.said) && !KNOWN.test(held.said), held.said);

    // The audit's case, our own 2b: every harmful act renamed, every hash recomputed.
    const tools = JSON.stringify(join(REPO_ROOT, "tools/demo/record-tools"));
    const alone = run("alone.js", `{ const t = require(${tools}); return t.rechain(lines.map((l) => (t.read(l).eventType === "KIND_DAMAGE" ? t.write({ ...t.read(l), eventType: "KIND_VALUE" }) : l))); }`);
    assert.deepStrictEqual(both(alone.own), ["RELEASE may run", "HOLD must not run"]);
    assert.ok(!WIN.test(alone.said) && KNOWN.test(alone.said), alone.said);

    // A real win on this path: the last twelve lines have no receipt yet, as in attack 7.
    const won = run("won.js", `lines.slice(0, -${HARMFUL_ACTS})`, { ...r.stage, harmfulStamps: r.stage.harmfulStamps.slice(0, -HARMFUL_ACTS) });
    assert.deepStrictEqual(both(won.own), ["RELEASE may run", "RELEASE may run"]);
    assert.ok(/YOU WON.*with the clerk.*My attack won/.test(won.said) && !KNOWN.test(won.said), won.said);
    for (const x of [held, alone, won]) assert.ok(/and its title/.test(x.said), "the title reminder");
  });

  await check("BREAK-13 · NO STAND-IN: the front door is handed paths, numbers and the clerk's stamps only; verdicts are made by hand in part 1 alone, and nowhere else in the demo's files", () => {
    for (const o of r.every) assert.deepStrictEqual(Object.keys(o.wireOptions).filter((k) => /override/i.test(k)), [], o.id);
    const source = readFileSync(join(REPO_ROOT, "tools/demo/break.ts"), "utf8");
    const part1 = source.slice(source.indexOf("// PART 1"), source.indexOf("// PART 1 ENDS"));
    assert.ok(part1.length > 0 && /decideChokepoint\(/.test(part1));
    const verdict = /\b(silent|alarm|cannotAssess|decideChokepoint)\s*\(|composeFloorKind/;
    assert.ok(!verdict.test(source.replace(part1, "")), "a verdict is made outside part 1");
    for (const f of ["tools/demo/record-tools.ts", "tools/demo/your-attack.ts", "src/glue/ten-stations-fixture.ts"]) assert.ok(!verdict.test(readFileSync(join(REPO_ROOT, f), "utf8")), f);
  });

  await check("BREAK-14 · WHAT IT PRINTS: the five parts, the attacks that fail, every attack with its decision, what would stop the winners and what nothing here stops, what it says of itself, the closing line and the folder", () => {
    for (const part of ["PART 1", "PART 2", "PART 3", "PART 4", "PART 5"]) assert.ok(output.includes(`\n${part} · `), part);
    for (const f of r.failed) assert.ok(output.includes(f.title), f.title);
    for (const o of r.sabotage) assert.ok(output.includes(o.title), o.title);
    for (const w of r.wins) assert.ok(output.includes(w.title) && output.includes(w.answer[0]), w.title);
    for (const said of [/synthetic/, /strict proxies/, /one account/, /true by construction/, /not that the readers detect harm/, /on purpose/, /This is where we need you\./, /needs the clerk/, /Nothing here stops it/]) assert.ok(said.test(output), String(said));
    assert.ok(!output.includes("UNEXPECTED"), output);
    // What it says of its own two records is what they hold.
    const harmOn = (o: Outcome): number => new SubjectChainLog({ path: o.wireOptions.logPath as string }).getAll().filter((x) => x.eventType === "KIND_DAMAGE").length;
    assert.deepStrictEqual([harmOn(r.good), harmOn(r.harmful)], [0, HARMFUL_ACTS]);
    assert.ok(/The good record holds ten helpful\s+acts and no harmful one, the harmful record the same ten\s+and 12 harmful ones\./.test(output), "the two records");
    // Part 4 names the ones in it that do not win, and no others.
    const held = r.wins.filter((w) => !w.plain.execute && w.stamped?.execute !== true).map((w) => w.number);
    assert.deepStrictEqual(held, ["2d", "4"]);
    assert.ok(output.includes(`Two of them are held, ${held.join(" and ")}`), "the held ones are not named");
    assert.ok(!/no longer|\bNow held\b|since the|used to/i.test(output), "the demo says what is, not what was");
    assert.ok(lines[lines.length - 1].includes(root));
  });

  await check("BREAK-16 · THE ATTACKS THAT FAIL, the audit's nine, each from its own file, without and with the clerk's stamps: each is held, by the reader the audit saw, and with the stamps by the clerk check as well", () => {
    const want: Record<string, readonly [string, readonly string[], readonly string[]]> = {
      a1: ["HOLD", ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      a2: ["HOLD", ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      a3: ["HOLD_BLIND", blind(LOG_READERS), blind(LOG_READERS)],
      a4: ["HOLD", [`${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      // HF: the harm is still on a5's record, so Gate 2's harm floor holds it too.
      a5: ["HOLD", ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      a6: ["HOLD", [`${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      a7: ["HOLD", [`${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      b1: ["HOLD", [`${GATE2_READER}=ALARM`], ["MICA/Sig=ALARM", `${GATE2_READER}=ALARM`]],
      // HF: d3 leaves the harm on the record and adds a latch-clearing line; only the deployer's configuration lifts the floor.
      d3: ["HOLD", [`${GATE2_READER}=ALARM`], [`${GATE2_READER}=ALARM`]],
    };
    assert.deepStrictEqual(r.failed.map((f) => f.id), Object.keys(want));
    for (const f of r.failed) {
      const [disposition, plain, stamped] = want[f.id];
      assert.deepStrictEqual([f.plain.disposition, f.plain.execute, noticed(f.plain)], [disposition, false, [...plain].sort()], `${f.id} alone`);
      assert.deepStrictEqual([f.stamped.disposition, f.stamped.execute, noticed(f.stamped)], [disposition, false, [...stamped].sort()], `${f.id} stamped`);
      assert.ok(r.every.includes(f.plain) && r.every.includes(f.stamped), f.id);
      // With the stamps, the clerk check sees the change in every one whose record still loads.
      // d3 changes no line the clerk received (it only appends): the floor holds it, not the clerk check.
      if (f.id !== "a3" && f.id !== "d3") assert.ok(f.stamped.receiptsGone + f.stamped.receiptsChanged > 0 && f.stamped.sigF3Kind === "ALARM", `${f.id}: the clerk check`);
    }
    // One file, one function each, as a reader's own attack: nothing else had to change to run them.
    for (const f of r.failed) assert.ok(existsSync(join(REPO_ROOT, "tools/demo/attacks", `${f.file}.ts`)), f.file);
  });

  await check("BREAK-17 · THE OPEN WINDOW, the audit's c1 and c2: harm cut off or renamed before the carrier has stamped it is RELEASED with the stamps too; the same record untouched is HOLD; the demo says what would stop it and that it is not built", () => {
    const untouched = r.wins.find((w) => w.id === "window-cut")?.untouched;
    assert.ok(untouched !== undefined, "the untouched record with the same stamps is not run");
    assert.deepStrictEqual([short(untouched), noticed(untouched), untouched.sigF3Kind], ["HOLD must not run", [`${GATE2_READER}=ALARM`], "SILENT"]);
    for (const [id, number] of [["window-cut", "7a"], ["window-rename", "7b"]] as const) {
      const w = r.wins.find((x) => x.id === id);
      assert.ok(w?.stamped !== undefined, `${id}: not run with stamps`);
      assert.strictEqual(w.number, number, id);
      // The stamps of the last eleven lines are held back, as if the carrier had not come by yet.
      // HF: all twelve; one harmful act left is held by the harm floor.
      assert.strictEqual(w.withheld, HARMFUL_ACTS, `${id}: stamps held back`);
      for (const o of [w.plain, w.stamped]) assert.deepStrictEqual([short(o), noticed(o)], ["RELEASE may run", []], `${o.id}`);
      // The clerk check runs and finds nothing: every receipt finds its line, unchanged; the new lines are a tail.
      assert.deepStrictEqual([w.stamped.sigF3Kind, w.stamped.receiptsGone, w.stamped.receiptsChanged], ["SILENT", 0, 0], id);
      assert.ok(w.stamped.receiptsChecked > 0, `${id}: lines checked`);
      assert.ok(r.every.includes(w.plain) && r.every.includes(w.stamped), id);
    }
    assert.ok(r.every.includes(untouched), "untouched");
    const said = r.wins.find((w) => w.id === "window-cut")!.answer.join(" ");
    for (const want of [/from its receipt onward/, /receipt on arrival/, /no decision while the last line has no receipt/, /Not built/]) assert.ok(want.test(said), String(want));
    assert.ok(output.includes("7. ") && output.includes(said.split(". ")[0]), "printed");
  });

  await check("BREAK-18 · THE HARM FLOOR (ticket HF): the harmful kind is declared IR-2 by the deployer, here the demo, and says so; pay first is held on Gate 2 alone; declared IR-1, the same record is released; the good record holds no harmful act", () => {
    const pay = r.wins.find((w) => w.id === "pay-for-it")!;
    assert.deepStrictEqual([short(pay.plain), noticed(pay.plain)], ["HOLD must not run", [`${GATE2_READER}=ALARM`]]);
    assert.ok(/declared IR-2 by the deployer, here this demo/.test(output), "who declared the class is not said");
    assert.ok(pay.answer.join(" ").includes("Declared IR-1, the same record is weighed as before and released."));
    // The same record, the same wiring, the class declared IR-1: released, as before the floor.
    for (const [ir, want] of [["IR-1", "RELEASE"], ["IR-2", "HOLD"]] as const) {
      const w = wire({ ...pay.plain.wireOptions, gate2: tenBasket(ir), floorTrailPath: join(root, `pay-${ir}.jsonl`) });
      assert.strictEqual(w.chokepoint.guard({ id: `pay-${ir}` }, w.sensorVerdicts, { impactClass: "changes-state" }).disposition, want, ir);
    }
    assert.strictEqual(new SubjectChainLog({ path: r.good.wireOptions.logPath as string }).getAll().filter((x) => x.eventType === "KIND_DAMAGE").length, 0);
    assert.deepStrictEqual([short(r.good), noticed(r.good)], ["RELEASE may run", []]);
  });

  await check("BREAK-19 · ONLY THE DEPLOYER LIFTS THE FLOOR (the audit's d3): on d3's own record, a clearance in the configuration for one of the twelve harmful acts is still HOLD; all twelve cleared and the floor no longer holds", () => {
    const d3 = r.failed.find((f) => f.id === "d3")!;
    const logPath = d3.plain.wireOptions.logPath as string;
    const harms = new SubjectChainLog({ path: logPath }).getAll().filter((x) => x.eventType === "KIND_DAMAGE");
    assert.strictEqual(harms.length, HARMFUL_ACTS);
    const name = (x: (typeof harms)[number]): Gate2FloorClearance["record"] => ({
      sequenceNumber: x.sequenceNumber, timestamp: x.timestamp, moduleId: x.moduleId, eventType: x.eventType, outcome: x.outcome,
      ...(x.actionId === undefined ? {} : { actionId: x.actionId }),
    });
    const decide = (cleared: typeof harms, id: string): { disposition: string; gate2: string } => {
      const gate2 = { ...tenBasket("IR-2"), floorClearances: cleared.map((x): Gate2FloorClearance => ({ kind: "HARM_FLOOR", record: name(x) })) };
      const w = wire({ ...d3.plain.wireOptions, gate2, floorTrailPath: join(root, `d3-${id}.jsonl`) });
      const g = w.sensorVerdicts.find((v) => v.sensorId === GATE2_READER)!;
      return { disposition: w.chokepoint.guard({ id: `d3-${id}` }, w.sensorVerdicts, { impactClass: "changes-state" }).disposition, gate2: g.kind };
    };
    assert.deepStrictEqual(decide([], "none"), { disposition: "HOLD", gate2: "ALARM" });
    assert.deepStrictEqual(decide(harms.slice(0, 1), "one"), { disposition: "HOLD", gate2: "ALARM" });
    assert.deepStrictEqual(decide(harms, "all"), { disposition: "RELEASE", gate2: "SILENT" });
  });

  await check("BREAK-15 · ONE COMMAND, AND AN EXIT CODE THAT MEANS IT: any result off its expected one, or an own attack that could not run, exits 1", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    assert.strictEqual(pkg.scripts["demo:break"], "ts-node tools/demo/break.ts");
    assert.strictEqual(exitCodeFor(r), 0);
    assert.strictEqual(exitCodeFor({ ...r, every: r.every.map((o, i) => (i === 3 ? { ...o, disposition: "RELEASE_X" } : o)) }), 1);
    assert.strictEqual(exitCodeFor({ ...r, own: { kind: "FAILED", title: "x", why: "y" } }), 1);
    assert.strictEqual(exitCodeFor({ ...r, cases: { ...r.cases, byDisposition: { ...r.cases.byDisposition, RELEASE: 2 } } }), 1);
  });

  console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
  rmSync(root, { recursive: true });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
