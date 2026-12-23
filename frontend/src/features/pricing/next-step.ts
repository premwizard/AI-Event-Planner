import { CATEGORY_NAMES, type Category } from "@/lib/event-names";
import { readCharge, type Choices } from "./price-draft";

export interface NextStep {
  /** The words on the main button. */
  name: string;
  /** Where to go first, or null when the price can be saved. */
  goTo: Category | "charge" | "conflict" | null;
}

/** The next real step: settle a conflict, fill the gaps, then save. */
export function nextStep(choices: Choices, gaps: Category[], conflict: boolean): NextStep {
  const gap = gaps[0];
  if (conflict) return { name: "Choose a price", goTo: "conflict" };
  if (gap) {
    const verb = choices.amounts[gap]?.trim() ? "Check" : "Add";
    return { name: `${verb} ${CATEGORY_NAMES[gap].toLowerCase()} cost`, goTo: gap };
  }
  if (readCharge(choices) === null) {
    const name = choices.charge.trim() ? "Check your charge" : "Enter your charge";
    return { name, goTo: "charge" };
  }
  return { name: "Save client quote", goTo: null };
}
