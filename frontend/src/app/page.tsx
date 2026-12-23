import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/return-path";

export default function Page() {
  redirect(HOME_PATH);
}
