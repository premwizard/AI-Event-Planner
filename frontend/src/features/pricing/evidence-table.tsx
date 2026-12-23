import { useMoney } from "@/lib/use-money";
import type { PriceLineDetail } from "./pricing-queries";

export interface PastEvents {
  /** The year each similar event took place, by its id. */
  years: Map<string, number>;
  /** Such as "5" when older prices were raised 5% a year, otherwise null. */
  raisedBy: string | null;
}

interface EvidenceTableProps {
  id: string;
  line: PriceLineDetail;
  past: PastEvents;
}

/** The events behind the dots, in the order they happened. */
export function EvidenceTable({ id, line, past }: EvidenceTableProps) {
  const { format } = useMoney();
  const perGuest = line.evidence.some((event) => event.per_guest !== null);
  const raised = past.raisedBy ? `, plus ${past.raisedBy}% a year` : "";
  const cell = "border-t border-rule py-2 pr-4 font-medium";
  const head = "pr-4 pb-0.5 text-small font-medium text-pencil";
  return (
    <div id={id} className="col-span-full pb-4 aside:pl-[194px] max-aside:pt-2">
      <table className="w-full max-w-[640px] border-collapse text-left">
        <thead>
          <tr>
            <th scope="col" className={head}>Event</th>
            <th scope="col" className={head}><span className="sr-only">Year</span></th>
            <th scope="col" className={`${head} text-right`}>Guests</th>
            <th scope="col" className={`${head} pr-0! text-right`}>
              {(perGuest ? "Paid a guest" : "Paid") + raised}
            </th>
          </tr>
        </thead>
        <tbody>
          {line.evidence.map((event) => (
            <tr key={event.event_id}>
              <th scope="row" className={`${cell} [overflow-wrap:anywhere]`}>{event.name}</th>
              <td className={cell}>{past.years.get(event.event_id)}</td>
              <td className={`${cell} text-right`}>{format(String(event.guest_count))}</td>
              <td className={`${cell} pr-0! text-right`}>{format(event.per_guest ?? event.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
