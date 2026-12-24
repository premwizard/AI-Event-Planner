"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { documentTextPath } from "@/features/documents/document-api";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";

export type Assistant = Schemas["AssistantOut"];
export type Run = Schemas["RunOut"];
export type Source = Schemas["SourceOut"];
export type Proposal = Schemas["ProposalOut"];
export type TaskContent = Schemas["TaskContent"];
export type MessageContent = Schemas["MessageContent"];
export type QuoteContent = Schemas["QuoteContent"];

/** Under the event's own key, so whatever changes the event also refreshes its suggestions. */
export const assistantKeys = {
  ofEvent: (eventId: string) => [...eventKeys.one(eventId), "assistant"] as const,
  search: (eventId: string, words: string) => [...eventKeys.one(eventId), "search", words] as const,
};

export const assistantUrl = (eventId: string) => `/events/${encodeURIComponent(eventId)}/assistant`;

/** How often to look at an answer that is being written somewhere else, such as in another tab. */
const LOOK_AGAIN_MS = 5_000;

export function useAssistantQuery(eventId: string) {
  return useQuery({
    queryKey: assistantKeys.ofEvent(eventId),
    queryFn: ({ signal }) => apiFetch<Assistant>(assistantUrl(eventId), { signal }),
    // Coming back to the page must show what was answered meanwhile.
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.data?.runs.some((run) => run.status === "running") ? LOOK_AGAIN_MS : false,
  });
}

/** The passages that match, for a workspace without an AI key. Null asks nothing. */
export function useSearch(eventId: string, words: string | null) {
  return useQuery({
    queryKey: assistantKeys.search(eventId, words ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<Schemas["SearchOut"]>(
        `/events/${encodeURIComponent(eventId)}/search?${new URLSearchParams({ q: words ?? "" })}`,
        { signal },
      ),
    enabled: words !== null,
  });
}

function changeRuns(client: QueryClient, eventId: string, change: (runs: Run[]) => Run[]) {
  client.setQueryData<Assistant>(
    assistantKeys.ofEvent(eventId),
    (old) => old && { ...old, runs: change(old.runs) },
  );
}

/** A list that is still on its way is older than this and would undo it. */
export async function showRun(client: QueryClient, eventId: string, run: Run) {
  await client.cancelQueries({ queryKey: assistantKeys.ofEvent(eventId) });
  changeRuns(client, eventId, (runs) => [...runs.filter((one) => one.id !== run.id), run]);
}

export async function showProposal(client: QueryClient, eventId: string, proposal: Proposal) {
  await client.cancelQueries({ queryKey: assistantKeys.ofEvent(eventId) });
  changeRuns(client, eventId, (runs) =>
    runs.map((run) => ({
      ...run,
      proposals: run.proposals.map((one) => (one.id === proposal.id ? proposal : one)),
    })),
  );
}

/** The words go after the "#", which browsers never send to a server. */
export function sourcePath(eventId: string, { document_id: id, page, quote }: Source): string {
  return `${documentTextPath(eventId, id)}#${new URLSearchParams({ page: String(page), words: quote })}`;
}
