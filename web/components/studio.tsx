"use client";

import type { ReactNode } from "react";

export function Studio({ controls, output }: { controls: ReactNode; output: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section aria-label="Controls" className="min-w-0 border border-line bg-panel p-4 sm:p-5">
        {controls}
      </section>
      <section
        aria-label="Output"
        className="min-w-0 scroll-mt-48 border border-line bg-panel p-4 sm:p-5 lg:sticky lg:top-40 lg:max-h-[calc(100vh-11rem)] lg:overflow-auto"
      >
        {output}
      </section>
    </div>
  );
}
