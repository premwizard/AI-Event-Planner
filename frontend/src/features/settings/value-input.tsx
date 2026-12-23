"use client";

import type { ComponentProps } from "react";
import { CONTROL } from "@/components/field";
import { classNames } from "@/lib/class-names";

interface ValueInputProps extends Omit<ComponentProps<"input">, "type" | "onChange"> {
  onChange: (text: string) => void;
  percent?: boolean;
}

/** One narrow, right-aligned control for every number on this screen, so they share an edge. */
export function ValueInput({ percent = false, onChange, className, ...input }: ValueInputProps) {
  return (
    <span className="relative block w-[132px] shrink-0">
      <input
        inputMode="decimal"
        autoComplete="off"
        {...input}
        type="text"
        onChange={(event) => onChange(event.target.value)}
        className={classNames(CONTROL, "text-right font-bold", percent && "pr-8", className)}
      />
      {percent && (
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 pt-0.5">
          %
        </span>
      )}
    </span>
  );
}
