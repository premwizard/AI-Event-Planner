"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { isRedirecting } from "@/lib/query";
import { downloadTemplate } from "./csv-template";
import { fileProblem, importMessage, isUnanswered, problemsByRow } from "./import-problems";
import { ImportResultView } from "./import-result";
import { PAST_EVENTS_PATH, useImportPastEvents } from "./past-event-api";
import { SheetGuide } from "./sheet-guide";

export function ImportScreen() {
  const [file, setFile] = useState<File | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const problem = useRef<HTMLHeadingElement>(null);
  const upload = useImportPastEvents();

  const failed = upload.isError && !isRedirecting(upload.error);
  const message = refused ?? (failed ? importMessage(upload.error) : null);
  // The file is not at fault, so it is kept for another try.
  const unanswered = failed && !refused && isUnanswered(upload.error);
  const rows = failed && !refused ? problemsByRow(upload.error) : [];
  useEffect(() => {
    if (message) problem.current?.focus();
  }, [message, upload.failureReason]);

  function pick() {
    // Cleared first, or choosing the same file again after fixing it would go unnoticed.
    if (picker.current) picker.current.value = "";
    picker.current?.click();
  }

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    upload.reset();
    const found = fileProblem(chosen);
    setRefused(found);
    setFile(found ? null : chosen);
  }

  if (upload.data) return <ImportResultView result={upload.data} />;
  const ready = file !== null && (!failed || unanswered);
  return (
    <>
      <PageHeading>Import past events</PageHeading>
      <input
        ref={picker}
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => choose(event.target.files?.[0])}
      />
      {message && (
        <section role="alert" className="mb-6 max-w-[46rem]">
          <h2 ref={problem} tabIndex={-1} className="outline-none">
            {unanswered ? "The import did not finish" : "Nothing was imported"}
          </h2>
          <p className="mt-2 text-lead">{withoutOpening(message)}</p>
        </section>
      )}
      {ready && <p className="mb-3 text-lead font-bold [overflow-wrap:anywhere]">{file.name}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {ready ? (
          <>
            <Button look="go" busy={upload.isPending && "Importing"} onClick={() => upload.mutate(file)}>
              {unanswered ? "Try again" : "Import events"}
            </Button>
            {!upload.isPending && <Button look="plain" onClick={pick}>Choose another file</Button>}
          </>
        ) : (
          <Button look="go" onClick={pick}>{message ? "Choose corrected file" : "Choose CSV file"}</Button>
        )}
        {!upload.isPending && <TextLink href={PAST_EVENTS_PATH} look="plain">Cancel</TextLink>}
      </div>
      {rows.length > 0 ? (
        <ol className="mt-6 max-w-[46rem] border-t-2 border-ink">
          {rows.map(({ row, problems }) => (
            <li
              key={row}
              className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-4 border-b border-rule py-3 max-narrow:grid-cols-[60px_minmax(0,1fr)]"
            >
              <b className="font-narrow text-[1.0625rem]">Row {row}</b>
              <ul className="space-y-2">
                {problems.map(({ column, message: words }, index) => (
                  <li key={index} className="[overflow-wrap:anywhere]">
                    {column && <b className="block">{column}</b>}
                    {words}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      ) : (
        <SheetGuide onDownload={downloadTemplate} />
      )}
    </>
  );
}

/** The heading already says it. */
function withoutOpening(message: string): string {
  return message.replace(/^Nothing was imported\. /, "");
}
