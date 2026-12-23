import type { ReactNode } from "react";
import { classNames } from "@/lib/class-names";

/** Shared by every field, so all controls have one outline, height and error look. */
export const CONTROL =
  "block min-h-target w-full rounded-corner border border-edge bg-paper px-3 pt-0.5 hover:border-ink " +
  "aria-invalid:border-2 aria-invalid:border-late";

export interface FieldProps {
  label: string;
  /** Use when the surroundings already name the field. Screen readers still hear the label. */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string;
}

interface FieldFrameProps extends FieldProps {
  id: string;
  children: ReactNode;
}

export function FieldFrame({ id, label, hideLabel, hint, error, children }: FieldFrameProps) {
  return (
    <div>
      <label htmlFor={id} className={classNames("mb-1 block font-bold", hideLabel && "sr-only")}>
        {label}
      </label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-pencil">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1 font-bold text-late">{error}</p>}
    </div>
  );
}

/** Ties the hint and the error to the control, after anything the screen already ties to it. */
export function describeControl(id: string, field: FieldProps, describedBy?: string) {
  const ids = [describedBy, field.hint && `${id}-hint`, field.error && `${id}-error`];
  return {
    id,
    "aria-invalid": field.error ? true : undefined,
    "aria-describedby": ids.filter(Boolean).join(" ") || undefined,
  };
}
