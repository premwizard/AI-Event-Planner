import { classNames } from "@/lib/class-names";

interface RuleProps {
  /** ink opens a table or a sum. row separates its lines. */
  weight?: "ink" | "row";
  className?: string;
}

/** Lines are the only structure on a page. They are for the eye, so screen readers skip them. */
export function Rule({ weight = "row", className }: RuleProps) {
  const look = weight === "ink" ? "border-t-2 border-ink" : "border-t border-rule";
  return <hr role="presentation" className={classNames(look, className)} />;
}
