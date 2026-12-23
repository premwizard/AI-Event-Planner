import type { Metadata } from "next";
import { CorrectPastEvent } from "@/features/past-events/correct-past-event";

export const metadata: Metadata = { title: "Correct a past event" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CorrectPastEvent key={id} eventId={id} />;
}
