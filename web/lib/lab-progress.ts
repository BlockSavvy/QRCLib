/**
 * Public-safe PQCL Lab figures copied from verified, panel-reviewed runs.
 * This file does not recompute a bound, fill in a missing day count, or
 * upgrade a CONFIRMED_PARTIAL status.
 */

export const LAB_STATUS = "CONFIRMED_PARTIAL" as const;

export const PRODUCTION_FIREWALL =
  "Production Crypto Firewall: research bounds and estimators are research-only. Production QRCLib ships only NIST FIPS 203/204/205 and peer-reviewed Bitcoin standards.";

export const P2MR_V11 = {
  id: "p2mr-v11",
  title: "P2MR Mainnet Migration Bounds",
  version: "v11",
  status: LAB_STATUS,
  source: "BlockSavvy/qrclib-v3r1t4s PR #7",
  nullTest: "0/480",
  pValue: "0.002079",
  snapshotBlock: "961,000",
  snapshotDate: "2026-08-04 UTC",
  strictlyExposed: "93,793,652",
  allExposed: "94,014,109",
  exposedSets: "P2PK, P2TR, reused P2PKH, and reused P2WPKH",
  p2shTracked: "5,653,074",
  p2wshTracked: "433,119",
  shares: "10%, 25%, and 50%",
  schemes: "SHRINCS, ML-DSA-65, SLH-DSA-128f, and Fireblocks PQB",
  envelopeRows: "162",
  shrincsShare: "25%",
  shrincsWorstSoloDays: "979",
  shrincsMiddleDays: "926",
  shrincsBestPooledDays: "200",
  shrincsReduction: "~4.9x",
  delayedExact: "430/432",
  delayedWithinOne: "2",
  shrincsDeadlineBlocks: "69,375",
  shrincsDeadlineDays: "481.8",
  counterexampleLeft: "67,536",
  counterexampleRight: "67,539",
  counterexampleWu: "400,000",
  feeLow: "68.7%",
  feeHigh: "98.4%",
} as const;

export const HASH_WALLET_V10 = {
  id: "hash-wallet-v10",
  title: "Stateful Hash-Wallet Safety Invariants",
  version: "v10",
  status: LAB_STATUS,
  source: "BlockSavvy/qrclib-v3r1t4s PR #6 merged",
  nullTest: "0/462",
  pValue: "1/463",
  p0States: "239/725/153/477",
  cp: "209/209",
  sweep: "24/24",
  defects: "13/13",
} as const;

export const JPEG_V2 = {
  id: "jpeg-v2",
  title: "JPEG-Resistance Witness Bounds",
  version: "v2",
  status: LAB_STATUS,
  source: "BlockSavvy/qrclib-v3r1t4s PR #5 merged",
  nullTest: "0/1,560",
  pValue: "0.001314",
  l0: "1,759 B",
  l5: "3,199 B",
  ubz: "7.7341 b/B",
  c1: "16,480 B",
} as const;

export const LAB_RESULTS = [P2MR_V11, HASH_WALLET_V10, JPEG_V2] as const;
