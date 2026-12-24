import { queryOptions, useQuery } from "@tanstack/react-query";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { readAmount } from "./price-draft";

export type PriceOut = Schemas["PriceOut"];
export type PriceLineDetail = Schemas["PriceLineDetail"];
export type PriceUpdate = Schemas["PriceUpdate"];
export type ChargeKind = Schemas["ChargeKind"];
export type EventOut = Schemas["EventOut"];
export type QuoteSummary = Schemas["ClientQuoteSummary"];
export type QuotePage = Schemas["Page_ClientQuoteSummary_"];
export type QuotePrint = Schemas["ClientQuotePrint"];

/** All under eventKeys.all, so a change to the event also refreshes its price and quotes. */
export const priceKeys = {
  saved: eventKeys.price,
  preview: (eventId: string, body: string) =>
    [...eventKeys.one(eventId), "price-preview", body] as const,
  suggestions: (eventId: string) => [...eventKeys.one(eventId), "price-suggestions"] as const,
  quotes: (eventId: string) => [...eventKeys.one(eventId), "client-quotes"] as const,
  latestQuote: (eventId: string) => [...priceKeys.quotes(eventId), "latest"] as const,
  print: (quoteId: string) => ["client-quote-print", quoteId] as const,
};

/** The print reply does not say which event it belongs to, so the address carries the way back. */
export function printPath(quoteId: string, eventId: string): string {
  return `/quotes/${quoteId}/print?event=${eventId}`;
}

// The id comes from the address bar, so it is encoded and cannot reach another part of the API.
const eventUrl = (eventId: string) => `/events/${encodeURIComponent(eventId)}`;
const priceUrl = (eventId: string) => `${eventUrl(eventId)}/price`;
const quotesUrl = (eventId: string) => `${eventUrl(eventId)}/client-quotes`;

export const pricingApi = {
  event: (eventId: string, signal?: AbortSignal) =>
    apiFetch<EventOut>(eventUrl(eventId), { signal }),
  setNeeded: (eventId: string, needed: EventOut["needed_categories"]) =>
    apiFetch<EventOut>(eventUrl(eventId), {
      method: "PATCH",
      body: { needed_categories: needed },
    }),
  price: (eventId: string, signal?: AbortSignal) =>
    apiFetch<PriceOut>(priceUrl(eventId), { signal }),
  preview: (eventId: string, body: PriceUpdate, signal?: AbortSignal) =>
    apiFetch<PriceOut>(`${priceUrl(eventId)}/preview`, {
      method: "POST",
      body,
      signal,
      repeatable: true,
    }),
  save: (eventId: string, body: PriceUpdate) =>
    apiFetch<PriceOut>(priceUrl(eventId), { method: "PUT", body }),
  /** Refused with `price_changed` when the quote would no longer be for the expected total. */
  createQuote: (eventId: string, expectedTotal: string | null) =>
    apiFetch<QuoteSummary>(quotesUrl(eventId), {
      method: "POST",
      // useSaveQuote finds the quote whose reply was lost, so another try does not make two.
      repeatable: true,
      // Left out when the API could not read it. It then checks the price by its own rules.
      body: expectedTotal && readAmount(expectedTotal) ? { expected_total: expectedTotal } : {},
    }),
  quotes: (eventId: string, limit: number, cursor?: string | null, signal?: AbortSignal) => {
    const page = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    return apiFetch<QuotePage>(`${quotesUrl(eventId)}?limit=${limit}${page}`, { signal });
  },
  print: (quoteId: string, signal?: AbortSignal) =>
    apiFetch<QuotePrint>(`/client-quotes/${encodeURIComponent(quoteId)}/print`, { signal }),
};

export const eventQuery = (eventId: string) =>
  queryOptions({
    queryKey: eventKeys.one(eventId),
    queryFn: ({ signal }) => pricingApi.event(eventId, signal),
  });

export const priceQuery = (eventId: string) =>
  queryOptions({
    queryKey: priceKeys.saved(eventId),
    queryFn: ({ signal }) => pricingApi.price(eventId, signal),
    // Estimates also change with past events and settings, so opening the screen always checks.
    staleTime: 0,
  });

/** What the client was told last. `data` is null when there is no client quote yet. */
export function useLatestQuote(eventId: string) {
  return useQuery({
    queryKey: priceKeys.latestQuote(eventId),
    queryFn: async ({ signal }): Promise<QuoteSummary | null> =>
      (await pricingApi.quotes(eventId, 1, null, signal)).items[0] ?? null,
  });
}
