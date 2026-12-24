import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddQuote } from "@/features/quotes/add-quote";
import { DocumentScreen } from "@/features/quotes/document-screen";
import { QuoteScreen } from "@/features/quotes/quote-screen";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith, itemWith, PAGES, quoteWith } from "./quote-fakes";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  // Unsaved work of one test must not open in the next.
  sessionStorage.clear();
});

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const problem = (code: string, field: string, message: string) => ({ code, field, message, blocking: false });

function review(quote = quoteWith(), more: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /events/e1": eventWith(),
    "GET /vendor-quotes/q1": quote,
    "GET /documents/d1": documentWith({ quote_id: "q1" }),
    "GET /documents/d1/pages": PAGES,
    "PUT /vendor-quotes/q1": quoteWith({ status: "confirmed" }),
    ...more,
  });
  renderInWorkspace(<QuoteScreen eventId="e1" quoteId="q1" />);
  return api;
}

describe("checking a quote", () => {
  it("lights the words of the field in use, and finds the field of pressed words", async () => {
    review();
    const user = userEvent.setup();
    const pane = await screen.findByRole("region", { name: "Original quote" });
    await user.click(await screen.findByLabelText("Quote total"));
    await waitFor(() => expect(pane.querySelector("mark")).toHaveTextContent("Total 1,45,000.00"));
    await user.click(within(pane).getByText("Dinner 1,45,000.00"));
    expect(screen.getByLabelText("Line 1")).toHaveFocus();
    expect(pane.querySelector("mark")).toHaveTextContent("Dinner 1,45,000.00");
  });

  it("confirms, then shows the comparison", async () => {
    const api = review();
    await userEvent.click(await button("Confirm quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1/quotes?category=catering"));
    expect(api.sent("PUT /vendor-quotes/q1")).toMatchObject([{ confirm: true, total: "145000.00" }]);
  });

  it("splits a package and stops until the shares are given", async () => {
    const api = review(quoteWith({ items: [itemWith({ category: null, service: null, description: "Package" })] }));
    const user = userEvent.setup();
    await user.click(await button("Split Package"));
    expect(screen.getByText("One line needs an amount")).toBeInTheDocument();
    await user.click(await button("Confirm quote"));
    const [first, second] = screen.getAllByLabelText("What Package pays for");
    await waitFor(() => expect(first).toHaveFocus());
    expect(first).toHaveAccessibleDescription("Choose what this pays for");
    await user.selectOptions(first!, "catering:food");
    await user.selectOptions(second!, "venue:hire");
    const [one, two] = screen.getAllByLabelText("Amount of Package");
    await user.clear(one!);
    await user.type(one!, "1,00,000");
    await user.type(two!, "45000");
    expect(screen.getByText("Lines add up to 1,45,000")).toBeInTheDocument();
    await user.click(await button("Confirm quote"));
    await waitFor(() => expect(api.sent("PUT /vendor-quotes/q1")).toHaveLength(1));
    // Both halves name the line they came from.
    expect(api.sent("PUT /vendor-quotes/q1")[0]).toMatchObject({
      items: [{ id: "i1", amount: "100000.00" }, { id: "i1", category: "venue", amount: "45000.00" }],
    });
  });

  it("points at doubtful values until they are changed", async () => {
    review(quoteWith({ currency: "EUR", problems: [problem("unverified", "total", "Check this")] }));
    expect(await screen.findByText("Check this")).toBeInTheDocument();
    expect(screen.getByText("This quote cannot be chosen until its amounts are in INR.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Quote total"));
    await userEvent.type(screen.getByLabelText("Quote total"), "14,50,000");
    expect(screen.queryByText("Check this")).not.toBeInTheDocument();
    expect(screen.getByText("Lines are 13,05,000 under the quote total")).toBeInTheDocument();
  });

  it("keeps an unfinished quote as a draft", async () => {
    const api = review(quoteWith({ total: null }));
    await userEvent.click(await button("Finish later"));
    await waitFor(() => expect(api.sent("PUT /vendor-quotes/q1")).toMatchObject([{ confirm: false, total: null }]));
  });

  it("shows what the server refused at its field", async () => {
    const details = [{ field: "items.0", message: "Not this one" }];
    review(quoteWith(), {
      "PUT /vendor-quotes/q1": () => {
        throw new ApiError(422, "quote_incomplete", "This quote is not ready to confirm", details);
      },
    });
    await userEvent.click(await button("Confirm quote"));
    expect(await screen.findByRole("alert")).toHaveTextContent("not ready to confirm");
    expect(screen.getByLabelText("Line 1")).toHaveAccessibleDescription("Not this one");
  });

  it("asks before removing", async () => {
    const api = review(quoteWith(), { "DELETE /vendor-quotes/q1": undefined });
    await userEvent.click(await button("Remove quote"));
    const dialog = await screen.findByRole("dialog", { name: "Remove Green Fork?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(api.sent("DELETE /vendor-quotes/q1")).toHaveLength(1);
  });
});

describe("adding a quote", () => {
  const add = (answer: unknown) => {
    const api = fakeApi({ "GET /events/e1": eventWith(), "POST /events/e1/documents": answer });
    renderInWorkspace(<AddQuote eventId="e1" />);
    return api;
  };

  it("sends pasted words as a text file and opens the reading page", async () => {
    const api = add(documentWith({ status: "queued" }));
    await userEvent.type(screen.getByLabelText("Quote text"), "Dinner 500");
    await userEvent.click(await button("Read quote"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1/documents/d1"));
    const [body] = api.sent("POST /events/e1/documents") as FormData[];
    expect(body?.get("file")).toMatchObject({ name: "Pasted text.txt", type: "text/plain" });
  });

  it("opens the quote a repeated file already has", async () => {
    add(documentWith({ quote_id: "q7" }));
    await userEvent.upload(screen.getByLabelText("Quote file"), new File(["x"], "a.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/e1/quotes/q7"));
  });

  it("explains a refusal and offers the same file again", async () => {
    const api = add(() => {
      throw new ApiError(0, "network_error", "No reply from the server.");
    });
    await userEvent.click(await button("Read quote"));
    expect(screen.getByRole("alert")).toHaveTextContent("Paste the words of the quote first");
    await userEvent.upload(screen.getByLabelText("Quote file"), new File(["x"], "a.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("No reply from the server.")).toHaveFocus();
    await userEvent.click(await button("Try a.pdf again"));
    await waitFor(() => expect(api.sent("POST /events/e1/documents")).toHaveLength(2));
  });

  it("refuses an empty or a huge file without sending it", async () => {
    const api = add(null);
    const picker = screen.getByLabelText("Quote file");
    await userEvent.upload(picker, new File([], "a.pdf", { type: "application/pdf" }));
    expect(screen.getByRole("alert")).toHaveTextContent("empty");
    const huge = new File(["x"], "b.pdf", { type: "application/pdf" });
    Object.defineProperty(huge, "size", { value: 11 * 1024 * 1024 });
    await userEvent.upload(picker, huge);
    expect(screen.getByRole("alert")).toHaveTextContent("10 MB");
    expect(api.sent("POST /events/e1/documents")).toHaveLength(0);
  });
});

describe("while a document is read", () => {
  function read(document: unknown, more: Record<string, unknown> = {}) {
    const api = fakeApi({
      "GET /events/e1": eventWith(), "GET /documents/d1": document, "GET /documents/d1/pages": PAGES, ...more,
    });
    renderInWorkspace(<DocumentScreen eventId="e1" documentId="d1" />);
    return api;
  }
  const failed = (code: string) =>
    documentWith({ status: "failed", failure: { code, message: `Because of ${code}` } });

  it("says so, and says when it waits for the AI service", async () => {
    const failure = { code: "ai_busy", message: "The AI service is busy." };
    read(documentWith({ status: "queued", failure }));
    expect(await screen.findByText("The AI service is busy.")).toBeInTheDocument();
  });

  it("opens the quote as soon as there is one", async () => {
    read(documentWith({ quote_id: "q1" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/events/e1/quotes/q1"));
  });

  it("offers typing beside the text and trying again", async () => {
    const queued = documentWith({ status: "queued" });
    read(failed("ai_not_set_up"), { "POST /documents/d1/retry": queued, "POST /events/e1/vendor-quotes": quoteWith() });
    expect(await screen.findByText("Because of ai_not_set_up")).toBeInTheDocument();
    await userEvent.click(await button("Type it in beside the text"));
    expect(await screen.findByLabelText("Vendor")).toBeInTheDocument();
    expect(await screen.findByText(/Dinner 1,45,000.00/)).toBeInTheDocument();
    await userEvent.click(await button("Cancel"));
    await userEvent.click(await button("Try again"));
    expect(await screen.findByText("Reading the quote. You can leave this page.")).toBeInTheDocument();
  });

  it("does not offer to read a scan again", async () => {
    read(failed("image_only"), { "GET /documents/d1/pages": [] });
    expect(await screen.findByRole("link", { name: "Choose another file" })).toHaveAttribute("href", "/events/e1/quotes/new");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});
