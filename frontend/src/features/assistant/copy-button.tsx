"use client";

import { useState } from "react";
import { Button } from "@/components/button";

/** Browsers allow copying only on https and localhost. Otherwise the text is shown to be selected. */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [state, setState] = useState<"ready" | "copied" | "refused">("ready");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("refused");
    }
  }

  return (
    <>
      <Button look="plain" aria-label={state === "copied" ? undefined : label} onClick={() => void copy()}>
        {state === "copied" ? "Copied" : "Copy"}
      </Button>
      <span role="status" className="sr-only">{state === "copied" && "Copied"}</span>
      {state === "refused" && (
        <div role="alert" className="basis-full">
          <p>This browser does not allow copying. Select the text instead.</p>
          <p className="mt-2 bg-paper p-3 whitespace-pre-wrap select-all">{text}</p>
        </div>
      )}
    </>
  );
}
