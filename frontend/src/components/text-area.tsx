"use client";

import { useId, type ComponentProps } from "react";
import { classNames } from "@/lib/class-names";
import { CONTROL, describeControl, FieldFrame, type FieldProps } from "./field";

type TextAreaProps = FieldProps & Omit<ComponentProps<"textarea">, "id">;

export function TextArea({ label, hideLabel, hint, error, className, ...input }: TextAreaProps) {
  const id = useId();
  const field = { label, hideLabel, hint, error };
  return (
    <FieldFrame id={id} {...field}>
      <textarea
        {...input}
        {...describeControl(id, field, input["aria-describedby"])}
        className={classNames(CONTROL, "min-h-[66px] resize-y py-2", className)}
      />
    </FieldFrame>
  );
}
