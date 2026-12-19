import { PRODUCTION_FIREWALL } from "@/lib/lab-progress";

export function CryptoFirewall({ compact = false }: { compact?: boolean }) {
  return (
    <aside
      data-testid="crypto-firewall"
      className="border border-line bg-ink px-3 py-3 sm:px-4"
      aria-label="Production Crypto Firewall"
    >
      <p className="font-mono text-[11px] tracking-wide text-brass">PRODUCTION CRYPTO FIREWALL</p>
      <p className={`mt-2 leading-relaxed text-paper ${compact ? "text-xs" : "text-sm"}`}>{PRODUCTION_FIREWALL}</p>
    </aside>
  );
}
