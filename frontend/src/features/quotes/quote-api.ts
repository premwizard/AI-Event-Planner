"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKeys, eventPath } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { ApiError, mayHaveSaved } from "@/lib/api-error";
import type { Category } from "@/lib/event-names";

export type VendorQuote = Schemas["VendorQuoteOut"];
export type QuoteSummary = Schemas["VendorQuoteSummary"];
export type QuoteBody = Schemas["VendorQuoteIn"];
export type Comparison = Schemas["QuoteComparison"];
export type ComparedQuote = Schemas["ComparedQuote"];
export type Problem = Schemas["ProblemOut"];

/** All under eventKeys.all, because a chosen quote changes the event's price. */
export const quoteKeys = {
  ofEvent: (eventId: string) => [...eventKeys.one(eventId), "vendor-quotes"] as const,
  one: (quoteId: string) => [...eventKeys.all, "vendor-quote", quoteId] as const,
  comparisons: (eventId: string) => [...eventKeys.one(eventId), "comparison"] as const,
  comparison: (eventId: string, category: Category) =>
    [...quoteKeys.comparisons(eventId), category] as const,
};

export const quotesPath = (eventId: string, category?: Category) =>
  `${eventPath(eventId)}/quotes${category ? `?category=${category}` : ""}`;
export const newQuotePath = (eventId: string) => `${eventPath(eventId)}/quotes/new`;
export const typeQuotePath = (eventId: string) => `${eventPath(eventId)}/quotes/type`;
export const quotePath = (eventId: string, quoteId: string) =>
  `${eventPath(eventId)}/quotes/${quoteId}`;

// Ids come from the address bar, so they are encoded and cannot reach another part of the API.
export const quoteUrl = (quoteId: string) => `/vendor-quotes/${encodeURIComponent(quoteId)}`;
export const eventUrl = (eventId: string) => `/events/${encodeURIComponent(eventId)}`;

export function useQuote(quoteId: string) {
  return useQuery({
    queryKey: quoteKeys.one(quoteId),
    queryFn: ({ signal }) => apiFetch<VendorQuote>(quoteUrl(quoteId), { signal }),
  });
}

/** The newest hundred, which is also the most an event can have. */
export function useQuotes(eventId: string) {
  return useQuery({
    queryKey: quoteKeys.ofEvent(eventId),
    queryFn: ({ signal }) =>
      apiFetch<Schemas["Page_VendorQuoteSummary_"]>(
        `${eventUrl(eventId)}/vendor-quotes?limit=100`,
        { signal },
      ),
  });
}

export function useComparison(eventId: string, category: Category) {
  return useQuery({
    queryKey: quoteKeys.comparison(eventId, category),
    queryFn: ({ signal }) =>
      apiFetch<Comparison>(`${eventUrl(eventId)}/quote-comparison?category=${category}`, { signal }),
  });
}

/** Everything about the event is loaded again: its price, its lists and its comparisons. */
function useQuoteChanged() {
  const client = useQueryClient();
  return (quote?: VendorQuote) => {
    if (quote) client.setQueryData(quoteKeys.one(quote.id), quote);
    return client.invalidateQueries({ queryKey: eventKeys.all });
  };
}

export function useSelectQuote() {
  const client = useQueryClient();
  const changed = useQuoteChanged();
  return useMutation({
    mutationFn: ({ id, selected }: { id: string; selected: boolean }) =>
      apiFetch<VendorQuote>(`${quoteUrl(id)}/selected`, { method: "PUT", body: { selected } }),
    // Waited for, so the choice stays pending until the new price is here.
    onSuccess: (quote) => {
      // At once, so that the tick also stays when the comparison does not load again.
      client.setQueriesData<Comparison>(
        { queryKey: quoteKeys.comparisons(quote.event_id) },
        (old) => old && {
          ...old,
          quotes: old.quotes.map((one) => (one.id === quote.id ? { ...one, selected: quote.selected } : one)),
        },
      );
      return changed(quote);
    },
    onError: (error) => {
      // Saved without a reply, or refused for something this page does not show yet.
      const outdated = error instanceof ApiError && [404, 409].includes(error.status);
      if (outdated || mayHaveSaved(error)) return changed();
    },
  });
}

export function useDeleteQuote(quoteId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(quoteUrl(quoteId), { method: "DELETE" }),
    onSuccess: () => {
      // Its own page is still open for a moment. Loading it again would only say "not found".
      void client.cancelQueries({ queryKey: quoteKeys.one(quoteId) });
      void client.invalidateQueries({ queryKey: eventKeys.all, refetchType: "none" });
    },
  });
}
