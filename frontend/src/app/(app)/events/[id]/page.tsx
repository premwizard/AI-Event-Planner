import type { Metadata } from "next";
import { EventWorkspace } from "@/features/event-workspace/event-workspace";

export const metadata: Metadata = { title: "Event" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The key starts afresh for each event, so nothing half-typed follows to the next one.
  return <EventWorkspace key={id} eventId={id} />;
}
