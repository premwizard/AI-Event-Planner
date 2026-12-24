import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TextLink } from "@/components/text-link";
import { AddQuote } from "@/features/quotes/add-quote";
import { DocumentScreen } from "@/features/quotes/document-screen";
import { eventKeys } from "@/features/events/event-queries";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { TypeQuote } from "@/features/quotes/type-quote";
import { ApiError, networkError } from "@/lib/api-error";
import { clearDrafts } from "@/lib/session";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith, PAGES, quoteWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  sessionStorage.clear();
});

const SAVE = "PUT /vendor-quotes/q1";
const CREATE = "POST /events/e1/vendor-quotes";
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const field = (name: string) => screen.findByLabelText(name);
const fail = (error: Error) => {
  throw error;
};
const drafts = () => Object.keys(sessionStorage).filter((name) => name.startsWith("draft:ana:"));

function api(more: Record<string, unknown> = {}) {
  return fakeApi({
    "GET /events/e1": eventWith(),
    "GET /vendor-quotes/q1": quoteWith({ version: 3 }),
    "GET /documents/d1": documentWith({ status: "failed", failure: { code: "ai_busy", message: "Busy" } }),
    "GET /documents/d1/pages": PAGES,
    [SAVE]: quoteWith({ status: "confirmed", version: 4 }),
    [CREATE]: quoteWith({ version: 1 }),
    ...more,
  });
}
const openQuote = () => renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);
const openTyping = () =>
  renderInWorkspace(
    <>
      <TextLink href="/settings">Settings</TextLink>
      <TypeQuote eventId="e1" />
    </>,
  );
const openDocument = () => renderInWorkspace(<DocumentScreen eventId="e1" documentId="d1" />);
/** Everything in memory is gone, as after a reload or signing in again. */
const reload = (open: () => unknown) => {
  cleanup();
  open();
};

describe("unsaved work", () => {
  it("comes back after an expired login, for a quote being corrected", async () => {
    api({ [SAVE]: () => fail(new ApiError(401, "invalid_login", "Sign in again")) });
    openQuote();
    await userEvent.type(await field("Terms"), "Final numbers");
    await userEvent.click(await button("Confirm quote"));
    reload(openQuote);
    expect(await field("Terms")).toHaveValue("Final numbers");
    // Only the changed values are unsaved, so the lines still belong to their words.
    expect(screen.queryByText(/has changed/)).not.toBeInTheDocument();
  });

  it("comes back for a quote that is typed in, and beside a document", async () => {
    api();
    openTyping();
    await userEvent.type(await field("Vendor"), "Saffron");
    reload(openTyping);
    expect(await field("Vendor")).toHaveValue("Saffron");
    reload(openDocument);
    await userEvent.click(await button("Type it in beside the text"));
    expect(await field("Vendor")).toHaveValue("");
    await userEvent.type(await field("Vendor"), "Beside");
    reload(openDocument);
    expect(await field("Vendor")).toHaveValue("Beside");
  });

  it("comes back for pasted text, and is gone once it was sent", async () => {
    api({ "POST /events/e1/documents": documentWith({ status: "queued" }) });
    const open = () => renderInWorkspace(<AddQuote eventId="e1" />);
    open();
    await userEvent.type(await field("Quote text"), "Dinner 500");
    reload(open);
    expect(await field("Quote text")).toHaveValue("Dinner 500");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Keep editing" }));
    await userEvent.click(await button("Read quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(drafts()).toEqual([]);
  });

  it("is removed by saving, and by signing out", async () => {
    api();
    openQuote();
    await userEvent.type(await field("Terms"), "Final");
    expect(drafts()).toHaveLength(1);
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(drafts()).toEqual([]);

    reload(openTyping);
    await userEvent.type(await field("Vendor"), "Saffron");
    clearDrafts();
    reload(openTyping);
    expect(await field("Vendor")).toHaveValue("");
  });

  it("is not kept when it was changed back", async () => {
    api();
    openQuote();
    await userEvent.type(await field("Terms"), "F{Backspace}");
    expect(drafts()).toEqual([]);
  });

  it("is asked about before leaving, and forgotten when the planner leaves", async () => {
    api();
    openTyping();
    await userEvent.type(await field("Vendor"), "Saffron");
    const left = vi.fn((event: MouseEvent) => event.preventDefault());
    document.body.addEventListener("click", left);
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(left).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    expect(left).toHaveBeenCalled();
    expect(drafts()).toEqual([]);
    document.body.removeEventListener("click", left);
  });

  it("is asked about by Cancel beside a document, and focus follows", async () => {
    api();
    openDocument();
    await userEvent.click(await button("Type it in beside the text"));
    await waitFor(async () => expect(await field("Vendor")).toHaveFocus());
    await userEvent.type(await field("Vendor"), "Saffron");
    await userEvent.click(await button("Cancel"));
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    await waitFor(async () => expect(await button("Type it in beside the text")).toHaveFocus());
    await userEvent.click(await button("Type it in beside the text"));
    expect(await field("Vendor")).toHaveValue("");
    // Nothing typed, so nothing to ask.
    await userEvent.click(await button("Cancel"));
    expect(await button("Type it in beside the text")).toBeInTheDocument();
  });
});

it("has the event loaded again after a quote is edited or removed", async () => {
  api({ "DELETE /vendor-quotes/q1": undefined });
  const outdated = (view: ReturnType<typeof openQuote>) =>
    view.client.getQueryState(eventKeys.one("e1"))?.isInvalidated;
  const editing = openQuote();
  await userEvent.click(await button("Confirm quote"));
  await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
  expect(outdated(editing)).toBe(true);
  cleanup();

  const removing = openQuote();
  await userEvent.type(await field("Terms"), "Mine");
  await userEvent.click(await button("Remove quote"));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(router.push).toHaveBeenCalledTimes(2));
  expect(outdated(removing)).toBe(true);
  expect(drafts()).toEqual([]);
});

describe("a lost reply", () => {
  const typeAll = async () => {
    await userEvent.type(await field("Vendor"), "Saffron");
    await userEvent.type(await field("Quote total"), "500");
  };

  it("is tried again under the same id, also after a reload", async () => {
    let lost = true;
    const saved = quoteWith({ vendor_name: "Saffron", total: "500.00", items: [], tax_included: "unknown" });
    const sent = api({ [CREATE]: () => (lost ? fail(networkError()) : saved) });
    openTyping();
    await typeAll();
    await userEvent.click(await button("Finish later"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No reply");
    await userEvent.click(await button("Finish later"));
    await waitFor(() => expect(sent.sent(CREATE)).toHaveLength(2));
    reload(openTyping);
    lost = false;
    await userEvent.click(await button("Finish later"));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const ids = (sent.sent(CREATE) as { request_id: string }[]).map((body) => body.request_id);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(ids).size).toBe(1);
    expect(sent.sent(SAVE)).toHaveLength(0);
  });

  it("does not undo what was changed before the second try", async () => {
    let lost = true;
    const first = quoteWith({ vendor_name: "Saffron", total: "500.00", items: [], version: 1 });
    const sent = api({ [CREATE]: () => (lost ? fail(networkError()) : first) });
    openTyping();
    await typeAll();
    await userEvent.click(await button("Finish later"));
    await screen.findByRole("alert");
    lost = false;
    await userEvent.type(await field("Terms"), "Half now");
    await userEvent.click(await button("Finish later"));
    await waitFor(() => expect(sent.sent(SAVE)).toMatchObject([{ terms: "Half now", total: "500.00", version: 1 }]));
    expect(sent.sent(SAVE)[0]).not.toHaveProperty("request_id");
  });

  it("opens the quote a document already has, with what was typed", async () => {
    const taken = new ApiError(409, "document_has_quote", "This document already has a quote", [{ quote_id: "q1" }]);
    api({ [CREATE]: () => fail(taken) });
    openDocument();
    await userEvent.click(await button("Type it in beside the text"));
    await userEvent.type(await field("Vendor"), "Saffron");
    await userEvent.click(await button("Finish later"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events/e1/quotes/q1"));
    reload(openQuote);
    expect(await field("Vendor")).toHaveValue("Saffron");
    expect(screen.getByText("This quote has changed")).toBeInTheDocument();
    // Only the vendor was typed, so the rest of the quote stays.
    await userEvent.click(await button("Keep my changes"));
    expect(await field("Vendor")).toHaveValue("Saffron");
    expect(await field("Line 1")).toHaveValue("Dinner");
    expect(await field("Quote total")).toHaveValue("1,45,000");
  });
});
