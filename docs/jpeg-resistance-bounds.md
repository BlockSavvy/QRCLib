# JPEG-Resistance Witness Bounds (v5)

Research-only. These figures feed the Bitcoin Lab estimator notes, the
benchmark record, and the lab report. They never become production QRCLib
signing code, wallet code, or a consensus rule.

- **Run ID:** `2026-12-23-0620-jpeg-resistance-v5`
- **Target ID:** `btc-pq-jpeg-resistance-bounds`
- **Claim level:** `full`
- **Final status:** `CONFIRMED` (all three independent fresh-context panel verdicts are `CONFIRMED`)
- **Lab record:** BlockSavvy/qrclib-v3r1t4s PR #11 (private lab repository; this page does not link to it)
- **Firewall:** `research-only`

## Question

If Bitcoin discounts post-quantum witness bytes to keep throughput viable,
how much arbitrary data can be carried inside otherwise valid PQ signatures?
This page reports reference-verified lower and upper bounds on that capacity,
per fixed public key and per signature, for ML-DSA-65 (FIPS 204),
SLH-DSA-SHA2-128f (FIPS 205) and SHRINCS (Draft BIP-363, stateless and
stateful depth 1), plus three mitigations with measured overhead.

The stuffed signatures are publicly decodable. No stealth, covertness or
steganographic indistinguishability is claimed.

## Capacity table (fixed public key, per signature)

Every bound below is verified against reference implementations
(`pyca/cryptography 51.0.1`, Go `1.27.3 crypto/mldsa`, `slh-dsa 0.2.5`,
`OpenSSL 3.5.10`, pinned SHRINCS commit `72c56c18`). Bitcoin
witness-discount context carries `[HYP]`; BIP-360 and BIP-363 are Drafts.

| Scheme (signature size) | Attacker model and regime | Verified lower bound (B) | Rate (bits / sig B) | Analytical upper bound (B) | Assumptions |
|---|---|---:|---:|---:|---|
| ML-DSA-65 (3,309 B) | Honest key `R_0` (`b=512`, baseline) | 1,759 | 4.253 | `UB_0(0)=3,199` / `UB_{0,z}(0)=3,171` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Honest key `L_0(k=0)` (`b=393`, `p_bin=1`) | 1,820 | 4.400 | `UB_0(0)=3,199` / `UB_{0,z}(0)=3,171` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Honest key `L_0(k=4)` (`b=130`) | 2,076 | 5.019 | `UB_0(4)=3,200` / `UB_{0,z}(4)=3,172` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Honest key `L_0(k=8)` (`b=110`, headline) | 2,114 | 5.111 | `UB_0(8)=3,200` / `UB_{0,z}(8)=3,172` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Honest key `L_0(k=12)` (`b=104`) | 2,127 | 5.142 | `UB_0(12)=3,201` / `UB_{0,z}(12)=3,173` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Honest key `L_0(k=16)` (`b=100`) | 2,136 | 5.164 | `UB_0(16)=3,201` / `UB_{0,z}(16)=3,173` | `[ROM + MSIS]` |
| ML-DSA-65 (3,309 B) | Malicious key `R_4` (unflagged by M-B) | 2,911 | 7.038 | `UB_z = 3,199` | `[FIPS 204 z-bound]` |
| ML-DSA-65 (3,309 B) | Malicious key `R_5` (`s1 = 0`) | 3,199 | 7.734 | **3,199 (tight on `z`-plane)** | `[FIPS 204 z-bound]` |
| SLH-DSA-SHA2-128f (17,088 B) | Malicious key holder (free-choice) | 16,480 | 7.715 | **16,480 (tight)** | `[ROM + SHA-256 preimage/2nd]` |
| SHRINCS stateless (5,777 B) | Malicious key holder (free-choice) | 5,072 | 7.024 | **5,072 (tight)** | `[ROM + SHA-256 preimage/2nd]` |
| SHRINCS stateful d=1 (548 B) | Compliant signer (M-C deterministic) | 0 (grind-only) | 0.000 | Grind-only (slope `0.9973`) | `[ROM + compliant PRF]` |
| SHRINCS stateful d=1 (548 B) | Malicious key holder (`R` only) | 16 | 0.234 | `UB_sf(1) = 17` (expected-count) | `[ROM + WOTS+C]` |
| SHRINCS stateful d=1 (548 B) | Malicious key holder (`R` + counter rank) | 17 | 0.248 | **`UB_sf(1) = 17` (expected-count)** | `[ROM + WOTS+C]` |

Partial malicious-key regimes between `R_0` and `R_5` (`b=512`):
`R_1` = 2,047 B (4.949 bits/sig B), `R_2` = 2,335 B (5.645),
`R_3` = 2,623 B (6.341), `R_4` = 2,911 B (7.038).

- `L_0(k)` budget unit: `k` is the bin-retry exponent (`<= 2^k` expected
  valid-signature-equivalent bin trials). At `k = 0` bin survival is
  deterministic (`p_bin = 1`).
- Stored candidates: 14 bundle files, 254 stored candidates (239 distinct,
  because the headline bundle repeats the `k=8` bundle), plus 20 `R_0` and
  20 `R_5` M-B test keys.
- The stateful SHRINCS 16 B / 17 B rows and `p_240` independently verify the
  `shrincs.review` analysis published on 2026-12-12/13.

### Separate KeyGen public-key channels (not per signature)

| Scheme | Public key size | Free-choice KeyGen field | Capacity (B) |
|---|---:|---|---:|
| ML-DSA-65 | 1,952 B | `rho = pk[0:32]` | 32 |
| SHRINCS | 48 B | `pk_seed = pk[0:16]` | 16 |

## Analytical upper bounds

- `UB_z = 3,199 B`: the FIPS 204 `z`-field range count.
- `UB_0(k) = floor((H_z + k)/8)` = 3,199..3,201 B for `k = 0..16`: general
  decoder `Dec(sig, pk)`, under `[ROM + MSIS]`.
- `UB_{0,z}(k) = floor((H_z - log2(|C|) + k)/8)` = 3,171..3,173 B for
  `k = 0..16`: decoders that read only `z` (and `pk`, `M`).
- `UB_sf(d)`: stateful SHRINCS expected-count bound, `UB_sf(1) = 17 B`,
  max 21 B for `d >= 32`. It uses `E[K] = 65536 * p_240 = 997.87`
  (`9.963 bits`) with `p_240 = 0.0152263`. A particular fixed leaf whose
  message/hash admits more than 1,024 valid counters can reach 18 B.
- **Provenance:** `UB_0(k)`, `UB_{0,z}(k)` and `UB_sf(d)` are analytical
  derivations of the PQCL Lab, first written in prior lab run v3 and carried
  into v4 and v5. Their stateful SHRINCS inputs `N_240`, `p_240` and
  `E[K]` were published earlier by `shrincs.review` (2026-12-12/13); the
  depth term `min(d, 32)` is related to the leaf-index channel discussed in
  `shrincs.review` GRV-002154. None of these is claimed as new.

**Open honest-key ML-DSA-65 gap (D2):** the gap between the empirical
`L_0(16) = 2,136 B` and the analytical `UB_{0,z}(16) = 3,173 B` is
1,037 B (1,065 B to the general `UB_0(16) = 3,201 B`). It remains **OPEN**.

## Mitigations (M-A, M-B, M-C)

| Mitigation | Enforcer | Consensus-verifiable? | Effect vs malicious key holder | Effect vs compliant signer | Measured overhead |
|---|---|---|---|---|---|
| **M-A** deterministic signing | Signer / wallet policy only | No | 0 B reduction across all 3 schemes | Removes signer-chosen `rnd` / `opt_rand` | 0 extra witness B, 0 state B; ML-DSA deterministic 24.06 ms vs hedged 31.82 ms (`N=50`) |
| **M-B** ML-DSA `pk` `t1` check (`margin=2`) | Any verifier / consensus if adopted | **Yes** (from `pk` alone) | 200/200 `R_5` flagged, 0/200 `R_0` false positives, 0/200 `R_1..R_4`; caps unflagged capacity at `R_4 = 2,911 B` (`-288 B`) | 0% false positives on honest keys | 0.114 ms median verify (IQR 0.0099 ms, `N=600`), 0 extra witness B |
| **M-C** SHRINCS stateful determinism | Spec for compliant signers | Partial (constant-sum check only; not `R` or counter minimality) | Retains 16 B (`R`) / 17 B (`R + counter`) | 0 B free-choice (grind-only) | 8 B signer state, 0 extra witness B; 5.45 ms sign / 0.54 ms verify (`N=50`) |

M-B rejects a public key when `max(min(t1_i, 1023 - t1_i)) <= 2`. It catches
the degenerate `s1 = 0` key that reaches the 3,199 B `z`-plane bound, but it
does not flag `R_1..R_4`, so a malicious key holder that stops at `R_4`
keeps 2,911 B.

## Credits

- **`shrincs.review` (2026-12-12/13; notes GRV-000063, 000071, 000604,
  000928, 000988, 002079, 002154, 020491):** published the WOTS+C
  constant-sum numerator `N_240`, `p_240 = 0.0152263`, `E[K] = 997.87`
  valid counters, the ~9.962-bit non-minimal counter rank channel, the
  128-bit `R`, and the ~138-bit combined stateful capacity. The stateful
  SHRINCS rows here are an independent verification with 20 stored verified
  17 B candidates, a 400-decoy null-test family, a compliant-signer vs
  malicious-key split, and a unified three-scheme comparison.
- **SHRINCS authors**, Draft BIP-363, `SHRINCS/shrincs-bip` commit
  `72c56c18` (pinned reference).
- **Bas Westerbaan (2025, bitcoin-dev):** noted that `s1 = 0` frees `z`
  and gives a public key `t` with small coefficients that is easy to
  detect; the prior statement of the principle behind M-B.
- **Herman Galteland and Kristian Gjøsteen**, ePrint 2019/574,
  "Subliminal channels in post-quantum digital signature schemes".
- **ePrint 2025/1241**, "Public Key Linting for ML-KEM and ML-DSA"
  (Karatsiolis, Kiefer, Krämer, Loiero, Tobias, Weishäupl): related work on
  ML-DSA public-key linting of the seed `rho` and the matrix `A`; it is
  not a source of the small-`t1` check M-B.
- **Foundational sources:** NIST FIPS 204 and FIPS 205; Ethan Heilman
  (Delving Bitcoin #1584); the BIP-360 authors (Draft); Idrassi
  (ePrint 2026/053); m00dy.sh (2025).
- **Prior PQCL Lab runs:** v2 (ML-DSA-65 / SLH-DSA figures 1,759 B /
  3,199 B / 16,480 B, `CONFIRMED_PARTIAL`), v3 (first statement of the
  analytical bounds) and v4. v3 and v4 ended `CONFIRMED_PARTIAL` and are
  archived, never rescued.

## Lineage

- **v2:** `2026-12-07-2124-jpeg-resistance-v2`, `CONFIRMED_PARTIAL`, null
  0/1,560.
- **v3:** `2026-12-22-2201-jpeg-resistance-v3`, `CONFIRMED_PARTIAL` on all
  three seats (reporting rules and credits), archived, never rescued.
- **v4:** `2026-12-23-0341-jpeg-resistance-v4`, `CONFIRMED_PARTIAL` on all
  three seats (frozen credits/fetch logs overwritten after the gate, plus
  credit, count and wording fixes), archived, never rescued.
- **v5:** a fresh run that fixes every v4 panel finding from the gate up.
  The frozen gate files (`PREREG.md`, `CREDITS_CHECK.tsv`,
  `FETCH_LOG.tsv`) are byte-identical to the gate commit.

## Verification receipts

- **PREREG SHA-256:** `b4ae9cc2c7be164e0a6930f0815ce9ecf00a734ef47120ee35d11d85eb36c844`, frozen_at 2026-12-23T06:29:08Z (2026-12-23 00:29:08 CST); gate commit `e213d2e9`.
- **Credits ledger:** 17 rows; **fetch log:** 72 rows; both frozen in the gate commit.
- **Stored candidates:** 254/254 across 14 bundles independently re-verified with the reference verifiers and decoded to the stored payloads by the REPRODUCE seat.
- **Independent negatives:** 2,104/2,104 tampered inputs rejected.
- **Go cross-check:** 20/20 Go 1.27.3 `SignDeterministic` outputs match an independent OpenSSL 3.5.10 deterministic signer byte-for-byte; 155/155 stored ML-DSA candidates verified by Go `crypto/mldsa`.
- **SLH-DSA:** 18 stored candidates verified under OpenSSL 3.5.10.
- **Null test:** 9 families x 400 decoys, **0 / 3,600 decoys passed**, `p = 0.0002777` <= 0.01 (max family `p = 0.002494`); independently re-run with a fresh seed, again 0 / 3,600. Receipt `null/null_test.json` SHA-256 `315de191c5cf3f36c26474e19f0b27c8e8cb16f245a5a8fe193bc3cfa685f6bf`.
- **Standalone checker:** `claim/verify-it-yourself/check.py` PASS.
- **Pre-panel commit:** `8b7706eb`; post-panel commit `7f2082ad`.
- **Panel:** REPRODUCE `reproduce-jpeg-v5-8b7706eb-fresh-20261223T0057CST-r7d1` `CONFIRMED`; NOVELTY `novelty-jpeg-v5-8b7706eb-fresh-20261223T0051CST-7b2e` `CONFIRMED`; CRITERION `criterion-jpeg-v5-8b7706eb-fresh-20261223T0055CST-c41e` `CONFIRMED`. Final status is the lowest of the three: `CONFIRMED`.
- **Gate:** `kit/check_run.py` PASS (0 warnings); 20/20 artifact hashes match.

## Disclosed limitations

1. **Public-key integrity:** Public keys are not checked by standard FIPS 204/205 or SHRINCS verifiers unless a public-key check such as M-B is explicitly enforced.
2. **Key-holder assumption:** The primary attacker controls the secret key; compliant-signer bounds (M-A, M-C) do not constrain a malicious key holder.
3. **No stealth or steganography claim:** Stuffed signatures are publicly decodable and may be statistically distinguishable from honest signatures.
4. **Budget-indexed empirical scope:** Empirical grind laws and honest-key `L_0(k)` constructions are measured up to `k <= 16`; larger budgets are bounded analytically.
5. **Channel scope:** Only signature fields and KeyGen `pk` fields (`rho`, `pk_seed`) are measured; transaction-level, script, or out-of-band channels are out of scope.
6. **Reference-implementation assumption:** Verification relies on the correctness of the listed reference implementations.
7. **Deterministic signing side-channel caveat:** FIPS 204 Section 3.4 warns that deterministic signing requires additional care against fault and side-channel attacks compared to hedged signing.
8. **Draft specification status:** SHRINCS (Draft BIP-363) and P2MR (Draft BIP-360) are drafts subject to revision; witness-discount statements carry `[HYP]`.
9. **Stateful expected-count vs worst-case fixed-leaf bound:** `UB_sf(1) = 17 B` is an expected-count bound; a particular fixed leaf can reach 18 B.
10. **Open honest-key ML-DSA-65 gap:** 1,037 B between `L_0(16) = 2,136 B` and `UB_{0,z}(16) = 3,173 B` (1,065 B to `UB_0(16) = 3,201 B`) remains OPEN.
11. **Production crypto firewall:** Research-only. No code, rule, or construction from this run enters QRCLib production signing code or any wallet.
