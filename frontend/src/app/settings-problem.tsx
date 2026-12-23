import { Notice } from "@/components/notice";

/** Shown instead of the app to whoever is installing it. The names are public, not secret. */
export function SettingsProblem({ problem }: { problem: string }) {
  return (
    <main className="px-gutter py-s7">
      <Notice level={1} alert title="Settings are not complete">
        <p>{problem}.</p>
        <p>
          Copy <code>frontend/.env.example</code> to <code>frontend/.env.local</code>, fill it in,
          then restart or rebuild the web app.
        </p>
      </Notice>
    </main>
  );
}
