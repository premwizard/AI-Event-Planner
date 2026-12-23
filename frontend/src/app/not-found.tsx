import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { HOME_PATH } from "@/lib/return-path";

export default function NotFound() {
  return (
    <main className="px-gutter py-s7">
      <Notice
        level={1}
        title="This page does not exist"
        actions={<TextLink look="go" href={HOME_PATH}>Go to events</TextLink>}
      />
    </main>
  );
}
