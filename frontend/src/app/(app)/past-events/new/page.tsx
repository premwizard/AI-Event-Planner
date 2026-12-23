import type { Metadata } from "next";
import { AddPastEvent } from "@/features/past-events/add-past-event";

export const metadata: Metadata = { title: "Add a past event" };

export default function Page() {
  return <AddPastEvent />;
}
