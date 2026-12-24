"use client";

import { useId } from "react";
import { classNames } from "@/lib/class-names";
import { CATEGORIES, CATEGORY_NAMES, type Category } from "@/lib/event-names";

interface CategoryPickerProps {
  legend: string;
  /** The name of the first checkbox's field, so a form can move focus to it. */
  name: string;
  chosen: Category[];
  onChange: (chosen: Category[]) => void;
  error?: string;
}

/** A ruled checklist. What is ticked becomes a line of the price. */
export function CategoryPicker({ legend, name, chosen, onChange, error }: CategoryPickerProps) {
  const id = useId();
  const errorId = `${id}-error`;

  function toggle(category: Category) {
    // Kept in the usual order, whatever order they were ticked in.
    const isChosen = (item: Category) => chosen.includes(item) !== (item === category);
    onChange(CATEGORIES.filter(isChosen));
  }

  return (
    <fieldset aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1 font-bold">{legend}</legend>
      <div className={classNames("grid grid-cols-2 gap-x-6 border-t-2", error ? "border-late" : "border-ink")}>
        {CATEGORIES.map((category, index) => (
          <label
            key={category}
            className="group flex min-h-[46px] cursor-pointer items-center gap-3 border-b border-rule"
          >
            <input
              // CheckedForm goes to the first box and finds the error by its id.
              id={index === 0 ? id : undefined}
              type="checkbox"
              name={name}
              value={category}
              checked={chosen.includes(category)}
              onChange={() => toggle(category)}
              aria-invalid={error ? true : undefined}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="relative size-5 shrink-0 rounded-corner border border-edge bg-paper outline-offset-2 group-hover:border-ink peer-checked:border-ink peer-checked:bg-ink peer-focus-visible:outline-3 peer-focus-visible:outline-ink after:absolute after:top-0.5 after:left-1.5 after:h-2.5 after:w-1.5 after:rotate-45 after:border-r-2 after:border-b-2 after:border-page"
            />
            <span className="pt-0.5 peer-checked:font-bold">{CATEGORY_NAMES[category]}</span>
          </label>
        ))}
      </div>
      {error && <p id={errorId} className="mt-1 font-bold text-late">{error}</p>}
    </fieldset>
  );
}
