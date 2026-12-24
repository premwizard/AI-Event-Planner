import type { Metadata } from "next";
import { QuotesScreen } from "@/features/quotes/quotes-screen";

export const metadata: Metadata = { title: "Vendor quotes" };

export default async function Page({ params, searchParams }: PageProps<"/events/[id]/quotes">) {
  const { category } = await searchParams;
  return <QuotesScreen eventId={(await params).id} wanted={String(category ?? "")} />;
}
