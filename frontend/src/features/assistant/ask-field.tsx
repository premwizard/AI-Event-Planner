"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";

interface AskFieldProps {
  /** False without an AI key. The same field then searches the documents. */
  ready: boolean;
  typed: string;
  onType: (typed: string) => void;
  /** An answer is being written. The next question can be typed meanwhile. */
  busy: boolean;
  onAsk: (question: string) => void;
}

const QUESTION_LIMIT = 1000;
const SEARCH_LIMIT = 300;
const SEARCH_MIN = 2;

export function AskField({ ready, typed, onType, busy, onAsk }: AskFieldProps) {
  const [tooShort, setTooShort] = useState(false);
  const label = ready ? "Ask about this event" : "Search the documents";

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const text = typed.trim();
    if (busy || !text) return;
    if (!ready && text.length < SEARCH_MIN) return setTooShort(true);
    onAsk(text);
    onType("");
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={handleSubmit}
      className="flex items-start gap-2 border-t border-rule px-6 py-4 max-aside:px-gutter"
    >
      <div className="max-w-[38rem] min-w-0 flex-1">
        <TextField
          label={label}
          hideLabel
          placeholder={label}
          autoComplete="off"
          enterKeyHint="send"
          className="placeholder:text-pencil placeholder:opacity-100"
          maxLength={ready ? QUESTION_LIMIT : SEARCH_LIMIT}
          value={typed}
          error={tooShort ? "Enter at least 2 letters" : undefined}
          onChange={(event) => {
            setTooShort(false);
            onType(event.target.value);
          }}
        />
      </div>
      <Button type="submit" aria-disabled={busy || undefined}>{ready ? "Ask" : "Search"}</Button>
    </form>
  );
}
