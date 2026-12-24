/** Streams that arrive the way a network delivers them: cut anywhere, not between events. */

export const line = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export function streamReply(chunks: (string | Uint8Array)[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

/** Every byte on its own, which cuts lines, letters and events at every possible place. */
export function byteByByte(text: string): Uint8Array[] {
  return Array.from(new TextEncoder().encode(text), (byte) => Uint8Array.of(byte));
}

/** A stream the test feeds by hand. Ends with an error when its request is cancelled. */
export function openStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (made) => void (controller = made) });
  const seen: { signal?: AbortSignal | null; body?: unknown } = {};
  return {
    seen,
    answer: async (_url: unknown, init?: RequestInit) => {
      seen.signal = init?.signal;
      seen.body = JSON.parse(String(init?.body));
      init?.signal?.addEventListener("abort", () => {
        try { controller.error(new DOMException("Aborted", "AbortError")); } catch { /* Already closed. */ }
      });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    },
    send: (event: string, data: unknown) => controller.enqueue(encoder.encode(line(event, data))),
    end: () => controller.close(),
  };
}
