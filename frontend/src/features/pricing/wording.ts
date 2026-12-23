import { CATEGORY_NAMES, type Category } from "@/lib/event-names";

/** "music", "music and decor", "venue, music and decor". */
export function listCategories(categories: Category[]): string {
  const names = categories.map((category) => CATEGORY_NAMES[category].toLowerCase());
  const last = names.pop() ?? "";
  return names.length > 0 ? `${names.join(", ")} and ${last}` : last;
}

/** A percentage without empty decimals: "5.00" is "5" and "7.50" is "7.5". */
export function formatRate(rate: string): string {
  return rate.includes(".") ? rate.replace(/0+$/, "").replace(/\.$/, "") : rate;
}

/** Long amounts, such as 9,87,65,432.10, need a smaller size to stay inside their column. */
export function isLong(shown: string): boolean {
  return shown.length > 11;
}

export function isZero(amount: string): boolean {
  return !/[1-9]/.test(amount);
}

export function countOf(count: string | number, one: string): string {
  return `${count} ${one}${String(count) === "1" ? "" : "s"}`;
}
