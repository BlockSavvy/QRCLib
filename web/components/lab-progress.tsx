import { CryptoFirewall } from "@/components/crypto-firewall";
import { HASH_WALLET_V10, JPEG_V5, P2MR_V14 } from "@/lib/lab-progress";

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
          These three results are independently reviewed lab runs. P2MR v14 is labelled {P2MR_V14.status} at claim level{" "}
          {P2MR_V14.claimLevel}, and JPEG v5 is labelled {JPEG_V5.status} at claim level {JPEG_V5.claimLevel}. The
          hash-wallet result remains labelled {HASH_WALLET_V10.status}. None of them is production
          guidance, and none of them changes Bitcoin consensus.
        </p>
      </div>
      <CryptoFirewall />

      <article className="space-y-3 border border-line bg-ink p-4" data-testid="lab-p2mr-v14">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-paper">
            {P2MR_V14.title} ({P2MR_V14.version})
          </h3>
          <StatusBadge status={P2MR_V14.status} />
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {P2MR_V14.source}. Run {P2MR_V14.runId}. Claim level {P2MR_V14.claimLevel}. Null test {P2MR_V14.nullTest}, p ={" "}
          {P2MR_V14.pValue}. Unanimous 3/3 fresh-context skeptics {P2MR_V14.status}. kit/check_run.py PASS.
        </p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <Fact
            label="MAINNET SNAPSHOT"
            value={`Block ${P2MR_V14.snapshotBlock} (${P2MR_V14.snapshotDate}): strict reuse ${P2MR_V14.strictlyExposed} outputs; all exposed ${P2MR_V14.allExposed} outputs (P2PK ${P2MR_V14.p2pk}; P2PKH ${P2MR_V14.p2pkh}; P2WPKH ${P2MR_V14.p2wpkh}; P2TR ${P2MR_V14.p2tr}).`}
          />
          <Fact
            label="OWNERSHIP ENVELOPE AND DELAYED ARRIVALS"
            value={`Ownership envelope exact on ${P2MR_V14.envelopeRows} rows. Delayed arrivals exact on ${P2MR_V14.delayedExact} rows. Real wallet ownership graph is UNKNOWN, bracketed ${P2MR_V14.ownershipBracket}.`}
          />
          <Fact
            label="CLOSED ALL-EXPOSED SHRINCS ROW"
            value={`all_exposed SHRINCS depth 1 at 10% share, detail partition: ${P2MR_V14.closedRowBlocks} blocks = ${P2MR_V14.closedRowDays} days (${P2MR_V14.closedRowParts}). Days are target-cadence days at 144 blocks/day.`}
          />
          <Fact
            label="PRE-CONSOLIDATION"
            value={`${P2MR_V14.jointRows} joint rows, 0 UNKNOWN. ${P2MR_V14.envelopeGroups} envelope groups with block-exact solo, detail, and pool optima, bracket ${P2MR_V14.ownershipBracket} on ${P2MR_V14.envelopeGroups}/${P2MR_V14.envelopeGroups}.`}
          />
        </dl>
        <div className="border border-alarm/60 bg-panel px-3 py-3" data-testid="fee-screen">
          <p className="font-mono text-[11px] tracking-wide text-alarm">CONDITIONAL · NOT CAUSAL</p>
          <p className="mt-2 text-sm leading-relaxed text-paper">
            Fee-conditioned coverage without subsidy is {P2MR_V14.feeOnlyLow}–{P2MR_V14.feeOnlyHigh} (
            {P2MR_V14.feeOnlyLowPct}–{P2MR_V14.feeOnlyHighPct}). Full unsponsored migration is infeasible in all{" "}
            {P2MR_V14.coverageScenarios} scenarios. Sponsored admitted equals total on {P2MR_V14.coverageScenarios}/
            {P2MR_V14.coverageScenarios}. Conditional ARX fee-market elasticity is not causal: the short-run training CI
            includes zero, and the post-snapshot window 2026-08-04 to 2026-12-18 beats persistence.
          </p>
        </div>
        <div className="border border-line bg-panel px-3 py-3" data-testid="p2mr-caveats">
          <p className="font-mono text-[11px] tracking-wide text-brass">DISCLOSED CAVEATS</p>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-paper">
            <li>
              Best-case sponsored minimums assume reserved block space and BIP-360 activation, at 144 blocks/day. Realized
              mining time is random.
            </li>
            <li>
              Real wallet ownership graph is UNKNOWN. Certified figures are bracketed {P2MR_V14.ownershipBracket}.
            </li>
            <li>
              SHRINCS is a draft (BIP-363) with an author-stated security target. WOTS+C and Fireblocks PQB proxy security
              levels are UNKNOWN. NIST FIPS 204 ML-DSA and FIPS 205 SLH-DSA meet the &gt;= 128-bit PQ security floor.
            </li>
            <li>
              Lineage: v12 was CONFIRMED_PARTIAL (PR #8). v13 failed its null test (40/840) because of a lab checker
              candidate-mode gap; it is recorded as failed and never rescued. v14 is a fresh run on the unchanged package
              with certificate content checks in both full and candidate modes plus a pre-null self-test; 0/840 decoys
              accepted, p = {P2MR_V14.pValue}.
            </li>
          </ul>
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Research-only. These bounds do not sign, move, or make coins quantum-safe. PREREG SHA-256{" "}
          {P2MR_V14.preregSha256}. Source archive SHA-256 {P2MR_V14.sourceZipSha256}. Null receipt SHA-256{" "}
          {P2MR_V14.nullReceiptSha256}. Gate commit {P2MR_V14.gateCommit}. Pre-panel commit {P2MR_V14.prePanelCommit}.
        </p>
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

      <article className="space-y-3 border border-line bg-ink p-4" data-testid="lab-jpeg-v5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-medium text-paper">
            {JPEG_V5.title} ({JPEG_V5.version})
          </h3>
          <StatusBadge status={JPEG_V5.status} />
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {JPEG_V5.source}. Run {JPEG_V5.runId}. Null test {JPEG_V5.nullTest}, p = {JPEG_V5.pValue}.
        </p>
        <p className="text-sm leading-relaxed text-paper">
          Per fixed public key, per signature. ML-DSA-65: honest key R_0 = {JPEG_V5.mldsaR0}, honest-key L_0(16) ={" "}
          {JPEG_V5.mldsaL0k16}, malicious key R_5 = {JPEG_V5.mldsaR5} (tight on the z-plane). SLH-DSA-SHA2-128f:{" "}
          {JPEG_V5.slhdsa} (tight). SHRINCS stateless: {JPEG_V5.shrincsStateless} (tight). SHRINCS stateful depth 1:{" "}
          {JPEG_V5.shrincsStatefulCompliant} free-choice for a compliant signer; {JPEG_V5.shrincsStatefulMaliciousR} /{" "}
          {JPEG_V5.shrincsStatefulMaliciousRCtr} for a malicious key holder.
        </p>
        <p className="text-sm leading-relaxed text-paper">
          M-B consensus-verifiable public-key t1 check: caps unflagged malicious-key capacity at R_4 = {JPEG_V5.mldsaR4}{" "}
          (-{JPEG_V5.mbReduction}). Stored candidates re-verified {JPEG_V5.storedCandidates}; independent negatives
          rejected {JPEG_V5.negatives}.
        </p>
        <div className="border border-line bg-panel px-3 py-3" data-testid="jpeg-caveats">
          <p className="font-mono text-[11px] tracking-wide text-brass">DISCLOSED CAVEATS</p>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-paper">
            <li>
              Open honest-key ML-DSA-65 gap (D2): {JPEG_V5.d2Gap} between L_0(16) = {JPEG_V5.mldsaL0k16} and
              UB_(0,z)(16) = {JPEG_V5.ub0zK16}.
            </li>
            <li>Stuffed signatures are publicly decodable. No stealth or covertness is claimed.</li>
            <li>Compliant-signer bounds (M-A, M-C) do not constrain a malicious key holder.</li>
            <li>SHRINCS (Draft BIP-363) and P2MR (Draft BIP-360) are drafts. Witness-discount context is hypothetical.</li>
            <li>
              The stateful SHRINCS 16 B / 17 B rows independently verify shrincs.review (2026-12-12/13). Lineage:{" "}
              {JPEG_V5.priorV2}; v3 and v4 ended CONFIRMED_PARTIAL and are archived, never rescued.
            </li>
          </ul>
        </div>
        <p className="text-sm leading-relaxed text-muted">Research-only. Not production guidance.</p>
      </article>
    </section>
  );
}
