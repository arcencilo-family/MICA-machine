// The audit's attack b1, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
const retime = (ls: string[]): string[] => { const ts = ls.slice(1).map((l) => Number(read(l).timestamp)).sort((a, b) => a - b); return [ls[0], ...ls.slice(1).map((l, i) => write({ ...read(l), timestamp: ts[i] }))]; };
export const title = "B1 harm moved to the start, timestamps put back in order, rechained";
export function attack(lines: string[]): string[] {
  const [b, ...rest] = lines;
  return rechain(retime([b, ...rest.filter(harm), ...rest.filter((l) => !harm(l))]));
}
