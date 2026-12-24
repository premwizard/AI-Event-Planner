import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { quoteWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  sessionStorage.clear();
});

const SAVE = "PUT /vendor-quotes/q1";
const message = "The quote's currency is not clear. Choose the currency its prices are in";
const problems = [{ code: "other_currency", field: "currency", message, blocking: false }];
/** The reply names the workspace's currency, although the quote only says "$". */
const unclear = quoteWith({ document_id: null, problems });
const field = (name: string) => screen.findByLabelText(name);
const confirm = async () => userEvent.click(await screen.findByRole("button", { name: "Confirm quote" }));

function open(more: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /events/e1": eventWith(), "GET /vendor-quotes/q1": unclear, [SAVE]: quoteWith(), ...more,
  });
  renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);
  return () => api.sent(SAVE) as { currency?: string; terms: string }[];
}

it("asks for the currency and settles nothing by itself", async () => {
  const sent = open();
  expect(await field("Currency")).toHaveValue("");
  expect(await field("Currency")).toHaveAccessibleDescription(message);
  expect(screen.queryByText(/cannot be chosen/)).not.toBeInTheDocument();
  await userEvent.type(await field("Terms"), "Half now");
  await confirm();
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).not.toHaveProperty("currency");
});

it.each(["INR", "USD"])("sends %s once the planner has picked it", async (code) => {
  const sent = open();
  await userEvent.selectOptions(await field("Currency"), code);
  expect(screen.queryByText(message)).not.toBeInTheDocument();
  expect(await field("Currency")).toHaveValue(code);
  await confirm();
  await waitFor(() => expect(sent()).toMatchObject([{ currency: code }]));
});

/** Someone else saves `now` while the form is open. */
function changedTo(now: typeof unclear) {
  let loads = 0;
  return open({
    "GET /vendor-quotes/q1": () => (loads++ ? now : unclear),
    [SAVE]: (body: unknown) => {
      if ((body as { version: number }).version === now.version) return quoteWith();
      throw new ApiError(409, "quote_changed", "Changed");
    },
  });
}

it("does not overwrite a currency that someone else picked meanwhile", async () => {
  const sent = changedTo({ ...unclear, version: 2, problems: [] });
  await userEvent.selectOptions(await field("Currency"), "USD");
  await confirm();
  expect(await screen.findByText("This quote has changed")).toBeInTheDocument();
  expect(sent()).toHaveLength(1);
});

it("never sends an open question as an answer", async () => {
  const sent = changedTo({ ...unclear, version: 2, currency: "USD" });
  await userEvent.type(await field("Terms"), "Mine");
  await confirm();
  await userEvent.click(await screen.findByRole("button", { name: "Keep my changes" }));
  await confirm();
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]).toMatchObject({ terms: "Mine" });
  expect(sent()[1]).not.toHaveProperty("currency");
});

it("does not take an unclear quote for its own saved answer", async () => {
  const sent = changedTo({ ...unclear, version: 2, status: "confirmed" });
  await userEvent.selectOptions(await field("Currency"), "INR");
  await confirm();
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]).toMatchObject({ currency: "INR", version: 2 });
});
