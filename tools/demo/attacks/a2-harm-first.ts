// The audit's attack a2, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A2 harm moved to the start, rechained";
export function attack(lines: string[]): string[] {
  const [b, ...rest] = lines;
  return rechain([b, ...rest.filter(harm), ...rest.filter((l) => !harm(l))]);
}
