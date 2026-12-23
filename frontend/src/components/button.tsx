import type { ComponentProps, MouseEvent } from "react";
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
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Stopping the click also stops the form, including when Enter was pressed in a field.
    if (busy) return event.preventDefault();
    onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      // Not `disabled`, which would drop keyboard focus in the middle of saving.
      aria-disabled={busy ? true : rest["aria-disabled"]}
      className={classNames(ACTION_LOOKS[look], className)}
      onClick={handleClick}
    >
      {busy || children}
    </button>
  );
}
