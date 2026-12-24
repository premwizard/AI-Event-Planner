import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventsScreen } from "@/features/events/events-screen";
import { NewEvent } from "@/features/events/new-event";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { overviewItem, TODAY } from "../helpers/events";
import { fakeLogin, renderApp } from "../helpers/fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));

const page = (items: unknown[], next_cursor: string | null = null) => ({ items, next_cursor });
const reply = vi.mocked(apiFetch);
const row = async (name: string) =>
  within((await screen.findByRole("link", { name })).closest("li") as HTMLElement);

const late = overviewItem({
  id: "late",
  name: "Okonkwo wedding",
  event_date: "2027-01-02",
  stage: "event_week",
  needs_attention: true,
  next_task: { id: "t", title: "Final headcount", due_date: "2026-12-22" },
  latest_quote_total: "13440.00",
});
const over = overviewItem({
  id: "over", name: "Farah wedding", event_date: "2026-12-12", needs_attention: true,
});
const fine = overviewItem({
  id: "fine",
  name: "Bauer anniversary",
  next_task: { id: "t", title: "Menu tasting", due_date: "2027-01-09" },
});

beforeEach(() => {
  router.push.mockReset();
  reply.mockReset();
  window.scrollBy = vi.fn() as typeof window.scrollBy;
  fakeLogin("ana");
});

describe("EventsScreen", () => {
  it("asks for the planner's own day and groups what comes back", async () => {
    reply.mockResolvedValue(page([over, late, fine]));
    renderApp(<EventsScreen />);
    const needing = within(await screen.findByRole("region", { name: "Needs you" }));
    expect(needing.getAllByRole("heading", { level: 3 }).map((name) => name.textContent)).toEqual([
      "Okonkwo wedding",
      "Farah wedding",
    ]);
    expect(within(screen.getByRole("region", { name: "On track" })).getByText(/Menu tasting/)).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Thursday 24 December");
    expect(reply.mock.calls[0]?.[0]).toContain(`today=${TODAY}`);
  });

  it("gives each event one way on", async () => {
    reply.mockResolvedValue(page([over, late, fine]));
    renderApp(<EventsScreen />);
    const urgent = await row("Okonkwo wedding");
    expect(urgent.getByRole("link", { name: "Open the event" })).toHaveAttribute("href", "/events/late");
    expect(urgent.getByText("2 days late")).toBeVisible();
    const finished = await row("Farah wedding");
    expect(finished.getByRole("link", { name: "Enter what it really cost" })).toHaveAttribute(
      "href",
      "/events/over#complete",
    );
  });

  it("shows a quoted price in pencil until the event is booked", async () => {
    const quoted = overviewItem({ id: "q", name: "Hartley", stage: "quoted", latest_quote_total: "9960.00" });
    reply.mockResolvedValue(page([quoted, late, fine]));
    renderApp(<EventsScreen />);
    expect((await row("Hartley")).getByText("estimate")).toBeInTheDocument();
    const booked = await row("Okonkwo wedding");
    expect(booked.getByText("13,440")).toBeVisible();
    expect(booked.queryByText("estimate")).not.toBeInTheDocument();
    expect(
      (await row("Bauer anniversary")).getByRole("link", { name: "Build price for Bauer anniversary" }),
    ).toHaveAttribute("href", "/events/fine/price");
  });

  it("adds later pages to the groups and says what joined the one above", async () => {
    const lateToo = { ...late, id: "late2", name: "Mehta wedding", event_date: "2027-05-01" };
    reply.mockResolvedValueOnce(page([late, fine], "next")).mockResolvedValueOnce(page([lateToo]));
    renderApp(<EventsScreen />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    const needing = within(screen.getByRole("region", { name: "Needs you" }));
    expect(await needing.findByRole("link", { name: "Mehta wedding" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "1 more needs you" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(reply.mock.calls[1]?.[0]).toContain("cursor=next");
  });

  it("keeps the events when a later page fails", async () => {
    reply
      .mockResolvedValueOnce(page([late, fine], "next"))
      .mockRejectedValueOnce(new ApiError(400, "invalid_cursor", "The page cursor is damaged"));
    renderApp(<EventsScreen />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The page cursor is damaged");
    expect(screen.getByRole("link", { name: "Okonkwo wedding" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("finds events by name, client or stage, and says when none fits", async () => {
    reply.mockResolvedValue(page([late, { ...fine, client_name: "Petra" }], "next"));
    renderApp(<EventsScreen />);
    await screen.findByRole("link", { name: "Okonkwo wedding" });
    const find = screen.getByRole("searchbox", { name: "Find an event" });
    await userEvent.type(find, "petra BOOKED");
    expect(screen.getByRole("link", { name: "Bauer anniversary" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Okonkwo wedding" })).not.toBeInTheDocument();
    expect(screen.getByText("Only the events loaded so far were searched.")).toBeVisible();
    await userEvent.clear(find);
    await userEvent.type(find, "nobody");
    expect(screen.getByText("No event fits “nobody”.")).toBeVisible();
    await userEvent.clear(find);
    expect(screen.getByRole("link", { name: "Okonkwo wedding" })).toBeVisible();
  });

  it("offers the two first steps when there are no events", async () => {
    reply.mockResolvedValue(page([]));
    renderApp(<EventsScreen />);
    expect(await screen.findByRole("link", { name: "Add an event" })).toHaveAttribute("href", "/events/new");
    expect(screen.getByRole("link", { name: "Add past events" })).toHaveAttribute("href", "/past-events");
  });

  it("recovers from a failed load", async () => {
    reply.mockRejectedValueOnce(new ApiError(404, "x", "Not there")).mockResolvedValueOnce(page([fine]));
    renderApp(<EventsScreen />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Events did not load");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Bauer anniversary" })).toBeVisible();
  });
});

describe("NewEvent", () => {
  it("saves the event once and opens it", async () => {
    reply.mockResolvedValue({ id: "new" });
    renderApp(<NewEvent />);
    await userEvent.type(screen.getByRole("textbox", { name: "Event name" }), "Mehta wedding");
    await userEvent.type(screen.getByRole("textbox", { name: "Client name" }), "Asha");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Type" }), "Wedding");
    await userEvent.type(screen.getByLabelText("Date"), "2027-04-17");
    await userEvent.type(screen.getByRole("textbox", { name: "Guests" }), "180");
    await userEvent.click(screen.getByRole("checkbox", { name: "Venue" }));
    await userEvent.click(screen.getByRole("button", { name: "Add event" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/new"));
    await userEvent.click(screen.getByRole("button", { name: "Saving" }));
    expect(reply).toHaveBeenCalledTimes(1);
  });
});
