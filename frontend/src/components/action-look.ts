/**
 * How buttons and links that act like buttons look.
 * go: the next step, filled, at most one per screen. alt: outlined. plain: underlined text.
 */
export type ActionLook = "go" | "alt" | "plain";

const BOXED =
  "inline-flex min-h-target items-center justify-center rounded-corner border px-4 pt-0.5 " +
  "font-bold whitespace-nowrap transition-colors duration-(--quick) ";

export const ACTION_LOOKS: Record<ActionLook, string> = {
  go: BOXED + "border-plum bg-plum text-on-plum hover:border-plum-deep hover:bg-plum-deep",
  alt: BOXED + "border-edge hover:bg-wash",
  plain: "inline-flex min-h-target items-center text-left underlined",
};
