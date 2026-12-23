import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { eventKeys } from "@/features/events/event-queries";
import { ApiError, hasCode, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { savedKey, toUpdate } from "./price-draft";
import { priceKeys, pricingApi, printPath, type PriceOut } from "./pricing-queries";
import type { PriceDraft } from "./use-price-draft";

/** A stop that is not a failure. The message tells the planner what to do next. */
class NeedsAnotherLook extends Error {}

interface LostReply {
  /** The saved choices the quote was asked for. */
  choices: string;
  newestVersion: number;
}

interface SaveOptions {
  eventId: string;
  draft: PriceDraft;
  /** The total on screen, or null while it is still catching up with the typing. */
  seenTotal: string | null;
}

/** Saves the price, saves the client quote, then opens it. */
export function useSaveQuote({ eventId, draft, seenTotal }: SaveOptions) {
  const client = useQueryClient();
  const router = useRouter();
  const lost = useRef<LostReply | null>(null);
  // State changes too late to stop the second press of a double click.
  const running = useRef(false);

  async function save(): Promise<string> {
    const [current, quotes] = await Promise.all([
      pricingApi.price(eventId),
      pricingApi.quotes(eventId, 1),
    ]);
    if (savedKey(current) !== draft.base) {
      client.setQueryData(priceKeys.saved(eventId), current);
      throw new NeedsAnotherLook("The saved price was changed elsewhere. Check it, then save again.");
    }

    const price = await pricingApi.save(eventId, toUpdate(draft.choices));
    client.setQueryData(priceKeys.saved(eventId), price);
    draft.settle(price);
    try {
      return await createQuote(price, quotes.items[0]);
    } finally {
      // Not waited for: the screen already shows the saved price.
      void client.invalidateQueries({ queryKey: eventKeys.all });
    }
  }

  async function createQuote(price: PriceOut, newest?: { id: string; version: number; total: string }) {
    const choices = savedKey(price);
    const before = lost.current?.choices === choices ? lost.current.newestVersion : null;
    // The last try did reach the server and only its reply was lost, so its quote is used.
    if (before !== null && newest && newest.version > before && newest.total === price.total) {
      return newest.id;
    }
    try {
      return (await pricingApi.createQuote(eventId, seenTotal ?? price.total)).id;
    } catch (error) {
      if (hasCode(error, "price_changed")) {
        client.setQueryData(priceKeys.saved(eventId), await pricingApi.price(eventId));
        throw new NeedsAnotherLook("The price has just changed. Check it, then save again.");
      }
      const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
      lost.current = refused ? null : { choices, newestVersion: before ?? newest?.version ?? 0 };
      if (refused) throw error;
      throw new NeedsAnotherLook(
        `The price is saved, but the client quote is not ready. ${messageFor(error)}`,
      );
    }
  }

  const mutation = useMutation({
    mutationFn: save,
    onSuccess: (quoteId) => router.push(printPath(quoteId, eventId)),
    onError: (error) => {
      running.current = false;
      if (hasCode(error, "event_closed")) {
        void client.invalidateQueries({ queryKey: eventKeys.one(eventId) });
      }
    },
  });

  const { error } = mutation;
  const silent = !error || isRedirecting(error) || hasCode(error, "event_closed");
  return {
    save() {
      if (running.current) return;
      running.current = true;
      mutation.mutate();
    },
    // Stays busy after success, until the quote has opened.
    saving: mutation.isPending || mutation.isSuccess,
    problem: silent ? null : error instanceof NeedsAnotherLook ? error.message : messageFor(error),
    clearProblem: mutation.isError ? mutation.reset : () => {},
  };
}
