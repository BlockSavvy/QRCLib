# Bitcoin Lab

The Bitcoin Lab is the Next.js workbench at
[https://pqcl.aiya.sh/workbench](https://pqcl.aiya.sh/workbench). Source lives
in [`web/`](../web/). The landing page is
[https://pqcl.aiya.sh](https://pqcl.aiya.sh).

These tools hold no spending key, do not broadcast, and do not read the
chain. They do not change Bitcoin consensus. Miners still check secp256k1.

## Production Crypto Firewall

Production Crypto Firewall: research bounds and estimators are research-only.
Production QRCLib ships only NIST FIPS 203/204/205 and peer-reviewed Bitcoin
standards. PQCL Lab research wins feed benchmarks, estimators, formal proofs,
and BIP/Delving drafts. They never become unstandardized signing code.

## Tools

### Tool 01 — BTC Quantum Exposure Auditor

Paste addresses, scriptPubKeys, or outputs. An optional raw transaction hex
is inspected only for a key revealed in that transaction. The auditor uses
the same labels as `qrclib.exposure.classify_outputs`. A hash-only output
whose spend was not in the paste stays `unknown, not checked`. xpub, xprv,
and WIF lines are refused. The score is a rule id, not a probability.

### Tool 02 — Blockspace Estimator + P2MR Attack Lab

Choose a published blockspace share (10%, 25%, 50%, or 100%) and a target
(P2MR or Fireblocks PQB). The estimator copies day counts from
`web/data/p2mr_blockspace_tool02_v7.json`. The Attack Lab compares a claimed
day count with the published floor and refuses a count under that floor.
P2MR bounds assume BIP-360 activation. Queueing and fees are out of scope
for these v7 tables.

The Lab progress panel records the verified P2MR Mainnet Migration Bounds
(v14, `CONFIRMED`, full claim level) at block 961,000. Those figures are
research-only. The vendored day-count export stays the source for the
estimator tables. Full v14 figures, caveats, lineage, and receipts are in
[p2mr-migration-bounds.md](p2mr-migration-bounds.md).

### Tool 03 — Attestation & PSBT Proof Studio

Create a hybrid attestation for a txid, or for the BIP-143 or BIP-341
sighash of a version-0 PSBT, on a P2WPKH or key-path P2TR script. The page
shows the 34-byte `OP_RETURN` commitment. The PSBT is not modified. No
consensus signature is created. This is the browser form of
`PQAttestationSigner`.

### Tool 04 — Watch-Only Quantum-Hygiene Wallet

Load a paste, a Bitcoin Core `listunspent` JSON file, or the documented CSV.
Classification reuses Tool 01. The view can write an unsigned BIP-174
version-0 PSBT for coins whose value and script are known. You sign that
PSBT in your own wallet. The page holds no key, derives no key, and refuses
xpubs, xprvs, WIF keys, and descriptors that contain an extended key.

## Verified research

P2MR v14 and JPEG v5 are labelled `CONFIRMED`. The hash-wallet result remains
labelled `CONFIRMED_PARTIAL`.

| Result | Null test | Public-safe figures |
| --- | --- | --- |
| P2MR Mainnet Migration Bounds (v14) | 0/840, `p = 0.0011890606420927466` | Block 961,000 (2026-08-04 UTC): strict reuse `93,793,652` outputs; all exposed `94,014,109` outputs (P2PK `44,634`; P2PKH `17,455,108`; P2WPKH `22,193,221`; P2TR `54,321,146`). Envelope `162/162` exact. Delayed `432/432` exact. Closed all-exposed SHRINCS depth-1 10% detail row: `341,018` blocks = `2,368.180556` days. Fee-conditioned coverage without subsidy `0.016030562`–`0.333396448` (`1.603%`–`33.340%`). |
| Stateful Hash-Wallet Safety Invariants (v10) | 0/462, `p = 1/463` | TLA+ invariants: `209/209` critical properties, `24/24` sweeps, `13/13` injected defects caught. |
| JPEG-Resistance Witness Bounds (v5) | 0/3,600, `p = 0.0002777` | ML-DSA-65 `R_0 = 1,759 B`, `L_0(16) = 2,136 B`, `R_5 = 3,199 B`; SLH-DSA-SHA2-128f `16,480 B`; SHRINCS stateless `5,072 B`; SHRINCS stateful depth 1 `0 B` compliant / `16 B`-`17 B` malicious. Full figures, caveats, credits, lineage, and receipts are in [jpeg-resistance-bounds.md](jpeg-resistance-bounds.md). Earlier v2 (`CONFIRMED_PARTIAL`): null 0/1,560, `p = 0.001314`. |

The v14 fee-market elasticity is conditional. It is not a causal estimate.
The short-run training CI includes zero. Full unsponsored migration is
infeasible in all 216 coverage scenarios.
