import { useRef, useState } from "react";
import { useSelectQuote } from "./quote-api";

type ByQuote<Value> = Record<string, Value>;

function without<Value>(entries: ByQuote<Value>, id: string): ByQuote<Value> {
  return Object.fromEntries(Object.entries(entries).filter(([key]) => key !== id));
}

export interface Choices {
  /** Choices on their way to the API, by quote. Shown at once, taken back when saving fails. */
  pending: ByQuote<boolean>;
  /** What went wrong, by quote, until that quote is tried again. */
  failed: ByQuote<unknown>;
  choose: (id: string, selected: boolean) => void;
}

/** Saves which vendors are chosen. Several quotes can be on their way at the same time. */
export function useChoices(): Choices {
  const { mutateAsync: save } = useSelectQuote();
  const [pending, setPending] = useState<ByQuote<boolean>>({});
  const [failed, setFailed] = useState<ByQuote<unknown>>({});
  // The planner's last word for each quote that is being saved.
  const wanted = useRef(new Map<string, boolean>());

  async function saveLastWord(id: string) {
    let sent: boolean | undefined;
    let error: unknown = null;
    // One request at a time for a quote, or an older choice could arrive last and win.
    while (sent !== wanted.current.get(id)) {
      const selected = wanted.current.get(id) ?? false;
      sent = selected;
      // Not mutate(), which forgets the first of two quick choices.
      error = await save({ id, selected }).then(() => null, (reason: unknown) => reason);
    }
    wanted.current.delete(id);
    setPending((now) => without(now, id));
    if (error) setFailed((now) => ({ ...now, [id]: error }));
  }

  function choose(id: string, selected: boolean) {
    const saving = wanted.current.has(id);
    wanted.current.set(id, selected);
    setPending((now) => ({ ...now, [id]: selected }));
    setFailed((now) => without(now, id));
    if (!saving) void saveLastWord(id);
  }

  return { pending, failed, choose };
}
