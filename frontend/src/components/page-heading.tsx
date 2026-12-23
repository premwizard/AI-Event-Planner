import type { ReactNode } from "react";
import { classNames } from "@/lib/class-names";

interface PageHeadingProps {
  children: ReactNode;
  /** One control that belongs to the whole page, such as "New event". */
  action?: ReactNode;
}

export function PageHeading({ children, action }: PageHeadingProps) {
  return (
    <div className="flex items-center justify-between gap-3 pt-s6 pb-6 max-narrow:pt-6 max-narrow:pb-4">
      {/* Smaller on a phone when it shares the line with a button. */}
      <h1 className={classNames("min-w-0", Boolean(action) && "max-narrow:text-title")}>{children}</h1>
      {action}
    </div>
  );
}
