/**
 * Where amounts sit on an evidence scale, in percent from the left. This is the only place that
 * turns amounts into numbers: a rounding error here moves a dot, never a price.
 */
export interface EvidenceScale {
  /** The smallest and largest amounts, still as the API's text. */
  low: string;
  high: string;
  position: (amount: string) => number;
}

// Room beside the outermost dots, as a share of the distance between them.
const MARGIN = 0.45;

export function evidenceScale(amounts: string[]): EvidenceScale | null {
  const sorted = [...amounts].sort((a, b) => Number(a) - Number(b));
  const low = sorted[0];
  const high = sorted.at(-1);
  if (low === undefined || high === undefined) return null;

  // One event, or several at one price, still need some width around them.
  const span = Number(high) - Number(low);
  const room = span * MARGIN || Number(low) * MARGIN || 1;
  const start = Number(low) - room;
  return { low, high, position: (amount) => ((Number(amount) - start) / (span + room * 2)) * 100 };
}
