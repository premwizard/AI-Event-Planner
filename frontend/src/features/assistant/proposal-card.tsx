"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/button";
import { TextLink } from "@/components/text-link";
import { quotesPath } from "@/features/quotes/quote-api";
import { dateProblem } from "@/features/tasks/task-input";
import { hasCode } from "@/lib/api-error";
import type { MessageContent, QuoteContent, TaskContent } from "./assistant-api";
import type { Edit } from "./kept-work";
import { MessageText, QuoteTotal, TaskText } from "./proposal-content";
import type { ProposalViewProps } from "./proposal-view";
import { decisionProblem, type Choice } from "./use-decisions";

/** Shows exactly what would be saved. Nothing is saved until Approve is pressed. */
export function ProposalCard({
  proposal,
  eventId,
  closed,
  decisions,
  work,
  edit,
}: ProposalViewProps & { edit: Edit | undefined }) {
  const titleId = useId();
  const box = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState<string>();
  const { doing = null, error = null } = decisions.states[proposal.id] ?? {};
  const content = edit ?? proposal.content;
  const isQuote = proposal.kind === "select_quote";
  // It can never be approved any more: the figures shown here are the old ones.
  const outdated = hasCode(error, "quote_changed");

  const field = () => box.current?.querySelector<HTMLInputElement>("input, textarea");

  function change(next: Edit) {
    // While it is being saved, the screen must keep showing what was sent.
    if (doing) return;
    setProblem(undefined);
    work.change(({ edits }) => ({ edits: { ...edits, [proposal.id]: next } }));
  }

  function startEditing() {
    flushSync(() => change(proposal.content as Edit));
    field()?.focus();
  }

  function decide(action: Choice["action"]) {
    if (action === "approve" && edit) {
      const found = editProblem(edit, box.current);
      setProblem(found?.problem);
      if (found) return found.field?.focus();
    }
    decisions.decide({ proposal, action, content });
  }

  const shared = { edited: edit !== undefined, locked: doing !== null, problem };
  const failure = outdated
    ? "This quote has changed since it was suggested. Nothing was saved."
    : decisionProblem(error);
  return (
    <section ref={box} aria-labelledby={titleId} className="border-t-2 border-ink pt-4">
      <h3 id={titleId} className="font-narrow text-[1.25rem] leading-[1.1] font-bold">
        {proposal.kind === "message_draft" && `Message to ${(content as MessageContent).recipient}`}
        {proposal.kind === "add_task" && "New task"}
        {isQuote && `Choose ${(content as QuoteContent).vendor_name}`}
      </h3>
      {proposal.kind === "message_draft" && (
        <MessageText content={content as MessageContent} onChange={change} {...shared} />
      )}
      {proposal.kind === "add_task" && (
        <TaskText content={content as TaskContent} onChange={change} {...shared} />
      )}
      {isQuote && <QuoteTotal content={content as QuoteContent} />}
      {failure && <p role="alert" className="mt-3 font-bold text-late">{failure}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {!closed && !outdated && (
          <Button className="border-ink" busy={doing === "approve" && "Saving"} onClick={() => decide("approve")}>
            Approve
          </Button>
        )}
        {!closed && outdated && <TextLink look="alt" href={quotesPath(eventId)}>See the quotes</TextLink>}
        {!closed && !isQuote && !edit && <Button look="plain" onClick={startEditing}>Edit</Button>}
        <Button look="plain" busy={doing === "reject" && "Discarding"} onClick={() => decide("reject")}>
          Reject
        </Button>
      </div>
    </section>
  );
}

/** What the API would refuse, and the field to put right. */
function editProblem(edit: Edit, box: HTMLElement | null) {
  const text = box?.querySelector<HTMLElement>("textarea, input[type=text]");
  if ("body" in edit) return edit.body.trim() ? null : { problem: "Enter a message", field: text };
  if (!edit.title.trim()) return { problem: "Enter what needs doing", field: text };
  const date = box?.querySelector<HTMLInputElement>("input[type=date]");
  const problem = date && dateProblem(date);
  return problem ? { problem, field: date } : null;
}
