import type { Metadata } from "next";
import { ImportScreen } from "@/features/past-events/import-screen";

export const metadata: Metadata = { title: "Import past events" };

export default function Page() {
  return <ImportScreen />;
}
