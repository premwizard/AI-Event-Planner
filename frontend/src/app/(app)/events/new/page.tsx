import type { Metadata } from "next";
import { NewEvent } from "@/features/events/new-event";

export const metadata: Metadata = { title: "New event" };

export default function Page() {
  return <NewEvent />;
}
