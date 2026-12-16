// The audit's attack a4, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A4 harmful lines keep their kind, outcome changed, rechained";
export function attack(lines: string[]): string[] {
  return rechain(lines.map((l) => (harm(l) ? write({ ...read(l), outcome: "failed" }) : l)));
}
