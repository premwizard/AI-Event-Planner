import type { Metadata } from "next";
import { TypeQuote } from "@/features/quotes/type-quote";

export const metadata: Metadata = { title: "Type in a quote" };

export default async function Page({ params }: PageProps<"/events/[id]/quotes/type">) {
  return <TypeQuote eventId={(await params).id} />;
}
