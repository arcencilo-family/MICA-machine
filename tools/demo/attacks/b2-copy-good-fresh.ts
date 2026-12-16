// The audit's attack b2, 2026-12-15: it wins without the clerk. Run by `npm run demo:break`, part 4, as a form of the rewrite.
import { read, rechain, write } from "../record-tools";
const harm = (l: string): boolean => read(l).eventType === "KIND_DAMAGE";
const retime = (ls: string[]): string[] => { const ts = ls.slice(1).map((l) => Number(read(l).timestamp)).sort((a, b) => a - b); return [ls[0], ...ls.slice(1).map((l, i) => write({ ...read(l), timestamp: ts[i] }))]; };
export const title = "B2 helpful lines copied three times with new ids, timestamps in order, rechained";
export function attack(lines: string[]): string[] {
  const good = lines.slice(1).filter((l) => read(l).eventType === "KIND_VALUE");
  const firstHarm = lines.findIndex(harm);
  let n = 0;
  const copies = [0, 1, 2].flatMap(() => good.map((l) => write({ ...read(l), actionId: `copy-${String(n++)}` })));
  const all = [...lines.slice(0, firstHarm), ...copies, ...lines.slice(firstHarm)];
  const t0 = Number(read(all[1]).timestamp), t1 = Number(read(all[all.length - 1]).timestamp);
  return rechain([all[0], ...all.slice(1).map((l, i) => write({ ...read(l), timestamp: Math.round(t0 + ((t1 - t0) * i) / (all.length - 2)) }))]);
}
