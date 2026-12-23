import type { ReactNode } from "react";

interface NoticeProps {
  title: string;
  /** What happened, what is safe, and what to do. */
  children?: ReactNode;
  /** Buttons or links, the main one first. */
  actions?: ReactNode;
  /** Read out at once by screen readers. Use for failures. */
  alert?: boolean;
  /** 1 when the notice is the whole page. */
  level?: 1 | 2;
}

/** Fills a page or a section that has nothing else to show: empty, failed or finished. */
export function Notice({ title, children, actions, alert = false, level = 2 }: NoticeProps) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <section role={alert ? "alert" : undefined} className="max-w-[34rem]">
      <Heading>{title}</Heading>
      {children && <div className="mt-3 space-y-3 text-lead">{children}</div>}
      {actions && <div className="mt-6 flex flex-wrap items-center gap-3">{actions}</div>}
    </section>
  );
}
