import type { Metadata } from "next";
import { PageHeading } from "@/components/page-heading";
import { SettingsForm } from "@/features/settings/settings-form";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return (
    <>
      <PageHeading>Settings</PageHeading>
      <SettingsForm />
    </>
  );
}
