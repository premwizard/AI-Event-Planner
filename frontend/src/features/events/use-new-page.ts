"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

interface NewPageOptions {
  wall: RefObject<HTMLElement | null>;
  pageCount: number;
  eventIds: string[];
  onNewPage: (newIds: string[]) => void;
}

/**
 * When another page of events arrives, some of them join the group at the top. This keeps the
 * rows the planner is looking at where they are, and keeps keyboard focus on the page.
 */
export function useNewPage({ wall, pageCount, eventIds, onNewPage }: NewPageOptions) {
  const before = useRef<{ pageCount: number; eventIds: string[]; lastRow?: Element; top: number }>(null);

  // Runs after every render, so the remembered position is always the latest one.
  useLayoutEffect(() => {
    const previous = before.current;
    if (previous && pageCount > previous.pageCount) {
      if (previous.lastRow?.isConnected) {
        window.scrollBy({ top: pageTop(previous.lastRow) - previous.top, behavior: "instant" });
      }
      const newIds = eventIds.filter((id) => !previous.eventIds.includes(id));
      // The button that was pressed disappears with the last page.
      if (document.activeElement === document.body) focusFirst(wall.current, newIds);
      onNewPage(newIds);
    }
    const lastRow = [...(wall.current?.querySelectorAll("li") ?? [])].at(-1);
    before.current = { pageCount, eventIds, lastRow, top: lastRow ? pageTop(lastRow) : 0 };
  });
}

/** Distance from the top of the page, which scrolling does not change. */
function pageTop(element: Element): number {
  return element.getBoundingClientRect().top + window.scrollY;
}

function focusFirst(wall: HTMLElement | null, newIds: string[]) {
  const links = wall?.querySelectorAll<HTMLElement>("a[data-event]") ?? [];
  // The last group is the one in view, so its new events come first.
  const fresh = [...links].filter((link) => newIds.includes(link.dataset.event ?? ""));
  const inView = fresh.find((link) => link.closest("section:last-of-type"));
  (inView ?? fresh[0])?.focus({ preventScroll: true });
}
