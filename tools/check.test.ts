// ── MICA · the newcomer's check (`npm run check`) — what its selection may and may not be ──
//
//   npx ts-node tools/check.test.ts
import assert from "assert";
import { readFileSync } from "fs";
import { join, relative, sep } from "path";

import { intro, KNOWN_REDS, outcome, SELECTION } from "./check";
import { chainTestFiles, CHAIN_SCRIPT } from "./suite-protocol";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (error) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${(error as Error).message ?? String(error)}`);
    failed++;
  }
}

const REPO_ROOT = join(__dirname, "..");
const chain = chainTestFiles(JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).scripts[CHAIN_SCRIPT], REPO_ROOT).map((f) => relative(REPO_ROOT, f).split(sep).join("/"));

check("CHECK-1 · every selected file is in the full suite, once, and the selection is smaller than the suite", () => {
  for (const f of SELECTION) assert.ok(chain.includes(f), `${f} is not in ${CHAIN_SCRIPT}`);
  assert.strictEqual(new Set(SELECTION).size, SELECTION.length);
  assert.ok(SELECTION.length > 0 && SELECTION.length < chain.length);
});

check("CHECK-2 · a file with a known red is left out, and the command says so by file and check", () => {
  const said = intro(chain.length).join("\n");
  for (const k of KNOWN_REDS) {
    assert.ok(chain.includes(k.file), `${k.file} is not in the suite`);
    assert.ok(!SELECTION.includes(k.file), `${k.file} is selected`);
    assert.ok(said.includes(k.file) && said.includes(k.checks), `${k.file} is not named in: ${said}`);
    const source = readFileSync(join(REPO_ROOT, k.file), "utf8");
    for (const c of k.checks.split(", ")) assert.ok(source.includes(c), `${k.file} has no check ${c}`);
  }
});

check("CHECK-3 · it says that it is a selection, counts both, and names the full suite", () => {
  const said = intro(chain.length).join("\n");
  assert.ok(said.includes(`A selection: ${String(SELECTION.length)} of the ${String(chain.length)} test files`), said);
  assert.ok(said.includes("npm run test:mica"), said);
});

check("CHECK-4 · green only when the type-check and every file exit 0; anything else is named and exits 1", () => {
  const ok = outcome([{ name: "type-check", code: 0 }, { name: "a.test.ts", code: 0 }]);
  assert.strictEqual(ok.exit, 0);
  assert.ok(/^GREEN/.test(ok.line) && ok.line.includes("selection"), ok.line);
  for (const code of [1, 2, 77, null]) {
    const bad = outcome([{ name: "type-check", code: 0 }, { name: "a.test.ts", code }]);
    assert.strictEqual(bad.exit, 1);
    assert.ok(/^RED/.test(bad.line) && bad.line.includes("a.test.ts"), bad.line);
  }
  assert.strictEqual(outcome([]).exit, 1, "nothing ran");
});

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
