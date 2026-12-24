"use client";

import { useLayoutEffect, useRef } from "react";
import type { MessageContent, Proposal, TaskContent } from "./assistant-api";
import { CopyButton } from "./copy-button";
import type { KeptWork } from "./kept-work";
import { withoutEdit } from "./kept-work";
import { ProposalCard } from "./proposal-card";
import { Button } from "@/components/button";
import type { Decisions } from "./use-decisions";
import { outcomeWords } from "./wording";

export interface ProposalViewProps {
  proposal: Proposal;
  eventId: string;
  closed: boolean;
  decisions: Decisions;
  work: KeptWork;
}

/** A suggestion to decide on, or one sentence about what became of it. */
export function ProposalView(props: ProposalViewProps) {
  const { proposal, decisions, work } = props;
  const edit = work.edits[proposal.id];
  if (proposal.status === "pending") return <ProposalCard {...props} edit={edit} />;

  return (
    <div>
      <Outcome proposal={proposal} pressed={decisions.last === proposal.id} />
      {edit && isDifferent(proposal, textOf(edit)) && (
        // Decided somewhere else while it was being changed here. The typed words are not lost.
        <div className="mt-3">
          <p className="border border-edge bg-paper p-3 whitespace-pre-wrap">{textOf(edit)}</p>
          <div className="mt-2 flex items-center gap-x-4">
            <CopyButton text={textOf(edit)} />
            <Button
              look="plain"
              onClick={() => work.change(({ edits }) => ({ edits: withoutEdit(edits, proposal.id) }))}
            >
              Discard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Outcome({ proposal, pressed }: { proposal: Proposal; pressed: boolean }) {
  const words = useRef<HTMLParagraphElement>(null);
  // Takes the place of the pressed button. Someone who is already typing elsewhere is left alone.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    const lost = !focused || focused.contains(words.current);
    if (pressed && lost) words.current?.focus({ preventScroll: true });
  }, [pressed]);

  const message = proposal.kind === "message_draft" && proposal.status === "approved";
  const { recipient, body } = proposal.content as MessageContent;
  return (
    <div className="flex flex-wrap items-center gap-x-4">
      <p ref={words} tabIndex={-1}>{outcomeWords(proposal)}</p>
      {message && <CopyButton text={body} label={`Copy message to ${recipient}`} />}
    </div>
  );
}

function textOf(content: Proposal["content"]): string {
  return "body" in content ? content.body : (content as TaskContent).title;
}

function isDifferent({ content }: Proposal, typed: string): boolean {
  return typed.trim() !== textOf(content).trim();
}
