"use client";

import { useRef } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { eventKeys, eventPath } from "@/features/events/event-queries";
import { quoteKeys, type QuoteSummary } from "@/features/quotes/quote-api";
import { apiFetch, type Schemas } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { downloadFile } from "@/lib/api-file";

export type DocumentRecord = Schemas["DocumentOut"];
export type DocumentKind = DocumentRecord["kind"];
export type DocumentPage = Schemas["DocumentPageOut"];

const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 120_000;

export const documentKeys = {
  ofEvent: (eventId: string) => [...eventKeys.one(eventId), "documents"] as const,
  one: (id: string) => [...eventKeys.all, "document", id] as const,
  pages: (id: string) => ["document-pages", id] as const,
};

export const documentPath = (eventId: string, documentId: string) =>
  `${eventPath(eventId)}/documents/${documentId}`;
export const documentsPath = (eventId: string) => `${eventPath(eventId)}/documents`;
export const documentTextPath = (eventId: string, documentId: string) =>
  `${documentPath(eventId, documentId)}/text`;
const documentUrl = (id: string) => `/documents/${encodeURIComponent(id)}`;

export function isBeingRead(document: DocumentRecord): boolean {
  return document.status === "queued" || document.status === "reading";
}

/** Where a file that has not been read stands, in a few words. */
export function readingState(document: DocumentRecord): string {
  if (!isBeingRead(document)) return "Not read";
  return document.failure ? "Waiting for the AI service" : "Being read";
}

/** Reading the same file again cannot help these. */
const FILE_FAULTS = [
  "empty", "unsupported_type", "old_encoding", "too_large", "too_many_pages", "too_much_text", "too_slow",
  "too_complex", "encrypted", "damaged", "image_only", "ai_too_long", "file_missing",
];

export function canReadAgain(document: DocumentRecord): boolean {
  return document.status === "failed" && !FILE_FAULTS.includes(document.failure?.code ?? "");
}

/** True when the document was removed, here or by someone else. */
export function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** Most quotes take seconds. A busy AI service is asked again only every few minutes. */
export function lookAgainIn(reading: DocumentRecord[], waitedMs: number): number {
  if (reading.every((document) => document.failure)) return 15_000;
  if (waitedMs < 30_000) return 2_000;
  return waitedMs < 120_000 ? 5_000 : 10_000;
}

/** When to ask again, or false when everything has been read or the answer cannot change. */
function useLookAgain() {
  const since = useRef<number | null>(null);
  return (documents: DocumentRecord[], error: unknown): number | false => {
    const reading = documents.filter(isBeingRead);
    if (reading.length === 0) {
      // Another try starts quickly again.
      since.current = null;
      return false;
    }
    if (isGone(error)) return false;
    since.current ??= Date.now();
    return lookAgainIn(reading, Date.now() - since.current);
  };
}

/** A document that has been read has a quote. Lists loaded before that do not know it yet. */
function refreshLists(client: QueryClient, documents: DocumentRecord[]) {
  for (const { event_id: eventId, quote_id: quoteId } of documents) {
    if (!quoteId) continue;
    const list = client.getQueryData<{ items: QuoteSummary[] }>(quoteKeys.ofEvent(eventId));
    if (list?.items.some((quote) => quote.id === quoteId)) continue;
    void client.invalidateQueries({ queryKey: quoteKeys.ofEvent(eventId) });
    return eventId;
  }
  return null;
}

/** Asks again until the document has been read. */
export function useDocument(id: string) {
  const lookAgain = useLookAgain();
  return useQuery({
    queryKey: documentKeys.one(id),
    queryFn: async ({ signal, client }) => {
      const document = await apiFetch<DocumentRecord>(documentUrl(id), { signal });
      const eventId = refreshLists(client, [document]);
      if (eventId) void client.invalidateQueries({ queryKey: documentKeys.ofEvent(eventId) });
      return document;
    },
    refetchInterval: ({ state }) => lookAgain(state.data ? [state.data] : [], state.error),
  });
}

type DocumentList = Schemas["Page_DocumentOut_"];

/** Every page: an event can have more files than fit in one reply. */
async function fetchDocuments(eventId: string, signal: AbortSignal): Promise<DocumentList> {
  const items: DocumentRecord[] = [];
  let cursor: string | null = null;
  do {
    const next: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const path = `/events/${encodeURIComponent(eventId)}/documents?limit=100${next}`;
    const page: DocumentList = await apiFetch<DocumentList>(path, { signal });
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return { items, next_cursor: null };
}

export function useDocuments(eventId: string) {
  const lookAgain = useLookAgain();
  return useQuery({
    queryKey: documentKeys.ofEvent(eventId),
    queryFn: async ({ signal, client }) => {
      const page = await fetchDocuments(eventId, signal);
      refreshLists(client, page.items);
      return page;
    },
    refetchInterval: ({ state }) => lookAgain(state.data?.items ?? [], state.error),
  });
}

/** A document's words never change once they are read. */
export function useDocumentPages(id: string | null, ready: boolean) {
  return useQuery({
    queryKey: documentKeys.pages(id ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<DocumentPage[]>(`${documentUrl(id ?? "")}/pages`, { signal }),
    enabled: id !== null && ready,
    staleTime: Infinity,
  });
}

/** Puts the document in the event's list at once: in its place, or first when it is new. */
function showInList(client: QueryClient, document: DocumentRecord) {
  const queryKey = documentKeys.ofEvent(document.event_id);
  client.setQueryData<DocumentList>(queryKey, (old) => {
    if (!old) return old;
    const known = old.items.some((one) => one.id === document.id);
    const items = known
      ? old.items.map((one) => (one.id === document.id ? document : one))
      : [document, ...old.items];
    return { ...old, items };
  });
  void client.invalidateQueries({ queryKey });
}

export function useAddDocument(eventId: string, kind: DocumentKind = "quote") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      return apiFetch<DocumentRecord>(`/events/${encodeURIComponent(eventId)}/documents`, {
        method: "POST",
        body,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      });
    },
    onSuccess: (document) => {
      client.setQueryData(documentKeys.one(document.id), document);
      showInList(client, document);
      // A failed document is read again when its file is sent again.
      void client.invalidateQueries({ queryKey: documentKeys.pages(document.id), refetchType: "none" });
    },
  });
}

export function useRetryDocument(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<DocumentRecord>(`${documentUrl(id)}/retry`, { method: "POST" }),
    onSuccess: (document) => {
      client.setQueryData(documentKeys.one(id), document);
      showInList(client, document);
      // The first try may have stopped before its text was stored.
      void client.invalidateQueries({ queryKey: documentKeys.pages(id), refetchType: "none" });
    },
  });
}

export function useDeleteDocument(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>(documentUrl(id), { method: "DELETE" }),
    onSuccess: () => {
      void client.cancelQueries({ queryKey: documentKeys.one(id) });
      void client.invalidateQueries({ queryKey: eventKeys.all, refetchType: "none" });
    },
  });
}

/** Takes a removed document off the event's list, before the list has loaded again. */
export function useTakeOffList() {
  const client = useQueryClient();
  return async ({ id, event_id: eventId }: DocumentRecord) => {
    const queryKey = documentKeys.ofEvent(eventId);
    // An answer that is still on its way could bring it back.
    await client.cancelQueries({ queryKey });
    client.setQueryData<DocumentList>(
      queryKey,
      (old) => old && { ...old, items: old.items.filter((one) => one.id !== id) },
    );
    void client.invalidateQueries({ queryKey });
  };
}

export function useDownload(document: Pick<DocumentRecord, "id" | "filename">) {
  return useMutation({
    mutationFn: () => downloadFile(`${documentUrl(document.id)}/file`, document.filename),
  });
}

/** Sending it again can help after a lost connection or a fault of the server, not after a refusal. */
export function canSendAgain(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

/** Only what is certain without reading the file. The server looks at its content. */
export function fileProblem(file: File): string | null {
  if (file.size === 0) return "This file is empty. Choose another one.";
  if (file.size > MAX_BYTES) return "This file is too large. The limit is 10 MB.";
  return null;
}

export function pastedFile(text: string, name = "Pasted text"): File {
  return new File([text], `${name}.txt`, { type: "text/plain" });
}
