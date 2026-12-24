"use client";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { mayHaveSaved } from "@/lib/api-error";
import type { EventRecord } from "@/features/event-workspace/event-api";

export type PastEvent = Schemas["PastEventOut"];
export type PastEventBody = Schemas["PastEventIn"];

export interface SkippedRow {
  row: number;
  name: string;
  event_date: string;
}
export type ImportResult = Schemas["ImportResult"] & { skipped?: SkippedRow[] };

/** A full file over a slow phone connection takes far longer than other requests. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** Every past-event cache address starts with this. Completing an event refreshes it too. */
export const PAST_EVENTS_KEY = ["past-events"] as const;
export const PAST_EVENTS_PATH = "/past-events";

export function usePastEvents() {
  return useInfiniteQuery({
    queryKey: [...PAST_EVENTS_KEY, "list"],
    queryFn: ({ pageParam, signal }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return apiFetch<Schemas["Page_PastEventOut_"]>(`/past-events?limit=50${cursor}`, { signal });
    },
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor,
  });
}

/** Under eventKeys.all, so cancelling an event refreshes it. */
const CANCELLED_KEY = [...eventKeys.all, "cancelled"] as const;

export function useCancelledEvents() {
  return useInfiniteQuery({
    queryKey: CANCELLED_KEY,
    queryFn: ({ pageParam, signal }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      return apiFetch<Schemas["Page_EventOut_"]>(`/events?stage=cancelled&limit=50${cursor}`, { signal });
    },
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor,
  });
}

/** Suggested prices are worked out from past events, so prices are refreshed as well. */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: PAST_EVENTS_KEY });
    void client.invalidateQueries({ queryKey: eventKeys.all });
  };
}

export function useAddPastEvent() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: PastEventBody) =>
      apiFetch<PastEvent>("/past-events", { method: "POST", body }),
    onSuccess: refresh,
    // The planner is asked to check the list, so it must not come from memory.
    onError: (error) => mayHaveSaved(error) && refresh(),
  });
}

export function useCorrectPastEvent(id: string) {
  const client = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: PastEventBody) =>
      apiFetch<PastEvent>(`/past-events/${id}`, { method: "PUT", body }),
    onSuccess: (saved) => {
      client.setQueryData<EventRecord>(eventKeys.one(id), (event) => event && { ...event, ...saved });
      refresh();
    },
  });
}

export function useDeletePastEvent(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(`/past-events/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      // Its own page is still open for a moment. Loading it again would only say "not found".
      void client.cancelQueries({ queryKey: eventKeys.one(id) });
      void client.invalidateQueries({ queryKey: PAST_EVENTS_KEY });
      // The planner goes to this list next, where the deleted event must not show for a moment.
      client.removeQueries({ queryKey: CANCELLED_KEY });
      void client.invalidateQueries({ queryKey: eventKeys.all, refetchType: "none" });
    },
  });
}

export function useImportPastEvents() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      // Copied first: a file edited after it was chosen would fail while it is being sent.
      body.append("file", new Blob([await readFile(file)], { type: "text/csv" }), file.name);
      const options = { method: "POST", body, timeoutMs: UPLOAD_TIMEOUT_MS } as const;
      // The API leaves out events it already has.
      return apiFetch<ImportResult>("/past-events/import", { ...options, repeatable: true });
    },
    onSuccess: refresh,
  });
}

/** The file on disk is no longer the one that was chosen, or cannot be opened. */
export class UnreadableFile extends Error {}

async function readFile(file: File): Promise<ArrayBuffer> {
  try {
    return await file.arrayBuffer();
  } catch {
    throw new UnreadableFile();
  }
}
