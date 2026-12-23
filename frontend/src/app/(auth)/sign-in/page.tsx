import type { Metadata } from "next";
import { PlainHeader } from "@/components/plain-header";
import { AccountForm, type AccountMode } from "@/features/account/account-form";
import { APP_NAME } from "@/lib/app-name";
import { safeReturnPath } from "@/lib/return-path";

const TITLES: Record<AccountMode, string> = {
  "sign-in": "Sign in",
  "sign-up": "Create account",
  reset: "Reset password",
};

type Props = PageProps<"/sign-in">;

async function readMode(searchParams: Props["searchParams"]): Promise<AccountMode> {
  const { mode } = await searchParams;
  return mode === "sign-up" || mode === "reset" ? mode : "sign-in";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: TITLES[await readMode(searchParams)] };
}

export default async function SignInPage({ searchParams }: Props) {
  const { next, expired } = await searchParams;
  return (
    <>
      <PlainHeader name={APP_NAME} />
      <AccountForm
        mode={await readMode(searchParams)}
        next={safeReturnPath(next)}
        expired={expired === "1"}
      />
    </>
  );
}
