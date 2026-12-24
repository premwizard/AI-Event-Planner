import type { Metadata } from "next";
import { DocumentScreen } from "@/features/quotes/document-screen";

export const metadata: Metadata = { title: "Vendor quote" };

export default async function Page({ params }: PageProps<"/events/[id]/documents/[documentId]">) {
  const { id, documentId } = await params;
  return <DocumentScreen eventId={id} documentId={documentId} />;
}
