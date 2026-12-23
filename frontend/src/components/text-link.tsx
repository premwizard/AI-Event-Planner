import Link from "next/link";
import type { ComponentProps } from "react";
import { classNames } from "@/lib/class-names";
import { ACTION_LOOKS, type ActionLook } from "./action-look";

interface TextLinkProps extends ComponentProps<typeof Link> {
  /** Leave out for a link inside a sentence. */
  look?: ActionLook;
}

export function TextLink({ look, className, ...rest }: TextLinkProps) {
  return <Link {...rest} className={classNames(look ? ACTION_LOOKS[look] : "underlined", className)} />;
}
