import type { Metadata } from "next";
import { SessionGate } from "@/features/account/session-gate";
import { SetupForm } from "@/features/account/setup-form";
import { safeReturnPath } from "@/lib/return-path";

export const metadata: Metadata = { title: "Your business" };

export default async function SetupPage({ searchParams }: PageProps<"/setup">) {
  const { next } = await searchParams;
  return (
    <SessionGate standalone>
      <SetupForm next={safeReturnPath(next)} />
    </SessionGate>
  );
}
