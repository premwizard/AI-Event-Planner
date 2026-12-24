"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { TextLink } from "@/components/text-link";
import { documentsPath } from "@/features/documents/document-api";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { AskField } from "./ask-field";
import { RunView } from "./run-view";
import { SearchView, searchHeard } from "./search-view";
import type { AssistantState } from "./use-assistant";
import { WritingView, writingHeard } from "./writing-view";

/** How close to the end still counts as reading the end. */
const NEAR_END_PX = 48;

/** The same in the margin and in the full-screen sheet. */
export function AssistantPanel({ assistant }: { assistant: AssistantState }) {
  const { eventId, closed, query, question, decisions, work, search } = assistant;
  const { data, error } = query;
  const talk = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const { here, writing, runs } = question;

  // Keeps the newest words in view, unless the planner scrolled up to read something else.
  const end = `${data ? runs.length : ""}|${here?.requestId}|${writing?.text}|${search.words}|${search.query.status}`;
  useEffect(() => {
    if (follow.current && talk.current) talk.current.scrollTop = talk.current.scrollHeight;
  }, [end]);

  function handleScroll() {
    const box = talk.current;
    if (box) follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END_PX;
  }

  /** The pressed button goes away with its message, so focus moves to where the answer comes. */
  function askAgain() {
    follow.current = true;
    talk.current?.focus({ preventScroll: true });
  }

  function start(text: string) {
    follow.current = true;
    if (data?.ready) return question.ask(text);
    search.start(text);
  }

  const searchable = data && (data.ready || data.documents > 0);
  const lastRun = runs.at(-1);
  return (
    <>
      <Announcer assistant={assistant} />
      <div
        ref={talk}
        role="region"
        aria-label="Questions and answers"
        tabIndex={0}
        onScroll={handleScroll}
        className="grid min-h-0 flex-1 grid-cols-[minmax(0,44rem)] content-start gap-4 overflow-y-auto overscroll-contain p-6 [overflow-wrap:anywhere] focus-visible:-outline-offset-3 max-aside:px-gutter"
      >
        {data && !closed && runs.length === 0 && !here && search.words === null && (
          <Intro ready={data.ready} documents={data.documents} />
        )}
        {data ? (
          runs.map((run) => (
            <RunView
              key={run.id}
              run={run}
              eventId={eventId}
              closed={closed}
              documents={data.documents}
              decisions={decisions}
              work={work}
              onAskAgain={
                run === lastRun && !here && !closed && data.ready
                  ? () => { askAgain(); question.ask(run.question); }
                  : undefined
              }
            />
          ))
        ) : error && !isRedirecting(error) ? (
          <div role="alert">
            <p className="mb-3">The assistant did not load. {messageFor(error)}</p>
            <Button busy={query.isFetching && "Loading"} onClick={() => query.refetch()}>Try again</Button>
          </div>
        ) : (
          <Loading />
        )}
        {data && here && !closed && (
          <WritingView
            question={question}
            asked={here}
            documents={data.documents}
            loading={query.isFetching}
            onAskAgain={() => {
              askAgain();
              if (data.ready) return question.askAgain();
              search.start(here.question);
              work.change(() => ({ asked: null }));
            }}
          />
        )}
        {data && search.words !== null && !data.ready && (
          <SearchView eventId={eventId} search={search} documents={data.documents} />
        )}
        {data?.documents === 0 && !closed && (
          <p><TextLink look="alt" href={documentsPath(eventId)}>Add a contract</TextLink></p>
        )}
      </div>
      {searchable && !closed && (
        <AskField
          ready={data.ready}
          typed={work.typed}
          onType={(typed) => work.change(() => ({ typed }))}
          busy={question.busy}
          onAsk={start}
        />
      )}
    </>
  );
}

/** The one place where screen readers hear of answers, so that each is read once and whole. */
export function Announcer({ assistant }: { assistant: AssistantState }) {
  const { said, question, search, query } = assistant;
  const documents = query.data?.documents ?? 0;
  const heard =
    writingHeard(question.writing, documents) || said || searchHeard(search, documents);
  return <p role="status" className="sr-only">{heard}</p>;
}

/** What the empty panel is for. Gone after the first question. */
function Intro({ ready, documents }: { ready: boolean; documents: number }) {
  if (ready) {
    return (
      <p>
        Ask about this event, its price, vendor quotes or contracts. You approve every change before it is
        saved.
      </p>
    );
  }
  return <p>{documents > 0 ? "Search this event's contracts and notes." : "Add a contract or a note, then search it here."}</p>;
}

function Loading() {
  return (
    <div>
      <p className="sr-only">Loading the assistant</p>
      <div aria-hidden="true" className="space-y-4 pt-1">
        <div className="loading-line w-[70%] bg-edge/40" />
        <div className="loading-line w-[45%] bg-edge/40" />
      </div>
    </div>
  );
}
