"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { classNames } from "@/lib/class-names";
import { HOME_PATH } from "@/lib/return-path";

const PAGES = [
  { href: HOME_PATH, name: "Events" },
  { href: "/past-events", name: "Past events" },
  { href: "/settings", name: "Settings" },
];

interface AppHeaderProps {
  /** Empty until the workspace has loaded. The bar keeps its place meanwhile. */
  businessName?: string;
}

export function AppHeader({ businessName = "" }: AppHeaderProps) {
  const pathname = usePathname();
  return (
    <header className="flex min-h-14 items-center gap-10 border-b border-rule px-gutter max-narrow:gap-4">
      {/* A long name is cut short so that the pages always stay reachable on a phone. */}
      <span className="min-w-0 truncate max-narrow:mr-auto font-narrow text-lead font-bold">
        {businessName && (
          <Link href={HOME_PATH} title={businessName} className="py-2">
            {businessName}
          </Link>
        )}
      </span>
      <nav aria-label="Main" className="flex shrink-0 gap-6 max-narrow:gap-4">
        {PAGES.map(({ href, name }) => {
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={classNames(
                "border-y-3 border-transparent py-3.5 hover:text-plum",
                current && "border-b-ink font-bold",
              )}
            >
              {name}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
