import { classNames } from "@/lib/class-names";
import { CATEGORY_NAMES, type Category } from "@/lib/event-names";
import { dayOfMoment, formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { QuotePrint } from "./pricing-queries";
import { countOf, isZero } from "./wording";

// The printed page has no margins of its own, because the sheet draws them.
const PAGE_RULES = "@page { size: A4; margin: 0 } @media print { body { background: none } }";

// Two lines at the full size.
const LONG_NAME = 60;

// Not Tailwind's own narrow sizes: those would also apply on paper, which is narrower than a desk.
const NARROW =
  "[@media_screen_and_(max-width:840px)]:m-0 [@media_screen_and_(max-width:840px)]:min-h-0 " +
  "[@media_screen_and_(max-width:840px)]:w-auto [@media_screen_and_(max-width:840px)]:px-gutter " +
  "[@media_screen_and_(max-width:840px)]:py-s6";

/**
 * What the client receives. Never add vendor costs, markup, prices per service or notes here.
 * Amounts use the currency saved with the quote, not the workspace's.
 */
export function QuotePaper({ quote }: { quote: QuotePrint }) {
  const amount = (value: string) => formatMoney(value, quote.currency);
  const guests = countOf(
    formatMoney(String(quote.guest_count), quote.currency, { symbol: false }),
    "guest",
  );
  const { planning_fee: fee, tax } = quote;
  return (
    <main
      className={
        "mx-auto flex w-[210mm] flex-col bg-paper px-[20mm] py-[20mm] text-[1rem] [overflow-wrap:anywhere] " +
        "mt-4 mb-s7 min-h-[297mm] print:m-0 print:h-[296mm] print:min-h-0 [print-color-adjust:exact] " +
        NARROW
      }
    >
      <style>{PAGE_RULES}</style>
      <header className="flex items-baseline justify-between gap-6">
        <strong className="font-narrow text-[1.25rem] leading-tight">{quote.business_name}</strong>
        <span className="shrink-0">
          Quote {quote.version}, {formatDay(dayOfMoment(quote.created_at), "full")}
        </span>
      </header>
      <Space className="h-[24mm]" />
      <p className="font-narrow text-[5.5rem] leading-[0.95] max-narrow:text-[3.75rem] font-bold tracking-[-0.015em] text-plum">
        {formatDay(quote.event_date, "full")}
      </p>
      <h1 className={classNames("mt-3", quote.event_name.length > LONG_NAME && "text-[1.75rem]!")}>{quote.event_name}</h1>
      <p className="mt-2 text-lead">For {quote.client_name}, {guests}</p>
      <Space className="h-[18mm]" />
      <ul className="border-t-2 border-ink">
        {quote.services.map((service) => (
          <li
            key={service}
            className="break-inside-avoid border-b border-rule py-3.5 font-narrow text-[1.25rem] leading-tight font-bold"
          >
            {serviceName(service)}
          </li>
        ))}
      </ul>
      <Space className="h-[14mm] grow" />
      <dl className="break-inside-avoid">
        {fee !== null && !isZero(fee) && <SumLine name="Planning fee, included below" value={amount(fee)} />}
        {!isZero(tax) && <SumLine name="Tax, included below" value={amount(tax)} />}
        <div className="mt-2 flex items-baseline justify-between gap-4 border-t-2 border-ink pt-4 font-narrow font-bold">
          <dt className="text-title leading-none">Total</dt>
          <dd className="text-[4rem] leading-none max-narrow:text-[3rem] whitespace-nowrap">{amount(quote.total)}</dd>
        </div>
      </dl>
    </main>
  );
}

/** Space that gives way first when long names need the room, so the quote stays on one page. */
const Space = ({ className }: { className: string }) => (
  <div aria-hidden="true" className={`min-h-4 shrink ${className}`} />
);

function SumLine({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt>{name}</dt>
      <dd className="font-bold whitespace-nowrap">{value}</dd>
    </div>
  );
}

function serviceName(service: Category): string {
  return service === "other" ? "Other services" : CATEGORY_NAMES[service];
}
