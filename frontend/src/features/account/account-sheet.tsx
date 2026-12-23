import type { ReactNode } from "react";
import { OpenCalendar } from "./open-calendar";

interface AccountSheetProps {
  title: string;
  children: ReactNode;
  /** Beside the form on wide screens. The empty calendar unless something else is given. */
  aside?: ReactNode;
}

/** The form takes the column where event names go, so the page already has the app's shape. */
export function AccountSheet({ title, children, aside = <OpenCalendar /> }: AccountSheetProps) {
  return (
    <main id="main" className="flex flex-1 gap-6 px-gutter">
      <div className="w-[330px] py-s7 max-review:mx-auto max-review:w-full max-review:max-w-[420px] max-review:py-6">
        <h1 className="mb-6 border-b-2 border-ink pb-4">{title}</h1>
        {children}
      </div>
      <div className="flex flex-1 max-review:hidden">{aside}</div>
    </main>
  );
}

/** A failure of the whole form, not of one field. */
export function FormError({ children }: { children: ReactNode }) {
  return <p role="alert" className="font-bold text-late">{children}</p>;
}
