"use client";

import { Button } from "@/components/button";
import { Notice } from "@/components/notice";

/** For mistakes in our own code. Failed requests are handled by the screens themselves. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="px-gutter py-s7">
      <Notice
        alert
        level={1}
        title="This page stopped working"
        actions={<Button look="go" onClick={reset}>Try again</Button>}
      >
        <p>Everything you saved is safe.</p>
      </Notice>
    </main>
  );
}
