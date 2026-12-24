import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ComparedQuote } from "@/features/quotes/quote-api";
import { QuotesScreen } from "@/features/quotes/quotes-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, lineWith, priceWith, renderInWorkspace } from "../../helpers/event-fakes";
import { comparedWith, comparisonWith, page, quoteWith, summaryWith } from "./quote-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const busy = () => new ApiError(503, "server_busy", "The server is busy.");
const lost = () => new ApiError(0, "timeout", "It may have been saved.", [], true);
const box = (name: RegExp) => screen.findByRole("checkbox", { name });
const fork = comparedWith();
const mithai = comparedWith({ id: "q2", vendor_name: "Mithai" });

/** A server that remembers what was chosen. `before` can wait or refuse. */
function open({ quotes = [fork, mithai], before = async () => {}, more = {} }: {
  quotes?: ComparedQuote[];
  before?: (id: string, selected: boolean) => Promise<void> | void;
  more?: Record<string, unknown>;
} = {}) {
  let saved = quotes;
  const choose = (id: string) => async (body: unknown) => {
    const { selected } = body as { selected: boolean };
    await before(id, selected);
    saved = saved.map((quote) => (quote.id === id ? { ...quote, selected } : quote));
    return quoteWith({ id, selected });
  };
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "GET /events/e1/price": priceWith(),
    "GET /events/e1/documents": page([]),
    "GET /events/e1/vendor-quotes": page([summaryWith(), summaryWith({ id: "q2", vendor_name: "Mithai" })]),
    "GET /events/e1/quote-comparison": () => comparisonWith({ quotes: saved }),
    "PUT /vendor-quotes/q1/selected": choose("q1"),
    "PUT /vendor-quotes/q2/selected": choose("q2"),
    ...more,
  });
  renderInWorkspace(<QuotesScreen eventId="e1" wanted={undefined} />);
  return { ...api, saved: () => saved };
}
function later() {
  let go = () => {};
  const wait = new Promise<void>((resolve) => (go = resolve));
  return { wait, go: () => go() };
}

describe("a choice on its way", () => {
  it("can be taken back at once, and the last word wins", async () => {
    const first = later();
    const api = open({ before: (_id, selected) => (selected ? first.wait : undefined) });
    await userEvent.click(await box(/Green Fork/));
    await userEvent.click(await box(/Green Fork/));
    expect(await box(/Green Fork/)).not.toBeChecked();
    // One at a time, or the older could arrive last.
    expect(api.sent("PUT /vendor-quotes/q1/selected")).toEqual([{ selected: true }]);
    first.go();
    await waitFor(() =>
      expect(api.sent("PUT /vendor-quotes/q1/selected")).toEqual([{ selected: true }, { selected: false }]),
    );
    await waitFor(async () => expect(await box(/Green Fork/)).toHaveAttribute("aria-busy", "false"));
    expect(await box(/Green Fork/)).not.toBeChecked();
    expect(api.saved()[0]?.selected).toBe(false);
  });

  it("keeps the bar faint until every choice is saved", async () => {
    const slow = later();
    open({ before: (id) => (id === "q1" ? slow.wait : undefined) });
    const figures = () => screen.getByText("Client price").closest("dl");
    await userEvent.click(await box(/Green Fork/));
    expect(figures()).toHaveClass("opacity-50");
    await userEvent.click(await box(/Mithai/));
    await waitFor(async () => expect(await box(/Mithai/)).toHaveAttribute("aria-busy", "false"));
    expect(figures()).toHaveClass("opacity-50");
    slow.go();
    await waitFor(() => expect(figures()).not.toHaveClass("opacity-50"));
  });
});

describe("a choice that fails", () => {
  it("is reported also when a later one works, until it is tried again", async () => {
    let refuse = true;
    const first = later();
    open({
      before: async (id) => {
        if (id !== "q1" || !refuse) return;
        await first.wait;
        throw busy();
      },
    });
    await userEvent.click(await box(/Green Fork/));
    await userEvent.click(await box(/Mithai/));
    await waitFor(async () => expect(await box(/Mithai/)).toHaveAttribute("aria-busy", "false"));
    first.go();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Green Fork: Your choice was not saved. The server is busy.",
    );
    expect(await box(/Green Fork/)).not.toBeChecked();
    expect(await box(/Mithai/)).toBeChecked();
    refuse = false;
    await userEvent.click(await box(/Green Fork/));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    await waitFor(async () => expect(await box(/Green Fork/)).toBeChecked());
  });

  it("does not claim that nothing was saved after a lost reply, and loads the quotes again", async () => {
    let arrived = false;
    const api = open({
      more: {
        "GET /events/e1/quote-comparison": () => comparisonWith({ quotes: [comparedWith({ selected: arrived })] }),
        "PUT /vendor-quotes/q1/selected": () => {
          arrived = true;
          throw lost();
        },
      },
    });
    await userEvent.click(await box(/Green Fork/));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Green Fork: It may have been saved\.$/);
    expect(await box(/Green Fork/)).toBeChecked();
    expect(api.sent("GET /events/e1/quote-comparison").length).toBeGreaterThan(1);
  });

  it("says why when the currency turns out to be another one", async () => {
    let currency = "INR";
    open({
      more: {
        "GET /events/e1/quote-comparison": () => comparisonWith({ quotes: [comparedWith({ currency })] }),
        "PUT /vendor-quotes/q1/selected": () => {
          currency = "USD";
          throw new ApiError(409, "currency_differs", "This quote is in USD, and your prices are in INR.");
        },
      },
    });
    await userEvent.click(await box(/Green Fork/));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Green Fork: Your choice was not saved. This quote is in USD, and your prices are in INR.",
    );
    expect(await box(/Green Fork/)).toBeDisabled();
  });
});

describe("the bar", () => {
  const chosen = priceWith({
    lines: [lineWith({ category: "catering", basis: "selected_quote", vendors: ["Green Fork"] })],
    total: "174000.00",
  });

  it("does not pass off the old price as the new one", async () => {
    let works = true;
    let choices = 0;
    open({
      before: () => {
        choices += 1;
        works = false;
      },
      more: {
        "GET /events/e1/price": () => {
          if (!works) throw new ApiError(400, "odd", "No.");
          return choices ? chosen : priceWith();
        },
      },
    });
    await userEvent.click(await box(/Green Fork/));
    expect(await screen.findByText("The new price did not load.")).toBeVisible();
    expect(await box(/Green Fork/)).toBeChecked();
    expect(screen.getByText("Client price").closest("dl")).toHaveClass("opacity-50");
    works = true;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("1,74,000")).toBeVisible();
    expect(screen.queryByText("The new price did not load.")).not.toBeInTheDocument();
    expect(screen.getByText("Client price").closest("dl")).not.toHaveClass("opacity-50");
    // The pressed button has gone.
    expect(screen.getByRole("link", { name: "Review the price" })).toHaveFocus();
  });

  it("keeps the tick when only the comparison did not load again", async () => {
    let works = true;
    open({
      before: () => void (works = false),
      more: {
        "GET /events/e1/quote-comparison": () => {
          if (!works) throw new ApiError(400, "odd", "No.");
          return comparisonWith({ quotes: [fork] });
        },
      },
    });
    await userEvent.click(await box(/Green Fork/));
    expect(await screen.findByText("The new price did not load.")).toBeVisible();
    expect(await box(/Green Fork/)).toBeChecked();
  });

  it("stays, and keeps the way to the price, when the price never loaded", async () => {
    open({
      more: {
        "GET /events/e1/price": () => {
          throw new ApiError(400, "odd", "No.");
        },
      },
    });
    expect(await screen.findByText("The price did not load.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Review the price" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus());
  });

  it("says what the price leaves out, and nothing when it is whole", async () => {
    open({ more: { "GET /events/e1/price": priceWith({ complete: false, cost: null, total: null, missing: ["venue", "music"] }) } });
    expect(await screen.findByText("Without venue and music")).toBeVisible();
  });

  it("does not repeat the category that has no price yet", async () => {
    const lines = [lineWith({ category: "catering", amount: null })];
    const gaps = { complete: false, cost: null, total: null, lines };
    let missing = ["catering"];
    open({ more: { "GET /events/e1/price": () => priceWith({ ...gaps, missing: missing as never }) } });
    expect(await screen.findByText("No price yet")).toBeVisible();
    expect(screen.queryByText(/^Without/)).not.toBeInTheDocument();
    missing = ["catering", "music"];
    await userEvent.click(await box(/Green Fork/));
    expect(await screen.findByText("Without music")).toBeVisible();
  });

  it("fades what it leaves out together with the old figures", async () => {
    let works = true;
    open({
      before: () => {
        works = false;
      },
      more: {
        "GET /events/e1/price": () => {
          if (!works) throw new ApiError(400, "odd", "No.");
          return priceWith({ complete: false, missing: ["music"] });
        },
      },
    });
    expect(await screen.findByText("Without music")).not.toHaveClass("opacity-50");
    await userEvent.click(await box(/Green Fork/));
    await screen.findByText("The new price did not load.");
    expect(screen.getByText("Without music")).toHaveClass("opacity-50");
  });

  it("does not mention gaps when there are none", async () => {
    open();
    await screen.findByText("Client price");
    expect(screen.queryByText(/^Without/)).not.toBeInTheDocument();
  });
});
