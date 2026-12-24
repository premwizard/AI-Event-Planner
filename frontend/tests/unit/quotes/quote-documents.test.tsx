import { act, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentKeys, lookAgainIn } from "@/features/documents/document-api";
import { AddQuote } from "@/features/quotes/add-quote";
import { DocumentScreen } from "@/features/quotes/document-screen";
import { quoteKeys } from "@/features/quotes/quote-api";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { UncheckedQuotes } from "@/features/quotes/unchecked-quotes";
import { apiFetch } from "@/lib/api";
import { ApiError, networkError } from "@/lib/api-error";
import { downloadFile } from "@/lib/api-file";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith, page, PAGES, quoteWith, summaryWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-file", () => ({ downloadFile: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  sessionStorage.clear();
});
afterEach(() => void vi.useRealTimers());

const DOCUMENT = "GET /documents/d1";
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const reading = documentWith({ status: "reading" });
const pdf = (name = "a.pdf") => new File(["x"], name, { type: "application/pdf" });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function open(document: unknown, more: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /events/e1": eventWith(), [DOCUMENT]: document, "GET /documents/d1/pages": PAGES, ...more,
  });
  const view = renderInWorkspace(<DocumentScreen eventId="e1" documentId="d1" />);
  return { ...api, ...view };
}

describe("looking again", () => {
  it("starts quickly and gets slower", () => {
    const [soon, later, waiting] = [
      lookAgainIn([reading], 0),
      lookAgainIn([reading], 5 * 60_000),
      lookAgainIn([{ ...reading, failure: { code: "ai_busy", message: "" } }], 0),
    ];
    expect(soon).toBe(2_000);
    expect(later).toBeGreaterThan(5_000);
    expect(waiting).toBe(15_000);
  });

  it("goes on until the document has been read, and then stops", async () => {
    vi.useFakeTimers();
    let now = reading;
    const { sent } = open(() => now);
    await pass(0);
    expect(sent(DOCUMENT)).toHaveLength(1);
    await pass(6_100);
    expect(sent(DOCUMENT)).toHaveLength(4);
    now = documentWith({ quote_id: "q1" });
    await pass(2_000);
    expect(router.replace).toHaveBeenCalledWith("/events/e1/quotes/q1");
    const made = sent(DOCUMENT).length;
    await pass(60_000);
    expect(sent(DOCUMENT)).toHaveLength(made);
  });

  it("is quick again after the planner asks for another try", async () => {
    vi.useFakeTimers();
    let now = reading;
    const { sent } = open(() => now, { "POST /documents/d1/retry": () => (now = reading) });
    await pass(10 * 60_000);
    now = documentWith({ status: "failed", failure: { code: "interrupted", message: "Stopped" } });
    await pass(60_000);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await pass(0);
    const made = sent(DOCUMENT).length;
    await pass(4_100);
    expect(sent(DOCUMENT)).toHaveLength(made + 2);
  });

  it("ends when the document is gone", async () => {
    vi.useFakeTimers();
    let gone = false;
    const { sent } = open(() => {
      if (gone) throw new ApiError(404, "document_not_found", "Document not found");
      return reading;
    });
    await pass(0);
    gone = true;
    await pass(2_100);
    expect(screen.getByRole("alert")).toHaveTextContent("It may have been removed.");
    const made = sent(DOCUMENT).length;
    await pass(60_000);
    expect(sent(DOCUMENT)).toHaveLength(made);
  });
});

describe("a quote that has just been read", () => {
  it("is loaded into the list of quotes, from its own page", async () => {
    const { client } = open(documentWith({ quote_id: "q1" }));
    client.setQueryData(quoteKeys.ofEvent("e1"), page([]));
    client.setQueryData(documentKeys.ofEvent("e1"), page([reading]));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(client.getQueryState(quoteKeys.ofEvent("e1"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(documentKeys.ofEvent("e1"))?.isInvalidated).toBe(true);
  });

  it("is loaded into the list of quotes, from that list", async () => {
    fakeApi({ "GET /events/e1/documents": page([documentWith({ quote_id: "q1" })]) });
    const { client } = renderInWorkspace(<UncheckedQuotes eventId="e1" quotes={[]} />);
    client.setQueryData(quoteKeys.ofEvent("e1"), page([]));
    await waitFor(() => expect(client.getQueryState(quoteKeys.ofEvent("e1"))?.isInvalidated).toBe(true));
  });

  it("is not loaded again once it is there", async () => {
    fakeApi({ "GET /events/e1/documents": page([documentWith({ quote_id: "q1" })]) });
    const { client } = renderInWorkspace(<UncheckedQuotes eventId="e1" quotes={[]} />);
    client.setQueryData(quoteKeys.ofEvent("e1"), page([summaryWith()]));
    await waitFor(() => expect(client.getQueryData(documentKeys.ofEvent("e1"))).toBeDefined());
    expect(client.getQueryState(quoteKeys.ofEvent("e1"))?.isInvalidated).toBe(false);
  });
});

describe("the original", () => {
  function review(document = {}, more: Record<string, unknown> = {}) {
    const api = fakeApi({
      "GET /events/e1": eventWith(), "GET /vendor-quotes/q1": quoteWith(),
      [DOCUMENT]: documentWith({ quote_id: "q1", ...document }), "GET /documents/d1/pages": PAGES, ...more,
    });
    renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);
    return api;
  }

  it("says when its text did not load, and tries again", async () => {
    let broken = true;
    review({}, {
      "GET /documents/d1/pages": () => {
        if (broken) throw new ApiError(503, "busy", "Try again soon.");
        return PAGES;
      },
    });
    expect(await screen.findByText(/The text did not load/)).toBeInTheDocument();
    broken = false;
    await userEvent.click(await button("Try again"));
    expect(await screen.findByText("Dinner 1,45,000.00")).toBeInTheDocument();
    expect(screen.queryByText(/did not load/)).not.toBeInTheDocument();
  });

  it("shows that its text is loading", async () => {
    review({}, { "GET /documents/d1/pages": () => new Promise(() => {}) });
    expect(await screen.findByText("Loading the text")).toBeInTheDocument();
  });

  it("names the pages that were not read", async () => {
    review({ unread_pages: [2, 4] });
    expect(await screen.findByText("Pages 2 and 4 are pictures and were not read")).toBeInTheDocument();
  });

  it("has one unread page, or none, in plain words", async () => {
    review({ unread_pages: [3] });
    expect(await screen.findByText("Page 3 is a picture and was not read")).toBeInTheDocument();
  });

  it("is saved under its own name, on every screen size", async () => {
    review({ filename: "fork.pdf" });
    expect(await screen.findByText("fork.pdf")).toBeInTheDocument();
    const original = await button("Open the original");
    expect(original.closest('[class*="hidden"]')).toBeNull();
    await userEvent.click(original);
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith("/documents/d1/file", "fork.pdf"));
  });

  it("does not take typing away when its text did not load on a failed document", async () => {
    let broken = true;
    open(documentWith({ status: "failed", failure: { code: "ai_busy", message: "Busy" } }), {
      "GET /documents/d1/pages": () => {
        if (broken) throw new ApiError(503, "busy", "Try again soon.");
        return PAGES;
      },
    });
    const load = await button("Load the text");
    expect(screen.getByText(/The text did not load/)).toBeInTheDocument();
    broken = false;
    await userEvent.click(load);
    expect(await button("Type it in beside the text")).toBeInTheDocument();
  });
});

describe("sending a file", () => {
  const add = (answer: unknown) => {
    const api = fakeApi({ "GET /events/e1": eventWith(), "POST /events/e1/documents": answer });
    renderInWorkspace(<AddQuote eventId="e1" />);
    return api;
  };
  const refusing = (error: Error) => () => {
    throw error;
  };
  const choose = async () => userEvent.upload(await screen.findByLabelText("Quote file"), pdf());
  /** Whether the page took the drop, so that the browser does not open the file itself. */
  function dropOn(target: Element, files: File[], types = ["Files"]) {
    const event = createEvent.drop(target, { dataTransfer: { files, types } });
    fireEvent(target, event);
    return event.defaultPrevented;
  }

  it("has two minutes for a slow connection", async () => {
    add(documentWith({ status: "queued" }));
    await choose();
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const upload = vi.mocked(apiFetch).mock.calls.find(([, options]) => options?.method === "POST");
    expect(upload?.[1]?.timeoutMs).toBe(120_000);
  });

  it("opens a failed document that is read again, without its old text", async () => {
    fakeApi({ "GET /events/e1": eventWith(), "POST /events/e1/documents": documentWith({ status: "queued" }) });
    const { client } = renderInWorkspace(<AddQuote eventId="e1" />);
    client.setQueryData(documentKeys.one("d1"), documentWith({ status: "failed" }));
    client.setQueryData(documentKeys.pages("d1"), []);
    await choose();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1/documents/d1"));
    expect(client.getQueryData(documentKeys.one("d1"))).toMatchObject({ status: "queued" });
    expect(client.getQueryState(documentKeys.pages("d1"))?.isInvalidated).toBe(true);
  });

  it.each([
    ["old_encoding", "This text file is in an older format. Copy its text and paste it instead."],
    ["too_much_text", "There is too much text here. Keep only the part you need."],
  ])("says what to do after %s, and keeps the pasted words", async (code, message) => {
    // A new error each time, as each reply makes one.
    add(() => refusing(new ApiError(422, code, message))());
    await userEvent.type(await screen.findByLabelText("Quote text"), "Dinner 500");
    await choose();
    await waitFor(() => expect(screen.getByText(message)).toHaveFocus());
    expect(screen.queryByRole("button", { name: /again/ })).not.toBeInTheDocument();
    await userEvent.click(await button("Read quote"));
    await waitFor(() => expect(screen.getByText(message)).toHaveFocus());
    expect(screen.getByLabelText("Quote text")).toHaveValue("Dinner 500");
  });

  it("offers the same file again only when that can help", async () => {
    add(refusing(new ApiError(415, "unsupported_type", "Use a PDF or a text file.")));
    await choose();
    expect(await screen.findByText("Use a PDF or a text file.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /again/ })).not.toBeInTheDocument();
  });

  it.each([networkError(), new ApiError(503, "busy", "Busy")])("offers it after %s", async (error) => {
    add(refusing(error));
    await choose();
    expect(await button("Try a.pdf again")).toBeInTheDocument();
  });

  it("takes a file that is dropped anywhere on the page", async () => {
    const api = add(documentWith({ status: "queued" }));
    await screen.findByLabelText("Quote text");
    expect(dropOn(document.body, [pdf()])).toBe(true);
    await waitFor(() => expect(api.sent("POST /events/e1/documents")).toHaveLength(1));
    // Words that are dragged still go into the field.
    expect(dropOn(screen.getByLabelText("Quote text"), [], ["text/plain"])).toBe(false);
  });
});

it("offers only the original of an unread quote when the event is closed", async () => {
  open(documentWith({ status: "failed", failure: { code: "interrupted", message: "Stopped" } }), {
    "GET /events/e1": eventWith({ stage: "cancelled" }),
  });
  await userEvent.click(await button("Open the original"));
  expect(downloadFile).toHaveBeenCalledWith("/documents/d1/file", "fork.pdf");
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Back to the quotes" })).toHaveAttribute("href", "/events/e1/quotes");
  expect(screen.queryByRole("link", { name: "Choose another file" })).not.toBeInTheDocument();
});
