"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch, type Schemas } from "@/lib/api";
import { eventKeys } from "./event-queries";

type OverviewPage = Schemas["Page_OverviewItem_"];

// Most planners then see every active event at once, so nothing late hides on a second page.
const PAGE_SIZE = 50;

/**
 * Active events, nearest date first. `today` is null until the browser knows the date. After
 * midnight the last loaded events stay until the new day has arrived, also when it fails to.
 */
export function useOverview(today: string | null) {
  const overview = useInfiniteQuery({
    queryKey: eventKeys.overview(today),
    enabled: today !== null,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ today: today ?? "", limit: String(PAGE_SIZE) });
      if (pageParam) query.set("cursor", pageParam);
      return apiFetch<OverviewPage>(`/events/overview?${query}`, { signal });
    },
    getNextPageParam: (page) => page.next_cursor,
  });
  const [last, setLast] = useState(overview.data);
  if (overview.data && overview.data !== last) setLast(overview.data);
  return { ...overview, data: overview.data ?? last };
}
