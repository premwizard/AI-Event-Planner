import { isRedirecting } from "@/lib/query";
import type { Asked } from "./kept-work";
import { Problem } from "./run-view";
import { PlainAnswer } from "./source-quote";
import { questionProblem, type QuestionState, type Writing } from "./use-question";
import { searchingWords } from "./wording";

interface WritingViewProps {
  question: QuestionState;
  asked: Asked;
  documents: number;
  /** The stored answers are on their way, and this one may be among them. */
  loading: boolean;
  onAskAgain: () => void;
}

const waitingFor = (writing: Writing | null, documents: number) =>
  searchingWords(writing?.tool ?? null, writing?.documents ?? documents);

/** A question whose answer is still being written, or never came. */
export function WritingView({ question, asked, documents, loading, onAskAgain }: WritingViewProps) {
  const { writing, error } = question;
  const waiting = writing || isRedirecting(error) || (loading && !error);
  return (
    <>
      <p className="font-bold not-first:mt-2">{asked.question}</p>
      {writing?.text ? (
        <PlainAnswer>{writing.text}</PlainAnswer>
      ) : waiting ? (
        <p>{waitingFor(writing, documents)}</p>
      ) : (
        <Problem onAskAgain={onAskAgain}>{questionProblem(error)}</Problem>
      )}
    </>
  );
}

/** Text that is still growing is not read out, or it would be heard again with every word. */
export function writingHeard(writing: Writing | null, documents: number): string {
  return writing && !writing.text ? waitingFor(writing, documents) : "";
}
