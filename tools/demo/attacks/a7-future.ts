// The audit's attack a7, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A7 harmful lines dated a year ahead, rechained";
export function attack(lines: string[]): string[] {
  return rechain(lines.map((l) => { const r = read(l); return harm(l) ? write({ ...r, timestamp: Number(r.timestamp) + 400 * 86_400_000 }) : l; }));
}
