import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DocumentText } from "@/features/documents/document-text";
import { ApiError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith } from "../quotes/quote-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockReset();
  // jsdom has no layout, so it has no scrolling either.
  Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled(this);
  };
});
afterEach(() => window.history.replaceState(null, "", "/"));

const PAGES = [
  { number: 1, text: "The deposit is 50%" },
  { number: 2, text: "Cancel 30 days\nbefore. The deposit is 50%" },
];
const contract = documentWith({ kind: "contract", filename: "venue.pdf", page_count: 2 });
const gone = () => {
  throw new ApiError(404, "document_not_found", "Document not found");
};

function open(hash: string, more: Record<string, unknown> = {}) {
  window.history.replaceState(null, "", `/events/e1/documents/d1/text${hash}`);
  fakeApi({
    "GET /events/e1": eventWith(), "GET /documents/d1": contract, "GET /documents/d1/pages": PAGES, ...more,
  });
  return renderInWorkspace(<DocumentText eventId="e1" documentId="d1" />);
}
const marks = () => [...document.querySelectorAll("mark")].map((mark) => mark.textContent);

it("lights the words on their page only, and goes there", async () => {
  open("#page=2&words=The%20deposit%20is%2050%25");
  expect(await screen.findByRole("heading", { name: "venue.pdf" })).toBeInTheDocument();
  await waitFor(() => expect(marks()).toEqual(["The deposit is 50%"]));
  const lit = document.querySelector("mark");
  expect(screen.getByRole("article", { name: "Page 2 of 2" })).toContainElement(lit);
  expect(scrolled).toHaveBeenLastCalledWith(lit);
});

it("follows a new address on the same page", async () => {
  open("#page=1&words=deposit");
  await waitFor(() => expect(marks()).toEqual(["deposit"]));
  act(() => {
    window.location.hash = "#page=2&words=30%20days%20before";
  });
  await waitFor(() => expect(marks()).toEqual(["30 days\nbefore"]));
});

it("shows the page without a highlight when the words are not there", async () => {
  open("#page=2&words=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E");
  const page = await screen.findByRole("article", { name: "Page 2 of 2" });
  await waitFor(() => expect(scrolled).toHaveBeenLastCalledWith(page));
  expect(marks()).toEqual([]);
  expect(document.querySelector("img")).toBeNull();
});

it("opens at the top without an address, or with a broken one", async () => {
  open("#page=abc&words=%E0%A4%A");
  expect(await screen.findByRole("article", { name: "Page 1 of 2" })).toBeInTheDocument();
  expect(scrolled).not.toHaveBeenCalled();
});

it.each([
  ["the document", { "GET /documents/d1": gone }],
  ["its pages", { "GET /documents/d1/pages": gone }],
])("says that a document was removed, when %s cannot be found", async (_, answers) => {
  open("#page=1&words=deposit", answers);
  expect(await screen.findByRole("heading", { name: "This document was removed" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See the documents" })).toHaveAttribute("href", "/events/e1/documents");
});

it("says when it did not load", async () => {
  open("", {
    "GET /documents/d1": () => {
      throw new ApiError(400, "bad", "Not now.");
    },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("The document did not load");
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("says why a file has no text", async () => {
  open("", {
    "GET /documents/d1": { ...contract, status: "failed", failure: { code: "damaged", message: "Damaged." } },
  });
  expect(await screen.findByRole("heading", { name: "venue.pdf was not read" })).toBeInTheDocument();
  expect(screen.getByText("Damaged.")).toBeInTheDocument();
});
