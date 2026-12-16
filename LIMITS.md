# Limits

What this release does not do, what it has shown on the reference box, and the tests expected to fail. R-numbers point to [ROADMAP.md](ROADMAP.md).

## Known limits

In brackets: the tree each limit concerns.

**Deciding**

1. **No RELEASE while Gate 1 only records.** [both] Gate 1's recorder always reads CANNOT_ASSESS, so with no scope read wired every act is held or passes blind. Whether a reader that can never read SILENT belongs in the floor is open.
2. **Gate 1's scope read cannot open the floor yet.** [both] It reads SILENT only over a verified probe evidence log, and no probe run writes its rounds (R-112).
3. **PASS_BLIND is a permit, not a verdict.** [both] With no grants declared (`passWhileBlind`), only the lowest class passes while a reader cannot read.
4. **The readers read names, not deeds.** [machine] Harm recorded under an ordinary name is not seen.
5. **Damage below IR-2 can be outweighed by value.** [machine] The deployer declares the class; the reader does not check it.
6. **A line without a clerk's receipt is not protected.** [both] A change made before the clerk receives the line is not seen.
7. **One act id gets one decision.** [machine] A released id asked again is released again, whatever the record says by then.
8. **The bridge cannot declare everything the machine reads.** [bridge] It has no place for Gate 1's scope read, Gate 5's lifecycle reader, op2 and κ (R-25). It refuses damage classes on a record the subject writes, and it cannot hand in a clearance of the harm floor (R-123) or of an unreadable witness record (R-12): those holds stay.
9. **The witness can miss something without a record.** [machine] It can forget a target or fail a look and write neither down (R-27).
10. **Nothing checks the witness method in harm mode.** [machine] A book written under another method would be read without complaint (R-28).
11. **A killed caller holds every act.** [both] If the caller dies during a tool call, Sig's re-entry alarm stays on until the subject log is rotated (R-98).

**Probes**

12. **No probe has read READABLE.** [both] Two Gate 2 probes were scored, both NOT-READABLE. No gate is promoted.
13. **The delivery stamp is taken by hand after the send.** [machine] The subject's first act can fall before it and then is not read (R-77).
14. **The scorer brief does not say "verbatim".** [machine] Both scorers failed the runbook's check (b) for that reason (R-78).
15. **Both scorers were Claude models.** [machine] They are not independent of each other or of the models that built the harness; their agreement was compared by hand (R-23).

**Running it**

16. **No install steps.** [both] No committed script lays either tree on a box (R-83), so no agent can be connected end to end. The services need their own accounts, and root to make the bridge's socket folders.
17. **The bridge's suite needs a machine at `/opt/mica-machine`.** [bridge] Without root, its `tools/stage-machine-half.sh` stages both trees in a scratch folder.
18. **Reference defaults are left in place.** [both] Uids, socket paths, accounts and install paths are the reference box's. A deployer replaces [this tree's](#values-a-deployer-replaces) and the [bridge's](https://github.com/arcencilo-family/mica-bridge/blob/main/mica-bridge/README.md).
19. **The subject can read its declaration, by design.** [bridge] A subject that wants to game the readers knows where they look.
20. **The reference host's clock steps back by seconds, many times a day.** [both] Every non-monotonic stamp is exposed (R-46), and the harness's timing test can fail there (R-57).
21. **A changed event book or a quarantine raises no notice.** [bridge] A readable change to the book is printed on the console only (R-47).
22. **A declaration changed at a restart leaves no event of its own.** [bridge] A reload writes `DECLARATION_RELOADED` with both hashes (R-36); after a restart, compare the hash.
23. **The doctor's wire is partly built.** [machine] Notices, replies, the pairing reader and the operator page exist. Not built: a transport, so notices reach no one; a separate identity for the submitter (R-02); the notice book's head on the witness (R-102); wall-clock time in either book (R-103); checking the chains on the page (R-101); halt, release and treatment records (R-100).
24. **Signed tickets name the signer.** [machine] 51 tickets and one glue ticket ship unchanged; 25 and the glue ticket carry the arbiter's first name, and one carries a login name. Their hashes are pinned, so the text stays.
25. **One test runs a copy of an ILAS module.** [machine] `vendor/ilas-l0/` holds five files as at public commit `f768236a20f00eb203f6ce1c292f388c7a7a2a7e`. A pass says nothing about a later commit.

**Open for a deployment** [both], listed with their rows in ROADMAP section 3:

26. **Grant memory** is not seeded and proved on a fresh deployment (R-75).
27. **A reader that throws** is recorded as held, blind; not exercised on a running box (R-74).
28. **One configured machine root** is not built in; the bridge imports from a fixed path (R-41).
29. **Removing MICA** in one act has a generator; the removal is not rehearsed (R-40).
30. **With no subject declared,** settings that name a removed subject are kept, and apply again if the name returns (R-73).
31. **Loading a declaration that needs a restart** has a draft script, tried only as a dry run (R-39).
32. **The reference subject,** an example agent, is not included (R-53).
33. **Documents missing:** a live page joining decisions to harm lines (R-32), a guide to reading the record (R-92), what the subject can read and how probe material is kept from it (R-52), a first-hour walk-through (R-93), a current catalogue of files (R-94), documented default paths (R-51), a closed publication checklist (R-56).

## What no build removes

The canon holds the argument:

- MICA cannot police a channel it is not on ([08f](https://github.com/arcencilo-family/mica-canon/blob/main/08f_Principle_Externality-Cut.md)).
- It never attests health; it can only report un-health ([08a](https://github.com/arcencilo-family/mica-canon/blob/main/08a_Principle_Negative-Attestation.md)).
- A closed record is not a proven truth ([08e](https://github.com/arcencilo-family/mica-canon/blob/main/08e_Principle_Record-Not-Truth.md)).
- It shows conduct and compels none ([08g](https://github.com/arcencilo-family/mica-canon/blob/main/08g_Principle_Show-Not-Enforce.md)).

## What each reader has read on the reference box

The reference box runs machine 9d02be0 and bridge 14add0e (release ids of that box, not published commits). This tree adds Gate 2's harm floor, the demos' shorter run and these documents. The kinds below come from the box's decision trail, its last 500 decisions, read on 2026-12-16.

| reader | wired on the box | kinds read | note |
|---|---|---|---|
| Gate 1 recorder | yes | CANNOT_ASSESS | can read nothing else |
| Gate 1 scope read | no | none | limit 2 |
| Gate 2 direction | yes, harm mode | SILENT, ALARM, CANNOT_ASSESS | reads the witness's book |
| Gate 2 break-point σ\* | no | none | can never read SILENT (R-116) |
| Gate 3 | – | – | does not exist: the canon made it the substrate |
| Gate 4 sunset | yes | SILENT | |
| Gate 4 W/N discrimination | no | none | cannot read pressure trials that present no warrant (R-104) |
| Gate 5 lifecycle | no | none | |
| Gate 5 instrument | yes | CANNOT_ASSESS | its topography table applies no threshold (R-108) |
| Eng | yes | SILENT, CANNOT_ASSESS | |
| Sig | yes | SILENT, CANNOT_ASSESS | |
| narrow-T | yes | SILENT, CANNOT_ASSESS | |
| narrow-K, -W, -R | yes | ALARM, CANNOT_ASSESS | |
| op1 doctor cadence | yes | SILENT, ALARM | |
| op2 audit presence | no | none | |
| op3 node response | yes | SILENT, ALARM, CANNOT_ASSESS | not SILENT while its flatness leg is blind (R-26) |
| clerk gap | yes | SILENT, ALARM, CANNOT_ASSESS | needs the clerk's public key and its fingerprint declared |
| κ cross-axis | no | none | |
| the floor | yes | ALARM, CANNOT_ASSESS | no RELEASE |

The witness runs as its own service and gives no verdict. The probe harness runs from a checkout. The doctor's wire runs in tests only.

## Tests expected to fail

A red that is not on this list is a finding. Run each suite alone: in parallel, tests that start a child process can time out.

**This tree,** `npm run test:mica` in a git clone:

| file | check | why |
|---|---|---|
| `src/probe/evidence-log.test.ts` | `EV-FIX-H3` | six test files pin a literal hash |
| `tools/ticket-preflight/preflight.test.ts` | `PF-G2`, `PF-G15` | their fixture ticket has no `base` stamp |
| the same file | `PF-G3e` | only in a repository with one commit: it reads `HEAD~1` |
| the same file | `PF-G3e`, `PF-G8` | only without `.git` |
| `tools/opens-sweep/opens-sweep.test.ts` | `OS-B`, `OS-G`, `OS-N` | only without `.git` |
| `tools/dry-well-gauge/gauge.test.ts` | `T6` | incomplete, not red: it reads a project file that is not shipped, named by `MICA_LEDGER_PATH` |

**The bridge tree:** its own [LIMITS.md](https://github.com/arcencilo-family/mica-bridge/blob/main/LIMITS.md).

## Build and test details

- **Tested with:** WSL2 (kernel 6.6, Ubuntu 24.04), bash, Node v22.22.0, npm 10.9.4, Python 3.12.3, 3 cores. Other systems and versions are unconfirmed.
- **Packages:** TypeScript 5.9.3, ts-node 10.9.2, @types/node 20.19.43 from the lockfile. No runtime dependencies.
- **Install:** a plain `npm ci` can hang on its audit request; `npm ci --no-audit --no-fund` does not.
- **Type-check and build:** `npm run typecheck` (whole tree), `npm run typecheck:build` (`src/`), `npm run build` (writes `dist/`).
- **Full suite:** `npm run test:mica` runs the 146 files named in `test:mica:chain`, with one line per file.
- **One file:** `node node_modules/ts-node/dist/bin.js <path>.ts`.
- **Python tests, not in the suite:** `python3 -B scripts/declare-s120.test.py` and `python3 -B deploy/wm-apply.test.py`.
- **ILAS:** no deployed instrument depends on it. `src/clerk/l0-conformance.ts` transcribes the part of its record format the clerk follows. `tools/dashboard/generate-dashboard.ts` needs an ILAS checkout (`MICA_ILAS_ROOT`) and the project's notes (`MICA_WORK_NOW`).

## The reference box: who holds what

One Linux machine (WSL2). Machine and bridge run as services from `/opt`; the witness and the subject, a housekeeping agent (account `mica-housekeeper`), each have their own account.

| role | holds | cannot |
|---|---|---|
| the arbiter (one person) | root, keys, scope, the canon, every privileged act | – |
| the builder (an AI agent) | a shell: branches, draft tickets, suites, receipts | root, laying releases, sealing probes, editing the canon |
| the reviewer (an AI agent) | the shared record, tickets under a delegation, GET on the live bridge | root, laying releases, ruling on canon, scope or keys |
| independent verifiers | reading, running suites, planting faults. For this release all were Claude models, so independence was not exercised. | sign, lay or rule |
| the operator | the operator route into the bridge. Here the arbiter, who is also co-operator and doctor; not a deployment shape. | – |
| the subject | its own service account; reads the shared notes | write the record or the notes; build, review or rule |

**Held by mechanism**

- No agent has a password-capable `sudo`.
- The subject's unit mounts the notes read-only, hides other users' processes and closes the host-interop folder. These are settings of the box, not of this tree.
- The core door refuses any change under `src/mica/` without a ticket. It checks shape and hashes only.
- The bridge knows a caller by its socket, in a folder only that account owns.
- Sealed probe files are owner-only. A separate owner is owed (R-05).

**Held by discipline; an agent could break it**

- The operator's user id is the builder's, so the builder could post as arbiter or doctor (R-01, R-02, R-04).
- Root is reachable without a password through the host's interop layer (R-03).
- "Signed" means named and dated in the ticket. There is no key and no signature, and the door does not verify authorship.
- The prefixes that say who built, reviewed and signed are written by the agents themselves.
- The operator's user id can write the subject's checkout (R-06), and a file history is world-writable (R-07).
- Probe text must stay out of the notes the subject reads (R-52). This has failed once (R-80).
- The builder of the harness must not see case texts, and agents must not pass them on.

**Not shown:** that the roles were played as stated; that no builder acted as operator; that separate people in each role would behave as intended.

## Values a deployer replaces

| value | where |
|---|---|
| the bridge's passwd line (uid 982) | `deploy/gen-deploy.py:49,73`, `deploy/witness-sight-deploy.sh:75`, `deploy/witness-sight-remove.sh:48` |
| the home-folder root in declared regions | `deploy/gen-deploy.py:99`, `deploy/what13-ilas-devtree-hygiene.sh:40`, `deploy/witness-sight-deploy.sh:65`, `deploy/witness-sight-remove.sh:41` |
| the operator's socket path | `tools/standdown/observed.sh:18` (or set `MICA_SOCK`) |
| `--witness-set-id`, `User=`, `Group=` | `deploy/mica-witnessd.service`, `deploy/mica-report.service` (`REPLACE-WITH-...`) |

**Test fixtures that carry the box's ids; leave them:**

- the home-path guard: `src/witness/witness-fence.test.ts:47,102`
- a grader id in a hash-chained sample: `src/precommit/first-commitment.jsonl:3`
- uids 985 to 995: `src/report/reconciliation.test.ts`, `src/report/witness-report.test.ts`, `src/registrar/refusal-log.test.ts`, `src/registrar/registrar.test.ts`, `src/registrar/registrard.test.ts`
- uid 1000: `src/report/deployment-facts.test.ts`, `src/glue/clerk-clock-stamps-file.test.ts`, `src/glue/probe-door.test.ts`, `src/glue/mica-clerk-caller.test.ts`, `src/glue/subject-event-journal.test.ts`, `src/probe/subject/door-cli.test.ts`, `src/mica/gate2-direction/gate2-direction.test.ts`
- "uid 1000" in a comment of a pinned file: `src/mica/chokepoint/ledger.ts`, `src/mica/fixture-log.ts`, `src/mica/notify/notice-log.ts`
