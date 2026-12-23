"use client";

import * as Radix from "@radix-ui/react-dialog";
import { useRef, type ReactNode } from "react";

interface DialogProps {
  open: boolean;
  /** Called with false on Escape or a press outside. */
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** The main button first. Include a way out, such as "Keep event". */
  actions: ReactNode;
}

/** Radix keeps focus inside and closes on Escape. Focus then returns to whatever opened it. */
export function Dialog({ open, onOpenChange, title, description, children, actions }: DialogProps) {
  const opener = useRef<Element | null>(null);

  function returnFocus() {
    // The opener can be gone, for example after its row was deleted. In Safari there may be none,
    // as clicking a button does not focus it there and the body is what had focus.
    const known = opener.current?.isConnected && opener.current !== document.body;
    const target = known ? opener.current : document.getElementById("main");
    if (target instanceof HTMLElement) target.focus();
  }

  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-20 bg-ink/45" />
        <Radix.Content
          // Radix finds the opener by itself only when it is a Radix trigger. Ours can be anything.
          onOpenAutoFocus={() => {
            opener.current = document.activeElement;
          }}
          onCloseAutoFocus={returnFocus}
          // Radix warns when no description is given. Titles alone can be enough here.
          {...(description ? {} : { "aria-describedby": undefined })}
          className="fixed top-1/2 left-1/2 z-20 max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[30rem] -translate-1/2 overflow-y-auto rounded-corner border-2 border-ink bg-page p-6 focus-visible:outline-0"
        >
          <Radix.Title>{title}</Radix.Title>
          {description && <Radix.Description className="mt-3 text-lead">{description}</Radix.Description>}
          {children && <div className="mt-4">{children}</div>}
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">{actions}</div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
