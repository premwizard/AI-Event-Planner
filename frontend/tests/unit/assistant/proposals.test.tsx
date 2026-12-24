import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Proposal } from "@/features/assistant/assistant-api";
import { ApiError, networkError } from "@/lib/api-error";
import { openEvent, proposalWith, quoteProposal, runWith, screenIs, taskProposal } from "./assistant-fakes";

vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

beforeEach(() => sessionStorage.clear());

const APPROVE = "POST /proposals/p1/approve";
const button = (name: string) => screen.findByRole("button", { name });
/** The event has an Edit button too. */
const edit = async () =>
  within(await screen.findByRole("region", { name: "Message to Priya" })).getByRole("button", { name: "Edit" });
const withProposal = (proposal: Proposal) => [runWith("r1", { proposals: [proposal] })];
/** The server's answer to an approval: what was sent, now approved. */
const saved = (proposal: Proposal) => (body: unknown) =>
  ({ ...proposal, ...(body as object), status: "approved" });
function refuse(code: string, message = "Refused.") {
  return () => { throw new ApiError(409, code, message); };
}

describe("a message", () => {
  it("approves exactly the edited text, once, and offers to copy it", async () => {
    const user = userEvent.setup();
    let finish!: (value: unknown) => void;
    const { api, stored } = await openEvent(withProposal(proposalWith()), {
      [APPROVE]: () => new Promise((done) => (finish = done)),
    });
    expect(await screen.findByRole("region", { name: "Message to Priya" })).toHaveTextContent("Hello Priya");
    await user.click(await edit());
    const text = screen.getByRole("textbox", { name: "Message" });
    expect(text).toHaveFocus();
    await user.type(text, ", is tax included?");
    await user.dblClick(await button("Approve"));
    await user.type(text, " more");
    expect(text).toHaveValue("Hello Priya, is tax included?");

    const body = { content: { recipient: "Priya", body: "Hello Priya, is tax included?" }, quote_version: null };
    expect(api.sent(APPROVE)).toEqual([body]);
    const approved = saved(proposalWith())(body) as Proposal;
    stored.runs = withProposal(approved);
    await act(async () => finish(approved));
    expect(await screen.findByText("Draft saved.")).toHaveFocus();
    expect(screen.queryByText(/sent/i)).not.toBeInTheDocument();
    await user.click(await button("Copy message to Priya"));
    expect(await navigator.clipboard.readText()).toBe(body.content.body);
  });

  it("keeps typed text through a failure, a reload of the panel and a reload of the page", async () => {
    const { client, unmount } = await openEvent(withProposal(proposalWith()), {
      [APPROVE]: () => { throw networkError(); },
    });
    await userEvent.click(await edit());
    await userEvent.type(screen.getByRole("textbox", { name: "Message" }), " again");
    await userEvent.click(await button("Approve"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No reply from the server");
    await act(() => client.invalidateQueries());
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("Hello Priya again");
    unmount();
    await openEvent(withProposal(proposalWith()));
    expect(await screen.findByRole("textbox", { name: "Message" })).toHaveValue("Hello Priya again");
  });

  it("does not send an empty one", async () => {
    const { api } = await openEvent(withProposal(proposalWith()));
    await userEvent.click(await edit());
    await userEvent.clear(screen.getByRole("textbox", { name: "Message" }));
    await userEvent.click(await button("Approve"));
    expect(screen.getByText("Enter a message")).toBeVisible();
    expect(api.sent(APPROVE)).toEqual([]);
  });

  it("still shows the typed words when it was decided in another tab", async () => {
    const { stored } = await openEvent(withProposal(proposalWith()), { [APPROVE]: refuse("proposal_decided") });
    await userEvent.click(await edit());
    await userEvent.type(screen.getByRole("textbox", { name: "Message" }), " again");
    stored.runs = withProposal(proposalWith({ status: "rejected" }));
    await userEvent.click(await button("Approve"));
    expect(await screen.findByText("Discarded.")).toBeVisible();
    expect(screen.getByText("Hello Priya again")).toBeVisible();
  });

  it("is discarded with one press", async () => {
    const rejected = proposalWith({ status: "rejected" });
    const { stored } = await openEvent(withProposal(proposalWith()), {
      "POST /proposals/p1/reject": () => {
        stored.runs = withProposal(rejected);
        return rejected;
      },
    });
    await userEvent.click(await button("Reject"));
    expect(await screen.findByText("Discarded.")).toHaveFocus();
  });
});

describe("a task and a vendor", () => {
  it("adds the task as shown and loads tasks and price again", async () => {
    const { api, stored } = await openEvent(withProposal(taskProposal), {
      [APPROVE]: (body: unknown) => {
        const approved = saved(taskProposal)(body) as Proposal;
        stored.runs = withProposal(approved);
        return approved;
      },
    });
    const card = await screen.findByRole("region", { name: "New task" });
    expect(card).toHaveTextContent("Ask about tax");
    expect(card).toHaveTextContent("Due 28 December 2026");
    const before = api.sent("GET /events/e1/tasks").length;
    await userEvent.click(within(card).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Added to tasks.")).toBeVisible();
    expect(api.sent(APPROVE)).toEqual([{ content: taskProposal.content, quote_version: null }]);
    await waitFor(() => expect(api.sent("GET /events/e1/tasks").length).toBeGreaterThan(before));
    expect(api.sent("GET /events/e1/price").length).toBeGreaterThan(1);
  });

  it("shows vendor, total and what is paid twice, without Edit", async () => {
    const { api } = await openEvent(withProposal(quoteProposal), { [APPROVE]: refuse("quote_changed") });
    const card = await screen.findByRole("region", { name: "Choose Saffron Table" });
    expect(card).toHaveTextContent("1,45,000");
    expect(card).toHaveTextContent("Paid twice: drinks, staff");
    expect(within(card).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

    const before = api.sent("GET /events/e1/assistant").length;
    await userEvent.click(within(card).getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This quote has changed since it was suggested.");
    expect(api.sent(APPROVE)).toEqual([{ content: quoteProposal.content, quote_version: 3 }]);
    expect(screen.getByRole("link", { name: "See the quotes" })).toHaveAttribute("href", "/events/e1/quotes");
    await waitFor(() => expect(api.sent("GET /events/e1/assistant").length).toBeGreaterThan(before));
  });
});

describe("on a narrow screen", () => {
  it("names what waits, opens as a dialog and gives focus back on Escape", async () => {
    screenIs(false);
    await openEvent(withProposal(proposalWith()));
    const bar = await button("Assistant 1 draft to approve");
    expect(screen.queryByText("Answer r1")).not.toBeInTheDocument();
    await userEvent.click(bar);
    const sheet = await screen.findByRole("dialog", { name: "Assistant" });
    await userEvent.type(within(sheet).getByRole("textbox"), "Half");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(bar).toHaveFocus());
    await userEvent.click(bar);
    expect(await screen.findByRole("textbox", { name: "Ask about this event" })).toHaveValue("Half");
  });
});
