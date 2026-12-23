import type { Metadata } from "next";
import { PastEventsScreen } from "@/features/past-events/past-events-screen";

export const metadata: Metadata = { title: "Past events" };

export default function Page() {
  return <PastEventsScreen />;
}
