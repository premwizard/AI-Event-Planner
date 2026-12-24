"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { FIRST_DAY, NAME_LIMIT } from "@/features/events/event-details";
import { fieldMessage, messageFor } from "@/lib/api-error";
import { CATEGORIES, CATEGORY_NAMES, EVENT_TYPE_NAMES, type EventType } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useMoney } from "@/lib/use-money";
import { useToday } from "@/lib/use-today";
import type { PastEvent, PastEventBody } from "./past-event-api";
import {
  checkPastEvent,
  pastEventDraft,
  type PastEventDraft,
  type PastEventField,
} from "./past-event-draft";

const TYPE_OPTIONS = Object.entries(EVENT_TYPE_NAMES).map(([value, label]) => ({ value, label }));
const DETAILS = ["name", "event_type", "event_date", "guest_count"] as const;
/** In the order of the screen, so focus goes to the first problem. */
const FIELDS: PastEventField[] = [...DETAILS, ...CATEGORIES, "charged"];

/** The API's names for the two groups of amounts differ from the names of our fields. */
function apiField(field: PastEventField): string {
  if (field === "charged") return "charged_amount";
  return (CATEGORIES as string[]).includes(field) ? `costs.${field}` : field;
}

interface PastEventFormProps {
  /** The event being corrected. Left out for a new one. */
  event?: PastEvent;
  onSubmit: (body: PastEventBody) => void;
  error: unknown;
  busy: string | false;
  submitLabel: string;
  otherAction: ReactNode;
}

export function PastEventForm(props: PastEventFormProps) {
  const { event, onSubmit, error, busy, submitLabel, otherAction } = props;
  const today = useToday();
  const { format } = useMoney();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => pastEventDraft(event, format));
  const [checked, setChecked] = useState(false);

  const { problems } = checkPastEvent(draft, today);
  const problemWith = (field: PastEventField) =>
    (checked ? problems[field] : undefined) ?? fieldMessage(error, apiField(field));
  const change = (values: Partial<PastEventDraft>) => setDraft((now) => ({ ...now, ...values }));

  function focusField(field: PastEventField | undefined) {
    if (field) form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
  }
  useEffect(() => {
    focusField(FIELDS.find((field) => fieldMessage(error, apiField(field))));
  }, [error]);

  function handleSubmit(submitted: FormEvent) {
    submitted.preventDefault();
    if (busy) return;
    setChecked(true);
    const result = checkPastEvent(draft, today);
    if (result.body) return onSubmit(result.body);
    focusField(FIELDS.find((field) => result.problems[field]) ?? "venue");
  }

  const text = (field: "name" | "event_date" | "guest_count") => ({
    name: field,
    autoComplete: "off",
    value: draft[field],
    onChange: (typed: { target: { value: string } }) => change({ [field]: typed.target.value }),
    error: problemWith(field),
  });
  const costsProblem = problemWith("costs");
  const onAField = FIELDS.some((field) => fieldMessage(error, apiField(field))) || costsProblem;

  return (
    <form ref={form} method="post" noValidate onSubmit={handleSubmit} className="max-w-[34rem]">
      <div className="space-y-4">
        <TextField label="Event name" maxLength={NAME_LIMIT} {...text("name")} />
        <SelectField
          label="Type"
          name="event_type"
          options={TYPE_OPTIONS}
          placeholder="Choose"
          value={draft.event_type}
          onChange={(typed) => change({ event_type: typed.target.value as EventType })}
          error={problemWith("event_type")}
        />
        <div className="grid grid-cols-2 items-start gap-4">
          <TextField label="Date" type="date" min={FIRST_DAY} max={today ?? undefined} {...text("event_date")} />
          <TextField label="Guests" inputMode="numeric" {...text("guest_count")} />
        </div>
      </div>

      <fieldset className="mt-s6">
        <legend className="font-narrow text-title leading-[1.1] font-bold">What it cost</legend>
        <div className="mt-3 border-t-2 border-ink">
          {CATEGORIES.map((category) => (
            <AmountRow key={category} label={CATEGORY_NAMES[category]}>
              <AmountField
                label={`${CATEGORY_NAMES[category]} cost`}
                hideLabel
                name={category}
                value={draft.costs[category]}
                onChange={(typed) => change({ costs: { ...draft.costs, [category]: typed } })}
                error={problemWith(category)}
              />
            </AmountRow>
          ))}
        </div>
        {costsProblem && <p role="alert" className="mt-2 font-bold text-late">{costsProblem}</p>}
      </fieldset>
      <div className="mt-6 border-t-2 border-ink">
        <AmountRow label="Charged to the client">
          <AmountField
            label="Charged to the client"
            hideLabel
            name="charged"
            value={draft.charged}
            onChange={(typed) => change({ charged: typed })}
            error={problemWith("charged")}
          />
        </AmountRow>
      </div>

      {Boolean(error) && !busy && !onAField && !isRedirecting(error) && (
        <p role="alert" className="mt-3 font-bold text-late">{messageFor(error)}</p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" look="go" busy={busy}>{submitLabel}</Button>
        {otherAction}
      </div>
    </form>
  );
}

function AmountRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_200px] items-start gap-4 border-b border-rule py-2 max-narrow:grid-cols-[minmax(0,1fr)_160px]">
      <span aria-hidden="true" className="pt-3 font-bold">{label}</span>
      {children}
    </div>
  );
}
