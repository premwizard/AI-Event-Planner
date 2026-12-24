import { networkError, timeoutError, unexpectedReply } from "./api-error";
import { apiRequest, readReply } from "./api";

export interface StreamMessage {
  event: string;
  data: unknown;
}

/** The server writes at least a comment every 15 seconds, so a longer silence is a lost connection. */
const SILENCE_MS = 45_000;

/**
 * Sends a question and gives each event of the answer as it arrives. EventSource cannot be used,
 * because it cannot send the login as a header. Failures are the same as those of apiFetch, and
 * a stream that simply stops ends without one. Asking twice does no harm: the question has an id.
 */
export async function* apiStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
): AsyncGenerator<StreamMessage> {
  const { url, headers } = apiRequest(path, body);
  const silence = new AbortController();
  let timer = setTimeout(() => silence.abort(), SILENCE_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  /** Waits for the network and explains its failure, unless the planner left the page. */
  async function arrival<T>(waiting: Promise<T>): Promise<T> {
    try {
      const value = await waiting;
      clearTimeout(timer);
      timer = setTimeout(() => silence.abort(), SILENCE_MS);
      return value;
    } catch (error) {
      if (signal.aborted) throw error;
      throw silence.signal.aborted ? timeoutError() : networkError();
    }
  }

  try {
    const response = await arrival(fetch(url, {
      method: "POST",
      headers: { ...headers, Accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, silence.signal]),
    }));
    if (!response.ok) readReply(response.status, await arrival(response.text()), { change: false });
    const isStream = response.headers.get("Content-Type")?.startsWith("text/event-stream");
    if (!response.ok || !isStream || !response.body) throw unexpectedReply(response.status);

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parse = eventParser();
    while (true) {
      const { done, value } = await arrival(reader.read());
      if (done) return;
      // A letter can be cut in two between pieces. The decoder keeps the first half.
      yield* parse(decoder.decode(value, { stream: true }));
    }
  } finally {
    clearTimeout(timer);
    // Also reached when the caller stops listening, which must end the request.
    reader?.cancel().catch(() => undefined);
  }
}

/** Keeps the unfinished end of each piece until the rest arrives. */
function eventParser() {
  let rest = "";
  let event = "";
  let data: string[] = [];

  return function* parse(piece: string): Generator<StreamMessage> {
    rest += piece;
    // "\r" at the very end may be the first half of "\r\n", so it waits.
    const lines = rest.split(/\r\n|\n|\r(?!$)/);
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (line !== "") {
        // A line that starts with a colon is a comment, which only keeps the connection open.
        const [, name, value = ""] = /^([^:]*)(?:: ?(.*))?$/.exec(line) ?? [];
        if (name === "event") event = value;
        if (name === "data") data.push(value);
        continue;
      }
      if (data.length > 0) yield { event, data: readJson(data.join("\n")) };
      event = "";
      data = [];
    }
  };
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw unexpectedReply(200);
  }
}
