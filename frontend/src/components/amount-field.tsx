"use client";

import { useId, useState, type ComponentProps } from "react";
import { classNames } from "@/lib/class-names";
import { parseMoneyInput } from "@/lib/money";
import { useMoney } from "@/lib/use-money";
import { CONTROL, describeControl, FieldFrame, type FieldProps } from "./field";

/** ink: agreed or typed. pencil: an estimate. missing: a gap the planner has to fill. */
export type AmountCertainty = "ink" | "pencil" | "missing";

const LOOKS: Record<AmountCertainty, string> = {
  ink: "font-bold",
  pencil: "pencil",
  // Marked important because these replace what every other control looks like.
  missing: "border-2! border-dashed! border-ink! bg-mark!",
};

type InputProps = Omit<ComponentProps<"input">, "id" | "value" | "onChange" | "type">;

interface AmountFieldProps extends FieldProps, InputProps {
  /** The text in the field, as typed. */
  value: string;
  /** `amount` is ready to send to the API. It is null while the text is blank or unreadable. */
  onChange: (text: string, amount: string | null) => void;
  certainty?: AmountCertainty;
  /** Shown when the text cannot be read. Give another one for percentages. */
  example?: string;
  /** How the text is read. Give another one where a minus is allowed. */
  parse?: (text: string) => string | null;
}

export function AmountField({
  label,
  hideLabel,
  hint,
  error,
  value,
  onChange,
  certainty = "ink",
  example = "4,800",
  parse = parseMoneyInput,
  className,
  onFocus,
  onBlur,
  ...input
}: AmountFieldProps) {
  const id = useId();
  const { format } = useMoney();
  const [typing, setTyping] = useState(false);
  const amount = parse(value);
  // "1," is on its way to "1,700", so an amount is judged only once the planner moves on.
  const unreadable = !typing && value.trim() !== "" && amount === null;
  const problem = error ?? (unreadable ? `Enter an amount like ${example}` : undefined);
  const field = { label, hideLabel, hint, error: problem };

  return (
    <FieldFrame id={id} {...field}>
      <input
        inputMode="decimal"
        autoComplete="off"
        {...input}
        {...describeControl(id, field, input["aria-describedby"])}
        type="text"
        value={value}
        className={classNames(CONTROL, "min-h-[46px]! text-right text-[1.25rem]", LOOKS[certainty], className)}
        onChange={(event) => onChange(event.target.value, parse(event.target.value))}
        onFocus={(event) => {
          setTyping(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setTyping(false);
          const tidy = amount === null ? value : format(amount);
          // Reported only when it differs, so leaving a field never counts as typing in it.
          if (tidy !== value) onChange(tidy, amount);
          onBlur?.(event);
        }}
      />
    </FieldFrame>
  );
}
