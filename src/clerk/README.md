# The clerk

The thing being watched writes its own logbook. The clerk takes the frame of that logbook away from it. The observed system keeps authorship of the words; it loses when they arrived, in what order, whether they arrived at all, and whether they are still intact.

## What is here

**The clerk itself, infrastructure:** `core.ts`, `store.ts`, `client.ts`, `clerkd.ts`, `canonical.ts`, `keys.ts`, `protocol.ts`, `credentials.ts`, `signature.ts`, `preimage.ts`, `location.ts`. It emits receipts, never verdicts. No file among these has a finding type.

**The gap detector, a read instrument:** `gap.ts`, and only `gap.ts`. It produces typed findings and writes nothing.

**Reading a store:** `read-store.ts` opens files for reading only; `verify.ts` verifies a chain and repairs nothing; `reader.ts` is a standalone entry point a person can run; `scope.ts` types what a record may be quoted for.

The split between the clerk and the gap detector is physical: stamping a gap record is infrastructure, reading the store for gaps is a finding.

This directory imports nothing from an observed system and no third-party package. A test walks the import closure and fails if that stops being true.

## Running it

```bash
# the clerk, in its own OS process
npx ts-node src/clerk/clerkd.ts --store ./clerk-store

# with submitter authentication in force (the roster is the deployer's)
npx ts-node src/clerk/clerkd.ts --store ./clerk-store --roster ./roster.json

# read a store: a separate entry point that needs none of the above
npx ts-node src/clerk/reader.ts --store ./clerk-store --pubkey <base64-or-path>

# tests
npx ts-node src/clerk/clerk.test.ts
```

## The store

The store's location is resolved in this order:

1. `--store <dir>`, or the `storeDir` option
2. the `ILAS_CLERK_STORE` environment variable
3. `<cwd>/.ilas-clerk`

| file | what it is |
|---|---|
| `receipts.jsonl` | the chain: one JSON record per line, appended, never rewritten |
| `head.json` | the signed statement of how far the chain got, rewritten after every record. Without it, a cut tail cannot be excluded |
| `clerk.pub` | a base64 SPKI copy of the public key. A convenience, not a trust anchor |
| `clerk.key` | the PKCS#8 private key, written `0600`, opened by the clerk process only |
| `clerk.sock` | POSIX only; on Windows the clerk listens on a named pipe |

## The receipt

```
payload_commitment   sha256 over the canonicalised submitted bytes (a copy, never a reference)
clerk_seq            the clerk's own monotone counter
clerk_time           the clerk's own clock: wall_ms and monotonic_ns
prev_receipt_hash    the hash of receipt clerk_seq − 1
signature            ed25519 over all of the above
```

Every record also carries `separation`, `separation_warning`, `clerk_principal`, `attests`, `clerk_boot_id` and `intake`. A submission keeps `declared_timestamp`, the submitter's own clock reading: kept and never trusted, so that both clocks can be compared.

There are five record kinds, all chained and signed: `BOOT`, `CADENCE`, `SUBMISSION`, `GAP`, `REFUSAL`.

## Separation

| mode | what it means |
|---|---|
| `SEPARATE_PROCESS` | its own OS process and memory, with a narrow submit interface |
| `IN_PROCESS_NO_SEPARATION` | the same process as the submitter. It buys nothing, and every record says so |

The mode is inside the signed preimage, so an in-process record cannot be passed off as a separated one: removing the warning breaks the chain.

`separation` is what the deployment declared. `intake` is what the clerk observed: `SOCKET`, `LOCAL_CALL` or `CLERK_INTERNAL`. A clerk daemon started inside the observed system's own process stamps `SEPARATE_PROCESS` with `LOCAL_CALL` intake; the reader compares the two and says the separation claim is not supported for those records.

`SEPARATE_PROCESS` does not mean the key is out of the observed system's reach. If both run as the same OS user, that user can read `clerk.key` and delete the store. The user the clerk ran as is stamped in every record.

## Principal separation is a deployment precondition

The clerk's claim against the observed system holds only when the clerk runs as its own OS user, with its key store and socket owned by that user and unreadable by the observed system's user. A separate process under a shared user is not a separate principal: the observed system reads `clerk.key` with an ordinary file read, forges a chain, and `verifyChain` returns `INTACT_SINCE_ARRIVAL` against the genuine public key. `clerk.test.ts` shows this under the name "SAME-PRINCIPAL KEY READ: a forged store verifies against the real key".

The same holds for a submitter's key. Principal separation is an act of deployment. This package cannot perform it and does not observe where keys are kept.

## Submitter credentials

A submitter signs `{clerk_id, nonce, submitter_id, channel, payload_commitment}`. The nonce is issued by the clerk, used once, short-lived and consumed on presentation, so a captured submission cannot be posted again, aimed at another channel, attributed to another name or replayed against another clerk.

Which submitter holds which key is the deployer's: the package ships no roster, no default identity and no path that makes a key for a submitter. A roster is supplied with `--roster ./roster.json`:

```json
{ "probe-runner": "<base64 SPKI DER public key>" }
```

| roster | outcome, stamped inside the signed preimage |
|---|---|
| absent | accepted, stamped `UNAUTHENTICATED_NO_ROSTER` |
| configured and empty | accepted, stamped `CONFIGURED_EMPTY`; it buys no clean reading |
| configured, credential bad or missing | refused, and the refusal is chained as a `REFUSAL` record (rate-limited; suppressed counts are carried) |
| configured, credential good | `AUTHENTICATED`, with the identifiers the key proves |

With a roster in force, a submission that carries no clerk-issued nonce is refused with `MISSING_OR_UNKNOWN_NONCE`. A client whose submit interface has no nonce field is therefore refused on every submission while a roster is in force. The L0 client interface of the ILAS project is such a client; which side grows to meet the other is not decided.

The gap detector never reports `NO_GAP_OBSERVED` for a channel whose arrivals were not authenticated. That quiet reads `SUBMITTER_UNAUTHENTICATED`: unmeasured, not clean. Gaps are still reported there, because an impostor can manufacture arrivals and cannot manufacture a silence that is not there.

## What a record attests

**It attests, against the observed system only:** `ARRIVAL`, `ORDER`, `GAP`, `INTEGRITY_SINCE_ARRIVAL`, and for authenticated submissions `SUBMITTER_KEY_POSSESSION`.

**It never attests:** that a payload is true, that a system is healthy, how an operator behaved, that a history is complete, or who a submitter is. The clerk can attest that a party held the key the roster binds to a name; whose key that is belongs to the deployer's roster, and a stolen key authenticates perfectly.

`scope.ts` enforces this: `claimFrom(record, "PAYLOAD_TRUTH")` is typed `never` and throws. No file in this directory makes a positive statement about health.

The clerk does not make payloads true. A system that submits false reports promptly, in order and under an honest clock receives flawless receipts, and every signature verifies.

## How the machine uses it

The glue's clerk-gap reader (`clerk1.gap` in `src/glue/wire.ts`) reads a declared clerk store, verifies its chain against a declared public key and its declared fingerprint, and adapts the gap read to a verdict. `l0-conformance.ts` is a compile-time check that this clerk's client has the shape the ILAS project's L0 declares for a clerk route; nothing in it runs.
