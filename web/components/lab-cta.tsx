import Link from "next/link";

export function LabCta({
  href = "/workbench",
  current = false,
  size = "nav",
}: {
  href?: string;
  current?: boolean;
  size?: "nav" | "hero";
}) {
  const sizing =
    size === "hero"
      ? "min-h-14 px-5 py-3 text-base sm:min-h-16 sm:px-6 sm:text-lg"
      : "min-h-12 px-4 py-2 text-sm sm:text-base";
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      data-testid="bitcoin-lab-cta"
      className={`inline-flex items-center justify-center gap-3 border-2 border-brass-2 bg-brass font-medium text-ink shadow-[0_0_0_1px_rgba(215,196,163,0.35)] hover:bg-brass-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-2 ${sizing}`}
    >
      <span className="flex flex-col items-start leading-tight">
        <span>{current ? "Bitcoin Lab" : "Open Bitcoin Lab"}</span>
        <span className="font-mono text-[10px] font-normal tracking-wide text-ink/80">Workbench · Tools 01–04</span>
      </span>
      <span aria-hidden="true" className="text-lg leading-none">
        →
      </span>
    </Link>
  );
}
