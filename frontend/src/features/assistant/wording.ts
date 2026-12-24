import type { Proposal, Run } from "./assistant-api";

export const NO_PASSAGE = "Nothing found. Try other words.";
export const CLOSEST = "The closest passages. They may not answer this.";

const KINDS: Record<Proposal["kind"], [one: string, more: string]> = {
  message_draft: ["draft", "drafts"],
  add_task: ["task", "tasks"],
  select_quote: ["vendor", "vendors"],
};

/** "1 draft to approve", or null when nothing waits. */
export function waitingWords(proposals: Proposal[]): string | null {
  const waiting = proposals.filter((one) => one.status === "pending");
  const [first] = waiting;
  if (!first) return null;
  const [one, more] = waiting.every(({ kind }) => kind === first.kind)
    ? KINDS[first.kind]
    : ["suggestion", "suggestions"];
  return `${waiting.length} ${waiting.length === 1 ? one : more} to approve`;
}

export function searchingWords(tool: string | null, documents: number): string {
  const searching = tool === null || tool === "search_documents";
  if (!searching || documents === 0) return "Checking the event";
  return `Searching ${documents} ${documents === 1 ? "document" : "documents"}`;
}

const OUTCOMES: Record<Proposal["kind"], string> = {
  add_task: "Added to tasks.",
  message_draft: "Draft saved.",
  select_quote: "Vendor chosen.",
};

/** Never says that a message was sent, because the planner sends it. */
export function outcomeWords({ kind, status }: Proposal): string {
  if (status === "approved") return OUTCOMES[kind];
  return status === "rejected" ? "Discarded." : "This suggestion has expired.";
}

const BUSY = "The assistant is busy. Try again shortly.";

export function failureWords(code: string, message: string): string {
  return code === "ai_busy" ? BUSY : message;
}

/** What a screen reader hears, once, when an answer is finished. */
export function heardWhenDone(run: Run): string {
  const failure = run.failure && failureWords(run.failure.code, run.failure.message);
  return [run.answer, failure, waitingWords(run.proposals)].filter(Boolean).join(" ");
}
