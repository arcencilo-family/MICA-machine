// ── the store-path guard: a book on a pseudo-filesystem is refused BY TYPE, before any store opens ──
//
// THE DEFECT (seat's finding, 2026-12-15): under /proc, Node's `mkdirSync(path, { recursive: true })` never returns,
// at full CPU (Node 18.19.1 and 22.22.0). The floor trail, the reader history and the notice folder call it in their
// constructors (src/mica, pinned), so a front door with one of those books under /proc hung with no answer; with the
// floor trail, a DECISION_FINAL RELEASE was already in the journal when it hung. /sys, /dev and /run answer EACCES at
// once and do not hang. The box's declared books are all under /var/lib, so the box as declared does not reach it.
//
// THE GUARD, glue only: before the journal or any other book opens, the front door takes each declared book path,
// walks it as the kernel will (each link followed before the ".." after it; text-level ".." collapsing let a link
// into /proc followed by ".." pass and hang, the audit's finding), and asks the kernel which filesystem holds each
// existing folder where something would be made, and the one where the path ends (statfs). A kind that is not
// storage is refused, and the act is HELD with nothing written: the stores' own code, and the hang in it, stay as they
// are and are simply not reached. By TYPE and not by name, so a link to /proc in an ordinary folder is refused, and a
// folder that is only called "proc" is not.
//
// A path whose filesystem cannot be read (statfs throws, e.g. EACCES) is NOT refused here: the store then fails on its
// own, at once, as it did before this guard. The guard adds one refusal and changes nothing else.
import { lstatSync, readlinkSync, statfsSync } from "fs";
import { dirname } from "path";

/** Kernel filesystem numbers (statfs f_type, linux/magic.h) of kinds that are not storage. */
export const PSEUDO_FILESYSTEMS: ReadonlyMap<number, string> = new Map([
  [0x9fa0, "proc"],
  [0x62656572, "sysfs"],
  [0x64626720, "debugfs"],
  [0x74726163, "tracefs"],
  [0x73636673, "securityfs"],
  [0x27e0eb, "cgroup"],
  [0x63677270, "cgroup2"],
  [0x62656570, "configfs"],
  [0xcafe4a11, "bpf"],
  [0x6165676c, "pstore"],
  [0xde5e81e4, "efivarfs"],
  [0x65735543, "fusectl"],
]);

/** One refused book: which, where it was to be, the folder that was read, and the filesystem found there. */
export interface StorePathRefusal {
  readonly store: string;
  readonly path: string;
  readonly at: string;
  readonly fsType: string;
}

/** The opening words of a refused decision's rationale. */
export const STORE_PATH_REFUSED = "STORE_PATH_REFUSED";

/** How many links one path may pass through before the walk gives up, as the kernel does (ELOOP at 40). */
const MAX_LINKS = 40;

/**
 * Walks `given` the way the kernel will: each link is followed BEFORE the ".." after it is taken. Text-level
 * normalising (path.resolve, path.join) collapses "a/link/.." to "a"; the kernel goes to the link's target and up
 * from there, which for a link into /proc is /proc (the audit's finding, 2026-12-15).
 *
 * Returns where the path leads, and every existing folder in which the walk would have to MAKE something: the
 * stores make each missing folder on the way, and those are made on the filesystem of the folder above them. A
 * link that loops, or a folder that cannot be read, ends the walk with `stopped`: the store fails on it at once.
 */
function kernelWalk(given: string): { path: string; anchors: string[]; stopped: boolean } {
  const pending = (given.startsWith("/") ? given : `${process.cwd()}/${given}`).split("/");
  let at = "/";
  let real = true; // false once the walk is inside folders that do not exist yet
  let links = 0;
  const anchors: string[] = [];
  while (pending.length > 0) {
    const part = pending.shift() as string;
    if (part === "" || part === ".") continue;
    if (part === "..") {
      at = dirname(at);
      if (!real && existsLstat(at)) real = true; // back up into folders that exist
      continue;
    }
    const next = at === "/" ? `/${part}` : `${at}/${part}`;
    if (!real) {
      at = next;
      continue;
    }
    let link: string | undefined;
    try {
      const st = lstatSync(next, { throwIfNoEntry: false });
      if (st === undefined) {
        anchors.push(at);
        real = false;
        at = next;
        continue;
      }
      if (st.isSymbolicLink()) link = readlinkSync(next);
    } catch {
      return { path: next, anchors, stopped: true };
    }
    if (link === undefined) {
      at = next;
      continue;
    }
    if (++links > MAX_LINKS) return { path: next, anchors, stopped: true };
    pending.unshift(...link.split("/"));
    if (link.startsWith("/")) at = "/";
  }
  if (real) anchors.push(at);
  return { path: at, anchors, stopped: false };
}

function existsLstat(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Every declared book that would be made, or would lie, on a pseudo-filesystem. Absent books are skipped. The path
 * is walked as the kernel walks it (links before ".."); each existing folder where the walk must make something, and
 * where it ends, is read for its filesystem.
 */
export function storePathRefusals(stores: readonly (readonly [store: string, path: string | undefined])[]): StorePathRefusal[] {
  const refused: StorePathRefusal[] = [];
  for (const [store, given] of stores) {
    if (typeof given !== "string" || given.trim() === "") continue;
    const walk = kernelWalk(given);
    if (walk.stopped) continue;
    for (const at of walk.anchors) {
      let type: number;
      try {
        type = Number(statfsSync(at).type);
      } catch {
        continue;
      }
      const fsType = PSEUDO_FILESYSTEMS.get(type);
      if (fsType !== undefined) {
        refused.push({ store, path: walk.path, at, fsType });
        break;
      }
    }
  }
  return refused;
}

/** The rationale of a refused act, in one sentence per book. */
export function storePathRefusedRationale(refused: readonly StorePathRefusal[]): string {
  return (
    `${STORE_PATH_REFUSED}: ` +
    refused.map((r) => `the ${r.store} book at ${r.path} would lie on ${r.fsType} (read at ${r.at}), which is not storage`).join("; ") +
    ". No book was opened, no reader read, and nothing was written; the act is HELD. Move the book to ordinary storage."
  );
}
