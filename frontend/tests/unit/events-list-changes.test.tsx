import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eventKeys } from "@/features/events/event-queries";
import { EventsScreen } from "@/features/events/events-screen";
import { apiFetch } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { overviewItem, TODAY } from "../helpers/events";
import { fakeLogin, renderApp } from "../helpers/fakes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const reply = vi.mocked(apiFetch);
const page = (items: unknown[], next_cursor: string | null = null) => ({ items, next_cursor });
const booked = overviewItem({ id: "b", name: "Bauer anniversary" });
const quoted = overviewItem({ id: "q", name: "Hartley", stage: "quoted" });
const late = overviewItem({
  id: "l", name: "Okonkwo wedding", needs_attention: true, late_count: 3,
  open_task_dates: ["2026-12-20", "2026-12-22"],
});
const link = (name: string) => screen.findByRole("link", { name });
const row = async (name: string) => (await link(name)).closest("li") as HTMLElement;
const refused = () => new ApiError(400, "x", "Not now");
const STALE = /could not be refreshed/;

beforeEach(() => {
  // Only the date is fake. Everything else runs as it does in a browser.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 24, 12));
  reply.mockReset();
  window.scrollBy = vi.fn() as typeof window.scrollBy;
  fakeLogin("ana");
});
afterEach(() => vi.useRealTimers());

describe("a new day", () => {
  async function openOnThe24th() {
    reply.mockResolvedValueOnce(page([booked]));
    renderApp(<EventsScreen />);
    await link("Bauer anniversary");
    expect(reply.mock.calls[0]?.[0]).toContain(`today=${TODAY}`);
  }
  function comeBackTomorrow() {
    vi.setSystemTime(new Date(2026, 11, 25, 8));
    act(() => void window.dispatchEvent(new Event("focus")));
  }

  it("keeps the rows while the new day loads", async () => {
    await openOnThe24th();
    let arrive: (page: unknown) => void = () => {};
    reply.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    comeBackTomorrow();
    await waitFor(() => expect(reply.mock.calls.at(-1)?.[0]).toContain("today=2026-12-25"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Friday 25 December");
    expect(screen.getByRole("link", { name: "Bauer anniversary" })).toBeVisible();
    act(() => arrive(page([quoted])));
    expect(await link("Hartley")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Bauer anniversary" })).not.toBeInTheDocument();
  });

  it("keeps the rows and says so when the new day does not load", async () => {
    await openOnThe24th();
    reply.mockRejectedValueOnce(refused());
    comeBackTomorrow();
    expect(await screen.findByText(STALE)).toBeVisible();
    expect(screen.getByRole("link", { name: "Bauer anniversary" })).toBeVisible();
  });

  it("keeps the pressed button while trying again, also when that fails too", async () => {
    await openOnThe24th();
    reply.mockRejectedValueOnce(refused());
    comeBackTomorrow();
    await screen.findByText(STALE);
    let fail: (error: unknown) => void = () => {};
    reply.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("button", { name: "Loading" })).toHaveFocus();
    act(() => fail(refused()));
    expect(await screen.findByRole("button", { name: "Try again" })).toHaveFocus();
    reply.mockResolvedValueOnce(page([quoted]));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await link("Hartley")).toBeVisible();
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });
});

describe("a failed refresh", () => {
  it("keeps the rows, says they may be old, and offers another try", async () => {
    reply.mockResolvedValueOnce(page([booked]));
    const { client } = renderApp(<EventsScreen />);
    await link("Bauer anniversary");
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();

    reply.mockRejectedValueOnce(refused());
    await act(() => client.invalidateQueries({ queryKey: eventKeys.all }));
    expect(await screen.findByText(STALE)).toBeVisible();
    expect(screen.getByRole("link", { name: "Bauer anniversary" })).toBeVisible();

    reply.mockResolvedValueOnce(page([quoted]));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await link("Hartley")).toBeVisible();
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    // The pressed button is gone, so the keyboard must not start again from the top.
    expect(document.body).not.toHaveFocus();
  });

  it("does not mistake a failed next page for old rows", async () => {
    reply.mockResolvedValueOnce(page([booked], "next")).mockRejectedValueOnce(refused());
    renderApp(<EventsScreen />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not now");
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
  });
});

describe("a row's line", () => {
  const line = (item: HTMLElement) => item.querySelector('[data-mark="line"]');

  it("is solid only once the event is booked", async () => {
    reply.mockResolvedValue(page([booked, quoted, late]));
    renderApp(<EventsScreen />);
    expect(line(await row("Bauer anniversary"))).not.toHaveClass("border-dotted");
    expect(line(await row("Hartley"))).toHaveClass("border-dotted");
    expect(line(await row("Okonkwo wedding"))).not.toHaveClass("border-dotted");
  });

  it("is told in words, once, to a screen reader", async () => {
    const over = overviewItem({ id: "o", name: "Farah", event_date: "2026-12-12", late_count: 2 });
    const one = overviewItem({ id: "1", name: "Mehta", late_count: 1 });
    reply.mockResolvedValue(page([booked, late, over, one]));
    renderApp(<EventsScreen />);
    const inRow = async (name: string) => within(await row(name));
    expect((await inRow("Bauer anniversary")).getByText("Event on 17 April 2027")).toHaveClass("sr-only");
    // Two days, but three tasks.
    expect((await inRow("Okonkwo wedding")).getByText("Event on 17 April 2027, 3 tasks late")).toBeInTheDocument();
    expect((await inRow("Mehta")).getByText("Event on 17 April 2027, 1 task late")).toBeInTheDocument();
    // Once the day is over its open tasks no longer matter, and the line does not show them.
    expect((await inRow("Farah")).getByText("Event on 12 December 2026")).toBeInTheDocument();
    for (const day of screen.getAllByText(/^(17 Apr|12 Dec)$/)) {
      expect(day.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });
});

it("keeps the rows in view where they are when others join above", async () => {
  // Every row is 100 high and sits below the ones before it.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = [...document.querySelectorAll("li")].indexOf(this as HTMLLIElement) * 100;
    return { top } as DOMRect;
  });
  const joining = { ...late, id: "l2", name: "Mehta wedding" };
  reply.mockResolvedValueOnce(page([late, booked], "next")).mockResolvedValueOnce(page([joining]));
  renderApp(<EventsScreen />);
  await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
  await link("Mehta wedding");
  expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
});
