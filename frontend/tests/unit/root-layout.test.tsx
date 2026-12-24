import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import RootLayout from "@/app/layout";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

it("explains itself to a browser that runs no scripts", () => {
  const html = renderToString(<RootLayout>Page</RootLayout>);
  const page = new DOMParser().parseFromString(html, "text/html");
  expect(page.querySelector("noscript")?.textContent).toBe("Turn on JavaScript in your browser to use this page.");
  // Everyone else sees only the page.
  page.querySelector("noscript")?.remove();
  expect(page.body.textContent).toBe("Page");
});
