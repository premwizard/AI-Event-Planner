import { useState, type ReactNode } from "react";
import { AmountField } from "@/components/amount-field";
import { Button } from "@/components/button";
import { SelectField } from "@/components/select-field";
import { TextArea } from "@/components/text-area";
import { TextField } from "@/components/text-field";
import { currencyOptions } from "@/features/account/currencies";
import { classNames } from "@/lib/class-names";
import { useMoney } from "@/lib/use-money";
import { checkSum, taxOf, type LineDraft, type QuoteDraft, type TaxIncluded } from "./quote-draft";
import { QuoteLines } from "./quote-lines";

export const TAX_CHOICES: { value: TaxIncluded; label: string }[] = [
  { value: "yes", label: "Included in the lines" },
  { value: "no", label: "Added to the lines" },
  { value: "unknown", label: "Not in the quote" },
];

const SMALL_AMOUNT = { className: "min-h-target! text-body!" };

interface QuoteFieldsProps {
  draft: QuoteDraft;
  /** The workspace's currency. */
  own: string;
  /** The saved quote is in another one, or it is unclear. The choice stays while it is corrected. */
  currencyMatters: boolean;
  /** Nobody has typed anything yet, so nothing is missing yet. */
  untouched: boolean;
  onChange: (changes: Partial<QuoteDraft>) => void;
  errorOf: (field: string) => string | undefined;
  hintOf: (field: string) => string | undefined;
  lineHintOf: (line: LineDraft) => string | undefined;
}

/** Everything a vendor quote says, from the vendor to the planner's own notes. */
export function QuoteFields({
  draft, own, currencyMatters, untouched, onChange, errorOf, hintOf, lineHintOf,
}: QuoteFieldsProps) {
  const [asked, setAsked] = useState(false);
  const [currencies] = useState(currencyOptions);
  const showCurrency = asked || currencyMatters || draft.currency !== own;
  const marked = (field: string) => {
    const words = hintOf(field);
    return words && <span className="mark mx-0!">{words}</span>;
  };
  const allLines = errorOf("items");

  return (
    <>
      <Pair name="vendor_name">
        <TextField
          label="Vendor"
          maxLength={200}
          autoComplete="off"
          value={draft.vendor_name}
          error={errorOf("vendor_name")}
          hint={marked("vendor_name")}
          onChange={(event) => onChange({ vendor_name: event.target.value })}
        />
      </Pair>
      {allLines && (
        // Belongs to no single field, so the form moves the focus here instead.
        <p data-about-lines tabIndex={-1} className="font-bold text-late outline-none">{allLines}</p>
      )}
      <QuoteLines
        lines={draft.lines}
        errorOf={errorOf}
        hintOf={lineHintOf}
        onChange={(lines) => onChange({ lines })}
      />
      <Pair name="tax_included">
        <SelectField
          label="Tax"
          options={TAX_CHOICES}
          value={draft.tax_included}
          hint={marked("tax_included")}
          onChange={(event) => onChange({ tax_included: event.target.value as TaxIncluded })}
        />
      </Pair>
      {draft.tax_included !== "unknown" && (
        <Pair name="tax_amount">
          <AmountField
            label="Tax amount"
            {...SMALL_AMOUNT}
            value={draft.tax_amount}
            error={errorOf("tax_amount")}
            hint={marked("tax_amount")}
            onChange={(tax_amount) => onChange({ tax_amount })}
          />
        </Pair>
      )}
      <Pair name="total">
        <AmountField
          label="Quote total"
          {...SMALL_AMOUNT}
          certainty={draft.total.trim() || untouched ? "ink" : "missing"}
          value={draft.total}
          error={errorOf("total")}
          hint={marked("total")}
          onChange={(total) => onChange({ total })}
        />
      </Pair>
      {showCurrency && (
        <Pair name="currency">
          <SelectField
            label="Currency"
            options={currencies}
            placeholder="Choose"
            className={draft.currency ? undefined : "border-2! border-dashed! border-ink! bg-mark!"}
            value={draft.currency}
            // The button that was pressed is gone, so the focus moves to what replaced it.
            autoFocus={asked}
            error={errorOf("currency")}
            hint={marked("currency")}
            onChange={(event) => onChange({ currency: event.target.value })}
          />
        </Pair>
      )}
      {/* Always on the page, or a screen reader would miss its first words. */}
      <p role="status" className="font-bold">{!untouched && <Verdict draft={draft} />}</p>
      <Pair name="deposit">
        <AmountField
          label="Deposit"
          {...SMALL_AMOUNT}
          value={draft.deposit}
          error={errorOf("deposit")}
          hint={marked("deposit")}
          onChange={(deposit) => onChange({ deposit })}
        />
      </Pair>
      <Pair name="expires_on">
        <TextField
          label="Offer ends"
          type="date"
          value={draft.expires_on}
          error={errorOf("expires_on")}
          hint={marked("expires_on")}
          onChange={(event) => onChange({ expires_on: event.target.value })}
        />
      </Pair>
      <Pair name="terms">
        <TextArea
          label="Terms"
          maxLength={5000}
          rows={Math.min(8, draft.terms.split("\n").length + 1)}
          value={draft.terms}
          error={errorOf("terms")}
          hint={marked("terms")}
          onChange={(event) => onChange({ terms: event.target.value })}
        />
      </Pair>
      <div className={classNames("relative", !showCurrency && "[&_label]:self-start")}>
        <Pair name="notes">
          <TextArea
            label="Your notes"
            maxLength={5000}
            value={draft.notes}
            error={errorOf("notes")}
            onChange={(event) => onChange({ notes: event.target.value })}
          />
        </Pair>
        {!showCurrency && (
          // Rarely needed, so it stands last, in the free place under the label.
          <Button
            look="plain"
            className="absolute bottom-0 left-0 min-h-6! w-[130px] text-small leading-tight max-review:w-[96px]"
            onClick={() => setAsked(true)}
          >
            Change currency
          </Button>
        )}
      </div>
    </>
  );
}

/** The label stands beside its field. `name` ties the field to its words in the document. */
function Pair({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div
      data-for={name}
      className={classNames(
        "[&>div]:grid [&>div]:grid-cols-[130px_minmax(0,1fr)] [&>div]:items-center [&>div]:gap-x-3",
        "[&_label]:mb-0! [&_p]:col-start-2 max-review:[&>div]:grid-cols-[96px_minmax(0,1fr)]",
      )}
    >
      {children}
    </div>
  );
}

/** Changes on every key, so a screen reader hears it only when it settles on something new. */
function Verdict({ draft }: { draft: QuoteDraft }) {
  const { format } = useMoney();
  const sum = checkSum(draft);
  const what = draft.tax_included !== "yes" && taxOf(draft).trim() ? "Lines and tax" : "Lines";
  if (sum.state === "gap") {
    const lines = sum.count === 1 ? "One line needs" : `${sum.count} lines need`;
    return <span className="mark mx-0!">{lines} an amount</span>;
  }
  if (sum.state === "no-total") return <span className="mark mx-0!">Enter the quote total</span>;
  if (sum.state === "equal") return `${what} add up to ${format(sum.amount)}`;
  return <span className="text-late">{what} are {format(sum.amount)} {sum.state} the quote total</span>;
}
