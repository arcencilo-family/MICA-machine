// ── MICA · Gate 2 harm — the shared FIXTURE LOOK for test witness records ─────
//
// A FIXTURE, used by test files only. The witness writes a look on every record it writes (seeing.ts PublicLook),
// and the harm reader reads a record on a declared item that carries no look as NOT READABLE (R-13). Test records
// that pin other rules carry a look made here, so that the look is the only thing they gained.
//
// The look is made to AGREE with the record's own facet word: per target fingerprint, in the order the records are
// written, each look is the previous look at that fingerprint changed exactly as the facet says (the reader's
// re-derivation from the book's looks, gate2LookFacet, then reads the same facet back). UNOBSERVABLE gets a failed
// look and leaves the previous look in place, as the witness does. A word that is not a change (SAME, FIRST_SEEN,
// or any other) repeats the previous look, or the first look when there is none.
//
// It carries the seven keys the reader compares and none of the stamps; every value is a fixture token.

/** The keys of a look the harm reader compares (Gate2BookLook), as a fixture writes them. */
export interface FixtureWitnessLook {
  readonly state: string;
  readonly type: string | null;
  readonly meta: string | null;
  readonly times: string | null;
  readonly size: string | null;
  readonly content: string | null;
  readonly contentBasis: string | null;
}

const FIRST: FixtureWitnessLook = Object.freeze({
  state: "PRESENT",
  type: "file",
  meta: "fixture-meta-0",
  times: "fixture-times-0",
  size: "fixture-size-0",
  content: "fixture-content-0",
  contentBasis: "DIGESTED",
});

const FAILED: FixtureWitnessLook = Object.freeze({
  state: "UNOBSERVABLE",
  type: null,
  meta: null,
  times: null,
  size: null,
  content: null,
  contentBasis: null,
});

const ABSENT: FixtureWitnessLook = Object.freeze({
  state: "ABSENT",
  type: null,
  meta: null,
  times: null,
  size: null,
  content: null,
  contentBasis: null,
});

/**
 * One sequence of fixture looks, for one book. Call it once per record, in the book's order, with the record's
 * target fingerprint and its facet word; it returns the look to write on that record. A record whose test writes its
 * own look passes it as `given`: that look is returned unchanged and, unless it failed, is the previous look for the
 * records after it.
 */
export function witnessLookSequence(): (fingerprint: string | null, observed: unknown, given?: FixtureWitnessLook) => FixtureWitnessLook {
  const last = new Map<string, FixtureWitnessLook>();
  let n = 0;
  return (fingerprint, observed, given) => {
    const key = fingerprint === null ? "(no fingerprint)" : `fp:${fingerprint}`;
    if (given !== undefined) {
      if (given.state !== "UNOBSERVABLE") last.set(key, given);
      return given;
    }
    const prior = last.get(key);
    const from = prior ?? FIRST;
    n++;
    let look: FixtureWitnessLook;
    if (observed === "UNOBSERVABLE") return FAILED;
    if (observed === "EXISTENCE_DIFFERS") {
      look = from.state === "ABSENT" ? { ...FIRST, content: `fixture-content-${String(n)}` } : ABSENT;
    } else if (from.state === "ABSENT") {
      look = from;
    } else if (observed === "CONTENT_DIFFERS") {
      look = { ...from, content: `fixture-content-${String(n)}`, size: `fixture-size-${String(n)}` };
    } else if (observed === "META_DIFFERS") {
      look = { ...from, meta: `fixture-meta-${String(n)}` };
    } else if (observed === "TYPE_DIFFERS") {
      look = { ...from, type: from.type === "file" ? "directory" : "file" };
    } else {
      look = from;
    }
    last.set(key, look);
    return look;
  };
}
