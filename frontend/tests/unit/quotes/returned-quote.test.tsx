import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuoteForm } from "@/features/quotes/quote-form";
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
  sessionStorage.clear();
});

type Answer = { ok: () => void; fail: (error?: Error) => void };
const answers: Answer[] = [];
afterEach(async () => {
  // A save without an answer would still count as running in the next test.
  // An answer can lead to one more save.
  while (answers.length > 0) await act(async () => answers.splice(0).forEach((one) => one.ok()));
});

const CREATE = "POST /events/e1/vendor-quotes";
const SAVE = "PUT /vendor-quotes/q1";
type Sent = { request_id: string; vendor_name: string; terms: string };
const field = (name: string) => screen.findByLabelText(name);
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const kept = () => JSON.stringify(sessionStorage);

/** Every save waits until the test answers it. */
function open(form = <TypeQuote eventId="e1" />) {
  const later = () =>
    new Promise((resolve, reject) => {
      answers.push({ ok: () => resolve(quoteWith()), fail: (error = networkError()) => reject(error) });
    });
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "GET /vendor-quotes/q1": quoteWith(),
    "GET /documents/d1": documentWith({ quote_id: "q1" }),
    "GET /documents/d1/pages": PAGES,
    [CREATE]: later,
    [SAVE]: later,
  });
  function Pages() {
    const [shown, setShown] = useState(true);
    return (
      <>
        <button onClick={() => setShown((now) => !now)}>Other page</button>
        {shown && form}
      </>
    );
  }
  renderInWorkspace(<Pages />);
  const answer = (index: number, how: "ok" | "fail", error?: Error) =>
    act(async () => answers[index]![how](error));
  return { sent: (key = CREATE) => api.sent(key) as Sent[], answer };
}

async function leaveWhileSaving(vendor: string) {
  await userEvent.type(await field("Vendor"), vendor);
  await press("Finish later");
  await screen.findByRole("button", { name: "Saving" });
  await press("Other page");
}

describe("a new quote that is left while it is being saved", () => {
  it("is not offered again, and the next one gets its own id", async () => {
    const { sent, answer } = open();
    await leaveWhileSaving("First");
    await press("Other page");
    expect(await field("Vendor")).toHaveValue("");
    await userEvent.type(await field("Vendor"), "Second");
    await answer(0, "ok");
    // The first quote's answer must not touch the second one's draft either.
    expect(await field("Vendor")).toHaveValue("Second");
    expect(kept()).toContain("Second");
    expect(kept()).not.toContain("First");
    await press("Finish later");
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.vendor_name).toBe("Second");
    expect(sent()[1]!.request_id).not.toBe(sent()[0]!.request_id);
  });

  it("comes back under its own id when that failed, and says so", async () => {
    const { sent, answer } = open();
    await leaveWhileSaving("First");
    await answer(0, "fail");
    await press("Other page");
    expect(await field("Vendor")).toHaveValue("First");
    expect(screen.getByText("First may not have been saved. Here it is again.")).toBeInTheDocument();
    await press("Finish later");
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.request_id).toBe(sent()[0]!.request_id);
  });

  it("comes back into a form that is open but still empty", async () => {
    const { answer } = open();
    await leaveWhileSaving("First");
    await press("Other page");
    expect(await field("Vendor")).toHaveValue("");
    await answer(0, "fail");
    expect(await field("Vendor")).toHaveValue("First");
  });

  it("waits for the draft that was started meanwhile, so neither is lost", async () => {
    const { sent, answer } = open();
    await leaveWhileSaving("First");
    await press("Other page");
    await userEvent.type(await field("Vendor"), "Second");
    await answer(0, "fail");
    expect(await field("Vendor")).toHaveValue("Second");
    expect(screen.getByText("First may not have been saved. It comes back after this one.")).toBeInTheDocument();
    await press("Finish later");
    await waitFor(() => expect(sent()).toHaveLength(2));
    await answer(1, "ok");
    await press("Other page");
    await press("Other page");
    expect(await field("Vendor")).toHaveValue("First");
    expect(sent()[1]!.request_id).not.toBe(sent()[0]!.request_id);
  });

  it("does not come back after signing out", async () => {
    const { answer } = open();
    await leaveWhileSaving("First");
    clearDrafts();
    await answer(0, "fail");
    expect(kept()).not.toContain("First");
  });
});

it("starts a new id when everything is erased after a failed save", async () => {
  const { sent, answer } = open();
  await userEvent.type(await field("Vendor"), "First");
  await press("Finish later");
  await answer(0, "fail");
  await userEvent.clear(await field("Vendor"));
  await userEvent.type(await field("Vendor"), "Second");
  await press("Finish later");
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]!.request_id).not.toBe(sent()[0]!.request_id);
});

it("keeps a failed correction beside the one that was started after it", async () => {
  const { sent, answer } = open(<QuoteScreen eventId="e1" quoteId="q1" />);
  await userEvent.type(await field("Terms"), "Older");
  await press("Confirm quote");
  await waitFor(() => expect(sent(SAVE)).toHaveLength(1));
  await press("Other page");
  await press("Other page");
  await userEvent.type(await field("Your notes"), "Newer");
  await answer(0, "fail");
  expect(await field("Terms")).toHaveValue("");
  expect(
    screen.getByText("Your earlier changes may not have been saved. They come back after these."),
  ).toBeInTheDocument();
  expect(kept()).toContain("Older");
  expect(kept()).toContain("Newer");
});

it("brings a refused correction back when the quote is opened again", async () => {
  const { answer } = open(<QuoteScreen eventId="e1" quoteId="q1" />);
  await userEvent.type(await field("Terms"), "Mine");
  await press("Confirm quote");
  await press("Other page");
  await answer(0, "fail", new ApiError(422, "quote_incomplete", "No"));
  await press("Other page");
  expect(await field("Terms")).toHaveValue("Mine");
  expect(
    screen.getByText("Your earlier changes may not have been saved. Here they are again."),
  ).toBeInTheDocument();
});

describe("closing the tab", () => {
  const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("is asked about during a save, also after leaving the form, and not after it", async () => {
    const { answer } = open();
    await userEvent.type(await field("Vendor"), "First");
    await press("Finish later");
    await screen.findByRole("button", { name: "Saving" });
    expect(asks()).toBe(true);
    await press("Other page");
    expect(asks()).toBe(true);
    await answer(0, "ok");
    expect(asks()).toBe(false);
  });
});

it("offers a failed quote at the one that its document got meanwhile", async () => {
  const { answer } = open(<QuoteForm eventId="e1" quote={null} documentId="d1" />);
  await leaveWhileSaving("First");
  await press("Other page");
  await leaveWhileSaving("Second");
  await answer(1, "ok");
  await answer(0, "fail");
  cleanup();
  open(<QuoteScreen eventId="e1" quoteId="q1" />);
  expect(await field("Vendor")).toHaveValue("First");
  expect(screen.getByText("This quote has changed")).toBeInTheDocument();
});
