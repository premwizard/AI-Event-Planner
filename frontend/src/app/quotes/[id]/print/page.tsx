import type { Metadata } from "next";
import { WorkspaceGate } from "@/features/account/workspace-gate";
import { PrintQuote } from "@/features/pricing/print-quote";

export const metadata: Metadata = { title: "Client quote" };

export default async function Page({ params, searchParams }: PageProps<"/quotes/[id]/print">) {
  const { id } = await params;
  const { event } = await searchParams;
  return (
    <WorkspaceGate>
      <PrintQuote quoteId={id} eventId={typeof event === "string" ? event : null} />
    </WorkspaceGate>
  );
}
