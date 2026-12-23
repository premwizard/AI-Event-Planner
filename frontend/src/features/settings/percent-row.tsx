"use client";

import { useId } from "react";
import { describeControl } from "@/components/field";
import { ValueInput } from "./value-input";

interface PercentRowProps {
  label: string;
  hint: string;
  name: string;
  value: string;
  onChange: (text: string) => void;
  error?: string;
}

export function PercentRow({ label, hint, name, value, onChange, error }: PercentRowProps) {
  const id = useId();
  return (
    <div className="border-b border-rule py-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <label htmlFor={id} className="font-bold">{label}</label>
          <p id={`${id}-hint`} className="text-pencil">{hint}</p>
        </div>
        <ValueInput
          {...describeControl(id, { label, hint, error })}
          percent
          name={name}
          value={value}
          onChange={onChange}
        />
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-right font-bold text-late">{error}</p>}
    </div>
  );
}
