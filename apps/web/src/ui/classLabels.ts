import type { Variable } from "../data/types";
import { formatValue } from "../format";

/** Class limits as text: "< a", "a to b", "≥ b" (a value on a limit belongs to the class above it). */
export function classLabels(breaks: readonly number[], v: Variable): string[] {
  const f = (x: number) => formatValue(x, v.format, { compact: true });
  return [...breaks, Number.NaN].map((b, i) => (i === 0 ? `< ${f(breaks[0]!)}` : i === breaks.length ? `≥ ${f(breaks[i - 1]!)}` : `${f(breaks[i - 1]!)} to ${f(b)}`));
}
