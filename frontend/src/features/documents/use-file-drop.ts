import { useEffect, useEffectEvent } from "react";

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/** Takes a file that is dropped anywhere in the window. */
export function useFileDrop(onFile: (file: File) => void) {
  const drop = useEffectEvent((event: DragEvent) => {
    // Dropped words go into the field by themselves.
    if (!hasFiles(event)) return;
    event.preventDefault();
    const dropped = event.dataTransfer?.files[0];
    if (dropped) onFile(dropped);
  });
  useEffect(() => {
    // The whole window, because the browser would open a file that lands beside the box and
    // leave this page.
    const allow = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => drop(event);
    window.addEventListener("dragover", allow);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", allow);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
}
