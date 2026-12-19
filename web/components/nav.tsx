"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LabCta } from "@/components/lab-cta";

const pages = [
  ["/", "Start"],
  ["/exchange", "Exchange"],
  ["/sign", "Sign"],
  ["/hash", "Hash"],
  ["/messages", "Mail"],
  ["/bitcoin", "Bitcoin"],
  ["/envelope", "Envelope"],
] as const;

export function Nav() {
  const path = usePathname() ?? "/";
  const workbench = path === "/workbench" || path.startsWith("/workbench/");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink">
      <div className="mx-auto max-w-6xl px-4">
        <div className="flex flex-wrap items-center gap-3 py-3">
          <Link href="/" className="py-2 text-sm font-medium tracking-wide text-brass-2">
            QRCLib
          </Link>
          <LabCta current={workbench} />
          <a href="https://github.com/BlockSavvy/QRCLib" className="ml-auto py-2 text-sm text-muted">
            GitHub
          </a>
        </div>
        <nav aria-label="Site" className="flex flex-wrap gap-1 pb-2 text-sm">
          <Link
            href="/workbench"
            aria-current={workbench ? "page" : undefined}
            className={
              workbench
                ? "min-h-11 border-b-2 border-brass px-2 py-2 text-paper"
                : "min-h-11 px-2 py-2 text-muted"
            }
          >
            Bitcoin Lab
          </Link>
          {pages.map(([href, label]) => {
            const active = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "min-h-11 border-b-2 border-brass px-2 py-2 text-paper"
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
