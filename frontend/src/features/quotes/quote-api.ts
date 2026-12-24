"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKeys, eventPath } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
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
  comparison: (eventId: string, category: Category) =>
    [...eventKeys.one(eventId), "comparison", category] as const,
};

export const quotesPath = (eventId: string, category?: Category) =>
  `${eventPath(eventId)}/quotes${category ? `?category=${category}` : ""}`;
export const newQuotePath = (eventId: string) => `${eventPath(eventId)}/quotes/new`;
export const typeQuotePath = (eventId: string) => `${eventPath(eventId)}/quotes/type`;
export const quotePath = (eventId: string, quoteId: string) =>
  `${eventPath(eventId)}/quotes/${quoteId}`;

// Ids come from the address bar, so they are encoded and cannot reach another part of the API.
const quoteUrl = (quoteId: string) => `/vendor-quotes/${encodeURIComponent(quoteId)}`;
const eventUrl = (eventId: string) => `/events/${encodeURIComponent(eventId)}`;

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

interface SaveQuote {
  eventId: string;
  /** Null for a new one. */
  quoteId: string | null;
  documentId: string | null;
}

export function useSaveQuote({ eventId, quoteId, documentId }: SaveQuote) {
  const changed = useQuoteChanged();
  return useMutation({
    mutationFn: (body: QuoteBody) =>
      quoteId
        ? apiFetch<VendorQuote>(quoteUrl(quoteId), { method: "PUT", body })
        : apiFetch<VendorQuote>(`${eventUrl(eventId)}/vendor-quotes`, {
            method: "POST",
            body: { ...body, document_id: documentId },
          }),
    onSuccess: (quote) => void changed(quote),
  });
}

export function useSelectQuote() {
  const changed = useQuoteChanged();
  return useMutation({
    mutationFn: ({ id, selected }: { id: string; selected: boolean }) =>
      apiFetch<VendorQuote>(`${quoteUrl(id)}/selected`, { method: "PUT", body: { selected } }),
    // Waited for, so the choice stays pending until the new price is here.
    onSuccess: changed,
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
