"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface CheckedFormProps {
  /** Runs instead of the browser's own submit. */
  onSubmit: () => void;
  /** Add one each time a submit is stopped because a field needs attention. */
  attempt: number;
  /** The error of the request itself, or null. The server can object to a field too. */
  serverError?: unknown;
  /**
   * For a form that is part of the HTML from the server. Gets what was typed before the scripts
   * loaded, which React does not notice by itself.
   */
  onTypedEarly?: (typed: FormData) => void;
  /** The space between fields, for a form that is not a plain stack. */
  className?: string;
  children: ReactNode;
}

/**
 * Takes the planner to the first field with an error, once that error is on the page. Moving
 * earlier would make a screen reader read the field without it.
 */
export function CheckedForm({
  onSubmit,
  attempt,
  serverError,
  onTypedEarly,
  className = "space-y-4",
  children,
}: CheckedFormProps) {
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

  const typedEarly = useRef(onTypedEarly);
  useEffect(() => {
    if (form.current) typedEarly.current?.(new FormData(form.current));
  }, []);

  return (
    <form
      ref={form}
      // Never used once the scripts run. Without it, an early submit would put every field,
      // passwords included, in the address bar.
      method="post"
      noValidate
      className={className}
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
