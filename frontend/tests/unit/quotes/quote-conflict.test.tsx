import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quoteKeys } from "@/features/quotes/quote-api";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith, itemWith, PAGES, quoteWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  sessionStorage.clear();
});

const SAVE = "PUT /vendor-quotes/q1";
const button = (name: string) => screen.findByRole("button", { name });
const field = (name: string) => screen.findByLabelText(name);
const fail = (error: Error) => {
  throw error;
};
const conflict = () => new ApiError(409, "quote_changed", "This quote was changed somewhere else");
const drafts = () => Object.keys(sessionStorage).filter((name) => name.startsWith("draft:ana:"));

function api(more: Record<string, unknown> = {}) {
  return fakeApi({
    "GET /events/e1": eventWith(),
    "GET /vendor-quotes/q1": quoteWith({ version: 3 }),
    "GET /documents/d1": documentWith({ quote_id: "q1" }),
    "GET /documents/d1/pages": PAGES,
    [SAVE]: quoteWith({ status: "confirmed", version: 4 }),
    ...more,
  });
}
const openQuote = () => renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);

describe("a quote that changed elsewhere", () => {
  const theirs = quoteWith({ version: 5, deposit: "9000.00" });

  /** Refuses the old version, as the API does. */
  function changed(now = theirs) {
    let loads = 0;
    return api({
      "GET /vendor-quotes/q1": () => (loads++ ? now : quoteWith({ version: 3 })),
      [SAVE]: (body: unknown) =>
        (body as { version: number }).version === now.version
          ? quoteWith({ status: "confirmed", version: now.version! + 1 })
          : fail(conflict()),
    });
  }

  it("sends the version it was corrected from", async () => {
    const sent = api();
    openQuote();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(sent.sent(SAVE)).toMatchObject([{ version: 3 }]));
  });

  it("works with an API that has no versions yet", async () => {
    const sent = api({ "GET /vendor-quotes/q1": quoteWith({ version: undefined }) });
    openQuote();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(sent.sent(SAVE)).toHaveLength(1));
    expect(sent.sent(SAVE)[0]).not.toHaveProperty("version");
  });

  it("keeps what was typed until the planner decides, and can save it", async () => {
    const sent = changed();
    openQuote();
    await userEvent.type(await field("Terms"), "Mine");
    await userEvent.click(await button("Confirm quote"));
    const notice = (await screen.findByText("This quote has changed")).closest("section")!;
    await waitFor(() => expect(notice).toHaveFocus());
    expect(await field("Terms")).toHaveValue("Mine");
    // Nothing is sent before the planner has chosen.
    await userEvent.click(await button("Confirm quote"));
    expect(sent.sent(SAVE)).toHaveLength(1);
    await userEvent.click(await button("Keep my changes"));
    expect(await field("Vendor")).toHaveFocus();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(sent.sent(SAVE)[1]).toMatchObject({ version: 5, terms: "Mine", deposit: "9000.00" }));
  });

  it("puts only this planner's changes on top of the newer quote", async () => {
    const now = quoteWith({
      version: 5, vendor_name: "Green Fork Ltd", deposit: "9000.00", notes: "Theirs", total: "150000.00",
      items: [itemWith({ amount: "150000.00" })],
    });
    const sent = changed(now);
    openQuote();
    // Both changed the notes, and this planner has just decided.
    await userEvent.type(await field("Your notes"), "Mine");
    await userEvent.click(await button("Confirm quote"));
    await screen.findByText("This quote has changed");
    // Only what both changed is named.
    expect(screen.getByText(/changed there too/)).toHaveTextContent("The notes were changed there too.");
    await userEvent.click(await button("Keep my changes"));
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(sent.sent(SAVE)[1]).toMatchObject({
      version: 5, vendor_name: "Green Fork Ltd", deposit: "9000.00", notes: "Mine", total: "150000.00",
      items: [{ id: "i1", amount: "150000.00" }],
    }));
  });

  it("keeps all of the planner's lines when any was changed, and says that the others go", async () => {
    const other = itemWith({ id: "i2", description: "Staff", service: "staff", amount: "5000.00" });
    const sent = changed(quoteWith({ version: 5, terms: "Theirs", items: [itemWith(), other] }));
    openQuote();
    await userEvent.type(await field("Line 1"), " for all");
    await userEvent.click(await button("Confirm quote"));
    expect(await screen.findByText(/lines were changed there too/i)).toBeInTheDocument();
    await userEvent.click(await button("Keep my changes"));
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(sent.sent(SAVE)).toHaveLength(2));
    const body = sent.sent(SAVE)[1] as { terms: string; items: { description: string }[] };
    expect(body.terms).toBe("Theirs");
    expect(body.items.map((item) => item.description)).toEqual(["Dinner for all"]);
  });

  it("says nothing about lines that only this planner changed", async () => {
    changed();
    openQuote();
    await userEvent.type(await field("Line 1"), " for all");
    await userEvent.click(await button("Confirm quote"));
    await screen.findByText("This quote has changed");
    expect(screen.queryByText(/lines were changed/i)).not.toBeInTheDocument();
  });

  it("can load the newer one", async () => {
    changed();
    openQuote();
    await userEvent.type(await field("Terms"), "Mine");
    await userEvent.click(await button("Confirm quote"));
    await userEvent.click(await button("Use the newer quote"));
    expect(await field("Terms")).toHaveValue("");
    expect(await field("Deposit")).toHaveValue("9,000");
    expect(drafts()).toEqual([]);
  });

  it("says so as soon as the newer one arrives, but only when something was typed", async () => {
    api();
    const { client } = openQuote();
    await field("Terms");
    act(() => void client.setQueryData(quoteKeys.one("q1"), theirs));
    await waitFor(async () => expect(await field("Deposit")).toHaveValue("9,000"));
    expect(screen.queryByText("This quote has changed")).not.toBeInTheDocument();
    await userEvent.type(await field("Terms"), "Mine");
    act(() => void client.setQueryData(quoteKeys.one("q1"), quoteWith({ version: 6 })));
    expect(await screen.findByText("This quote has changed")).toBeInTheDocument();
  });

  it("is saved without a question when only its version changed", async () => {
    const sent = changed(quoteWith({ version: 5 }));
    openQuote();
    await userEvent.type(await field("Terms"), "Mine");
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(sent.sent(SAVE)).toMatchObject([{ version: 3 }, { version: 5 }]);
  });

  it("knows its own change when only the reply was lost", async () => {
    const sent = changed(quoteWith({ version: 4, status: "confirmed", terms: "Mine", items: [itemWith()] }));
    openQuote();
    await userEvent.type(await field("Terms"), "Mine");
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(sent.sent(SAVE)).toHaveLength(1);
  });
});
