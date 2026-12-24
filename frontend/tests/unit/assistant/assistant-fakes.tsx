import { screen } from "@testing-library/react";
import { vi } from "vitest";
import type { Assistant, Proposal, Run, Source } from "@/features/assistant/assistant-api";
import { EventWorkspace } from "@/features/event-workspace/event-workspace";
import { eventWith, fakeApi, priceWith, renderInWorkspace, taskWith } from "../../helpers/event-fakes";

export const source: Source = {
  document_id: "d1", filename: "orchard-house.pdf", page: 4, heading: null,
  quote: "Corkage is charged at 6.00 & more per 75cl bottle.",
};

export function runWith(id: string, changes: Partial<Run> = {}): Run {
  return {
    id, question: `Question ${id}`, answer: `Answer ${id}`, status: "done", failure: null,
    sources: [], proposals: [], created_at: "2026-12-24T10:00:00Z", ...changes,
  };
}

export function proposalWith(changes: Partial<Proposal> = {}): Proposal {
  return {
    id: "p1", kind: "message_draft", content: { recipient: "Priya", body: "Hello Priya" },
    quote_version: null, status: "pending", expires_at: "2026-12-31T10:00:00Z", ...changes,
  };
}

export const taskProposal = proposalWith({
  kind: "add_task", content: { title: "Ask about tax", due_date: "2026-12-28" },
});

export const quoteProposal = proposalWith({
  kind: "select_quote",
  quote_version: 3,
  content: {
    quote_id: "q1", vendor_name: "Saffron Table", total: "145000.00", currency: "INR",
    paid_twice: ["drinks", "staff"],
  },
});

/** The event page with these stored runs. `stored` can be changed to what the server knows next. */
export async function openEvent(
  runs: Run[] = [],
  more: Record<string, unknown> = {},
  { stage = "booked", ready = true, documents = 5 }: { stage?: "booked" | "completed"; ready?: boolean; documents?: number } = {},
) {
  const stored: Assistant = { ready, documents, runs };
  const api = fakeApi({
    "GET /events/e1": eventWith({ stage }),
    "GET /events/e1/price": priceWith(),
    "GET /events/e1/tasks": { items: [taskWith("Call")], next_cursor: null },
    "GET /events/e1/assistant": () => ({ ...stored }),
    ...more,
  });
  const view = renderInWorkspace(<EventWorkspace eventId="e1" />);
  await screen.findByRole("heading", { level: 1 });
  return { ...view, api, stored };
}

/** What a narrow or wide screen answers. jsdom has no screen. */
export function screenIs(wide: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
}
