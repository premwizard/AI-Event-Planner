"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { hasCode, mayHaveSaved } from "@/lib/api-error";
import type { Stage } from "@/lib/event-names";

export type EventRecord = Schemas["EventDetail"];
export type Price = Schemas["PriceOut"];

export function useEventQuery(eventId: string) {
  return useQuery({
    queryKey: eventKeys.one(eventId),
    queryFn: ({ signal }) =>
      apiFetch<EventRecord>(`/events/${encodeURIComponent(eventId)}`, { signal }),
  });
}

export function usePriceQuery(eventId: string) {
  return useQuery({
    queryKey: eventKeys.price(eventId),
    queryFn: ({ signal }) => apiFetch<Price>(`/events/${eventId}/price`, { signal }),
  });
}

/** Shows the saved event at once and refreshes everything that is worked out from it. */
function useEventChanged(eventId: string) {
  const client = useQueryClient();
  return {
    saved: (event: EventRecord) => {
      client.setQueryData(eventKeys.one(eventId), event);
      void client.invalidateQueries({ queryKey: eventKeys.all });
    },
    refused: (error: unknown) => {
      // Closed in another tab, or saved without a reply. Loading it again shows it as it is now.
      if (hasCode(error, "event_closed") || mayHaveSaved(error)) {
        void client.invalidateQueries({ queryKey: eventKeys.all });
      }
    },
  };
}

export function useMoveStage(eventId: string) {
  const { saved, refused } = useEventChanged(eventId);
  return useMutation({
    mutationFn: (stage: Stage) =>
      apiFetch<Schemas["StageResult"]>(`/events/${eventId}/stage`, { method: "POST", body: { stage } }),
    onSuccess: ({ event }) => saved(event),
    onError: refused,
  });
}

export function useEditEvent(eventId: string) {
  const { saved, refused } = useEventChanged(eventId);
  return useMutation({
    mutationFn: (body: Schemas["EventUpdate"]) =>
      apiFetch<EventRecord>(`/events/${eventId}`, { method: "PATCH", body }),
    onSuccess: saved,
    onError: refused,
  });
}

/** `onCompleted` runs before the event changes, because the form closes with it. */
export function useCompleteEvent(eventId: string, onCompleted: () => void) {
  const client = useQueryClient();
  const { saved, refused } = useEventChanged(eventId);
  return useMutation({
    mutationFn: (body: Schemas["EventCompletion"]) =>
      apiFetch<EventRecord>(`/events/${eventId}/complete`, { method: "POST", body }),
    onSuccess: (event) => {
      onCompleted();
      saved(event);
      void client.invalidateQueries({ queryKey: ["past-events"] });
    },
    onError: refused,
  });
}
