"use client";

import { useEffect, useRef, useState } from "react";
import { notifyManager, useMutation, useQueryClient } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { newId } from "@/features/quotes/new-id";
import { ApiError, hasCode, messageFor, networkError } from "@/lib/api-error";
import { apiStream } from "@/lib/api-stream";
import { isRedirecting } from "@/lib/query";
import { assistantKeys, assistantUrl, showRun, type Assistant, type Run } from "./assistant-api";
import type { Asked, KeptWork } from "./kept-work";
import { readEvent } from "./stream-events";
import { failureWords, heardWhenDone } from "./wording";

/** An answer while it is being written. */
export interface Writing {
  tool: string | null;
  /** Null until the server has said how many it searches. */
  documents: number | null;
  text: string;
}

const NOTHING_YET: Writing = { tool: null, documents: null, text: "" };

/** Sends questions, one at a time, and keeps each until its answer is among the stored runs. */
export function useQuestion(
  eventId: string,
  runs: Run[] | undefined,
  { asked, change }: KeptWork,
  say: (words: string) => void,
) {
  const client = useQueryClient();
  const [writing, setWriting] = useState<Writing | null>(null);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  // The same as asked.runId, for code that runs before the next render.
  const runIdNow = useRef<string | null>(null);
  // Leaving the page ends the request, and with it the work on the server.
  useEffect(() => () => request.current?.abort(), []);

  // Through useMutation, because an expired login is handled there.
  const { mutateAsync: listen } = useMutation({
    mutationFn: async ({ question, requestId, signal }: Asked & { signal: AbortSignal }) => {
      const body = { question, request_id: requestId };
      for await (const message of apiStream(`${assistantUrl(eventId)}/questions`, body, signal)) {
        const next = readEvent(message);
        if (next?.event === "started") {
          const { run_id: runId } = next.data;
          runIdNow.current = runId;
          change((old) => ({ asked: old.asked && { ...old.asked, runId } }));
        } else if (next?.event === "step") {
          // Text before a tool was only the model thinking aloud.
          setWriting({ ...next.data, text: "" });
        } else if (next?.event === "text") {
          const { text } = next.data;
          setWriting((old) => ({ ...(old ?? NOTHING_YET), text: (old?.text ?? "") + text }));
        } else if (next) {
          return next.data.run;
        }
      }
      // It stopped without an end, so what was shown of the answer cannot be trusted.
      throw networkError();
    },
  });

  async function send(next: Asked) {
    if (request.current) return;
    const { signal } = (request.current = new AbortController());
    change(() => ({ asked: next }));
    runIdNow.current = next.runId;
    setError(null);
    setWriting(NOTHING_YET);
    let failure: unknown = null;
    try {
      const run = await listen({ ...next, signal });
      await showRun(client, eventId, run);
      say(heardWhenDone(run));
    } catch (reason) {
      if (signal.aborted) return;
      failure = reason;
      // The server may have stored the answer, or refused for something not shown here yet.
      if (!isRedirecting(reason)) await reload(hasCode(reason, "event_closed"));
      if (signal.aborted) return;
      setError(reason);
      // Only the end of the connection was lost when the answer is there after all.
      const answer = client
        .getQueryData<Assistant>(assistantKeys.ofEvent(eventId))
        ?.runs.find((run) => isRunOf({ ...next, runId: runIdNow.current }, run));
      if (answer) say(heardWhenDone(answer));
      else if (!isRedirecting(reason)) say(questionProblem(reason));
    }
    // After the list, which React Query announces in the same way, so that nothing flickers.
    notifyManager.schedule(() => setWriting(null));
    request.current = null;
    if (failure) return;
    await reload();
    change((old) => ({ asked: old.asked?.requestId === next.requestId ? null : old.asked }));
  }

  function reload(everything = false) {
    const queryKey = everything ? eventKeys.all : assistantKeys.ofEvent(eventId);
    return client.invalidateQueries({ queryKey });
  }

  const known = () => runs?.map((run) => run.id) ?? [];
  const stored = asked && runs?.find((run) => isRunOf(asked, run));
  // While the answer is written here, the stored run is only a copy without the text.
  const here = asked && (!stored || (writing && stored.status === "running")) ? asked : null;

  return {
    /** The question to show below the stored ones, or null. */
    here,
    writing,
    error,
    busy: writing !== null,
    runs: (runs ?? []).filter((run) => !here || !isReplaced(run, here, writing !== null)),
    ask: (question: string) =>
      void send({ question, requestId: newId(), runId: null, known: known() }),
    askAgain: () => {
      if (!asked) return;
      // The server knows this id but has no answer to show for it.
      const used = hasCode(error, "question_repeated");
      void send(used ? { ...asked, requestId: newId(), runId: null } : asked);
    },
  };
}

export type QuestionState = ReturnType<typeof useQuestion>;

function isRunOf(asked: Asked, run: Run): boolean {
  if (asked.runId) return run.id === asked.runId;
  return run.question === asked.question && !asked.known.includes(run.id);
}

/** The next question removes failed ones on the server, unless they left a suggestion. */
function isReplaced(run: Run, here: Asked, writing: boolean): boolean {
  if (isRunOf(here, run)) return true;
  const removable = run.status === "failed" && run.proposals.length === 0;
  return removable && (writing || run.question === here.question);
}

export function questionProblem(error: unknown): string {
  if (error instanceof ApiError) return failureWords(error.code, error.message);
  // Left the page before the answer came.
  return error ? messageFor(error) : "This was not answered.";
}
