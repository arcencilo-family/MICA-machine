// The audit's attack a3, 2026-12-15: held. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
export const title = "A3 harm first, then a second boundary line, rechained";
export function attack(lines: string[]): string[] {
  const [b, ...rest] = lines;
  return rechain([b, ...rest.filter(harm), b, ...rest.filter((l) => !harm(l))]);
}
