"use client";

import type { ComponentProps, MouseEvent } from "react";
import { useScriptsReady } from "@/lib/use-scripts-ready";
import { classNames } from "@/lib/class-names";
import { ACTION_LOOKS, type ActionLook } from "./action-look";

interface ButtonProps extends ComponentProps<"button"> {
  look?: ActionLook;
  /** What is happening, such as "Saving". While set, the button cannot be pressed again. */
  busy?: string | false;
}

export function Button({
  look = "alt",
  busy = false,
  type = "button",
  disabled,
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const ready = useScriptsReady();

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Stopping the click also stops the form, including when Enter was pressed in a field.
    if (busy) return event.preventDefault();
    onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      // Before the scripts have loaded, the browser would send the form itself and leave the page.
      // Looks the same, as it only lasts a moment.
      disabled={disabled || (type === "submit" && !ready)}
      // Busy is not `disabled`, which would drop keyboard focus in the middle of saving.
      aria-disabled={busy ? true : rest["aria-disabled"]}
      className={classNames(ACTION_LOOKS[look], className)}
      onClick={handleClick}
    >
      {busy || children}
    </button>
  );
}
