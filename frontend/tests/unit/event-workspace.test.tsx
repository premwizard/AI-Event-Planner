import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventWorkspace } from "@/features/event-workspace/event-workspace";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, lineWith, priceWith, renderInWorkspace, taskWith } from "../helpers/event-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

function open(event = eventWith(), more: Record<string, unknown> = {}) {
  let current = event;
  const api = fakeApi({
    "GET /events/e1": () => current,
    "GET /events/e1/price": priceWith(),
    "GET /events/e1/tasks": { items: [taskWith("Call")], next_cursor: null },
    "POST /events/e1/stage": (body: unknown) => {
      const { stage } = body as Pick<typeof event, "stage">;
      const unfinished_tasks = current.stage === "inquiry" ? 2 : 0;
      current = { ...current, stage };
      return { event: current, unfinished_tasks };
    },
    "POST /events/e1/complete": (body: unknown) => {
      current = { ...current, stage: "completed", ...(body as object) };
      return current;
    },
    ...more,
  });
  renderInWorkspace(<EventWorkspace eventId="e1" />);
  return api;
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const step = () => within(screen.getByRole("list", { name: "Stage" })).getByText(/./, { selector: "[aria-current] span:not([aria-hidden])" });
const finished = { event_date: "2026-12-20", stage: "event_week" } as const;

afterEach(() => window.history.replaceState(null, "", "/"));

describe("stage", () => {
  it("moves on, asks once about open tasks, and can go back", async () => {
    const api = open();
    await userEvent.click(await button("Move to Quoted"));
    const question = await screen.findByRole("group", { name: "2 inquiry tasks are still open." });
    expect(step()).toHaveTextContent("Quoted");
    expect(within(question).getByRole("button", { name: "Stay in Quoted" })).toHaveFocus();
    await userEvent.click(within(question).getByRole("button", { name: "Back to Inquiry" }));
    await waitFor(() => expect(step()).toHaveTextContent("Inquiry"));
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(api.sent("POST /events/e1/stage")).toEqual([{ stage: "quoted" }, { stage: "inquiry" }]);
  });

  it("does not ask when nothing was left open", async () => {
    open(eventWith({ stage: "quoted" }));
    await userEvent.click(await button("Move to Booked"));
    expect(await button("Move to Planning")).toHaveFocus();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("cancels only after a yes, then shows a calm record", async () => {
    const api = open();
    await userEvent.click(await button("Cancel event"));
    await screen.findByRole("group", { name: "Cancel Mehta wedding? This is final." });
    await userEvent.click(await button("Keep event"));
    expect(api.sent("POST /events/e1/stage")).toEqual([]);
    await userEvent.click(await button("Cancel event"));
    await userEvent.click(await button("Cancel event"));
    expect(await screen.findByText("Cancelled")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("says so when a move is refused", async () => {
    open(eventWith(), {
      "POST /events/e1/stage": () => {
        throw new ApiError(503, "server_busy", "Try again shortly.");
      },
    });
    await userEvent.click(await button("Move to Quoted"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not changed. Try again shortly.");
    expect(step()).toHaveTextContent("Inquiry");
  });
});

describe("vendors and budget", () => {
  it("says where each number comes from and sends an unfinished price to its screen", async () => {
    const lines = [
      lineWith({}),
      lineWith({ category: "catering", amount: "7560.00", basis: "override" }),
      lineWith({ category: "photography", amount: "900.00", match_count: 1, low_confidence: true }),
      lineWith({ category: "music", amount: null, basis: "missing" }),
    ];
    const gap = { lines, complete: false, cost: null, total: null, missing: ["music"] };
    open(eventWith(), { "GET /events/e1/price": { ...priceWith(), ...gap } });
    expect(await screen.findByText("1,45,000")).toBeVisible();
    for (const words of ["Middle of 4 past events", "Your number", "Low confidence", "Without music"]) {
      expect(screen.getByText(words)).toBeVisible();
    }
    expect(screen.getByText("No price yet")).toBeVisible();
    expect(screen.getByText("1,83,072")).toBeVisible();
    expect(screen.getByRole("link", { name: "Finish the price" })).toHaveAttribute("href", "/events/e1/price");
  });

  it("keeps the rest of the page when the price fails", async () => {
    open(eventWith(), {
      "GET /events/e1/price": () => {
        throw new ApiError(409, "price_unavailable", "Cannot be priced.");
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("The price did not load. Cannot be priced.");
    expect(await screen.findByRole("checkbox", { name: "Call" })).toBeVisible();
  });
});

describe("completing", () => {
  it("is not offered before the event day", async () => {
    window.history.replaceState(null, "", "/#complete");
    open(eventWith({ stage: "event_week" }));
    expect(await button("Back to Planning")).toBeVisible();
    expect(screen.queryByText("Complete event")).not.toBeInTheDocument();
    expect(screen.queryByText("What did it cost?")).not.toBeInTheDocument();
  });

  it("opens from its address and accepts only confirmed or typed costs", async () => {
    window.history.replaceState(null, "", "/#complete");
    const api = open(eventWith(finished));
    const venue = await screen.findByRole("textbox", { name: "Venue cost" });
    expect(venue).toHaveValue("1,45,000");
    expect(venue).toHaveAccessibleDescription("Suggestion, not confirmed");

    await userEvent.click(await button("Complete event"));
    expect(venue).toHaveFocus();
    expect(venue).toHaveAccessibleDescription(/Confirm this, or type the real amount/);
    expect(api.sent("POST /events/e1/complete")).toEqual([]);

    await userEvent.click(await button("Confirm 1,45,000 for venue"));
    const catering = screen.getByRole("textbox", { name: "Catering cost" });
    await userEvent.clear(catering);
    await userEvent.type(catering, "8,000");
    await userEvent.click(await button("Music"));
    const music = screen.getByRole("textbox", { name: "Music cost" });
    expect(music).toHaveFocus();
    await userEvent.type(music, "1,45,000");
    await userEvent.click(await button(/^Confirm 1,83,072/));
    await userEvent.click(await button("Complete event"));

    expect(await screen.findByRole("heading", { name: "What it cost" })).toBeVisible();
    expect(api.sent("POST /events/e1/complete")).toEqual([
      { charged_amount: "183072.00", costs: { venue: "145000.00", catering: "8000.00", music: "145000.00" } },
    ]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Correct these numbers" })).toHaveAttribute("href", "/past-events/e1");
    expect(window.location.hash).toBe("");
  });

  it("keeps the numbers when the API says it is too early", async () => {
    window.history.replaceState(null, "", "/#complete");
    open(eventWith({ ...finished, needed_categories: ["venue"] }), {
      "POST /events/e1/complete": () => {
        throw new ApiError(409, "event_not_finished", "The event has not happened yet.");
      },
    });
    await userEvent.click(await button("Confirm 1,45,000 for venue"));
    await userEvent.click(await button(/^Confirm 1,83,072/));
    await userEvent.click(await button("Complete event"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The event has not happened yet.");
    expect(screen.getByRole("textbox", { name: "Venue cost" })).toHaveValue("1,45,000");
  });

  it("keeps a half-filled form when Skip to content changes the address", async () => {
    window.history.replaceState(null, "", "/#complete");
    open(eventWith(finished));
    await screen.findByRole("textbox", { name: "Venue cost" });
    act(() => {
      window.history.replaceState(null, "", "/#main");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByRole("textbox", { name: "Venue cost" })).toBeVisible();
    await userEvent.click(await button("Not yet"));
    expect(await screen.findByRole("link", { name: "Complete event" })).toBeVisible();
  });
});

describe("the page", () => {
  it("edits the event in place", async () => {
    const api = open(eventWith(), { "PATCH /events/e1": () => eventWith({ guest_count: 200 }) });
    await userEvent.click(await button("Edit"));
    const guests = screen.getByRole("textbox", { name: "Guests" });
    await userEvent.clear(guests);
    await userEvent.type(guests, "200");
    await userEvent.click(await button("Save"));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Mehta wedding" })).toHaveFocus());
    expect(api.sent("PATCH /events/e1")).toEqual([
      {
        name: "Mehta wedding", client_name: "Anika Mehta", event_type: "wedding",
        event_date: "2027-04-17", guest_count: 200, needed_categories: ["venue", "catering"],
      },
    ]);
  });

  it("explains an event that is not there", async () => {
    open(eventWith(), {
      "GET /events/e1": () => {
        throw new ApiError(404, "event_not_found", "Event not found");
      },
    });
    expect(await screen.findByRole("heading", { name: "No such event" })).toBeVisible();
    expect(screen.getByRole("link", { name: "See your events" })).toHaveAttribute("href", "/events");
  });
});
