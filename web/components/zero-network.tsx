"use client";

import { usePathname } from "next/navigation";
import { isZeroNetworkPath } from "@/lib/zero-network";

export function ZeroNetworkBanner() {
  const path = usePathname() ?? "/";
  if (!isZeroNetworkPath(path)) return null;
  return (
    <div id="zero-network" data-zero-network="true" className="border-b border-line bg-panel">
      <p className="mx-auto flex max-w-6xl flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2">
        <span className="font-mono text-[11px] tracking-wide text-brass">Zero-Network</span>
        <span className="text-xs leading-relaxed text-muted">
          Cryptography on this page runs in the browser. The key and signature code does not call the network.
        </span>
      </p>
    </div>
  );
}
