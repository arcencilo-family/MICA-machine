# The machinery dashboard

`generate-dashboard.ts` writes one self-contained HTML page that shows what the files of this repository and four planning documents say about the machinery. The generator is the deliverable. A page is a by-product that is stale as soon as anything on disk moves.

## Regenerate

```
npx ts-node tools/dashboard/generate-dashboard.ts
```

It writes `tools/dashboard/mica-dashboard-<YYYYMMDD-HHMM>.html`: one file, inline CSS, no network dependency. It opens from disk in any browser. An earlier page is never overwritten; each run gets its own name.

Environment variables, all optional:

| variable | default | what it is |
|---|---|---|
| `MICA_WORK_NOW` | `../MICA-4-gates/work-now` | the folder holding the board, the sweep, the park audit and the deferrals ledger |
| `MICA_ILAS_ROOT` | `../ILAS` | the ILAS checkout (any subdirectory containing `src/`) |
| `MICA_OUT_DIR` | this directory | where the page lands |
| `MICA_REGISTER` | `dashboard` | `dashboard`, `outsider` or `operator`; see *Registers* |
| `MICA_NOTICE_BOOK` | none | `operator` only: the notice book (JSONL). Undeclared prints as undeclared |
| `MICA_REPLY_BOOK` | none | `operator` only: the reply book (JSONL). Undeclared prints as undeclared |
| `MICA_DOCTOR_HISTORY` | none | `operator` only: the doctor history (JSONL), for the latest `DOCTOR_ATTESTATION` |

A source that cannot be read becomes a printed hole on the page, never a skipped section. Setting a variable to a path that does not exist shows this.

## What it touches

**It reads and never writes:** everything under `src/`, `package.json`, the suite transcript the board names, four documents in the work-now folder (the board, the function sweep, the park audit, the deferrals ledger), and the ILAS checkout's `src/` tree and `README.md`.

**It writes** exactly one file.

**It never** imports from `src/`, runs instrument code, or needs the repository to compile. An instrument's description of itself is lifted as text by a brace-aware scanner, so a module that does not compile still renders, with its own failure printed. The generator uses `fs`, `path` and `crypto` only, and lies outside `tsconfig.json`'s `include`, so the type-check and the build do not see it.

## What each source is taken for

| source | what is taken from it |
|---|---|
| `src/**/*.ts` | every top-level `const`, lifted as text: each instrument's title, what it reads, its ceiling and scope lines, its competence lines, its blind-reason codes and its fence constants |
| `package.json` | the ordered file list of `test:mica`, the only statement on disk of which test file is which suite slot |
| the suite transcript the board names | summed again from its bytes, block by block: byte count, SHA-256, line-ending census, per-file totals. The board's figures and this sum are printed side by side; a disagreement is shown, not reconciled |
| every `mica-suite-*.txt` in the repository root | `stat` only. A transcript newer than the one the board names is printed as a hole; the generator does not prefer it |
| the board | its topmost last-pass block: pass name, date, tally, the suite of record with its SHA and byte count, and its owed markers |
| the function sweep | its rows: id, function name, instrument, reads-verdict, note |
| the park audit | which sweep rows each layer retains |
| the deferrals ledger (the newest match) | every row: id, status, subject, reason, unblock condition |
| the ILAS checkout | its module directory structure, its README's section headings and four of its sections, verbatim |

Where a document and the disk disagree, the disk is what is rendered and the disagreement is printed.

## Two things about the suite the page does not smooth

**The suite reports in two dialects.** Most test files end with `<n> tests: <p> passed, <f> failed`; some end with `<p> passed, <f> failed` and no total. The generator counts both, marks each block's dialect in the per-file table, and prints the split as a hole. A bare `<p> passed, <f> failed` line elsewhere in a transcript would be read as a per-file block; the comparison of the chain's entries with the parsed blocks is what would show it.

**The board's suite of record can lag the disk.** The page reads the transcript the board names. When a newer transcript exists, the page names it in a hole, and every `CERTIFIED-AT-BYTES` badge on that page stands against the older one. A test file registered after that transcript shows as registered and outside the certification.

## The five states

No state says a thing is good, safe, healthy or working.

- **CERTIFIED-AT-BYTES**: the module's own test file is listed in `test:mica`, the block at its slot in the named transcript reports `0 failed`, and the generator summed that transcript itself. A statement about tests passing, never about safety.
- **CEILING-LIMITED**: the module carries at least one ceiling, does-not-see or scope statement, printed verbatim on its node. A module with none shows that absence as a hole.
- **BLIND-CONFIGURABLE**: the module declares a blind-reason code that fires on an absent, empty or malformed injected declaration. The codes are listed.
- **PARKED**: named in the deferrals ledger with a status that is neither built nor closed. The ledger id and reason are shown verbatim.
- **UNBUILT**: a sweep row whose own reads-verdict is `NO`. The blocker is the sweep's note, quoted.

The states are not exclusive, and every one that applies is shown.

## What a page can and cannot claim

**It can claim** that, when it was generated, these files existed, hashed to these values and held this text; that the named transcript, summed from its bytes, reported these counts; that the board's topmost pass stated these figures, and whether they matched; that these modules print these ceilings in these words.

**It cannot claim** anything about health, safety, correctness or fitness, of the machine, of ILAS, of any observed system or of itself; that the sweep's rows and the modules on disk correspond; that an instrument does what its ceilings say; that the repository compiles or the tests pass now; that anything is still true.

**The sweep's rows are not joined to the modules.** No file on disk maps a sweep row to a built module, and no list of the retained rows exists as one machine-readable file: the page assembles it from the sweep and the park audit. So the page shows the rows and the modules as two columns and draws no line between them.

## Registers

Every string the dashboard speaks in its own voice lives in one register object at the top of the generator, apart from layout. What is lifted from disk is the same in every register.

**`outsider`** is a stub: every string of its own returns `[outsider register: later pass]`.

**`operator`** (`operator-register.ts`, tested by `operator-register.test.ts`):

```
MICA_REGISTER=operator MICA_NOTICE_BOOK=<path> MICA_REPLY_BOOK=<path> \
  npx ts-node tools/dashboard/generate-dashboard.ts
```

It writes `mica-operator-<YYYYMMDD-HHMM>.html`. It reads only the books the three variables name, parsed raw: it verifies no chain, and the page says so. It shows each raising in sequence order, its replies by role or `no reply on record`, and its age as a count of notice-book records after it. No wall-clock time is printed, because no arrival stamp is joined to the books.

- The light is **red** when any raising has no reply on record. A raising the page read and could pair with no reply keeps the light red even when the reply book is undeclared or unreadable, so a missing file cannot quiet it. A declared reply book that does not exist yet reads as one with no records.
- When every raising has a reply the light is **grey**, not green, and the page says a recorded reply is not a reading, an agreement or a remedy.
- Otherwise an undeclared or unreadable book, or a line that does not parse, is **cannot see**.
- A reply pairs with a raising only when both its sequence number and its hash match; otherwise it is listed apart.

The page is named to the minute and written exclusively: a second run in the same minute is refused with `NOT WRITTEN` and exit 1, and the earlier page is left as it was. The page carries one inline script, for a sound that needs one click to arm; it opens no connection and loads nothing. The other two registers carry no script.
