import { classNames } from "@/lib/class-names";
import { LANE, ROW, TodayLine } from "./lane";

const NAME_WIDTHS = ["w-[200px]", "w-[150px]", "w-[180px]"];

/** The events screen before its events: the same rows and axis, so nothing moves on arrival. */
export function LoadingRows() {
  return (
    <div className="pt-[52px]">
      <p role="status" className="sr-only">Loading events</p>
      <div aria-hidden="true" className="border-t-2 border-ink">
        {NAME_WIDTHS.map((width) => (
          <div key={width} className={classNames(ROW, "border-b border-rule")}>
            <div className="space-y-3 py-4">
              <span className={classNames("loading-line block", width)} />
              <span className="loading-line block w-[240px]" />
            </div>
            <div className={classNames(LANE, "max-[1000px]:col-span-full max-[1000px]:row-start-2")}>
              <TodayLine />
            </div>
            <span className="loading-line w-16 justify-self-end" />
          </div>
        ))}
      </div>
    </div>
  );
}
