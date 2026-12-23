import type { Metadata } from "next";
import { PlainHeader } from "@/components/plain-header";
import { NewPasswordForm } from "@/features/account/new-password-form";
import { APP_NAME } from "@/lib/app-name";

export const metadata: Metadata = { title: "New password" };

export default function NewPasswordPage() {
  return (
    <>
      <PlainHeader name={APP_NAME} />
      <NewPasswordForm />
    </>
  );
}
