import { CryptoFirewall } from "@/components/crypto-firewall";
import { HASH_WALLET_V10, JPEG_V2, P2MR_V11 } from "@/lib/lab-progress";

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      data-testid="lab-status"
      className="inline-flex border border-brass px-2 py-1 font-mono text-[11px] tracking-wide text-brass-2"
    >
      {status}
    </span>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-line bg-ink px-3 py-3">
      <dt className="font-mono text-[10px] tracking-wide text-brass">{label}</dt>
      <dd className="mt-1 text-sm leading-relaxed text-paper">{value}</dd>
    </div>
  );
}

export function LabProgress() {
  return (
    <section id="lab-progress" data-testid="lab-progress" className="space-y-4 border border-line bg-panel p-4 sm:p-5">
      <div>
        <p className="font-mono text-[11px] tracking-wide text-brass">PQCL LAB</p>
        <h2 className="mt-2 text-lg font-medium">Verified Research & Progress</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          These three results are independently reviewed lab runs. Each one is labelled {P2MR_V11.status}. None of them
          is production guidance, and none of them changes Bitcoin consensus.
        </p>
      </div>
      <CryptoFirewall />

      <article className="space-y-3 border border-line bg-ink p-4" data-testid="lab-p2mr-v11">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-paper">
            {P2MR_V11.title} ({P2MR_V11.version})
          </h3>
          <StatusBadge status={P2MR_V11.status} />
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {P2MR_V11.source}. Null test {P2MR_V11.nullTest}, p = {P2MR_V11.pValue}.
        </p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <Fact
            label="MAINNET SNAPSHOT"
            value={`Block ${P2MR_V11.snapshotBlock} (${P2MR_V11.snapshotDate}): ${P2MR_V11.strictlyExposed} strictly exposed UTXOs (${P2MR_V11.allExposed} all exposed) across ${P2MR_V11.exposedSets}.`}
          />
          <Fact
            label="TRACKED SEPARATELY"
            value={`P2SH ${P2MR_V11.p2shTracked} and P2WSH ${P2MR_V11.p2wshTracked} are excluded from the headline totals.`}
          />
          <Fact
            label="CERTIFIED MIGRATION-DAY BOUNDS"
            value={`Certified at ${P2MR_V11.shares} blockspace shares across ${P2MR_V11.schemes}. Day counts for unpublished rows are not filled in on this page.`}
          />
          <Fact
            label="PRE-CONSOLIDATION ENVELOPE"
            value={`${P2MR_V11.envelopeRows} whole-day certified rows. SHRINCS depth-0 at ${P2MR_V11.shrincsShare} blockspace = ${P2MR_V11.shrincsWorstSoloDays} worst-case solo days / ${P2MR_V11.shrincsMiddleDays} middle / ${P2MR_V11.shrincsBestPooledDays} best-case pooled days (${P2MR_V11.shrincsReduction} reduction via pre-consolidation).`}
          />
          <Fact
            label="DELAYED-ARRIVAL CERTIFICATES"
            value={`${P2MR_V11.delayedExact} exact, ${P2MR_V11.delayedWithinOne} within 1 block. SHRINCS d0 ${P2MR_V11.shrincsShare} deadline = ${P2MR_V11.shrincsDeadlineBlocks} blocks / ${P2MR_V11.shrincsDeadlineDays} days.`}
          />
          <Fact
            label="MULTISTAGE COUNTEREXAMPLE"
            value={`${P2MR_V11.counterexampleLeft} < ${P2MR_V11.counterexampleRight} blocks under ${P2MR_V11.counterexampleWu} WU.`}
          />
        </dl>
        <div className="border border-alarm/60 bg-panel px-3 py-3" data-testid="fee-screen">
          <p className="font-mono text-[11px] tracking-wide text-alarm">CONDITIONAL / RETROSPECTIVE · NOT CAUSAL</p>
          <p className="mt-2 text-sm leading-relaxed text-paper">
            Solo fee-market screen: {P2MR_V11.feeLow}–{P2MR_V11.feeHigh} of exposed outputs become uneconomic dust if
            migrated solo during fee spikes. This screen is conditional and retrospective. It is not a causal estimate.
          </p>
        </div>
      </article>

      <article className="space-y-3 border border-line bg-ink p-4" data-testid="lab-hash-wallet-v10">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-paper">
            {HASH_WALLET_V10.title} ({HASH_WALLET_V10.version})
          </h3>
          <StatusBadge status={HASH_WALLET_V10.status} />
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {HASH_WALLET_V10.source}. Null test {HASH_WALLET_V10.nullTest}, p = {HASH_WALLET_V10.pValue}.
        </p>
        <p className="text-sm leading-relaxed text-paper">
          Independently verified TLA+ state-machine invariants. P0 states {HASH_WALLET_V10.p0States}. CP{" "}
          {HASH_WALLET_V10.cp}. Sweep {HASH_WALLET_V10.sweep}. Defects {HASH_WALLET_V10.defects} caught.
        </p>
      </article>

      <article className="space-y-3 border border-line bg-ink p-4" data-testid="lab-jpeg-v2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-paper">
            {JPEG_V2.title} ({JPEG_V2.version})
          </h3>
          <StatusBadge status={JPEG_V2.status} />
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {JPEG_V2.source}. Null test {JPEG_V2.nullTest}, p = {JPEG_V2.pValue}.
        </p>
        <p className="text-sm leading-relaxed text-paper">
          Certified bounds L_0 = {JPEG_V2.l0}, L_5 = {JPEG_V2.l5} ({JPEG_V2.ubz} = UB_z), C1 = {JPEG_V2.c1}.
        </p>
      </article>
    </section>
  );
}
