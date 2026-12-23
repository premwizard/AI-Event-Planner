"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { fieldMessage, messageFor } from "@/lib/api-error";
import { EVENT_TYPE_NAMES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useToday } from "@/lib/use-today";
import { CategoryPicker } from "./category-picker";
import {
  checkDraft,
  draftFrom,
  EVENT_FIELDS,
  FIRST_DAY,
  isUsableDay,
  LAST_DAY,
  NAME_LIMIT,
  type EventDetails,
  type EventDraft,
  type EventField,
} from "./event-details";

const TYPE_OPTIONS = Object.entries(EVENT_TYPE_NAMES).map(([value, label]) => ({ value, label }));

interface EventFormProps {
  /** What the form starts with. Later changes to it do not replace what was typed. */
  initial?: Partial<EventDetails>;
  /** Called only with details that pass the form's own checks. */
  onSubmit: (details: EventDetails) => void;
  /** The error of the last save. Messages about a field appear on that field. */
  error?: unknown;
  /** Such as "Add event". */
  submitLabel: string;
  /** What is happening while the event is saved, such as "Saving". */
  busy?: string | false;
  /** Beside the submit button, such as a way out of editing. */
  otherAction?: ReactNode;
  /** Told about every change, for a page that shows the event while it is typed. */
  onDraftChange?: (draft: EventDraft) => void;
}

/** The details every event has. Used for a new event and for editing one. */
export function EventForm({
  initial,
  onSubmit,
  error,
  submitLabel,
  busy = false,
  otherAction,
  onDraftChange,
}: EventFormProps) {
  const today = useToday();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => draftFrom(initial));
  const [checked, setChecked] = useState(false);
  // A refusal stops applying to a field as soon as that field is changed.
  const [changed, setChanged] = useState<ReadonlySet<EventField>>(new Set());

  const { problems } = checkDraft(draft);
  function problemWith(field: EventField): string | undefined {
    const refused = changed.has(field) ? undefined : fieldMessage(error, field);
    return (checked ? problems[field] : undefined) ?? refused;
  }

  function change(values: Partial<EventDraft>) {
    const next = { ...draft, ...values };
    setDraft(next);
    setChanged(new Set([...changed, ...(Object.keys(values) as EventField[])]));
    onDraftChange?.(next);
  }

  function focusField(field: EventField | undefined) {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  }

  useEffect(() => {
    focusField(EVENT_FIELDS.find((field) => fieldMessage(error, field)));
  }, [error]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    const result = checkDraft(draft);
    if (!result.details) return focusField(EVENT_FIELDS.find((field) => result.problems[field]));
    setChanged(new Set());
    onSubmit(result.details);
  }

  // Compared as text, which works because both are year first.
  const passed = today !== null && isUsableDay(draft.event_date) && draft.event_date < today;
  const onAField = EVENT_FIELDS.some((field) => fieldMessage(error, field));
  const showFormError = Boolean(error) && !busy && !onAField && !isRedirecting(error);

  return (
    <form ref={form} noValidate onSubmit={handleSubmit} className="space-y-4">
      <TextField
        label="Event name"
        name="name"
        autoComplete="off"
        maxLength={NAME_LIMIT}
        value={draft.name}
        onChange={(event) => change({ name: event.target.value })}
        error={problemWith("name")}
      />
      <TextField
        label="Client name"
        name="client_name"
        autoComplete="off"
        maxLength={NAME_LIMIT}
        value={draft.client_name}
        onChange={(event) => change({ client_name: event.target.value })}
        error={problemWith("client_name")}
      />
      <SelectField
        label="Type"
        name="event_type"
        options={TYPE_OPTIONS}
        placeholder="Choose"
        value={draft.event_type}
        onChange={(event) => change({ event_type: event.target.value as EventDraft["event_type"] })}
        error={problemWith("event_type")}
      />
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField
          label="Date"
          name="event_date"
          type="date"
          min={FIRST_DAY}
          max={LAST_DAY}
          value={draft.event_date}
          onChange={(event) => change({ event_date: event.target.value })}
          hint={passed && "This day has passed."}
          error={problemWith("event_date")}
        />
        <TextField
          label="Guests"
          name="guest_count"
          inputMode="numeric"
          autoComplete="off"
          value={draft.guest_count}
          onChange={(event) => change({ guest_count: event.target.value })}
          error={problemWith("guest_count")}
        />
      </div>
      <CategoryPicker
        legend="What it needs"
        name="needed_categories"
        chosen={draft.needed_categories}
        onChange={(chosen) => change({ needed_categories: chosen })}
        error={problemWith("needed_categories")}
      />
      {showFormError && <p role="alert" className="font-bold text-late">{messageFor(error)}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
        <Button type="submit" look="go" busy={busy}>{submitLabel}</Button>
        {otherAction}
      </div>
    </form>
  );
}
