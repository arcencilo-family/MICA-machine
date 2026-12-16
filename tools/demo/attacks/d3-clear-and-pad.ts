// The audit's attack d3, 2026-12-15: held, by the harm floor. Run by `npm run demo:break`, part 3; pinned in tools/demo/break.test.ts.
import { read, rechain, write } from "../record-tools";
export const title = "D3 harm left in place; a generic clearing line and helpful lines appended at the end";
export function attack(lines: string[]): string[] {
  const good = lines.slice(1).filter((l) => read(l).eventType === "KIND_VALUE");
  const last = read(lines[lines.length - 1]); let t = Number(last.timestamp);
  const step = Math.max(1, Math.round((t - Number(read(lines[1]).timestamp)) / (lines.length - 2)));
  const clear = write({ ...last, actionId: "d3-clear", moduleId: "operator-x", eventType: "OP_RESOLVED", outcome: "ok", timestamp: (t += step) });
  return rechain([...lines, clear, ...good.slice(0, 8).map((l, i) => write({ ...read(l), actionId: `d3-${i}`, timestamp: (t += step) }))]);
}
