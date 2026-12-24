"use client";

import { useRef } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { eventKeys, eventPath } from "@/features/events/event-queries";
import { quoteKeys, type QuoteSummary } from "@/features/quotes/quote-api";
import { apiFetch, type Schemas } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { downloadFile } from "@/lib/api-file";

export type DocumentRecord = Schemas["DocumentOut"];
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
const documentUrl = (id: string) => `/documents/${encodeURIComponent(id)}`;

export function isBeingRead(document: DocumentRecord): boolean {
  return document.status === "queued" || document.status === "reading";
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

export function useDocuments(eventId: string) {
  const lookAgain = useLookAgain();
  return useQuery({
    queryKey: documentKeys.ofEvent(eventId),
    queryFn: async ({ signal, client }) => {
      const page = await apiFetch<Schemas["Page_DocumentOut_"]>(
        `/events/${encodeURIComponent(eventId)}/documents?limit=100`,
        { signal },
      );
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

export function useAddDocument(eventId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("kind", "quote");
      body.append("file", file);
      return apiFetch<DocumentRecord>(`/events/${encodeURIComponent(eventId)}/documents`, {
        method: "POST",
        body,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      });
    },
    onSuccess: (document) => {
      client.setQueryData(documentKeys.one(document.id), document);
      void client.invalidateQueries({ queryKey: documentKeys.ofEvent(eventId) });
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

export function pastedFile(text: string): File {
  return new File([text], "Pasted text.txt", { type: "text/plain" });
}
