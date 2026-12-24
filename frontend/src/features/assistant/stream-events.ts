import type { StreamMessage } from "@/lib/api-stream";
import type { Run } from "./assistant-api";

/** What the questions endpoint sends. The generated API types do not describe streams. */
export type StreamEvent =
  | { event: "started"; data: { run_id: string } }
  | { event: "step"; data: { tool: string; documents: number } }
  | { event: "text"; data: { text: string } }
  | { event: "done" | "failed"; data: { run: Run } };

const NAMES = ["started", "step", "text", "done", "failed"];

/** Null for an event this version does not know, so that the API can add some. */
export function readEvent(message: StreamMessage): StreamEvent | null {
  return NAMES.includes(message.event) ? (message as StreamEvent) : null;
}
