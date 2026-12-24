import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { eventKeys } from "@/features/events/event-queries";
import { hasCode, mayHaveSaved } from "@/lib/api-error";
import { CATEGORIES, type Category } from "@/lib/event-names";
import { savedChoices, savedKey, withAmount } from "./price-draft";
import { priceKeys, pricingApi, type PriceOut } from "./pricing-queries";
import type { PriceDraft } from "./use-price-draft";

interface Change {
  category: Category;
  needed: boolean;
}

/** "Not needed" and its undo. Both are saved at once, as the event itself changes. */
export function useNeededCategories(eventId: string, draft: PriceDraft) {
  const client = useQueryClient();
  // What was removed here, with the typed amount the API deleted along with it. An entry stays
  // after its undo: the screen looks here only for categories the price no longer has.
  const [removed, setRemoved] = useState<Partial<Record<Category, string | null>>>({});

  async function remove(category: Category) {
    // Read afresh, because the request replaces the whole list.
    const [event, before] = await Promise.all([pricingApi.event(eventId), pricingApi.price(eventId)]);
    const rest = event.needed_categories.filter((one) => one !== category);
    if (rest.length === 0) return;
    const amount = savedChoices(before, (value) => value).amounts[category] ?? null;
    // Before the price without this line, so its place on the screen never closes up. Also
    // before the request: if only its reply is lost, the line can still be put back.
    setRemoved((others) => ({ ...others, [category]: amount }));
    await pricingApi.setNeeded(eventId, rest);
    await showSaved(await pricingApi.price(eventId), before);
  }

  async function restore(category: Category) {
    const [event, before] = await Promise.all([pricingApi.event(eventId), pricingApi.price(eventId)]);
    const needed = CATEGORIES.filter(
      (one) => one === category || event.needed_categories.includes(one),
    );
    await pricingApi.setNeeded(eventId, needed);
    const amount = removed[category];
    if (amount) {
      const update = withAmount(before, category, amount);
      const price = await pricingApi.save(eventId, update);
      await showSaved(price, before, { category, amount });
    } else {
      await showSaved(await pricingApi.price(eventId), before);
    }
  }

  /** Our own change must not look like someone else's, so the draft moves along with it. */
  async function showSaved(
    price: PriceOut,
    before: PriceOut,
    restored?: { category: Category; amount: string },
  ) {
    const kept = draft.newestDraft();
    if (kept && kept.base === savedKey(before)) {
      const amounts = { ...kept.choices.amounts };
      if (restored) amounts[restored.category] = restored.amount;
      draft.store({ base: savedKey(price), choices: { ...kept.choices, amounts } });
    }
    client.setQueryData(priceKeys.saved(eventId), price);
    await client.invalidateQueries({ queryKey: eventKeys.all });
  }

  const mutation = useMutation({
    mutationFn: ({ category, needed }: Change) => (needed ? restore(category) : remove(category)),
    // Two quick presses run one after the other, or the second would undo the first.
    scope: { id: `needed-categories-${eventId}` },
    onError: (error) => {
      // Closed in another tab, or saved without a reply. Loading it again shows it as it is now.
      if (hasCode(error, "event_closed") || mayHaveSaved(error)) {
        void client.invalidateQueries({ queryKey: eventKeys.all });
      }
    },
  });

  return {
    removed: CATEGORIES.filter((category) => removed[category] !== undefined),
    setNeeded: (category: Category, needed: boolean) => mutation.mutate({ category, needed }),
    busy: mutation.isPending ? mutation.variables : null,
    failed: mutation.isError ? mutation.variables.category : null,
    error: mutation.error,
  };
}
