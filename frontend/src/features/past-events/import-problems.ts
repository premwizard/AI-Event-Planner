import { ApiError, hasCode, messageFor } from "@/lib/api-error";
import { UnreadableFile } from "./past-event-api";

export const MAX_FILE_BYTES = 1024 * 1024;
const TOO_LARGE = "This file is over 1 MB. Split it into smaller files and import them one by one.";

export interface CellProblem {
  /** Null when the whole row is at fault. */
  column: string | null;
  message: string;
}

export interface RowProblems {
  row: number;
  problems: CellProblem[];
}

/** The API's list, gathered by row, because a planner fixes a sheet row by row. */
export function problemsByRow(error: unknown): RowProblems[] {
  if (!(error instanceof ApiError) || !hasCode(error, "invalid_csv")) return [];
  const rows = new Map<number, CellProblem[]>();
  for (const { row, column, message } of error.details) {
    if (typeof row !== "number" || !message) continue;
    const problems = rows.get(row) ?? [];
    problems.push({ column: typeof column === "string" && column !== "row" ? column : null, message });
    rows.set(row, problems);
  }
  return [...rows].map(([row, problems]) => ({ row, problems })).sort((a, b) => a.row - b.row);
}

/**
 * True when no usable answer came back. The events may have been saved all the same, but sending
 * the file again is safe, because the API leaves out the ones it already has.
 */
export function isUnanswered(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

/** One sentence about the file as a whole. */
export function importMessage(error: unknown): string {
  if (error instanceof UnreadableFile) return "The file has changed since you chose it. Choose it again.";
  if (error instanceof ApiError && error.status === 413) return TOO_LARGE;
  if (isUnanswered(error)) {
    return `${messageFor(error)} Events that were already saved will not be added twice.`;
  }
  return messageFor(error);
}

/** Checked before sending, so nobody waits for an upload that will be refused. */
export function fileProblem(file: File): string | null {
  if (file.size > MAX_FILE_BYTES) return TOO_LARGE;
  if (file.size === 0) return "This file is empty.";
  if (/\.(xlsx?|numbers|ods)$/i.test(file.name)) {
    return "This is a spreadsheet file. Save it as CSV first, then choose the CSV file.";
  }
  return null;
}
