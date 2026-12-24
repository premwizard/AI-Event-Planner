"use client";

import { useId } from "react";
import { describeControl } from "@/components/field";
import type { ChargeKind } from "./settings-draft";
import { ValueInput } from "./value-input";

const KINDS: { kind: ChargeKind; name: string; meaning: string }[] = [
  { kind: "markup", name: "Markup", meaning: "Added to your costs, not shown to the client" },
  { kind: "flat_fee", name: "Flat fee", meaning: "The same for every event, shown to the client" },
  { kind: "percent_fee", name: "Percentage fee", meaning: "A share of your costs, shown to the client" },
];

interface ChargePickerProps {
  kind: ChargeKind;
  values: Record<ChargeKind, string>;
  onKindChange: (kind: ChargeKind) => void;
  onValueChange: (text: string) => void;
  error?: string;
}

/** Three ways to charge. Only the chosen one has a value to fill in. */
export function ChargePicker({ kind, values, onKindChange, onValueChange, error }: ChargePickerProps) {
  const noteId = useId();
  const valueId = useId();
  return (
    <fieldset aria-describedby={noteId}>
      <legend className="font-narrow text-title leading-[1.1] font-bold">How you charge</legend>
      <p id={noteId} className="mt-1 mb-3">
        Used for new events. Events you already have keep their charge.
      </p>
      <div className="border-t-2 border-ink">
        {KINDS.map((option) => {
          const chosen = option.kind === kind;
          return (
            <div key={option.kind} className="border-b border-rule">
              <div className="flex min-h-[72px] items-center justify-between gap-4">
                <label className="group flex flex-1 cursor-pointer items-start gap-3 self-stretch py-3">
                  <input
                    type="radio"
                    name="charge_kind"
                    value={option.kind}
                    checked={chosen}
                    onChange={() => onKindChange(option.kind)}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="mt-px size-5 shrink-0 rounded-full border border-edge bg-paper outline-offset-2 group-hover:border-ink peer-checked:border-6 peer-checked:border-ink peer-focus-visible:outline-3 peer-focus-visible:outline-ink"
                  />
                  <span>
                    <span className="block font-bold">{option.name}</span>
                    <span className="text-pencil">{option.meaning}</span>
                  </span>
                </label>
                {chosen && (
                  <ValueInput
                    {...describeControl(valueId, { label: option.name, error })}
                    name="charge_value"
                    aria-label={option.kind === "flat_fee" ? option.name : `${option.name}, percent`}
                    percent={option.kind !== "flat_fee"}
                    value={values[option.kind]}
                    onChange={onValueChange}
                  />
                )}
              </div>
              {chosen && error && (
                <p id={`${valueId}-error`} className="pb-3 text-right font-bold text-late">{error}</p>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
