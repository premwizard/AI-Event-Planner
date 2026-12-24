"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { ACTION_LOOKS } from "@/components/action-look";
import { failureText } from "@/lib/api-error";
import { ACTIVE_STAGES, STAGE_NAMES, type Stage } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useMoveStage, type EventRecord } from "./event-api";

type Question = { kind: "open-tasks"; from: Stage; count: number } | { kind: "cancel" };

interface StageActionsProps {
  event: EventRecord;
  /** The event day has come, so the real costs can be recorded. */
  canComplete: boolean;
  /** True when nothing else on the page is a more urgent next step. */
  completeIsMain: boolean;
}

export function StageActions({ event, canComplete, completeIsMain }: StageActionsProps) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [refocus, setRefocus] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const move = useMoveStage(event.id);

  const at = ACTIVE_STAGES.indexOf(event.stage);
  const next = ACTIVE_STAGES[at + 1];
  const previous = ACTIVE_STAGES[at - 1];

  // The pressed button has gone, so focus goes to the first one in its place.
  useEffect(() => {
    if (refocus && !question) row.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [refocus, question, event.stage]);

  function close() {
    setQuestion(null);
    setRefocus(true);
  }

  /** Moving is never blocked. Tasks left open are pointed out afterwards, once. */
  function moveOn(stage: Stage) {
    const from = event.stage;
    move.mutate(stage, {
      onSuccess: ({ unfinished_tasks: count }) => {
        setRefocus(true);
        if (count > 0) setQuestion({ kind: "open-tasks", from, count });
      },
    });
  }

  function moveBack(stage: Stage) {
    move.mutate(stage, { onSuccess: close });
  }

  const failure = move.isError && !isRedirecting(move.error) && (
    <p role="alert" className="font-bold text-late">{failureText("Not changed.", move.error)}</p>
  );

  if (question?.kind === "open-tasks") {
    const { from, count } = question;
    const tasks = count === 1 ? "task is" : "tasks are";
    return (
      <Ask text={`${count} ${STAGE_NAMES[from].toLowerCase()} ${tasks} still open.`} failure={failure}>
        <Button onClick={close}>Stay in {STAGE_NAMES[event.stage]}</Button>
        <Button look="plain" busy={move.isPending && "Moving"} onClick={() => moveBack(from)}>
          Back to {STAGE_NAMES[from]}
        </Button>
      </Ask>
    );
  }
  if (question?.kind === "cancel") {
    return (
      <Ask text={`Cancel ${event.name}? This is final.`} failure={failure}>
        <Button busy={move.isPending && "Cancelling"} onClick={() => move.mutate("cancelled")}>
          Cancel event
        </Button>
        <Button
          look="plain"
          onClick={() => {
            move.reset();
            close();
          }}
        >
          Keep event
        </Button>
      </Ask>
    );
  }
  return (
    <div ref={row} className="mt-1 flex min-h-target flex-wrap items-center gap-x-4">
      {/* A plain link, because Next.js links change the address without telling the page. */}
      {canComplete && (
        <a href="#complete" className={ACTION_LOOKS[completeIsMain ? "go" : "plain"]}>Complete event</a>
      )}
      {next && (
        <Button look="plain" busy={move.isPending && "Moving"} onClick={() => moveOn(next)}>
          Move to {STAGE_NAMES[next]}
        </Button>
      )}
      {previous && (
        <Button look="plain" className="text-pencil" onClick={() => !move.isPending && moveBack(previous)}>
          Back to {STAGE_NAMES[previous]}
        </Button>
      )}
      <Button
        look="plain"
        className="text-pencil"
        onClick={() => {
          move.reset();
          setQuestion({ kind: "cancel" });
        }}
      >
        Cancel event
      </Button>
      {failure}
    </div>
  );
}

interface AskProps {
  text: string;
  failure: ReactNode;
  children: ReactNode;
}

/** A question in the place of the buttons that raised it. */
function Ask({ text, failure, children }: AskProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector("button")?.focus(), []);
  return (
    <div
      ref={box}
      role="group"
      aria-labelledby={id}
      className="mt-1 flex min-h-target flex-wrap items-center gap-x-4 gap-y-2"
    >
      <span id={id} className="font-bold">{text}</span>
      {children}
      {failure}
    </div>
  );
}
