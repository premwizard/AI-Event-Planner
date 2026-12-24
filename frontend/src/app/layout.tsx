import "@fontsource-variable/sofia-sans";
import "@fontsource-variable/sofia-sans-condensed";
import "@/styles/globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { APP_NAME } from "@/lib/app-name";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s, ${APP_NAME}` },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* Buttons wait for the scripts, so without them the page would look broken. */}
        <noscript>
          <p className="px-gutter py-3 font-bold">Turn on JavaScript in your browser to use this page.</p>
        </noscript>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
