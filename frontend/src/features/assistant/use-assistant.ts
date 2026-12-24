"use client";

import { useEffect, useState } from "react";
import { useAssistantQuery, useSearch } from "./assistant-api";
import { useKeptWork } from "./kept-work";
import { useDecisions } from "./use-decisions";
import { useQuestion } from "./use-question";
import { waitingWords } from "./wording";

/** Long enough to be read out, then gone, so that nobody finds the answer on the page twice. */
const SAID_MS = 10_000;

/** Lives with the event page and not with the panel, which comes and goes on narrow screens. */
export function useAssistant(eventId: string, closed: boolean) {
  const query = useAssistantQuery(eventId);
  const work = useKeptWork(eventId);
  const [said, say] = useState("");
  const question = useQuestion(eventId, query.data?.runs, work, say);
  const decisions = useDecisions(eventId, work);
  const [searched, setSearched] = useState<string | null>(null);
  const search = useSearch(eventId, searched);

  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => say(""), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const { data } = query;
  return {
    eventId,
    closed,
    query,
    work,
    said,
    question,
    decisions,
    search: { words: searched, query: search, start: setSearched },
    waiting: closed ? null : waitingWords(data?.runs.flatMap((run) => run.proposals) ?? []),
    // A closed event without questions has nothing to show, and none can be asked.
    hidden: closed && !query.error && !data?.runs.length,
  };
}

export type AssistantState = ReturnType<typeof useAssistant>;
