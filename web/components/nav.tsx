"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const lab = [
  ["/", "Start"],
  ["/exchange", "Exchange"],
  ["/sign", "Sign"],
  ["/hash", "Hash"],
  ["/messages", "Mail"],
  ["/bitcoin", "Bitcoin"],
  ["/envelope", "Envelope"],
];

export function Nav() {
  const path = usePathname() ?? "/";
  const workbench = path === "/workbench" || path.startsWith("/workbench/");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink">
      <div className="mx-auto max-w-6xl px-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <Link href="/" className="py-2 text-sm font-medium tracking-wide text-brass-2">
            QRCLib
          </Link>
          <Link
            href="/workbench"
            aria-current={workbench ? "page" : undefined}
            className="inline-flex min-h-11 items-center border border-brass bg-brass px-3 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2"
          >
            Bitcoin Workbench
          </Link>
          <a href="https://github.com/BlockSavvy/QRCLib" className="ml-auto py-2 text-sm text-muted">
            GitHub
          </a>
        </div>
        <nav aria-label="Lab" className="flex flex-wrap gap-x-1 pb-1 text-sm">
          {lab.map(([href, label]) => {
            const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "min-h-11 border-b border-brass px-2 py-2 text-paper"
                    : "min-h-11 px-2 py-2 text-muted"
                }
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
