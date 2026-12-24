"use client";

import * as Radix from "@radix-ui/react-dialog";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { classNames } from "@/lib/class-names";
import { Announcer, AssistantPanel } from "./assistant-panel";
import { useAssistant, type AssistantState } from "./use-assistant";
import { useWide } from "./use-wide";

interface AssistantBesideProps {
  eventId: string;
  /** Completed or cancelled: shows what was asked, without a field for more. */
  closed: boolean;
  /** The work. It is told whether it shares the width. */
  children: (beside: boolean) => ReactNode;
}

/** A margin beside the work, or a bar below it on screens without the room. */
export function AssistantBeside({ eventId, closed, children }: AssistantBesideProps) {
  const assistant = useAssistant(eventId, closed);
  const wide = useWide();
  const beside = wide && !assistant.hidden;
  const below = !wide && !assistant.hidden;

  return (
    // The panel reaches the edges of the page, so the page's own margins are taken back.
    <div
      className={classNames(
        beside &&
          "-mr-gutter -mb-s7 grid min-h-[calc(100dvh-57px)] grid-cols-[minmax(0,1fr)_392px] gap-x-gutter",
      )}
    >
      <div
        className={classNames(
          "min-w-0",
          beside && "pb-s7",
          below && "clear-of-bar pb-14 [--bar-room:5rem]",
        )}
      >
        {children(beside)}
      </div>
      {beside && (
        <aside aria-label="Assistant" className="border-l border-rule bg-wash">
          <div className="sticky top-0 flex h-[calc(100dvh-57px)] flex-col">
            <h2 className="border-b border-rule px-6 pt-6 pb-3">Assistant</h2>
            <AssistantPanel assistant={assistant} />
          </div>
        </aside>
      )}
      {below && <Sheet assistant={assistant} />}
    </div>
  );
}

/** Radix keeps focus inside, closes on Escape and gives focus back to the bar. */
function Sheet({ assistant }: { assistant: AssistantState }) {
  const [open, setOpen] = useState(false);
  return (
    <Radix.Root open={open} onOpenChange={setOpen}>
      {!open && <Announcer assistant={assistant} />}
      <Radix.Trigger className="fixed inset-x-0 bottom-0 z-5 flex min-h-14 items-center justify-between gap-4 border-t-2 border-ink bg-wash px-gutter pb-[env(safe-area-inset-bottom)] font-bold focus-visible:-outline-offset-3">
        <span>Assistant</span>{" "}
        {assistant.waiting && <span className="mark mx-0!">{assistant.waiting}</span>}
      </Radix.Trigger>
      <Radix.Portal>
        {/* The overlay stops the page behind from scrolling. */}
        <Radix.Overlay className="fixed inset-0 z-20 bg-wash">
          <Radix.Content
            aria-describedby={undefined}
            className="flex h-dvh flex-col bg-wash focus-visible:outline-0"
          >
            <div className="flex items-center justify-between border-b border-rule px-gutter py-2">
              <Radix.Title>Assistant</Radix.Title>
              <Radix.Close asChild><Button look="plain">Close</Button></Radix.Close>
            </div>
            <AssistantPanel assistant={assistant} />
          </Radix.Content>
        </Radix.Overlay>
      </Radix.Portal>
    </Radix.Root>
  );
}
