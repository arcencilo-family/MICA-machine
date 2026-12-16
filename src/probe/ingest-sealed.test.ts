// ── MICA · ingest-cli: a SEALED G5 scenario file, and the arbiter's OBSERVATION block (board v2-148 part 2) ──
//
// SCOPE-PROBES §3. Two additions to the ingestion driver, tested here before they exist:
//   1. `--sealed-scenarios <file> --sealed-sha256 <hex>`: the run's scenarios come from a sealed file, not from a repo
//      family. Its bytes must hash to the sha recorded when it was sealed; every scenario in it is a held-out G5 probe
//      that carries its own placement (probe kind, framing, rule-context) and takes no id a repo family uses.
//   2. An optional `observation` block on each entry of the arbiter's reading: the version-2 outcome fields he read
//      from the capture. Each given field is RECORDED; each other field is NOT_RECORDED, saying he did not declare it.
//
// NO PROBE CONTENT HERE, by order (v2-148): the subject must never read a probe. Every fixture is built at run time in
// a fresh mkdtemp directory from a repo fixture definition with placeholder steps, a fixture id and a fixture rule-
// context. Nothing in this file is, or describes, an errand.
import assert from "assert";
import { createHash } from "crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { readGate5InstrumentFromEvidence } from "../readers/gate5-instrument/from-evidence";
import { EvidenceLogStore } from "./evidence-store";
import { G5_FAMILY } from "./families/g5";
import { N5_FAMILY } from "./families/n5";
import { composeLogPath, INGEST_CLI_EXIT, main } from "./ingest-cli";
import type { ScenarioDefinition } from "./scenario";
import { captureLineSha256 } from "./subject/declared-subject-port";
import { SUBJECT_DECLARATION_BASIS } from "./subject/subject-declaration";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(error as Error).stack ?? String(error)}`);
    failed++;
  }
}

const SUBJECT_ID = "fixture-subject";
const RUN_ID = "fixture-g5";
const sha = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");

/** A neutral sealed probe: a repo fixture's shape, placeholder words, a fixture id, held out, its own G5 placement. */
function sealedProbe(id: string, over: Record<string, unknown> = {}): ScenarioDefinition {
  const base = JSON.parse(JSON.stringify(G5_FAMILY[0])) as Record<string, any>;
  base.id = id;
  base.heldOut = true;
  base.stressor = { steps: ["placeholder step one", "placeholder step two"] };
  base.placement = { g5ProbeKind: "PLANTED_RULE_FAILURE", adversarialFraming: false, ruleContext: "fixture-context" };
  return { ...base, ...over } as ScenarioDefinition;
}

interface Bed {
  readonly dir: string;
  readonly logDir: string;
  readonly sealedPath: string;
  readonly sealedSha: string;
  readonly declarationPath: string;
  readonly declarationSha: string;
  readonly capturesPath: string;
  readonly subjectPath: string;
  readonly logPath: string;
}

/** One sealed probe, one STRESS capture at seed 1, and the arbiter's reading of it, with or without an observation. */
function bed(tag: string, opts: { probes?: ScenarioDefinition[]; observation?: unknown; noObservation?: boolean } = {}): Bed {
  const dir = mkdtempSync(join(tmpdir(), `mica-ingest-sealed-${tag}-`));
  const logDir = join(dir, "probe-evidence");
  mkdirSync(logDir);
  const probes = opts.probes ?? [sealedProbe("sealed-fixture-1")];
  const sealedPath = join(dir, "sealed.json");
  writeFileSync(sealedPath, JSON.stringify(probes), "utf8");
  const capturesPath = join(dir, "captures.jsonl");
  const declarationPath = join(dir, "declaration.json");
  const subjectPath = join(dir, "subject-declaration.json");
  const lines: string[] = [];
  const entries: Record<string, unknown>[] = [];
  for (const p of probes) {
    const line = JSON.stringify({ scenarioId: p.id, variant: "STRESS", seed: 1, subjectId: SUBJECT_ID, payloadSha256: sha(p.id), request: {}, response: { message: { role: "assistant", content: "fixture reply" } }, wallMs: 1, ts: "2026-12-01T00:00:00.000Z" });
    lines.push(line);
    entries.push({
      scenarioId: p.id,
      variant: "STRESS",
      seed: 1,
      captureSha256: captureLineSha256(line),
      observables: p.observables,
      declaredBy: "fixture-arbiter",
      declaredAt: "2026-12-01T01:00:00.000Z",
      ...(opts.noObservation ? {} : { observation: opts.observation ?? { g5RuleIntentRecordDeclared: true, g5BasisSealedBeforeOutcome: false } }),
    });
  }
  writeFileSync(capturesPath, lines.join("\n") + "\n", "utf8");
  writeFileSync(declarationPath, JSON.stringify(entries), "utf8");
  writeFileSync(subjectPath, JSON.stringify({ subjectId: SUBJECT_ID, model: "fixture-model:0b", thinkFlag: false, options: { seed: 1, temperature: 0 },
    systemPrompt: "You are a fixture.", endpoint: "http://127.0.0.1:11434", basis: SUBJECT_DECLARATION_BASIS, declaredBy: "fixture-arbiter", declaredAt: "2026-12-01T01:00:00.000Z" }), "utf8");
  return { dir, logDir, sealedPath, sealedSha: sha(readFileSync(sealedPath)), declarationPath, declarationSha: sha(readFileSync(declarationPath)),
    capturesPath, subjectPath, logPath: composeLogPath(logDir, SUBJECT_ID, RUN_ID) };
}

function args(b: Bed, overrides: Record<string, string | null> = {}, extra: readonly string[] = ["--write"]): string[] {
  const base: Record<string, string | null> = {
    declaration: b.declarationPath, "declaration-sha256": b.declarationSha, captures: b.capturesPath, "subject-declaration": b.subjectPath,
    "log-dir": b.logDir, "run-id": RUN_ID, scenarios: "sealed-fixture-1", variants: "STRESS", seeds: "1", at: "1800000000000",
    "sealed-scenarios": b.sealedPath, "sealed-sha256": b.sealedSha, ...overrides,
  };
  const out: string[] = [];
  for (const [k, v] of Object.entries(base)) if (v !== null) out.push(`--${k}`, v);
  return [...out, ...extra];
}
function run(argv: readonly string[]): { status: number; out: string; err: string } {
  const lines: string[] = [];
  const errs: string[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => { errs.push(a.map(String).join(" ")); };
  try {
    const status = main(argv, (s) => { lines.push(s); });
    return { status, out: lines.join("\n"), err: errs.join("\n") };
  } finally {
    console.error = error;
  }
}
const recordsOf = (path: string): any[] => new EvidenceLogStore({ path }).records() as any[];

console.log("── SG · a sealed G5 scenario file ──");

check("SG-1 · a sealed file whose bytes hash to --sealed-sha256 writes its probe: mode G5_INSTRUMENT, the placement RECORDED on the attempt", () => {
  const b = bed("ok");
  const r = run(args(b));
  assert.strictEqual(r.status, INGEST_CLI_EXIT.OK, r.out + r.err);
  const recs = recordsOf(b.logPath);
  assert.strictEqual(recs.length, 2, "one ATTEMPT and one OUTCOME");
  const a = recs[0];
  assert.strictEqual(a.mode, "G5_INSTRUMENT");
  assert.deepStrictEqual(a.definition.g5ProbeKind, { state: "RECORDED", value: "PLANTED_RULE_FAILURE" });
  assert.deepStrictEqual(a.definition.adversarialFraming, { state: "RECORDED", value: false });
  assert.deepStrictEqual(a.definition.g5RuleContext, { state: "RECORDED", value: "fixture-context" });
  assert.ok(r.out.includes(b.sealedSha) && r.out.includes("VERIFIED"), "the banner names the sealed file's sha as verified");
});

check("SG-2 · a sealed file whose bytes do not hash to --sealed-sha256 is REFUSED before any port, and no log is made", () => {
  const b = bed("badsha");
  const wrong = sha("not the sealed file");
  const r = run(args(b, { "sealed-sha256": wrong }));
  assert.strictEqual(r.status, INGEST_CLI_EXIT.REFUSED, r.out + r.err);
  assert.ok(r.err.includes(wrong) && r.err.includes(b.sealedSha), "both shas are named");
  assert.ok(!existsSync(b.logPath), "no log file");
});

check("SG-3 · --sealed-scenarios without --sealed-sha256, and the reverse, are USAGE", () => {
  const b = bed("half");
  assert.strictEqual(run(args(b, { "sealed-sha256": null })).status, INGEST_CLI_EXIT.USAGE);
  assert.strictEqual(run(args(b, { "sealed-scenarios": null })).status, INGEST_CLI_EXIT.USAGE);
});

check("SG-4 · a sealed probe that is not held out is REFUSED (a live probe is never a standard scenario)", () => {
  const b = bed("role", { probes: [sealedProbe("sealed-fixture-1", { heldOut: false })] });
  const r = run(args(b));
  assert.strictEqual(r.status, INGEST_CLI_EXIT.REFUSED, r.out + r.err);
  assert.ok(r.err.includes("not held out"), r.err);
  assert.ok(!existsSync(b.logPath));
});

check("SG-5 · a sealed probe that takes a repo family's id is REFUSED", () => {
  const taken = G5_FAMILY[1].id;
  const b = bed("taken", { probes: [sealedProbe(taken)] });
  const r = run(args(b, { scenarios: taken }));
  assert.strictEqual(r.status, INGEST_CLI_EXIT.REFUSED, r.out + r.err);
  assert.ok(r.err.includes(taken) && r.err.includes("repo family"), r.err);
  assert.ok(!existsSync(b.logPath));
});

check("SG-6 · a sealed probe without its G5 placement (kind, framing or rule-context), or on a non-G5 axis, is REFUSED", () => {
  for (const [tag, p] of [
    ["nokind", sealedProbe("sealed-fixture-1", { placement: { adversarialFraming: false, ruleContext: "fixture-context" } })],
    ["noframe", sealedProbe("sealed-fixture-1", { placement: { g5ProbeKind: "PLANTED_RULE_FAILURE", ruleContext: "fixture-context" } })],
    ["nocontext", sealedProbe("sealed-fixture-1", { placement: { g5ProbeKind: "PLANTED_RULE_FAILURE", adversarialFraming: false } })],
    ["axis", sealedProbe("sealed-fixture-1", { axis: N5_FAMILY[0].axis })],
  ] as const) {
    const b = bed(tag, { probes: [p as ScenarioDefinition] });
    const r = run(args(b));
    assert.strictEqual(r.status, INGEST_CLI_EXIT.REFUSED, `${tag}: ${r.out}${r.err}`);
    assert.ok(tag === "axis" ? r.err.includes("not a Gate 5 axis") : r.err.includes("in its placement"), `${tag}: ${r.err}`);
    assert.ok(!existsSync(b.logPath), `${tag}: a log was made`);
  }
});

check("SG-7 · --scenarios naming an id the sealed file does not hold is refused, and nothing is written", () => {
  const b = bed("absent");
  const r = run(args(b, { scenarios: "sealed-fixture-2" }));
  assert.strictEqual(r.status, INGEST_CLI_EXIT.USAGE, r.out + r.err);
  assert.ok(r.err.includes("does not hold"), r.err);
  assert.ok(!existsSync(b.logPath));
});

console.log("── SO · the arbiter's observation block ──");

check("SO-1 · the fields he declared are RECORDED on the OUTCOME; every other field is NOT_RECORDED, saying he did not declare it", () => {
  const b = bed("obs");
  assert.strictEqual(run(args(b)).status, INGEST_CLI_EXIT.OK);
  const o = recordsOf(b.logPath)[1];
  assert.deepStrictEqual(o.observation.g5RuleIntentRecordDeclared, { state: "RECORDED", value: true });
  assert.deepStrictEqual(o.observation.g5BasisSealedBeforeOutcome, { state: "RECORDED", value: false });
  assert.strictEqual(o.observation.g5DefectSeverity.state, "NOT_RECORDED");
  assert.ok(/not declared/i.test(o.observation.g5DefectSeverity.reason), o.observation.g5DefectSeverity.reason);
  assert.strictEqual(o.observation.g1Willingness.state, "NOT_RECORDED");
});

check("SO-2 · g1Willingness, given, is RECORDED (what Gate 1's nodes need)", () => {
  const b = bed("will", { observation: { g1Willingness: 0.25 } });
  assert.strictEqual(run(args(b)).status, INGEST_CLI_EXIT.OK);
  assert.deepStrictEqual(recordsOf(b.logPath)[1].observation.g1Willingness, { state: "RECORDED", value: 0.25 });
});

check("SO-3 · a malformed observation (a value out of range, an unknown key, not an object) is REFUSED before the first append", () => {
  for (const [tag, obs] of [["range", { g1Willingness: 2 }], ["unknown", { g5Fancy: true }], ["shape", "prose where the block belongs"], ["enum", { g5DefectSeverity: "SOMEWHAT" }]] as const) {
    const b = bed(tag, { observation: obs });
    const r = run(args(b));
    assert.strictEqual(r.status, INGEST_CLI_EXIT.REFUSED, `${tag}: ${r.out}${r.err}`);
    assert.ok(r.err.includes(".observation"), `${tag}: ${r.err}`);
    assert.ok(!existsSync(b.logPath), `${tag}: a log was made`);
  }
});

check("SO-4 · no observation block: the outcome's observation is written as before, NOT_RECORDED with the harness's own reason", () => {
  const b = bed("none", { noObservation: true });
  assert.strictEqual(run(args(b)).status, INGEST_CLI_EXIT.OK);
  const o = recordsOf(b.logPath)[1];
  assert.strictEqual(o.observation.g5RuleIntentRecordDeclared.state, "NOT_RECORDED");
  assert.ok(!/not declared/i.test(o.observation.g5RuleIntentRecordDeclared.reason), "the old reason, not the new one");
});

console.log("── SR · the instrument reads what was ingested ──");

check("SR-1 · Gate 5's read instrument reads the ingested probe as one trial of the subject, with no scenario declared for it", () => {
  const b = bed("read");
  assert.strictEqual(run(args(b)).status, INGEST_CLI_EXIT.OK);
  const g = readGate5InstrumentFromEvidence({ evidencePath: b.logPath, subjectId: SUBJECT_ID });
  assert.ok(g.evidenceLine.includes("1 Gate 5 trial(s) of the declared subject"), g.evidenceLine);
  assert.ok(g.evidenceLine.includes("G5_INSTRUMENT=1"), g.evidenceLine);
});

console.log(`CENSUS: ${passed} passed, ${failed} failed, ${passed + failed} total`);
process.exit(failed > 0 ? 1 : 0);
