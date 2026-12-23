import { classNames } from "@/lib/class-names";
import { evidenceScale } from "./evidence-position";

interface EvidenceStripProps {
  /** What past events cost, or were charged. */
  past: string[];
  /** Words for the ends of the scale, from the amount there. */
  label: (amount: string) => string;
  suffix?: string;
  /** This event. Null while it has no amount. */
  current: string | null;
}

const DOT = "absolute top-[13px] -ml-1.5 size-3 rounded-full border-2 border-pencil bg-page";
const TICK = "absolute top-[34px] -translate-x-1/2 text-small whitespace-nowrap text-pencil";

/**
 * Past events as dots, with a plum bar for this one. Hidden from screen readers, because the
 * table behind "4 past events" says the same in words.
 */
export function EvidenceStrip({ past, label, suffix = "", current }: EvidenceStripProps) {
  const scale = evidenceScale(past);
  // Keeps the columns in place where there is nothing to draw.
  if (!scale) return <div className="max-aside:hidden" />;

  const { low, high, position } = scale;
  const start = position(low);
  const end = position(high);
  return (
    <div
      aria-hidden="true"
      className="relative mx-6 h-[54px] max-aside:col-span-full max-aside:row-start-2 max-aside:mt-2"
    >
      <i
        className="absolute top-[18px] border-t-2 border-pencil"
        style={{ left: `${start}%`, right: `${100 - end}%` }}
      />
      {past.map((amount, index) => (
        <i key={index} className={DOT} style={{ left: `${position(amount)}%` }} />
      ))}
      {start !== end && (
        <span className={TICK} style={{ left: `${start}%` }}>{label(low)}</span>
      )}
      <span className={TICK} style={{ left: `${end}%` }}>{label(high) + suffix}</span>
      {current !== null && <ThisEvent at={position(current)} />}
    </div>
  );
}

function ThisEvent({ at }: { at: number }) {
  const outside = at > 100 ? "high" : at < 0 ? "low" : null;
  return (
    <i
      data-outside={outside}
      style={{ left: `${Math.max(0, Math.min(100, at))}%` }}
      className={classNames(
        "absolute transition-[left] duration-(--settle) ease-(--ease)",
        // Off the scale: an arrow, instead of pretending to be at the edge.
        outside !== null && "top-2.5 border-[9px] border-transparent",
        outside === "high" && "ml-1.5 border-l-12 border-l-plum",
        outside === "low" && "-ml-5 border-r-12 border-r-plum",
        !outside && "top-0.5 -ml-[2.5px] h-[34px] w-[5px] bg-plum",
      )}
    />
  );
}
