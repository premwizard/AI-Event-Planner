"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface CheckedFormProps {
  /** Runs instead of the browser's own submit. */
  onSubmit: () => void;
  /** Add one each time a submit is stopped because a field needs attention. */
  attempt: number;
  /** The error of the request itself, or null. The server can object to a field too. */
  serverError?: unknown;
  children: ReactNode;
}

/**
 * Takes the planner to the first field with an error, once that error is on the page. Moving
 * earlier would make a screen reader read the field without it.
 */
export function CheckedForm({ onSubmit, attempt, serverError, children }: CheckedFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const spoken = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!spoken.current) return;
    spoken.current.textContent = "";
    if (!field) return;
    if (document.activeElement === field) {
      // Nothing moves, so nothing would be read out.
      spoken.current.textContent = document.getElementById(`${field.id}-error`)?.textContent ?? "";
    } else {
      field.focus();
    }
  }, [attempt, serverError]);

  return (
    <form
      ref={form}
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
      <p ref={spoken} aria-live="assertive" className="sr-only" />
    </form>
  );
}
