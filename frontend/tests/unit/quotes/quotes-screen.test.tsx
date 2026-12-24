import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { QuotesScreen } from "@/features/quotes/quotes-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, lineWith, priceWith, renderInWorkspace } from "../../helpers/event-fakes";
import { comparedWith, comparisonWith, documentWith, page, quoteWith, summaryWith } from "./quote-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

function open(more: Record<string, unknown> = {}, wanted?: string) {
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "GET /events/e1/price": priceWith(),
    "GET /events/e1/documents": page([]),
    "GET /events/e1/vendor-quotes": page([summaryWith()]),
    "GET /events/e1/quote-comparison": comparisonWith(),
    ...more,
  });
  renderInWorkspace(<QuotesScreen eventId="e1" wanted={wanted} />);
  return api;
}
const row = async (name: string | RegExp) =>
  within(await screen.findByRole("table")).getByRole("rowheader", { name }).parentElement!;

const second = comparedWith({
  id: "q2", vendor_name: "Mithai", tax_included: "unknown", services: { desserts: "9000.00" },
  past_difference: "9000.00", deposit: "4500.00", deposit_percent: 50, expires_on: "2026-12-28", days_left: 4,
  total: "20000.00", category_amount: "9000.00",
});

describe("comparing", () => {
  it("shows vendors side by side with what is missing or unusual", async () => {
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [comparedWith(), second], services: ["food", "desserts"] }) });
    expect(await row("Food")).toHaveTextContent("Food1,45,000Not included");
    expect(await row("Desserts")).toHaveTextContent("DessertsNot included9,000");
    expect(await row(/Against/)).toHaveTextContent("5,000 less9,000 more");
    expect(await row("Tax")).toHaveTextContent("TaxIncludedNot stated");
    expect(await row("Deposit")).toHaveTextContent("50%");
    expect(await row("Offer ends")).toHaveTextContent("28 DecIn 4 days");
    // Part of a package.
    expect(screen.getByText("of 20,000 in all")).toBeInTheDocument();
  });

  it("chooses a vendor and shows the new price", async () => {
    let chosen = false;
    const api = open({
      "GET /events/e1/quote-comparison": () => comparisonWith({ quotes: [comparedWith({ selected: chosen })] }),
      "GET /events/e1/price": () =>
        chosen
          ? priceWith({ lines: [lineWith({ category: "catering", basis: "selected_quote", past_amount: "150000.00", vendors: ["Green Fork"] })], total: "174000.00" })
          : priceWith(),
      "PUT /vendor-quotes/q1/selected": () => {
        chosen = true;
        return quoteWith({ selected: true });
      },
    });
    await userEvent.click(await screen.findByRole("checkbox", { name: /Green Fork/ }));
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
    expect(api.sent("PUT /vendor-quotes/q1/selected")).toEqual([{ selected: true }]);
    expect(await screen.findByText("1,74,000")).toBeInTheDocument();
    expect(screen.getByText("1,50,000", { selector: "s" })).toBeInTheDocument();
  });

  it("warns about the same thing twice, and about a typed number that wins", async () => {
    const both = [comparedWith({ selected: true }), { ...second, selected: true }];
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: both, paid_twice: ["food"] }), "GET /events/e1/price": priceWith({ lines: [lineWith({ category: "catering", basis: "selected_quote" })] }) });
    expect(await screen.findByText("Paid twice: food")).toBeInTheDocument();
  });

  it("says when the planner's own number is used instead", async () => {
    // priceWith has a typed catering amount.
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [comparedWith({ selected: true })] }) });
    expect(await screen.findByText("The price uses the number you typed, not the quote")).toBeInTheDocument();
  });

  it("keeps the old choice when saving fails", async () => {
    open({
      "PUT /vendor-quotes/q1/selected": () => {
        throw new ApiError(503, "server_busy", "The server is busy.");
      },
    });
    await userEvent.click(await screen.findByRole("checkbox"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your choice was not saved. The server is busy.");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
});

describe("quotes that need care", () => {
  it("warns softly when an open-ended line may cover the same thing", async () => {
    open({ "GET /events/e1/quote-comparison": comparisonWith({ may_overlap: ["other"] }) });
    const words = await screen.findByText("These quotes may cover the same thing");
    // The highlighter is for what is certain.
    expect(words).not.toHaveClass("mark");
    expect(screen.queryByText(/Paid twice/)).not.toBeInTheDocument();
  });

  it("shows another currency, says why it cannot be chosen, and compares it with nothing", async () => {
    const abroad = comparedWith({ currency: "USD", category_amount: "1450000.00", past_difference: null });
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [abroad] }) });
    expect(await screen.findByText("USD 1,450,000")).toBeVisible();
    expect(screen.getByText("Enter its amounts in INR to choose it.")).toBeVisible();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(await row(/Against/)).toHaveTextContent("Nothing to compare");
    expect(await row("Food")).toHaveTextContent("USD 145,000");
  });

  it("says when the currency is not clear, and leads to the quote", async () => {
    const unclear = comparedWith({ currency: null, past_difference: null });
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [unclear] }) });
    expect(await screen.findByRole("checkbox", { name: /Green Fork/ })).toBeDisabled();
    expect(screen.getByRole("checkbox")).toHaveAccessibleDescription("Its currency is not clear.");
    expect(await row("Food")).toHaveTextContent("Food1,45,000");
    expect(screen.getByRole("link", { name: "Choose the currency of Green Fork" })).toHaveAttribute(
      "href", "/events/e1/quotes/q1",
    );
  });

  it("lets a chosen quote in another currency go", async () => {
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [comparedWith({ currency: "USD", selected: true })] }) });
    expect(await screen.findByRole("checkbox")).toBeEnabled();
    expect(screen.getByText("Not in INR, so the price is wrong while it is chosen.")).toBeVisible();
  });

  it("works with replies that do not have the new fields yet", async () => {
    const old = comparisonWith({ may_overlap: undefined, quotes: [comparedWith({ currency: undefined })] });
    open({ "GET /events/e1/quote-comparison": old });
    expect(await screen.findByRole("checkbox")).toBeEnabled();
    expect(await row("Food")).toHaveTextContent("Food1,45,000");
  });

  it("sizes every vendor's price for the longest one", async () => {
    const long = comparedWith({ id: "q2", category_amount: "10250000.50" });
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [comparedWith(), long] }) });
    const table = await screen.findByRole("table");
    expect(table.style.getPropertyValue("--letters")).toBe(String("1,02,50,000.50".length));
  });
});

describe("around the comparison", () => {
  it("lists what still has to be checked", async () => {
    open({
      "GET /events/e1/documents": page([
        documentWith({ id: "d2", filename: "scan.pdf", status: "failed", failure: { code: "image_only", message: "" } }),
        documentWith({ id: "d3", filename: "done.pdf" }),
      ]),
      "GET /events/e1/vendor-quotes": page([summaryWith({ status: "draft", vendor_name: "" })]),
    });
    expect(await screen.findByRole("link", { name: "See why scan.pdf" })).toHaveAttribute("href", "/events/e1/documents/d2");
    expect(screen.getByRole("link", { name: "Check Unnamed vendor" })).toHaveAttribute("href", "/events/e1/quotes/q1");
    expect(screen.queryByText("done.pdf")).not.toBeInTheDocument();
  });

  it("opens the wanted category, or the first with quotes", async () => {
    open({}, "nonsense");
    expect(await screen.findByRole("link", { name: "Catering" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Venue" })).toHaveAttribute("href", "/events/e1/quotes?category=venue");
  });

  it("tells what the price uses while there are no quotes", async () => {
    open({ "GET /events/e1/quote-comparison": comparisonWith({ quotes: [] }) });
    expect(await screen.findByText(/The price uses 1,50,000 from past events/)).toBeInTheDocument();
  });

  it("can only be looked at when the event is closed", async () => {
    open({ "GET /events/e1": eventWith({ stage: "completed" }) });
    expect(await screen.findByRole("checkbox")).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Add a quote" })).not.toBeInTheDocument();
  });

  it("asks for nothing about unread and unchecked quotes of a closed event", async () => {
    open({
      "GET /events/e1": eventWith({ stage: "cancelled" }),
      "GET /events/e1/vendor-quotes": page([summaryWith({ status: "draft", categories: [] })]),
      "GET /events/e1/documents": page([documentWith({ status: "failed" })]),
      "GET /events/e1/quote-comparison": comparisonWith({ quotes: [] }),
    });
    const list = await screen.findByRole("region", { name: "Not compared" });
    expect(await within(list).findByRole("link", { name: "Open fork.pdf" })).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Open Green Fork" })).toHaveAttribute("href", "/events/e1/quotes/q1");
    expect(await screen.findByText("No catering quotes.")).toBeInTheDocument();
    expect(screen.queryByText(/until you choose/)).not.toBeInTheDocument();
  });

  it("offers another try when loading fails", async () => {
    open({
      "GET /events/e1/vendor-quotes": () => {
        throw new ApiError(400, "odd", "It broke.");
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("The quotes did not load");
  });
});
