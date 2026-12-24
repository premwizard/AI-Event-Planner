import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { newLine, parseLineAmount, type LineDraft } from "./quote-draft";
import { PURPOSES } from "./services";

interface QuoteLinesProps {
  lines: LineDraft[];
  /** Field name, such as "items.2.amount", to what is wrong with it. */
  errorOf: (field: string) => string | undefined;
  /** What the planner should look at, such as words that do not match. */
  hintOf: (field: string) => string | undefined;
  onChange: (lines: LineDraft[]) => void;
}

const ROW =
  "grid grid-cols-[minmax(0,1fr)_150px_112px_64px] items-start gap-2 border-b border-rule py-1.5 " +
  "max-review:grid-cols-[minmax(0,1fr)_112px] max-review:py-3";

/** One row per priced line: what it is, what it pays for, and the amount. */
export function QuoteLines({ lines, errorOf, hintOf, onChange }: QuoteLinesProps) {
  const change = (index: number, changes: Partial<LineDraft>) =>
    onChange(lines.map((line, at) => (at === index ? { ...line, ...changes } : line)));

  /** The planner divides a price over two services. The app never guesses the shares. */
  function split(index: number) {
    const from = lines[index];
    if (!from) return;
    const half = newLine({ id: from.id, description: from.description });
    onChange([...lines.slice(0, index + 1), half, ...lines.slice(index + 1)]);
  }

  return (
    <div role="group" aria-label="Lines" className="my-4 border-t-2 border-ink">
      {lines.map((line, index) => {
        const field = `items.${index}`;
        const named = line.description.trim() || `line ${index + 1}`;
        const empty = !line.description.trim() && !line.amount.trim();
        const hint = hintOf(field);
        return (
          <div key={line.key} data-for={field} className={ROW}>
            <TextField
              label={`Line ${index + 1}`}
              hideLabel
              placeholder="What it is for"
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
              className={line.purpose || empty ? "px-2" : "border-2! border-dashed! border-ink! bg-mark! px-2"}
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
            {empty && lines.length > 1 ? (
              <Button
                look="plain"
                className="justify-center max-review:justify-end"
                aria-label={`Remove ${named}`}
                onClick={() => onChange(lines.filter((_, at) => at !== index))}
              >
                Remove
              </Button>
            ) : (
              <Button
                look="plain"
                className="justify-center max-review:justify-end"
                aria-label={`Split ${named}`}
                onClick={() => split(index)}
              >
                Split
              </Button>
            )}
            {hint && <p className="col-span-full"><span className="mark mx-0!">{hint}</span></p>}
          </div>
        );
      })}
      <Button look="plain" onClick={() => onChange([...lines, newLine()])}>Add a line</Button>
    </div>
  );
}
