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
P2MR bounds assume BIP-360 activation. Queueing and fees are out of scope.

The Lab progress panel records the verified P2MR Mainnet Migration Bounds
(v11, `CONFIRMED_PARTIAL`) at block 961,000. Those figures are research-only.
The vendored day-count export stays the source for the estimator tables.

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

Each result below is labelled `CONFIRMED_PARTIAL`.

| Result | Null test | Public-safe figures |
| --- | --- | --- |
| P2MR Mainnet Migration Bounds (v11) | 0/480, `p = 0.002079` | Block 961,000: `93,793,652` strictly exposed UTXOs (P2PK, P2TR, reused P2PKH/P2WPKH); `94,014,109` all exposed; P2SH/P2WSH separate. Shares 10/25/50% across SHRINCS, ML-DSA-65, SLH-DSA-128f, Fireblocks PQB. SHRINCS d0 25% pre-consolidation envelope `200–979` whole days. Delayed-arrival certificates 430/432 exact. Conditional/retrospective solo fee-screen dust range `68.7%–98.4%`. |
| Stateful Hash-Wallet Safety Invariants (v10) | 0/462, `p = 1/463` | TLA+ invariants: `209/209` critical properties, `24/24` sweeps, `13/13` injected defects caught. |
| JPEG-Resistance Witness Bounds (v2) | 0/1,560, `p = 0.001314` | `L_0 = 1,759 B`, `L_5 = 3,199 B` (`7.7341 b/B = UB_z`), `C1 = 16,480 B`. |

The fee screen is conditional and retrospective. It is not a causal estimate.
