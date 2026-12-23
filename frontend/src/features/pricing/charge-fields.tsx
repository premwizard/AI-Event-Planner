import type { Ref } from "react";
import { AmountField } from "@/components/amount-field";
import { SelectField } from "@/components/select-field";
import { useMoney } from "@/lib/use-money";
import { useWorkspace } from "@/lib/workspace";
import { chargeProblem, type Choices } from "./price-draft";
import type { ChargeKind, PriceOut } from "./pricing-queries";
import { formatRate } from "./wording";

const KINDS: { value: ChargeKind; label: string; field: string }[] = [
  { value: "markup", label: "Markup", field: "Markup, percent" },
  { value: "flat_fee", label: "Flat fee", field: "Flat fee" },
  { value: "percent_fee", label: "Fee", field: "Fee, percent" },
];
const nameOf = (kind: ChargeKind) => KINDS.find((one) => one.value === kind);

interface ChargeFieldsProps {
  choices: Choices;
  saved: PriceOut;
  readOnly: boolean;
  onChange: (changes: Pick<Choices, "kind" | "charge">) => void;
  inputRef: Ref<HTMLInputElement>;
}

export function ChargeFields({ choices, saved, readOnly, onChange, inputRef }: ChargeFieldsProps) {
  const workspace = useWorkspace();
  const { format } = useMoney();
  const { kind, charge } = choices;
  const isPercent = kind !== "flat_fee";

  if (readOnly) {
    const rate = isPercent ? ` ${formatRate(saved.charge_value)}%` : "";
    return <p className="text-lead font-bold">{nameOf(kind)?.label + rate}</p>;
  }

  function changeKind(next: ChargeKind) {
    onChange({ kind: next, charge: startingCharge(next) });
  }

  /** A percentage stays when both kinds use one. An amount is never carried over as a percentage. */
  function startingCharge(next: ChargeKind): string {
    if (isPercent && next !== "flat_fee") return charge;
    const known = [saved, workspace].find((one) => one.charge_kind === next);
    return known ? format(known.charge_value) : "";
  }

  return (
    <div className="flex w-max items-start gap-2">
      <SelectField
        label="Your charge"
        hideLabel
        className="min-h-[46px]! w-auto! font-bold"
        value={kind}
        options={KINDS}
        onChange={(event) => changeKind(event.target.value as ChargeKind)}
      />
      <div className={isPercent ? "w-24 max-aside:w-[76px]" : "w-[132px] max-aside:w-[112px]"}>
        <AmountField
          ref={inputRef}
          label={nameOf(kind)?.field ?? ""}
          hideLabel
          example={isPercent ? "20" : undefined}
          className="scroll-mb-48 max-aside:px-2!"
          value={charge}
          error={chargeProblem(choices)}
          certainty={charge.trim() === "" ? "missing" : "ink"}
          onChange={(text) => onChange({ kind, charge: text })}
        />
      </div>
      {isPercent && <span aria-hidden="true" className="pt-3">%</span>}
    </div>
  );
}
