import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toUpdate, type Choices } from "./price-draft";
import { priceKeys, pricingApi, type PriceOut, type PriceUpdate } from "./pricing-queries";
import { useDebounced } from "./use-debounced";

const TYPING_PAUSE_MS = 150;

interface LivePriceOptions {
  eventId: string;
  saved: PriceOut;
  choices: Choices;
  dirty: boolean;
}

/**
 * The price for what is on screen. Each set of choices is its own request, so a late reply to
 * older choices has nowhere to appear, and React Query cancels it when the choices change.
 */
export function useLivePrice({ eventId, saved, choices, dirty }: LivePriceOptions) {
  const body = JSON.stringify(toUpdate(choices));
  const settledBody = useDebounced(body, TYPING_PAUSE_MS);
  const [last, setLast] = useState<PriceOut | null>(null);

  const preview = useQuery({
    queryKey: priceKeys.preview(eventId, settledBody),
    queryFn: ({ signal }) =>
      pricingApi.preview(eventId, JSON.parse(settledBody) as PriceUpdate, signal),
    // Waiting for the pause first also means the untouched saved price is never asked for again.
    enabled: dirty && settledBody === body,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  // The last total stays on screen while the next one is on its way.
  if (dirty && preview.data && preview.data !== last) setLast(preview.data);
  if (!dirty && last) setLast(null);

  if (!dirty) return { price: saved, updating: false, error: null, retry: preview.refetch };
  const waiting = settledBody !== body || preview.isFetching;
  return {
    price: preview.data ?? last ?? saved,
    updating: waiting,
    error: waiting ? null : preview.error,
    retry: preview.refetch,
  };
}

/** What each line would be without the planner's own number, for the way back to it. */
export function useSuggestions(eventId: string, saved: PriceOut, choices: Choices, active: boolean) {
  const { charge_kind, charge_value } = saved;
  const typed = Object.keys(choices.amounts).length > 0;
  const { data } = useQuery({
    queryKey: priceKeys.suggestions(eventId),
    queryFn: ({ signal }) =>
      pricingApi.preview(eventId, { charge_kind, charge_value, overrides: {} }, signal),
    enabled: active && typed,
  });
  return data?.lines ?? [];
}

