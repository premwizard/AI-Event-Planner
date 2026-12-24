import type { Metadata } from "next";
import { AddQuote } from "@/features/quotes/add-quote";

export const metadata: Metadata = { title: "Add a quote" };

export default async function Page({ params }: PageProps<"/events/[id]/quotes/new">) {
  return <AddQuote eventId={(await params).id} />;
}
