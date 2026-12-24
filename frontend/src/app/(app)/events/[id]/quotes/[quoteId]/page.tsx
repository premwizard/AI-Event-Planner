import type { Metadata } from "next";
import { QuoteScreen } from "@/features/quotes/quote-screen";

export const metadata: Metadata = { title: "Vendor quote" };

export default async function Page({ params }: PageProps<"/events/[id]/quotes/[quoteId]">) {
  const { id, quoteId } = await params;
  return <QuoteScreen eventId={id} quoteId={quoteId} />;
}
