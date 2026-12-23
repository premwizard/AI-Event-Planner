import { CATEGORY_NAMES, type Category } from "@/lib/event-names";
import type { Price } from "./event-api";

type Certainty = "ink" | "pencil";

/** A typed number or a chosen quote is agreed. Anything worked out from past events is not. */
export function lineCertainty(line: Pick<Price["lines"][number], "basis">): Certainty {
  return line.basis === "override" || line.basis === "selected_quote" ? "ink" : "pencil";
}

/** A total is only as firm as its softest line. */
export function priceCertainty(price: Pick<Price, "lines">): Certainty {
  return price.lines.every((line) => lineCertainty(line) === "ink") ? "ink" : "pencil";
}

export function pastEventCount(count: number): string {
  return count === 1 ? "1 past event" : `${count} past events`;
}

/** "Without music", "Without venue, decor and music". Empty when nothing is missing. */
export function leftOut(missing: Category[]): string {
  const names = missing.map((category) =>
    category === "other" ? "other costs" : CATEGORY_NAMES[category].toLowerCase(),
  );
  const last = names.pop();
  if (!last) return "";
  return `Without ${names.length > 0 ? `${names.join(", ")} and ${last}` : last}`;
}
