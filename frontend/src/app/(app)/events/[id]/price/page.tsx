import type { Metadata } from "next";
import { PriceScreen } from "@/features/pricing/price-screen";

export const metadata: Metadata = { title: "Price" };

export default async function Page({ params }: PageProps<"/events/[id]/price">) {
  return <PriceScreen eventId={(await params).id} />;
}
