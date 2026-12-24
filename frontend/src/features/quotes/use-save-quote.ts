"use client";

import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { eventKeys } from "@/features/events/event-queries";
import { apiFetch } from "@/lib/api";
import { hasCode } from "@/lib/api-error";
import { eventUrl, quoteKeys, quoteUrl, type QuoteBody, type VendorQuote } from "./quote-api";
import { draftOf, hasUnclearCurrency, sameValues } from "./quote-draft";

interface SaveQuoteOptions {
  eventId: string;
  /** Null for a new one. */
  quote: VendorQuote | null;
  documentId: string | null;
  /** The workspace's currency. */
  own: string;
  /** Names this new quote, so that a second try cannot make a second quote. */
  requestId: string;
  /** `open` is false when the planner left while it was being saved, and must not be moved again. */
  onSaved: (quote: VendorQuote, open: boolean) => void;
  onRefused: (error: Error, open: boolean) => void;
}

interface Sending {
  body: QuoteBody;
  /** An earlier try may have been saved without a reply. */
  again: boolean;
}

/** Saves a quote. Trying again after a lost reply is safe, for a new quote and for a correction. */
export function useSaveQuote({ eventId, quote, documentId, own, requestId, onSaved, onRefused }: SaveQuoteOptions) {
  const client = useQueryClient();
  // State changes too late to stop the second press of a double click.
  const running = useRef(false);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function create({ body, again }: Sending): Promise<VendorQuote> {
    const saved = await apiFetch<VendorQuote>(`${eventUrl(eventId)}/vendor-quotes`, {
      method: "POST",
      body: { ...body, document_id: documentId, request_id: requestId },
      repeatable: true,
    });
    // The first try was saved after all, before the planner changed something.
    return again && !says(saved, body, own) ? correct(client, saved, body, own) : saved;
  }

  const mutation = useMutation({
    mutationFn: (sending: Sending) =>
      quote ? correct(client, quote, sending.body, own) : create(sending),
    onSuccess: (saved) => {
      onSaved(saved, open.current);
      client.setQueryData(quoteKeys.one(saved.id), saved);
      // The event too, as its price and the costs it asks for can change. The next page loads what
      // it needs, because this one is about to close. After leaving, that page is already open.
      void client.invalidateQueries({
        queryKey: eventKeys.all, refetchType: open.current ? "none" : "active",
      });
    },
    onError: (error) => {
      running.current = false;
      onRefused(error, open.current);
    },
  });

  return {
    error: mutation.error,
    /** Stays busy after success, until the next page has opened. */
    busy: mutation.isPending || mutation.isSuccess,
    clearError: mutation.isError ? mutation.reset : () => {},
    save(sending: Sending) {
      if (running.current) return;
      running.current = true;
      mutation.mutate(sending);
    },
  };
}

async function correct(
  client: QueryClient, seen: VendorQuote, body: QuoteBody, own: string,
): Promise<VendorQuote> {
  const put = ({ id, version }: VendorQuote) =>
    apiFetch<VendorQuote>(quoteUrl(id), {
      method: "PUT",
      body: version === undefined ? body : { ...body, version },
      repeatable: true,
    });
  try {
    return await put(seen);
  } catch (error) {
    if (!hasCode(error, "quote_changed")) throw error;
    const newest = await apiFetch<VendorQuote>(quoteUrl(seen.id)).catch(() => {
      throw error;
    });
    // It was this planner's own change, and only the reply was lost.
    if (says(newest, body, own)) return newest;
    // Saved again elsewhere without another value, so there is nothing to decide about.
    if (sameValues(draftOf(newest, own), draftOf(seen, own))) return put(newest);
    client.setQueryData(quoteKeys.one(newest.id), newest);
    throw error;
  }
}

/** Whether the saved quote holds everything that was sent. The API tidies spaces. */
function says(quote: VendorQuote, body: QuoteBody, own: string): boolean {
  const plain = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
  const valuesOf = (from: VendorQuote | QuoteBody) =>
    [
      from.vendor_name, from.total, from.tax_included, from.tax_amount, from.deposit, from.expires_on,
      from.terms, from.notes,
      ...(from.items ?? []).flatMap((item) => [item.description, item.category, item.service, item.amount]),
    ].map(plain);
  return (
    (!body.confirm || quote.status === "confirmed") &&
    (!body.currency || (body.currency === quote.currency && !hasUnclearCurrency(quote, own))) &&
    JSON.stringify(valuesOf(quote)) === JSON.stringify(valuesOf(body))
  );
}
