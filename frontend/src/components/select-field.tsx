"use client";

import { useId, type ComponentProps } from "react";
import { classNames } from "@/lib/class-names";
import { CONTROL, describeControl, FieldFrame, type FieldProps } from "./field";

export interface SelectOption {
  value: string;
  label: string;
  /** Options that follow each other with the same group stand under its name. */
  group?: string;
}

interface SelectFieldProps extends FieldProps, Omit<ComponentProps<"select">, "id" | "children"> {
  options: SelectOption[];
  /** Shown while nothing is chosen. The value is then "". */
  placeholder?: string;
}

/** A real select: phones show their own picker, and typing jumps to an option. */
export function SelectField({
  label,
  hideLabel,
  hint,
  error,
  options,
  placeholder,
  className,
  ...select
}: SelectFieldProps) {
  const id = useId();
  const field = { label, hideLabel, hint, error };
  return (
    <FieldFrame id={id} {...field}>
      <span className="relative block">
        <select
          {...select}
          {...describeControl(id, field, select["aria-describedby"])}
          className={classNames(CONTROL, "appearance-none truncate pr-9", className)}
        >
          {placeholder && (
            <option value="" disabled hidden>
              {placeholder}
            </option>
          )}
          {inGroups(options).map(({ group, options: some }) =>
            group ? (
              <optgroup key={group} label={group}>{some.map(toOption)}</optgroup>
            ) : (
              some.map(toOption)
            ),
          )}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-4 size-2 -translate-y-3/4 rotate-45 border-r-2 border-b-2 border-ink"
        />
      </span>
    </FieldFrame>
  );
}

const toOption = ({ value, label }: SelectOption) => (
  <option key={value} value={value}>{label}</option>
);

function inGroups(options: SelectOption[]) {
  const groups: { group: string | undefined; options: SelectOption[] }[] = [];
  for (const option of options) {
    const last = groups.at(-1);
    if (last && last.group === option.group) last.options.push(option);
    else groups.push({ group: option.group, options: [option] });
  }
  return groups;
}
