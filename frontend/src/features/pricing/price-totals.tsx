import type { ReactNode, Ref } from "react";
import { Figure } from "@/components/figure";
import { classNames } from "@/lib/class-names";
import type { Category } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import { useWorkspace } from "@/lib/workspace";
import { ChargeFields } from "./charge-fields";
import { readCharge, type Choices } from "./price-draft";
import { ROW } from "./price-line";
import type { PriceOut } from "./pricing-queries";
import { formatRate, isLong, isZero, listCategories } from "./wording";

export type Certainty = "ink" | "pencil";

interface PriceTotalsProps {
  price: PriceOut;
  saved: PriceOut;
  choices: Choices;
  gaps: Category[];
  certainty: Certainty;
  /** Older prices were raised by this much a year, or null. */
  raisedBy: string | null;
  readOnly: boolean;
  onChargeChange: (changes: Pick<Choices, "kind" | "charge">) => void;
  chargeRef: Ref<HTMLInputElement>;
}

/** The sum between the lines and the client price. Every figure is the API's own. */
export function PriceTotals(props: PriceTotalsProps) {
  const { price, choices, gaps, certainty, raisedBy } = props;
  const { client_tax_rate: taxRate } = useWorkspace();
  const nothingKnown = gaps.length === price.lines.length;
  const charge = readCharge(choices) === null || nothingKnown ? null : price.known_charge;

  return (
    <>
      <TotalRow
        label={<Label>Cost</Label>}
        amount={nothingKnown ? null : price.known_cost}
        certainty={certainty}
      >
        {gaps.length > 0 ? <p>Without {listCategories(gaps)}</p> : <Range price={price} />}
        {raisedBy && <p>Past prices raised {raisedBy}% a year</p>}
      </TotalRow>
      <TotalRow
        label={
          <ChargeFields
            choices={choices}
            saved={props.saved}
            readOnly={props.readOnly}
            onChange={props.onChargeChange}
            inputRef={props.chargeRef}
          />
        }
        amount={charge}
        // A flat fee is the planner's own number. A percentage is only as firm as the cost.
        certainty={choices.kind === "flat_fee" ? "ink" : certainty}
      >
        {readCharge(choices) === null && <p>Not in the client price yet</p>}
        <p>
          {choices.kind === "markup"
            ? "Not shown to the client"
            : "Shown to the client as a planning fee"}
        </p>
      </TotalRow>
      {!isZero(taxRate) && (
        <TotalRow
          label={<Label>Tax {formatRate(taxRate)}%</Label>}
          // The API gives no tax for a price with gaps, though the price below does include it.
          amount={gaps.length > 0 ? null : price.tax}
          certainty={certainty}
        >
          <p>{gaps.length > 0 ? "Included in the client price" : "Shown to the client"}</p>
        </TotalRow>
      )}
    </>
  );
}

function Range({ price }: { price: PriceOut }) {
  const { format } = useMoney();
  const { cost_low: low, cost_high: high } = price;
  if (low === null || high === null || low === high) return null;
  return <p>Range {format(low)} to {format(high)}</p>;
}

const Label = ({ children }: { children: ReactNode }) => (
  <p className="text-lead font-bold">{children}</p>
);

interface TotalRowProps {
  label: ReactNode;
  amount: string | null;
  certainty: Certainty;
  children?: ReactNode;
}

function TotalRow({ label, amount, certainty, children }: TotalRowProps) {
  const { format } = useMoney();
  const long = amount !== null && isLong(format(amount));
  return (
    <div className={`${ROW} pt-4`}>
      {label}
      <span className="max-aside:hidden" />
      <p className={classNames("pr-[13px] text-right", long && "[&_*]:text-[1rem]")}>
        {amount !== null && <Figure value={amount} certainty={certainty} size="sum" />}
      </p>
      <div className="text-pencil max-aside:col-span-full max-aside:mt-1">{children}</div>
    </div>
  );
}
