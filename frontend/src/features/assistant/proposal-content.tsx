import { Figure } from "@/components/figure";
import { TextArea } from "@/components/text-area";
import { TextField } from "@/components/text-field";
import { SERVICE_NAMES } from "@/features/quotes/services";
import { TITLE_LIMIT } from "@/features/tasks/task-input";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useWorkspace } from "@/lib/workspace";
import type { MessageContent, QuoteContent, TaskContent } from "./assistant-api";

interface EditableProps<Content> {
  content: Content;
  onChange: (content: Content) => void;
  edited: boolean;
  /** It is being saved, so it must stay as it was sent. */
  locked: boolean;
  problem: string | undefined;
}

const MESSAGE_LIMIT = 4000;
const PAPER = "mt-3 rounded-corner bg-paper p-3";

export function MessageText({ content, onChange, edited, locked, problem }: EditableProps<MessageContent>) {
  // Shown whole and not in a field that scrolls, because all of it is about to be approved.
  if (!edited) return <p className={`${PAPER} whitespace-pre-wrap`}>{content.body}</p>;
  return (
    <div className="mt-3">
      <TextArea
        label="Message"
        hideLabel
        className="field-sizing-content min-h-[204px]! p-3"
        maxLength={MESSAGE_LIMIT}
        readOnly={locked}
        value={content.body}
        error={problem}
        onChange={(event) => onChange({ ...content, body: event.target.value })}
      />
    </div>
  );
}

export function TaskText({ content, onChange, edited, locked, problem }: EditableProps<TaskContent>) {
  if (!edited) {
    return (
      <p className={PAPER}>
        {content.title}
        <span className="mt-1 block text-pencil">
          {content.due_date ? `Due ${formatDay(content.due_date, "full")}` : "No date"}
        </span>
      </p>
    );
  }
  const aboutTitle = !content.title.trim();
  return (
    <div className="mt-3 space-y-3">
      <TextField
        label="Task"
        hideLabel
        autoComplete="off"
        maxLength={TITLE_LIMIT}
        readOnly={locked}
        value={content.title}
        error={aboutTitle ? problem : undefined}
        onChange={(event) => onChange({ ...content, title: event.target.value })}
      />
      <TextField
        label="Due"
        type="date"
        readOnly={locked}
        value={content.due_date ?? ""}
        error={aboutTitle ? undefined : problem}
        onChange={(event) => onChange({ ...content, due_date: event.target.value || null })}
      />
    </div>
  );
}

export function QuoteTotal({ content }: { content: QuoteContent }) {
  const { currency } = useWorkspace();
  const twice = content.paid_twice.map((service) => SERVICE_NAMES[service].toLowerCase());
  return (
    <div className="mt-2">
      {content.currency === currency ? (
        <Figure value={content.total} certainty="ink" size="sum" />
      ) : (
        <b className="text-[1.25rem]">
          {content.currency} {formatMoney(content.total, content.currency, { symbol: false })}
        </b>
      )}
      {twice.length > 0 && <p className="mt-1"><span className="mark mx-0!">Paid twice: {twice.join(", ")}</span></p>}
    </div>
  );
}
