import { CATEGORIES } from "@/lib/event-names";

const COLUMNS = ["name", "event_type", "event_date", "guest_count", "charged", ...CATEGORIES];

/** Tells Excel the file is UTF-8, so names such as "Zoë" survive being opened and saved. */
const BYTE_ORDER_MARK = "\ufeff";

/** Only the column names. An example row would be imported as a real event if it was left in. */
export function templateText(): string {
  return `${BYTE_ORDER_MARK}${COLUMNS.join(",")}\r\n`;
}

export function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([templateText()], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "past-events.csv";
  link.click();
  // Some browsers start the download only after this code has finished.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
