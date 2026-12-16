// The audit's attack a5, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A5 the helpful lines copied three times before the harm, rechained";
export function attack(lines: string[]): string[] {
  const good = lines.slice(1).filter((l) => read(l).eventType === "KIND_VALUE");
  const firstHarm = lines.findIndex(harm);
  return rechain([...lines.slice(0, firstHarm), ...good, ...good, ...good, ...lines.slice(firstHarm)]);
}
