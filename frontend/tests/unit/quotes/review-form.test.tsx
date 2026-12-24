import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { TypeQuote } from "@/features/quotes/type-quote";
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
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const field = (name: string) => screen.findByLabelText(name);
const refuse = (field: string, message: string) => () => {
  throw new ApiError(422, "quote_incomplete", "This quote is not ready to confirm", [{ field, message }]);
};

function review(quote = quoteWith(), more: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "GET /vendor-quotes/q1": quote,
    "GET /documents/d1": documentWith({ quote_id: "q1" }),
    "GET /documents/d1/pages": PAGES,
    [SAVE]: quoteWith({ status: "confirmed" }),
    ...more,
  });
  renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);
  return api;
}

function typeIn() {
  const api = fakeApi({ "GET /events/e1": eventWith(), "POST /events/e1/vendor-quotes": quoteWith() });
  renderInWorkspace(<TypeQuote eventId="e1" />);
  return api;
}

const DINNER = itemWith({ id: "i1", description: "Dinner", amount: "100.00", source: { page: 1, words: "Dinner 100", verified: true } });
const STAFF = itemWith({ id: "i2", description: "Staff", amount: "200.00", service: "staff", source: { page: 1, words: "Staff 200", verified: true } });
const TWO_LINES = quoteWith({ items: [DINNER, STAFF], total: "300.00", sources: {} });
const TEXT = { "GET /documents/d1/pages": [{ number: 1, text: "Dinner 100\nStaff 200\nTotal 300" }] };

describe("lines", () => {
  it("light their own words after another line is split or removed", async () => {
    review(TWO_LINES, TEXT);
    const pane = await screen.findByRole("region", { name: "Original quote" });
    await userEvent.click(await button("Split Dinner"));
    await userEvent.click(await field("Line 3"));
    await waitFor(() => expect(pane.querySelector("mark")).toHaveTextContent("Staff 200"));
    // Both halves come from the same words.
    await userEvent.click(await field("Line 2"));
    expect(pane.querySelector("mark")).toHaveTextContent("Dinner 100");
    await userEvent.click(within(pane).getByText("Staff 200"));
    expect(await field("Line 3")).toHaveFocus();

    await userEvent.click(screen.getAllByRole("button", { name: "Remove Dinner" })[0]!);
    await userEvent.click(within(pane).getByText("Staff 200"));
    expect(await field("Line 2")).toHaveFocus();
  });

  it("keep their warnings when the lines above them change", async () => {
    const problems = [{ code: "unverified", field: "items.1", message: "Check this", blocking: false }];
    review({ ...TWO_LINES, problems }, TEXT);
    await userEvent.click(await button("Remove Dinner"));
    expect(screen.getByText("Check this")).toBeInTheDocument();
    await userEvent.type(await field("Amount of Staff"), "0");
    expect(screen.queryByText("Check this")).not.toBeInTheDocument();
  });

  it("can be removed at any time, and focus stays in the lines", async () => {
    review(TWO_LINES, TEXT);
    await userEvent.click(await button("Add a line"));
    expect(await field("Line 3")).toHaveFocus();
    await userEvent.click(await button("Remove Dinner"));
    expect(await field("Line 1")).toHaveFocus();
    expect(await field("Line 1")).toHaveValue("Staff");
    await userEvent.click(await button("Remove line 2"));
    expect(await field("Line 1")).toHaveFocus();
    // The last row is the place to type in.
    expect(screen.queryByRole("button", { name: "Remove Staff" })).not.toBeInTheDocument();
  });
});

describe("tax", () => {
  it("does not count, send or stop at an amount that is hidden", async () => {
    const api = review(quoteWith({ tax_included: "no" }));
    await userEvent.type(await field("Tax amount"), "4.800");
    await userEvent.selectOptions(await field("Tax"), "unknown");
    expect(screen.queryByLabelText("Tax amount")).not.toBeInTheDocument();
    expect(screen.getByText("Lines add up to 1,45,000")).toBeInTheDocument();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent(SAVE)).toMatchObject([{ tax_included: "unknown", tax_amount: null }]));
  });

  it("is sent with the quote", async () => {
    const api = review(quoteWith({ tax_included: "no", total: "150000.00" }));
    await userEvent.type(await field("Tax amount"), "5,000");
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent(SAVE)).toMatchObject([{ tax_included: "no", tax_amount: "5000.00" }]));
  });

  it("is marked as doubtful also when it is included", async () => {
    const problems = [{ code: "unverified", field: "tax_amount", message: "Check this", blocking: false }];
    review(quoteWith({ tax_included: "yes", tax_amount: "500.00", problems }));
    expect(await field("Tax amount")).toHaveAccessibleDescription("Check this");
  });
});

it("warns at the deposit when it is more than the total", async () => {
  const message = "The deposit is more than the quote total";
  const problems = [{ code: "deposit_above_total", field: "deposit", message, blocking: false }];
  review(quoteWith({ deposit: "200000.00", problems }));
  expect(await field("Deposit")).toHaveAccessibleDescription(message);
});

describe("a refusal", () => {
  it("about all lines stands above them and gets the focus", async () => {
    review(quoteWith(), { [SAVE]: refuse("items", "A discount is larger than the lines of its category") });
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(screen.getByText(/A discount is larger/)).toHaveFocus());
  });

  it("about a description stands at its line, and goes when the planner changes it", async () => {
    review(quoteWith(), { [SAVE]: refuse("body.items.0.description", "Too long") });
    expect(await field("Line 1")).toHaveAttribute("maxlength", "300");
    await userEvent.click(await button("Confirm quote"));
    await waitFor(async () => expect(await field("Line 1")).toHaveAccessibleDescription("Too long"));
    await userEvent.type(await field("Line 1"), "s");
    expect(screen.queryByText("Too long")).not.toBeInTheDocument();
  });

  it("stays when the amount in use is only written more neatly", async () => {
    review(quoteWith({ vendor_name: "" }));
    await userEvent.type(await field("Deposit"), "1000{Enter}");
    await waitFor(async () => expect(await field("Vendor")).toHaveFocus());
    expect(await field("Vendor")).toHaveAccessibleDescription("Enter the vendor's name");
    expect(await field("Deposit")).toHaveValue("1,000");
  });

  it("comes from the form itself for an amount without end", async () => {
    const api = review();
    await userEvent.type(await field("Deposit"), "99999999999999");
    await userEvent.click(await button("Finish later"));
    expect(await field("Deposit")).toHaveAccessibleDescription("This amount is too large");
    expect(api.sent(SAVE)).toHaveLength(0);
  });
});

it("asks for nothing on a form nobody has typed in", async () => {
  typeIn();
  const total = await field("Quote total");
  expect(screen.queryByText("One line needs an amount")).not.toBeInTheDocument();
  expect(total).not.toHaveClass("bg-mark!");
  await userEvent.type(await field("Vendor"), "S");
  expect(screen.getByText("One line needs an amount")).toBeInTheDocument();
  expect(total).toHaveClass("bg-mark!");
});

describe("currency", () => {
  it("is out of sight until the planner asks for it, and is then sent", async () => {
    const api = review();
    await field("Vendor");
    expect(screen.queryByLabelText("Currency")).not.toBeInTheDocument();
    await userEvent.click(await button("Change currency"));
    expect(await field("Currency")).toHaveFocus();
    expect(screen.queryByText(/cannot be chosen/)).not.toBeInTheDocument();
    await userEvent.selectOptions(await field("Currency"), "USD");
    expect(await field("Currency")).toHaveAccessibleDescription(
      "This quote cannot be chosen until its amounts are in INR.",
    );
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent(SAVE)).toMatchObject([{ currency: "USD" }]));
  });

  it("is shown when it is not the workspace's, and stays while it is corrected", async () => {
    const api = review(quoteWith({ currency: "USD" }));
    expect(await field("Currency")).toHaveValue("USD");
    expect(screen.queryByRole("button", { name: "Change currency" })).not.toBeInTheDocument();
    await userEvent.selectOptions(await field("Currency"), "INR");
    expect(screen.queryByText(/cannot be chosen/)).not.toBeInTheDocument();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent(SAVE)).toMatchObject([{ currency: "INR" }]));
  });

  const UNTICK = "Untick this quote before changing its currency.";
  const differs = () => {
    throw new ApiError(409, "currency_differs", "This quote is in USD, and your prices are in INR");
  };

  it("is left alone when nobody touched it, and can be asked for after all other fields", async () => {
    const api = review();
    const change = await button("Change currency");
    const last = await field("Your notes");
    expect(last.compareDocumentPosition(change)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent(SAVE)).toHaveLength(1));
    expect(api.sent(SAVE)[0]).not.toHaveProperty("currency");
  });

  it.each([
    ["chosen", true],
    ["chosen meanwhile", false],
  ])("of a quote that is %s: one sentence says what to do", async (_name, selected) => {
    review(quoteWith({ selected }), { [SAVE]: differs });
    await userEvent.click(await button("Change currency"));
    await userEvent.selectOptions(await field("Currency"), "USD");
    if (selected) expect(await field("Currency")).toHaveAccessibleDescription(UNTICK);
    await userEvent.click(await button("Confirm quote"));
    await waitFor(async () => expect(await field("Currency")).toBeInvalid());
    expect(await field("Currency")).toHaveAccessibleDescription(UNTICK);
    expect(screen.queryByText(/your prices are in/)).not.toBeInTheDocument();
  });
});

it("shows a quote of a finished event without fields to change", async () => {
  review(quoteWith({ status: "confirmed", terms: "Final numbers", deposit: "5000.00" }), {
    "GET /events/e1": eventWith({ stage: "cancelled" }),
  });
  expect(await screen.findByRole("heading", { name: "Green Fork" })).toBeInTheDocument();
  expect(screen.getByText("Final numbers")).toBeInTheDocument();
  expect(screen.getByText("5,000")).toBeInTheDocument();
  expect(await screen.findByRole("region", { name: "Original quote" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Save|Remove|Confirm/ })).not.toBeInTheDocument();
});

it("keeps the button busy until the page changes", async () => {
  const api = typeIn();
  await userEvent.type(await field("Vendor"), "Saffron");
  await userEvent.click(await button("Finish later"));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  await act(async () => {});
  await userEvent.click(await button("Saving"));
  await userEvent.type(await field("Vendor"), "{Enter}");
  expect(api.sent("POST /events/e1/vendor-quotes")).toHaveLength(1);
});
