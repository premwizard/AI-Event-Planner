import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { apiStream, type StreamMessage } from "@/lib/api-stream";
import { clearLogin, saveLogin } from "@/lib/auth";
import { byteByByte, line, streamReply } from "./fake-stream";

const fetchMock = vi.fn<typeof fetch>();
const HINDI = "शाकाहारी भोजन 🙂";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  saveLogin({ token: "token-1", userId: "ana", email: "" });
});
afterEach(() => vi.useRealTimers());

async function read(signal = new AbortController().signal) {
  const got: StreamMessage[] = [];
  let error: unknown = null;
  try {
    for await (const message of apiStream("/events/e1/assistant/questions", { question: "Q" }, signal)) got.push(message);
  } catch (reason) {
    error = reason;
  }
  return { got, error };
}

describe("apiStream", () => {
  it("sends the login as a header and the question as JSON", async () => {
    fetchMock.mockResolvedValueOnce(streamReply([line("text", { text: "a" })]));
    await read();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.test/events/e1/assistant/questions");
    expect(init).toMatchObject({ method: "POST", body: '{"question":"Q"}' });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token-1");
  });

  it("puts pieces together that were cut in a line, a letter and an event", async () => {
    const text = `: open\n\n${line("text", { text: HINDI })}: still here\n\n${line("done", { run: 1 })}`;
    const whole = [{ event: "text", data: { text: HINDI } }, { event: "done", data: { run: 1 } }];
    for (const body of [text, text.replaceAll("\n", "\r\n")]) {
      fetchMock.mockResolvedValueOnce(streamReply(byteByByte(body)));
      expect(await read()).toEqual({ got: whole, error: null });
      fetchMock.mockResolvedValueOnce(streamReply([body]));
      expect(await read()).toEqual({ got: whole, error: null });
    }
  });

  it("leaves out an event that was cut off at the end", async () => {
    fetchMock.mockResolvedValueOnce(streamReply([line("text", { text: "a" }), 'event: done\ndata: {"run"']));
    expect((await read()).got).toEqual([{ event: "text", data: { text: "a" } }]);
  });

  it("gives the API's own error when it refuses before the stream starts", async () => {
    const error = { code: "question_running", message: "One at a time." };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error }), { status: 409 }));
    expect((await read()).error).toMatchObject({ status: 409, code: "question_running", message: "One at a time." });
  });

  it("does not trust a page that is not a stream, or data that is not JSON", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>", { headers: { "Content-Type": "text/html" } }));
    expect((await read()).error).toMatchObject({ code: "unexpected_reply" });
    fetchMock.mockResolvedValueOnce(streamReply(["event: text\ndata: {oops\n\n"]));
    expect((await read()).error).toMatchObject({ code: "unexpected_reply" });
  });

  it("asks for a new login without sending anything when there is none", async () => {
    clearLogin();
    expect((await read()).error).toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says when the connection is lost, and gives up on one that went silent", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await read()).error).toMatchObject({ code: "network_error", mayHaveSaved: false });

    vi.useFakeTimers();
    fetchMock.mockImplementationOnce((_url, init) =>
      new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("", "AbortError")))));
    const silent = read();
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await silent).error).toMatchObject({ code: "timeout" });
  });

  it("does not turn leaving the page into an error to show", async () => {
    const leaving = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      leaving.abort();
      throw new DOMException("", "AbortError");
    });
    expect((await read(leaving.signal)).error).not.toBeInstanceOf(ApiError);
  });
});
