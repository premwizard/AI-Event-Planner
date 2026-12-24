import { Button } from "@/components/button";
import type { Run } from "./assistant-api";
import type { KeptWork } from "./kept-work";
import { ProposalView } from "./proposal-view";
import { PlainAnswer, SourceQuote } from "./source-quote";
import type { Decisions } from "./use-decisions";
import { failureWords, searchingWords } from "./wording";

interface RunViewProps {
  run: Run;
  eventId: string;
  closed: boolean;
  documents: number;
  decisions: Decisions;
  work: KeptWork;
  /** Only for the last question. */
  onAskAgain?: () => void;
}

/** One stored question with everything that came of it. */
export function RunView({ run, eventId, closed, documents, decisions, work, onAskAgain }: RunViewProps) {
  return (
    <>
      <p className="font-bold not-first:mt-2">{run.question}</p>
      {(run.answer || run.sources.length > 0) && (
        <div>
          {run.answer && <PlainAnswer>{run.answer}</PlainAnswer>}
          {run.sources.map((source, index) => (
            <SourceQuote key={index} eventId={eventId} source={source} />
          ))}
        </div>
      )}
      {run.status === "running" && <p>{searchingWords(null, documents)}</p>}
      {run.failure && (
        <Problem onAskAgain={onAskAgain}>{failureWords(run.failure.code, run.failure.message)}</Problem>
      )}
      {run.proposals.map((proposal) => (
        <ProposalView
          key={proposal.id}
          proposal={proposal}
          eventId={eventId}
          closed={closed}
          decisions={decisions}
          work={work}
        />
      ))}
    </>
  );
}

export function Problem({ children, onAskAgain }: { children: string; onAskAgain?: () => void }) {
  return (
    <div>
      <p className="font-bold text-late">{children}</p>
      {onAskAgain && <Button className="mt-2" onClick={onAskAgain}>Ask again</Button>}
    </div>
  );
}
