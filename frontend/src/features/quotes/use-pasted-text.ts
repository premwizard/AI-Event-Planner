import { useEffect, useState } from "react";
import { useLeaveWarning } from "@/features/settings/use-leave-warning";
import { keepWork, loadText } from "./unsaved-work";

/** Words that were pasted but not sent yet. Kept under this name, as other unsaved work is. */
export function usePastedText(userId: string, name: string) {
  const [text, setText] = useState(() => loadText(userId, name));
  const [sent, setSent] = useState(false);
  const unsent = !sent && text.trim() !== "";
  useEffect(() => keepWork(userId, name, unsent ? text : null), [userId, name, unsent, text]);

  const forget = () => keepWork(userId, name, null);
  const warning = useLeaveWarning(unsent);
  return {
    text,
    leaving: {
      ...warning,
      confirm() {
        forget();
        warning.confirm();
      },
    },
    change(next: string) {
      setText(next);
      setSent(false);
    },
    finish() {
      setSent(true);
      forget();
    },
  };
}
