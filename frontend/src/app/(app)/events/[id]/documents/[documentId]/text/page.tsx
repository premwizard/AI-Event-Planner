import type { Metadata } from "next";
import { DocumentText } from "@/features/documents/document-text";

export const metadata: Metadata = { title: "Document" };

export default async function Page({ params }: PageProps<"/events/[id]/documents/[documentId]/text">) {
  const { id, documentId } = await params;
  return <DocumentText eventId={id} documentId={documentId} />;
}
