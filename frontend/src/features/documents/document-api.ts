"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { eventKeys, eventPath } from "@/features/events/event-queries";
import { apiFetch, type Schemas } from "@/lib/api";
import { downloadFile } from "@/lib/api-file";

export type DocumentRecord = Schemas["DocumentOut"];
export type DocumentPage = Schemas["DocumentPageOut"];

const MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 120_000;
const LOOK_AGAIN_MS = 2_000;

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

/** Asks again until the document has been read. */
export function useDocument(id: string) {
  return useQuery({
    queryKey: documentKeys.one(id),
    queryFn: ({ signal }) => apiFetch<DocumentRecord>(documentUrl(id), { signal }),
    refetchInterval: ({ state }) => (state.data && isBeingRead(state.data) ? LOOK_AGAIN_MS : false),
  });
}

export function useDocuments(eventId: string) {
  return useQuery({
    queryKey: documentKeys.ofEvent(eventId),
    queryFn: ({ signal }) =>
      apiFetch<Schemas["Page_DocumentOut_"]>(
        `/events/${encodeURIComponent(eventId)}/documents?limit=100`,
        { signal },
      ),
    refetchInterval: ({ state }) => (state.data?.items.some(isBeingRead) ? LOOK_AGAIN_MS : false),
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
    },
  });
}

export function useRetryDocument(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<DocumentRecord>(`${documentUrl(id)}/retry`, { method: "POST" }),
    onSuccess: (document) => client.setQueryData(documentKeys.one(id), document),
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

/** Only what is certain without reading the file. The server looks at its content. */
export function fileProblem(file: File): string | null {
  if (file.size === 0) return "This file is empty. Choose another one.";
  if (file.size > MAX_BYTES) return "This file is too large. The limit is 10 MB.";
  return null;
}

export function pastedFile(text: string): File {
  return new File([text], "Pasted text.txt", { type: "text/plain" });
}
