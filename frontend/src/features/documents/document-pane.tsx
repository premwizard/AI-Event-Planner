"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { messageFor } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { isRedirecting } from "@/lib/query";
import { useDownload, type DocumentRecord, type useDocumentPages } from "./document-api";
import { cutPage, type Source } from "./source-marks";

export type ShownDocument = Pick<DocumentRecord, "id" | "filename" | "unread_pages">;

interface DocumentPaneProps {
  document: ShownDocument;
  text: ReturnType<typeof useDocumentPages>;
  sources: Record<string, Source>;
  /** The field being checked. Its words light up. */
  active: string | null;
  /** The words of a field were pressed. */
  onPick?: (key: string) => void;
  /** The text is all there is on the screen, opened at this page number. */
  alone?: { openAt: number | null };
  /** Stands beside "Open the original". */
  children?: ReactNode;
}

/** The words of the original, exactly as they were read from it. */
export function DocumentPane({ document, text, sources, active, onPick, alone, children }: DocumentPaneProps) {
  const pane = useRef<HTMLElement>(null);
  const download = useDownload(document);
  const { data: pages, error } = text;
  const openAt = alone?.openAt;

  useEffect(() => {
    // Beside a form the pane scrolls by itself. See below.
    if (openAt === undefined || !pages) return;
    const lit = pane.current?.querySelector<HTMLElement>("mark");
    if (lit) {
      // A screen reader starts at the words too.
      lit.focus({ preventScroll: true });
      lit.scrollIntoView({ block: "center" });
      return;
    }
    // The first page is where the screen starts anyway.
    if (openAt && openAt > 1) pane.current?.querySelector(`[data-page="${openAt}"]`)?.scrollIntoView();
  }, [openAt, pages]);

  useEffect(() => {
    if (openAt !== undefined) return;
    const lit = pane.current?.querySelector<HTMLElement>("mark");
    if (!lit || !pane.current) return;
    const offset = lit.getBoundingClientRect().top - pane.current.getBoundingClientRect().top;
    // Moves this pane only, never the page with the field in it.
    if (offset < 20 || offset > pane.current.clientHeight - 60) {
      pane.current.scrollTop += offset - pane.current.clientHeight / 3;
    }
  }, [active, openAt]);

  function pick(event: MouseEvent) {
    const keys = (event.target as HTMLElement).closest<HTMLElement>("[data-keys]")?.dataset.keys;
    const first = keys?.split(" ")[0];
    if (first) onPick?.(first);
  }

  return (
    <section
      ref={pane}
      // Scrolls by keyboard too.
      tabIndex={alone ? undefined : 0}
      aria-label={alone ? document.filename : "Original quote"}
      onClick={pick}
      className={classNames(
        "bg-wash px-gutter pt-6 pb-s7",
        !alone && "sticky top-0 h-dvh overflow-y-auto max-review:z-3 max-review:h-[34vh] max-review:border-b-2 max-review:border-ink max-review:py-3",
      )}
    >
      <div className="mx-auto max-w-[640px]">
        {alone && <h1 className="mb-2 [overflow-wrap:anywhere]">{document.filename}</h1>}
        <div className={classNames("flex flex-wrap items-baseline gap-x-4", !alone && "justify-between max-review:flex-nowrap")}>
          {!alone && <p className="min-w-0 [overflow-wrap:anywhere] max-review:truncate">{document.filename}</p>}
          <Button look="plain" className="shrink-0" busy={download.isPending && "Opening"} onClick={() => download.mutate()}>
            Open the original
          </Button>
          {children}
        </div>
        {download.isError && <p role="alert" className="font-bold text-late">{messageFor(download.error)}</p>}
        {document.unread_pages?.length ? (
          <p className="my-2"><span className="mark mx-0! font-bold">{unreadPages(document.unread_pages)}</span></p>
        ) : null}
        {!pages && (error && !isRedirecting(error) ? (
          <div role="alert" className="mt-3">
            <p className="font-bold text-late">The text did not load. {messageFor(error)}</p>
            <Button className="mt-3" busy={text.isFetching && "Loading"} onClick={() => void text.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="mt-3"><LoadingLines label="Loading the text" /></div>
        ))}
        {pages?.map((page) => (
          <article
            key={page.number}
            data-page={page.number}
            aria-label={`Page ${page.number} of ${pages.length}`}
            className={classNames(
              "mt-3 border border-rule bg-paper px-8 py-10 max-review:px-4 max-review:py-4",
              !alone && "max-review:mt-0",
            )}
          >
            <p className="font-[ui-monospace,Consolas,monospace] text-small leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              {cutPage(page.text, page.number, sources).map((piece, index) => (
                <PieceOfPage
                  key={index}
                  {...piece}
                  lit={active !== null && piece.keys.includes(active)}
                  pressable={onPick !== undefined}
                />
              ))}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

function unreadPages(numbers: number[]): string {
  const list = new Intl.ListFormat("en-GB").format(numbers.map(String));
  return numbers.length === 1
    ? `Page ${list} is a picture and was not read`
    : `Pages ${list} are pictures and were not read`;
}

interface PieceOfPageProps {
  text: string;
  keys: string[];
  lit: boolean;
  /** Pressing it leads to a field. */
  pressable: boolean;
}

function PieceOfPage({ text, keys, lit, pressable }: PieceOfPageProps) {
  if (keys.length === 0) return text;
  const Tag = lit ? "mark" : "span";
  return (
    <Tag
      data-keys={keys.join(" ")}
      // Not a stop for the Tab key, but the screen can put the focus here.
      tabIndex={pressable ? undefined : -1}
      className={classNames(
        "text-ink",
        pressable && "cursor-pointer",
        lit ? "bg-mark outline-2 outline-offset-1 outline-ink" : "hover:bg-wash",
      )}
    >
      {text}
    </Tag>
  );
}
