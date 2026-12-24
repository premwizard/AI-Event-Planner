import { useEffect, useRef } from "react";
import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { newLine, parseLineAmount, sourceKey, type LineDraft } from "./quote-draft";
import { PURPOSES } from "./services";

interface QuoteLinesProps {
  lines: LineDraft[];
  /** Field name, such as "items.2.amount", to what is wrong with it. */
  errorOf: (field: string) => string | undefined;
  /** What the planner should look at, such as words that do not match. */
  hintOf: (line: LineDraft) => string | undefined;
  onChange: (lines: LineDraft[]) => void;
}

// In a narrow column the amount stays beside the words, and the choice gets a row of its own.
const ROW =
  "grid grid-cols-[minmax(0,1fr)_172px_120px_102px] items-start gap-2 border-b border-rule py-1.5 " +
  "@max-[560px]:grid-cols-[minmax(0,1fr)_120px] @max-[560px]:py-3 " +
  "@max-[560px]:[&>:nth-child(2)]:order-1 @max-[560px]:[&>:nth-child(n+4)]:order-1";

/** One row per priced line: what it is, what it pays for, and the amount. */
export function QuoteLines({ lines, errorOf, hintOf, onChange }: QuoteLinesProps) {
  const rows = useRef<HTMLDivElement>(null);
  // The row that gets the focus once it is on the page.
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    if (!focusNext.current) return;
    rows.current?.querySelector<HTMLElement>(`[data-line="${focusNext.current}"] input`)?.focus();
    focusNext.current = null;
  }, [lines]);

  const change = (index: number, changes: Partial<LineDraft>) =>
    onChange(lines.map((line, at) => (at === index ? { ...line, ...changes } : line)));

  function add() {
    const line = newLine();
    focusNext.current = line.key;
    onChange([...lines, line]);
  }

  function remove(index: number) {
    const left = lines.filter((_, at) => at !== index);
    focusNext.current = left[Math.min(index, left.length - 1)]?.key ?? null;
    onChange(left);
  }

  /** The planner divides a price over two services. The app never guesses the shares. */
  function split(index: number) {
    const from = lines[index];
    if (!from) return;
    const half = newLine({ id: from.id, description: from.description });
    onChange([...lines.slice(0, index + 1), half, ...lines.slice(index + 1)]);
  }

  return (
    <div ref={rows} role="group" aria-label="Lines" className="@container my-4 border-t-2 border-ink">
      {lines.map((line, index) => {
        const field = `items.${index}`;
        const named = line.description.trim() || `line ${index + 1}`;
        const empty = !line.description.trim() && !line.amount.trim();
        const hint = hintOf(line);
        return (
          <div key={line.key} data-line={line.key} data-for={sourceKey(line.id ?? line.key)} className={ROW}>
            <TextField
              label={`Line ${index + 1}`}
              hideLabel
              placeholder="What it is for"
              maxLength={300}
              value={line.description}
              error={errorOf(field)}
              onChange={(event) => change(index, { description: event.target.value })}
            />
            <SelectField
              label={`What ${named} pays for`}
              hideLabel
              placeholder="Choose"
              options={PURPOSES}
              value={line.purpose}
              error={errorOf(`${field}.purpose`)}
              className={line.purpose || empty ? "pl-2!" : "border-2! border-dashed! border-ink! bg-mark! pl-2!"}
              onChange={(event) => change(index, { purpose: event.target.value })}
            />
            <AmountField
              label={`Amount of ${named}`}
              hideLabel
              parse={parseLineAmount}
              certainty={line.amount.trim() || empty ? "ink" : "missing"}
              className="min-h-target! px-2! text-body!"
              value={line.amount}
              error={errorOf(`${field}.amount`)}
              onChange={(amount) => change(index, { amount })}
            />
            <div className="flex justify-end gap-x-3">
              {!empty && (
                <Button look="plain" aria-label={`Split ${named}`} onClick={() => split(index)}>Split</Button>
              )}
              {lines.length > 1 && (
                <Button look="plain" aria-label={`Remove ${named}`} onClick={() => remove(index)}>Remove</Button>
              )}
            </div>
            {hint && <p className="col-span-full"><span className="mark mx-0!">{hint}</span></p>}
          </div>
        );
      })}
      <Button look="plain" onClick={add}>Add a line</Button>
    </div>
  );
}
