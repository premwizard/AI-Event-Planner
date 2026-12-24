import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddPastEvent } from "@/features/past-events/add-past-event";
import { CorrectPastEvent } from "@/features/past-events/correct-past-event";
import { templateText } from "@/features/past-events/csv-template";
import type { PastEvent } from "@/features/past-events/past-event-api";
import { PastEventsScreen } from "@/features/past-events/past-events-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../helpers/event-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));

function pastEvent(changes: Partial<PastEvent> = {}): PastEvent {
  return {
    id: "p1", name: "Sharma wedding", event_type: "wedding", guest_count: 120,
    event_date: "2025-02-10", charged_amount: "420000.00", costs: { venue: "145000.00" }, ...changes,
  };
}
const type = async (name: string, text: string) =>
  userEvent.type(await screen.findByLabelText(name), text);

beforeEach(() => router.push.mockReset());

describe("the list", () => {
  it("groups by year with every amount named, and loads earlier ones", async () => {
    let page = 0;
    fakeApi({
      "GET /past-events": () => {
        page += 1;
        return page === 1
          ? { items: [pastEvent()], next_cursor: "next" }
          : { items: [pastEvent({ id: "p2", name: "Older", event_date: "2024-05-01", charged_amount: null })], next_cursor: null };
      },
    });
    renderInWorkspace(<PastEventsScreen />);
    const year = await screen.findByRole("region", { name: "2025" });
    const row = within(year).getByRole("listitem");
    expect(within(row).getByRole("link", { name: "Sharma wedding" })).toHaveAttribute("href", "/events/p1");
    expect(row).toHaveTextContent("10 FebSharma weddingWedding, 120 guestsVenue1,45,000Charged4,20,000");
    await userEvent.click(screen.getByRole("button", { name: "Show earlier events" }));
    expect(await screen.findByRole("region", { name: "2024" })).not.toHaveTextContent("Charged0");
    expect(screen.queryByRole("button", { name: "Show earlier events" })).not.toBeInTheDocument();
  });

  it("points an empty workspace to the import", async () => {
    fakeApi({ "GET /past-events": { items: [], next_cursor: null } });
    renderInWorkspace(<PastEventsScreen />);
    expect(await screen.findByRole("link", { name: "Import a spreadsheet" })).toHaveAttribute("href", "/past-events/import");
    expect(screen.getByRole("link", { name: "Add one event" })).toHaveAttribute("href", "/past-events/new");
  });
});

describe("adding", () => {
  it("reads both ways of grouping rupees and leaves unused costs out", async () => {
    const api = fakeApi({ "POST /past-events": pastEvent() });
    renderInWorkspace(<AddPastEvent />);
    await type("Event name", "Sharma wedding");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "wedding");
    await type("Date", "2025-02-10");
    await type("Guests", "1,200");
    await type("Venue cost", "1,45,000");
    await type("Decor cost", "145,000");
    await userEvent.click(screen.getByRole("button", { name: "Add past event" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/past-events"));
    expect(api.sent("POST /past-events")).toEqual([
      {
        name: "Sharma wedding", event_type: "wedding", event_date: "2025-02-10", guest_count: 1200,
        charged_amount: null, costs: { venue: "145000.00", decor: "145000.00" },
      },
    ]);
  });

  it("asks for what is missing before sending anything", async () => {
    const api = fakeApi({});
    renderInWorkspace(<AddPastEvent />);
    await type("Date", "2027-02-10");
    await userEvent.click(screen.getByRole("button", { name: "Add past event" }));
    expect(screen.getByLabelText("Event name")).toHaveFocus();
    expect(screen.getByLabelText("Date")).toHaveAccessibleDescription("This day has not come yet");
    expect(screen.getByText("Enter at least one cost")).toBeVisible();
    expect(api.sent("POST /past-events")).toEqual([]);
  });

  it("puts the API's refusal on the field it is about", async () => {
    const details = [{ field: "body.costs.venue", message: "Enter an amount from 0" }];
    fakeApi({
      "POST /past-events": () => {
        throw new ApiError(422, "validation_error", "Some values are not valid", details);
      },
    });
    renderInWorkspace(<AddPastEvent />);
    await type("Event name", "Big");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "other");
    await type("Date", "2025-02-10");
    await type("Guests", "10");
    await type("Venue cost", "99999999999999");
    await userEvent.click(screen.getByRole("button", { name: "Add past event" }));
    const venue = screen.getByLabelText("Venue cost");
    await waitFor(() => expect(venue).toHaveAccessibleDescription("Enter an amount from 0"));
    expect(venue).toHaveFocus();
  });

  it("marks the list as old when the reply was lost, because the planner is told to check it", async () => {
    fakeApi({
      "POST /past-events": () => {
        throw new ApiError(0, "timeout", "Check first.", [], true);
      },
    });
    const { client } = renderInWorkspace(<AddPastEvent />);
    client.setQueryData(["past-events", "list"], { pages: [], pageParams: [] });
    await type("Event name", "Lost");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "other");
    await type("Date", "2025-02-10");
    await type("Guests", "10");
    await type("Venue cost", "100");
    await type("Charged to the client", "200");
    await userEvent.click(screen.getByRole("button", { name: "Add past event" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check first.");
    expect(client.getQueryState(["past-events", "list"])?.isInvalidated).toBe(true);
  });
});

describe("correcting", () => {
  const completed = eventWith({
    stage: "completed", event_date: "2025-02-10", charged_amount: "420000.00", costs: { venue: "145000.00" },
  });
  const answers = { "GET /events/e1": completed };

  it("starts from what is saved and replaces it", async () => {
    const api = fakeApi({ ...answers, "PUT /past-events/e1": pastEvent({ id: "e1" }) });
    renderInWorkspace(<CorrectPastEvent eventId="e1" />);
    const venue = await screen.findByLabelText("Venue cost");
    expect(venue).toHaveValue("1,45,000");
    await userEvent.clear(venue);
    await userEvent.type(venue, "150000");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1"));
    expect(api.sent("PUT /past-events/e1")).toEqual([
      expect.objectContaining({ charged_amount: "420000.00", costs: { venue: "150000.00" } }),
    ]);
  });

  it("deletes only after a yes", async () => {
    const api = fakeApi({ ...answers, "DELETE /past-events/e1": undefined });
    renderInWorkspace(<CorrectPastEvent eventId="e1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete event" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Mehta wedding?" });
    expect(api.sent("DELETE /past-events/e1")).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete event" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/past-events"));
  });

  it("explains why an event with client quotes stays", async () => {
    fakeApi({
      ...answers,
      "DELETE /past-events/e1": () => {
        throw new ApiError(409, "past_event_in_use", "In use");
      },
    });
    renderInWorkspace(<CorrectPastEvent eventId="e1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete event" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete event" }));
    const dialog = await screen.findByRole("dialog", { name: "This event has to stay" });
    expect(dialog).toHaveTextContent("It has client quotes");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not open an event that is still being planned", async () => {
    fakeApi({ "GET /events/e1": eventWith() });
    renderInWorkspace(<CorrectPastEvent eventId="e1" />);
    expect(await screen.findByRole("heading", { name: "No such past event" })).toBeVisible();
  });
});

describe("the template", () => {
  it("has exactly the columns the API asks for and no row to import by mistake", () => {
    expect(templateText()).toBe(
      "\ufeffname,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other\r\n",
    );
  });
});
