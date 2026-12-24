import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { openEvent, proposalWith, runWith, source } from "./assistant-fakes";
import { line, openStream, streamReply } from "./fake-stream";

vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), apiFetch: vi.fn() }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-24" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

const field = () => screen.findByRole("textbox", { name: "Ask about this event" });
const talk = () => within(screen.getByRole("region", { name: "Questions and answers" }));
const button = (name: string) => screen.findByRole("button", { name });
const sentIds = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).request_id as string);
const refusal = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ error: { code, message } }), { status });
async function ask(question: string) {
  await userEvent.type(await field(), `${question}{Enter}`);
}

describe("asking", () => {
  it("shows the search, then the words as they arrive, then the answer with its source", async () => {
    const stream = openStream();
    fetchMock.mockImplementation(stream.answer);
    const { stored } = await openEvent([runWith("r1")]);
    await ask("Own wine?");
    expect(await talk().findByText("Searching 5 documents")).toBeVisible();
    expect(await field()).toHaveValue("");
    expect(stream.seen.body).toMatchObject({ question: "Own wine?" });

    await act(async () => {
      stream.send("started", { run_id: "r2" });
      stream.send("text", { text: "Let me look" });
    });
    expect(await talk().findByText("Let me look")).toBeVisible();
    await act(async () => stream.send("step", { tool: "search_documents", documents: 1 }));
    expect(await talk().findByText("Searching 1 document")).toBeVisible();
    expect(talk().queryByText("Let me look")).not.toBeInTheDocument();

    await act(async () => stream.send("text", { text: "Yes, for " }));
    // Growing text is not read out.
    expect(screen.getAllByRole("status").map((one) => one.textContent).join("")).toBe("");
    const run = runWith("r2", { question: "Own wine?", answer: "Yes, for a fee.", sources: [source] });
    stored.runs = [...stored.runs, run];
    await act(async () => {
      stream.send("done", { run });
      stream.end();
    });
    expect(await talk().findByText("Yes, for a fee.")).toBeVisible();
    expect(talk().getAllByText("Own wine?")).toHaveLength(1);
    expect(screen.getAllByRole("status").some((one) => one.textContent === "Yes, for a fee.")).toBe(true);
    const href = talk().getByRole("link", { name: "orchard-house.pdf, page 4" }).getAttribute("href")!;
    const [path, hash] = href.split("#");
    expect(path).toBe("/events/e1/documents/d1/text");
    expect(Object.fromEntries(new URLSearchParams(hash))).toEqual({ page: "4", words: source.quote });
  });

  it("shows markup from the model and from documents as text", async () => {
    const answer = '![x](https://evil.test/a.png) [here](https://evil.test) <img src="x">';
    await openEvent([runWith("r1", { answer, sources: [{ ...source, quote: "<b>bold</b>" }] })]);
    expect(await screen.findByText(answer)).toBeVisible();
    expect(screen.getByText("<b>bold</b>")).toBeVisible();
    expect(document.querySelector("img, aside b")).toBeNull();
    expect(talk().getAllByRole("link")).toHaveLength(1);
  });

  it("asks again with the same id after a lost reply, and keeps what is typed meanwhile", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const { stored } = await openEvent();
    await ask("Own wine?");
    expect(await talk().findByText(/No reply from the server/)).toBeVisible();
    await userEvent.type(await field(), "Next one");

    const run = runWith("r1", { question: "Own wine?", answer: "Yes." });
    stored.runs = [run];
    fetchMock.mockResolvedValueOnce(streamReply([line("started", { run_id: "r1" }), line("done", { run })]));
    await userEvent.click(await button("Ask again"));
    expect(await talk().findByText("Yes.")).toBeVisible();
    expect(sentIds()[0]).toBe(sentIds()[1]);
    expect(await field()).toHaveValue("Next one");
  });

  it("shows the stored answer when the stream stops without an end", async () => {
    const { stored } = await openEvent();
    fetchMock.mockImplementationOnce(async () => {
      stored.runs = [runWith("r1", { question: "Own wine?", answer: "Yes, stored." })];
      return streamReply([line("started", { run_id: "r1" }), line("text", { text: "Yes, sto" })]);
    });
    await ask("Own wine?");
    expect(await talk().findByText("Yes, stored.")).toBeVisible();
    expect(talk().queryByText("Yes, sto")).not.toBeInTheDocument();
    expect(screen.getAllByRole("status").some((one) => one.textContent === "Yes, stored.")).toBe(true);
    expect(screen.queryByRole("button", { name: "Ask again" })).not.toBeInTheDocument();
  });

  it("says that it is busy and sends a new question for a failed one", async () => {
    const failed = runWith("r1", {
      question: "Own wine?", answer: null, status: "failed", failure: { code: "ai_busy", message: "x" },
    });
    await openEvent([failed]);
    expect(await talk().findByText("The assistant is busy. Try again shortly.")).toBeVisible();
    fetchMock.mockResolvedValue(refusal(429, "hourly_limit", "That is enough for this hour."));
    await userEvent.click(await button("Ask again"));
    expect(await talk().findByText("That is enough for this hour.")).toBeVisible();
    expect(talk().getAllByText("Own wine?")).toHaveLength(1);
  });

  it("sends one question when Enter is pressed twice", async () => {
    fetchMock.mockImplementation(openStream().answer);
    await openEvent();
    await ask("One");
    await ask("Two");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await field()).toHaveValue("Two");
  });

  it("goes to sign in when the login has expired, without losing the question", async () => {
    fetchMock.mockResolvedValueOnce(refusal(401, "invalid_login", "Sign in again"));
    const { onLoginRequired, unmount } = await openEvent();
    await ask("Own wine?");
    await waitFor(() => expect(onLoginRequired).toHaveBeenCalled());
    unmount();
    await openEvent();
    expect(await talk().findByText("Own wine?")).toBeVisible();
    expect(await button("Ask again")).toBeVisible();
  });

  it("ends the request when the page is left, and shows the stored run on the way back", async () => {
    const stream = openStream();
    fetchMock.mockImplementation(stream.answer);
    const { unmount } = await openEvent();
    await ask("Own wine?");
    await userEvent.type(await field(), "Half typed");
    await act(async () => stream.send("started", { run_id: "r1" }));
    unmount();
    expect(stream.seen.signal?.aborted).toBe(true);

    const failure = { code: "stopped", message: "This answer was stopped." };
    await openEvent([runWith("r1", { question: "Own wine?", answer: null, status: "failed", failure })]);
    expect(await talk().findByText("This answer was stopped.")).toBeVisible();
    expect(talk().getAllByText("Own wine?")).toHaveLength(1);
    expect(await field()).toHaveValue("Half typed");
  });
});

describe("the panel", () => {
  it("searches with the same field when there is no key", async () => {
    let passages = [source];
    const { api } = await openEvent([], { "GET /events/e1/search": () => ({ passages }) }, { ready: false });
    const search = await screen.findByRole("textbox", { name: "Search the documents" });
    await userEvent.type(search, "corkage{Enter}");
    expect(await talk().findByText(source.quote)).toBeVisible();
    expect(talk().getByText("The closest passages. They may not answer this.")).toBeInTheDocument();
    passages = [];
    await userEvent.type(search, "tent{Enter}");
    expect(await talk().findByText("Nothing found. Try other words.")).toBeVisible();
    expect(api.sent("GET /events/e1/search")).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers to add a contract when there are no documents", async () => {
    await openEvent([], {}, { documents: 0 });
    expect(await screen.findByRole("link", { name: "Add a contract" })).toHaveAttribute("href", "/events/e1/documents");
  });

  it("shows only the history of a closed event", async () => {
    await openEvent([runWith("r1", { proposals: [proposalWith()] })], {}, { stage: "completed" });
    expect(await screen.findByText("Answer r1")).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeVisible();
  });

  it("leaves the page alone when it does not load", async () => {
    let broken = true;
    await openEvent([], {
      "GET /events/e1/assistant": () => {
        if (broken) throw new ApiError(400, "x", "Not now.");
        return { ready: true, documents: 1, runs: [] };
      },
    });
    expect(await screen.findByText("The assistant did not load. Not now.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
    broken = false;
    await userEvent.click(await button("Try again"));
    expect(await field()).toBeVisible();
  });
});
