"use client";

import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import type { CostDraft, CostKey } from "./completion-draft";

interface CostRowProps {
  name: CostKey;
  label: string;
  fieldLabel: string;
  cost: CostDraft | undefined;
  problem?: string;
  onType: (text: string) => void;
  onConfirm: () => void;
  autoFocus?: boolean;
}

/** What it was for, a way to accept the suggestion, and the amount. */
export function CostRow(props: CostRowProps) {
  const { name, label, fieldLabel, cost, problem, onType, onConfirm, autoFocus } = props;
  const suggested = cost?.suggested ?? false;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_200px] items-start gap-x-4 border-b border-rule py-3 max-narrow:grid-cols-[minmax(0,1fr)_auto]">
      <span aria-hidden="true" className="pt-3 font-bold max-narrow:col-span-2 max-narrow:pt-0 max-narrow:pb-1">
        {label}
      </span>
      <span className="flex min-h-[46px] items-center max-narrow:order-last">
        {suggested && (
          <Button aria-label={`Confirm ${cost?.text} for ${label.toLowerCase()}`} onClick={onConfirm}>
            Confirm
          </Button>
        )}
      </span>
      <AmountField
        label={fieldLabel}
        hideLabel
        name={name}
        autoFocus={autoFocus}
        value={cost?.text ?? ""}
        onChange={onType}
        certainty={suggested ? "pencil" : "ink"}
        hint={suggested && <span className="sr-only">Suggestion, not confirmed</span>}
        error={problem}
      />
    </div>
  );
}
