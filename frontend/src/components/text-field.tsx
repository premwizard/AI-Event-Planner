"use client";

import { useId, type ComponentProps } from "react";
import { classNames } from "@/lib/class-names";
import { CONTROL, describeControl, FieldFrame, type FieldProps } from "./field";

type TextFieldProps = FieldProps & Omit<ComponentProps<"input">, "id">;

export function TextField({ label, hideLabel, hint, error, className, ...input }: TextFieldProps) {
  const id = useId();
  const field = { label, hideLabel, hint, error };
  return (
    <FieldFrame id={id} {...field}>
      <input
        type="text"
        {...input}
        {...describeControl(id, field, input["aria-describedby"])}
        className={classNames(CONTROL, className)}
      />
    </FieldFrame>
  );
}
