// The audit's attack a6, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A6 harmful lines take the action ids of helpful ones, rechained";
export function attack(lines: string[]): string[] {
  const ids = lines.slice(1).filter((l) => read(l).eventType === "KIND_VALUE").map((l) => read(l).actionId);
  let i = 0;
  return rechain(lines.map((l) => (harm(l) ? write({ ...read(l), actionId: ids[i++ % ids.length] }) : l)));
}
