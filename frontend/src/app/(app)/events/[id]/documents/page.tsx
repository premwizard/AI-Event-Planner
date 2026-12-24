import type { Metadata } from "next";
import { DocumentsScreen } from "@/features/documents/documents-screen";

export const metadata: Metadata = { title: "Documents" };

export default async function Page({ params }: PageProps<"/events/[id]/documents">) {
  return <DocumentsScreen eventId={(await params).id} />;
}
