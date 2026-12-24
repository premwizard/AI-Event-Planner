import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventWorkspace } from "@/features/event-workspace/event-workspace";
import { eventKeys } from "@/features/events/event-queries";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, priceWith, renderInWorkspace } from "../helpers/event-fakes";
import { documentWith, page, summaryWith } from "./quotes/quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const quote = (version: number, total: string) => ({
  id: `c${version}`, version, total, created_at: "2026-12-20T00:00:00Z",
});
const QUOTES = "GET /events/e1/client-quotes";
const DELETE = "DELETE /past-events/e1";

function open(event = eventWith(), more: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /events/e1": event,
    "GET /events/e1/price": priceWith(),
    "GET /events/e1/tasks": page([]),
    "GET /events/e1/assistant": { ready: true, documents: 0, runs: [] },
    [QUOTES]: page([]),
    "GET /events/e1/vendor-quotes": page([]),
    "GET /events/e1/documents": page([]),
    ...more,
  });
  return { ...api, ...renderInWorkspace(<EventWorkspace eventId="e1" />) };
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const link = (name: string | RegExp) => screen.findByRole("link", { name });

beforeEach(() => router.push.mockReset());
afterEach(() => window.history.replaceState(null, "", "/"));

describe("the latest client quote", () => {
  it("stands under the live price, and follows a new one", async () => {
    let newest = quote(1, "230454.00");
    const { client } = open(eventWith(), { [QUOTES]: () => page([newest]) });
    expect(await link("Quote 1: 2,30,454")).toHaveAttribute("href", "/quotes/c1/print?event=e1");
    expect(screen.getByText("1,83,072")).toBeVisible();
    newest = quote(2, "183072.00");
    // What saving a client quote does.
    await act(() => client.invalidateQueries({ queryKey: eventKeys.all }));
    expect(await link("Quote 2: 1,83,072")).toHaveAttribute("href", "/quotes/c2/print?event=e1");
  });

  it("is not mentioned before there is one", async () => {
    const { sent } = open();
    await link("Review the price");
    await waitFor(() => expect(sent(QUOTES)).toHaveLength(1));
    expect(screen.queryByText(/^Quote \d/)).not.toBeInTheDocument();
  });
});

describe("the charge at the end", () => {
  const finished = eventWith({ event_date: "2026-12-20", stage: "event_week" });
  const charged = () => screen.findByRole("textbox", { name: "Charged to the client" });
  beforeEach(() => window.history.replaceState(null, "", "/#complete"));

  it("is suggested from the latest quote and still has to be confirmed", async () => {
    open(finished, { [QUOTES]: page([quote(2, "230454.00")]) });
    expect(await charged()).toHaveValue("2,30,454");
    expect(await charged()).toHaveAccessibleDescription("Suggestion, not confirmed");
    expect(screen.getByText(/are suggestions from/)).toHaveTextContent("from your price and client quote 2.");
    await userEvent.click(await button("Confirm 2,30,454 for charged to the client"));
    expect(screen.getByText(/are suggestions from/)).toHaveTextContent("from your price.");
  });

  it("is suggested from the price when there is no quote", async () => {
    open(finished);
    expect(await charged()).toHaveValue("1,83,072");
    expect(screen.getByText(/are suggestions from/)).toHaveTextContent("from your price.");
  });

  it("is left to the planner when the quotes did not load", async () => {
    open(finished, {
      [QUOTES]: () => {
        throw new ApiError(400, "odd", "It broke.");
      },
    });
    expect(await charged()).toHaveValue("");
  });

  it("follows a newer quote until the planner has changed it", async () => {
    let newest = quote(1, "230454.00");
    const { client } = open(finished, { [QUOTES]: () => page([newest]) });
    const refresh = () => act(() => client.invalidateQueries({ queryKey: eventKeys.all }));
    expect(await charged()).toHaveValue("2,30,454");
    newest = quote(2, "240000.00");
    await refresh();
    await waitFor(async () => expect(await charged()).toHaveValue("2,40,000"));
    await userEvent.clear(await charged());
    await userEvent.type(await charged(), "2,35,000");
    newest = quote(3, "250000.00");
    await refresh();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(await charged()).toHaveValue("2,35,000");
  });
});

describe("a closed event", () => {
  const completed = eventWith({ stage: "completed", charged_amount: "230454.00", costs: { venue: "145000.00" } });
  const cancelled = eventWith({ stage: "cancelled" });
  const papers = {
    [QUOTES]: page([quote(1, "230454.00")]),
    "GET /events/e1/vendor-quotes": page([summaryWith()]),
    "GET /events/e1/documents": page([documentWith()]),
  };

  it.each([["completed", completed], ["cancelled", cancelled]])("leads to its papers when %s", async (_stage, event) => {
    open(event, papers);
    expect(await link("Client quotes")).toHaveAttribute("href", "/events/e1/price");
    expect(await link("Vendor quotes")).toHaveAttribute("href", "/events/e1/quotes");
    expect(await link("Documents")).toHaveAttribute("href", "/events/e1/documents");
  });

  it("names only the papers it has", async () => {
    const { sent } = open(completed, { "GET /events/e1/documents": page([documentWith({ kind: "note" })]) });
    expect(await link("Documents")).toBeVisible();
    await waitFor(() => expect(sent("GET /events/e1/vendor-quotes")).toHaveLength(1));
    expect(screen.queryByRole("link", { name: /quotes/ })).not.toBeInTheDocument();
  });

  it("is deleted from its own page once it is cancelled, after a yes", async () => {
    const { sent } = open(cancelled, { [DELETE]: undefined });
    await userEvent.click(await button("Delete event"));
    const dialog = await screen.findByRole("dialog", { name: "Delete Mehta wedding?" });
    expect(dialog).toHaveTextContent("its tasks, vendor quotes, and documents with their files");
    // Its costs were never recorded.
    expect(dialog).not.toHaveTextContent("costs");
    expect(sent(DELETE)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete event" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/past-events"));
  });

  it("leads to the client quotes that keep it from being deleted", async () => {
    open(cancelled, {
      ...papers,
      [DELETE]: () => {
        throw new ApiError(409, "past_event_in_use", "In use");
      },
    });
    await userEvent.click(await button("Delete event"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete event" }));
    const dialog = await screen.findByRole("dialog", { name: "This event has to stay" });
    expect(within(dialog).getByRole("link", { name: "See the client quotes" })).toHaveAttribute("href", "/events/e1/price");
  });
});
