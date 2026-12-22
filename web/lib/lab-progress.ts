/**
 * Public-safe PQCL Lab figures copied from verified, panel-reviewed runs.
 * This file does not recompute a bound, fill in a missing day count, or
 * upgrade a status that the panel did not record.
 */

export const LAB_STATUS_PARTIAL = "CONFIRMED_PARTIAL" as const;
export const P2MR_STATUS = "CONFIRMED" as const;

export const PRODUCTION_FIREWALL =
  "Production Crypto Firewall: research bounds and estimators are research-only. Production QRCLib ships only NIST FIPS 203/204/205 and peer-reviewed Bitcoin standards.";

export const P2MR_V14 = {
  id: "p2mr-v14",
  title: "P2MR Mainnet Migration Bounds",
  version: "v14",
  status: P2MR_STATUS,
  claimLevel: "full",
  source: "BlockSavvy/qrclib-v3r1t4s PR #9",
  runId: "2026-12-21-1711-p2mr-mainnet-bounds-v14",
  nullTest: "0/840",
  pValue: "0.0011890606420927466",
  snapshotBlock: "961,000",
  snapshotDate: "2026-08-04 UTC",
  strictlyExposed: "93,793,652",
  allExposed: "94,014,109",
  p2pk: "44,634",
  p2pkh: "17,455,108",
  p2wpkh: "22,193,221",
  p2tr: "54,321,146",
  exposedSets: "P2PK, P2PKH, P2WPKH, and P2TR",
  envelopeRows: "162/162",
  delayedExact: "432/432",
  closedRowBlocks: "341,018",
  closedRowDays: "2,368.180556",
  closedRowParts: "5,220 sweep + 0 mid + 113,547 deposit + 222,251 successor blocks",
  coverageScenarios: "216",
  feeOnlyLow: "0.016030562",
  feeOnlyHigh: "0.333396448",
  feeOnlyLowPct: "1.603%",
  feeOnlyHighPct: "33.340%",
  jointRows: "5,184",
  envelopeGroups: "54",
  ownershipBracket: "pool <= detail <= solo",
  preregSha256: "b8f2973a80e1a995dac952fbaa73ab4ef23e1947b73c7df1e0367acb63c22b54",
  sourceZipSha256: "4a50dd5cde25bee63b3b022d7059644b897ae9e1feb4923dd2d69effc96e352b",
  nullReceiptSha256: "fe540f8bcb9bd09835838bb43846c7a4fc5afe3a9c4129288cce5da186e15b1e",
  gateCommit: "0630e0eb",
  prePanelCommit: "37de22b4",
} as const;

export const HASH_WALLET_V10 = {
  id: "hash-wallet-v10",
  title: "Stateful Hash-Wallet Safety Invariants",
  version: "v10",
  status: LAB_STATUS_PARTIAL,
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
  status: LAB_STATUS_PARTIAL,
  source: "BlockSavvy/qrclib-v3r1t4s PR #5 merged",
  nullTest: "0/1,560",
  pValue: "0.001314",
  l0: "1,759 B",
  l5: "3,199 B",
  ubz: "7.7341 b/B",
  c1: "16,480 B",
} as const;

export const LAB_RESULTS = [P2MR_V14, HASH_WALLET_V10, JPEG_V2] as const;
