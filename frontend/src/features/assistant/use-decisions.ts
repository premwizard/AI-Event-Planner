"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch } from "@/lib/api";
import { ApiError, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { assistantKeys, showProposal, type Proposal } from "./assistant-api";
import { withoutEdit, type KeptWork } from "./kept-work";

type Action = "approve" | "reject";

export interface Decision {
  /** On its way to the API. */
  doing: Action | null;
  error: unknown;
}

/** Kept here and not in a card, so that closing the panel does not forget what is on its way. */
export function useDecisions(eventId: string, { change }: KeptWork) {
  const client = useQueryClient();
  const [states, setStates] = useState<Record<string, Decision>>({});
  const [last, setLast] = useState<string | null>(null);
  const running = useRef(new Set<string>());

  const { mutateAsync: save } = useMutation({
    mutationFn: ({ proposal, action, content }: Choice) =>
      apiFetch<Proposal>(`/proposals/${encodeURIComponent(proposal.id)}/${action}`, {
        method: "POST",
        body: action === "approve" ? { content, quote_version: proposal.quote_version } : undefined,
        // The same decision twice is one decision.
        repeatable: true,
      }),
  });

  async function decide(choice: Choice) {
    const { id } = choice.proposal;
    if (running.current.has(id)) return;
    running.current.add(id);
    setStates((old) => ({ ...old, [id]: { doing: choice.action, error: null } }));
    let error: unknown = null;
    try {
      const decided = await save(choice);
      setLast(id);
      await showProposal(client, eventId, decided);
      change(({ edits }) => ({ edits: withoutEdit(edits, id) }));
      // A task, a price or a chosen vendor changed. Discarding changes only the panel.
      reload(choice.action === "approve");
    } catch (reason) {
      error = reason;
      // Decided or changed elsewhere, or saved without a reply: show how it is now.
      const outdated = reason instanceof ApiError && [0, 404, 409].includes(reason.status);
      if (outdated) reload(true);
    }
    running.current.delete(id);
    setStates((old) => ({ ...old, [id]: { doing: null, error } }));
  }

  function reload(everything: boolean) {
    const queryKey = everything ? eventKeys.all : assistantKeys.ofEvent(eventId);
    void client.invalidateQueries({ queryKey });
  }

  return { states, last, decide: (choice: Choice) => void decide(choice) };
}

export interface Choice {
  proposal: Proposal;
  action: Action;
  /** Exactly what is on the screen. */
  content: Proposal["content"];
}

export type Decisions = ReturnType<typeof useDecisions>;

export function decisionProblem(error: unknown): string | null {
  if (!error || isRedirecting(error)) return null;
  // Without a reply nobody knows, so nothing is claimed.
  const unsure = error instanceof ApiError && error.status === 0;
  return unsure ? messageFor(error) : `Not saved. ${messageFor(error)}`;
}
