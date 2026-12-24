import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsScreen } from "@/features/documents/documents-screen";
import { apiFetch } from "@/lib/api";
import { ApiError, networkError } from "@/lib/api-error";
import { eventWith, fakeApi, renderInWorkspace } from "../../helpers/event-fakes";
import { documentWith, page } from "../quotes/quote-fakes";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
beforeEach(() => sessionStorage.clear());

const LIST = "GET /events/e1/documents";
const ADD = "POST /events/e1/documents";
const contract = documentWith({ kind: "contract", filename: "venue.pdf" });
const failed = documentWith({
  kind: "contract", filename: "scan.pdf", status: "failed",
  failure: { code: "interrupted", message: "The reading stopped." },
});

function open(items: unknown[], more: Record<string, unknown> = {}) {
  const api = fakeApi({ "GET /events/e1": eventWith(), [LIST]: page(items), ...more });
  renderInWorkspace(<DocumentsScreen eventId="e1" />);
  return api;
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const link = (name: string | RegExp) => screen.findByRole("link", { name });
/** The buttons in a row repeat its name for screen readers. */
const named = (name: string) => screen.findByText(name, { selector: "a, b" });
const row = async (name: string) => (await named(name)).closest("li")!;
const refuse = (error: () => Error) => () => {
  throw error();
};

it("has the menu of its event, with this part marked", async () => {
  open([]);
  expect(await link("Documents")).toHaveAttribute("aria-current", "page");
  expect(await link("Overview")).toHaveAttribute("href", "/events/e1");
  expect(await link("Price")).toHaveAttribute("href", "/events/e1/price");
  expect(await link("Vendor quotes")).toHaveAttribute("href", "/events/e1/quotes");
  expect(await link("All events")).toHaveAttribute("href", "/events");
});

describe("the list", () => {
  it("opens the text of a contract or a note, and a quote on the quotes screen", async () => {
    open([
      contract,
      documentWith({ id: "d2", kind: "note", filename: "call.txt" }),
      documentWith({ id: "d3", filename: "fork.pdf", quote_id: "q1" }),
      documentWith({ id: "d4", filename: "new.pdf", status: "reading" }),
    ]);
    expect(await link("venue.pdf")).toHaveAttribute("href", "/events/e1/documents/d1/text");
    expect(await link("call.txt")).toHaveAttribute("href", "/events/e1/documents/d2/text");
    expect(await link("fork.pdf")).toHaveAttribute("href", "/events/e1/quotes/q1");
    expect(await link("new.pdf")).toHaveAttribute("href", "/events/e1/documents/d4");
    expect(await row("call.txt")).toHaveTextContent("Note");
    expect(await row("new.pdf")).toHaveTextContent("being read");
    // A quote is removed where its choices are.
    expect(within(await row("fork.pdf")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("says when there is nothing", async () => {
    open([]);
    expect(await screen.findByText("No documents yet.")).toBeInTheDocument();
  });

  it("shows more than one page of files", async () => {
    let asked = 0;
    open([], { [LIST]: () => (asked++ ? page([failed]) : { items: [contract], next_cursor: "more" }) });
    expect(await named("scan.pdf")).toBeInTheDocument();
    expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path.endsWith("&cursor=more"))).toBe(true);
  });

  it("says when it did not load, and tries again", async () => {
    let broken = true;
    open([], {
      [LIST]: () => (broken ? refuse(() => new ApiError(400, "bad", "Not now."))() : page([contract])),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("The documents did not load");
    broken = false;
    await userEvent.click(await button("Try again"));
    expect(await link("venue.pdf")).toBeInTheDocument();
  });

  it("only shows the files of an event that is over", async () => {
    open([contract, { ...failed, id: "d2" }], { "GET /events/e1": eventWith({ stage: "completed" }) });
    expect(await link("venue.pdf")).toBeInTheDocument();
    expect(await screen.findByText(/The reading stopped/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("a file that was not read", () => {
  it("says why and is read again", async () => {
    let now = failed;
    const api = open([], {
      [LIST]: () => page([now]),
      "POST /documents/d1/retry": () => (now = { ...failed, status: "queued", failure: null }),
    });
    expect(await row("scan.pdf")).toHaveTextContent("The reading stopped.");
    expect(screen.queryByRole("link", { name: "scan.pdf" })).not.toBeInTheDocument();
    await userEvent.click(await button("Try scan.pdf again"));
    await waitFor(async () => expect(await row("scan.pdf")).toHaveTextContent("being read"));
    expect(api.sent("POST /documents/d1/retry")).toHaveLength(1);
  });

  it("is not tried again when the file itself is the reason", async () => {
    open([{ ...failed, failure: { code: "damaged", message: "Damaged." } }]);
    expect(await button("Remove scan.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /again/ })).not.toBeInTheDocument();
  });
});

describe("removing", () => {
  async function remove(answer: unknown) {
    let items = [contract];
    open([], {
      [LIST]: () => page(items),
      "DELETE /documents/d1": () => {
        items = [];
        return typeof answer === "function" ? answer() : answer;
      },
    });
    await userEvent.click(await button("Remove venue.pdf"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
  }

  it("asks once, then takes the file off the list", async () => {
    await remove(undefined);
    expect(await screen.findByText("No documents yet.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is also done when someone else removed it first", async () => {
    await remove(refuse(() => new ApiError(404, "document_not_found", "Document not found")));
    expect(await screen.findByText("No documents yet.")).toBeInTheDocument();
  });
});

describe("adding", () => {
  const sentBody = () => {
    const call = vi.mocked(apiFetch).mock.calls.find(([, options]) => options?.method === "POST");
    return call?.[1]?.body as FormData;
  };

  it("sends a file as a contract, and shows it in the list", async () => {
    const items: unknown[] = [];
    open([], {
      [LIST]: () => page(items),
      [ADD]: () => {
        items.push({ ...contract, status: "queued" });
        return items[0];
      },
    });
    await userEvent.click(await button("Add a document"));
    expect(screen.getByLabelText("Document text")).toHaveFocus();
    await userEvent.upload(screen.getByLabelText("Document file"), new File(["x"], "venue.pdf"));
    await waitFor(async () => expect(await row("venue.pdf")).toHaveFocus());
    expect(sentBody().get("kind")).toBe("contract");
    expect(screen.queryByLabelText("Document text")).not.toBeInTheDocument();
  });

  it("sends pasted text as a note, named after its first line", async () => {
    open([], { [ADD]: documentWith({ kind: "note", status: "queued", filename: "x.txt" }) });
    await userEvent.click(await button("Add a document"));
    await userEvent.click(screen.getByRole("radio", { name: "Note" }));
    await userEvent.type(screen.getByLabelText("Document text"), "Call 24/12 with Anika{enter}Veg only");
    await userEvent.click(await button("Add text"));
    await waitFor(() => expect(sentBody()).toBeDefined());
    expect(sentBody().get("kind")).toBe("note");
    expect((sentBody().get("file") as File).name).toBe("Call 24-12 with Anika.txt");
    await waitFor(() => expect(sessionStorage).toHaveLength(0));
  });

  it("keeps the text when it was not sent, and after a reload", async () => {
    open([], { [ADD]: refuse(() => new ApiError(409, "too_many_documents", "An event can have 200 documents")) });
    await userEvent.click(await button("Add a document"));
    await userEvent.type(screen.getByLabelText("Document text"), "Veg only");
    await userEvent.click(await button("Add text"));
    await waitFor(() => expect(screen.getByText("An event can have 200 documents")).toHaveFocus());
    cleanup();
    open([]);
    expect(await screen.findByLabelText("Document text")).toHaveValue("Veg only");
  });

  it("offers the same file again after a lost connection", async () => {
    open([], { [ADD]: refuse(networkError) });
    await userEvent.click(await button("Add a document"));
    await userEvent.upload(screen.getByLabelText("Document file"), new File(["x"], "venue.pdf"));
    expect(await button("Try venue.pdf again")).toBeInTheDocument();
  });

  it("can be cancelled, and gives the focus back", async () => {
    open([]);
    await userEvent.click(await button("Add a document"));
    await userEvent.click(await button("Cancel"));
    await waitFor(async () => expect(await button("Add a document")).toHaveFocus());
  });
});
