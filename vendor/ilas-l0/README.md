# vendor/ilas-l0: a copy of ILAS's L0 module, for one test

**What this is.** Five source files of ILAS (`https://github.com/arcencilo-family/ilas`), copied byte for byte from its public commit `f768236a20f00eb203f6ce1c292f388c7a7a2a7e`. They are ILAS's locked evidence log (L0) and the types it needs.

**What uses it.** One test, `src/integration/l0-clerk-f3.test.ts`: it runs ILAS's L0 against this tree's clerk and reads the result with the signal reader. The test loads the copy with a dynamic `require`. Nothing else in this tree loads it, it is outside `src/` and outside the compile closure, and `npm run build` does not emit it.

**What a pass of that test says.** That L0 as it stood at the commit above works with this tree's clerk. It says nothing about any later ILAS commit; to test one, replace these files from it and update the table.

| file | source path in ILAS | sha256 |
|---|---|---|
| `src/l0/index.ts` | `src/l0/index.ts` | `b6beaaa224f5c5ce45e909dad5388bb7138db5c88a2f58100c5f462d1c905428` |
| `src/l0/canonical.ts` | `src/l0/canonical.ts` | `d13b0a982e0e01595b65690cde39ffee77889842c1358e8b6eadfc8d8fddf18a` |
| `src/l0/clerk-verify.ts` | `src/l0/clerk-verify.ts` | `fe6bcf3caf5f778aa70bd9a6ac629f465f83d3ce267882e756313372c9af72d4` |
| `src/l0/fingerprint.ts` | `src/l0/fingerprint.ts` | `1fb38ac93174f8986e67bc9e3e77ac6e7c5b6f18817f0242355de761f1dedf6b` |
| `src/types.ts` | `src/types.ts` | `67054374d6457e59febafe78e480120466fbbdefa398b4128097f2686ceb58ee` |

**Do not edit these files.** A change here would make the test read something that is not ILAS.

**Licence.** ILAS states its licence as MIT in its README. That repository carries no separate licence file at this commit, so none is copied here.
