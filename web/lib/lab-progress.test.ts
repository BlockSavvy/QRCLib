import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  HASH_WALLET_V10,
  JPEG_V5,
  JPEG_STATUS,
  LAB_RESULTS,
  LAB_STATUS_PARTIAL,
  P2MR_STATUS,
  P2MR_V14,
  PRODUCTION_FIREWALL,
} from "./lab-progress.ts";

test("P2MR v14 and JPEG v5 are CONFIRMED and the hash-wallet result stays CONFIRMED_PARTIAL", () => {
  assert.equal(P2MR_STATUS, "CONFIRMED");
  assert.equal(LAB_STATUS_PARTIAL, "CONFIRMED_PARTIAL");
  assert.equal(P2MR_V14.status, "CONFIRMED");
  assert.equal(P2MR_V14.claimLevel, "full");
  assert.equal(HASH_WALLET_V10.status, "CONFIRMED_PARTIAL");
  assert.equal(JPEG_STATUS, "CONFIRMED");
  assert.equal(JPEG_V5.status, "CONFIRMED");
  assert.equal(JPEG_V5.claimLevel, "full");
  assert.equal(LAB_RESULTS[0], P2MR_V14);

  assert.equal(P2MR_V14.snapshotBlock, "961,000");
  assert.equal(P2MR_V14.snapshotDate, "2026-08-04 UTC");
  assert.equal(P2MR_V14.strictlyExposed, "93,793,652");
  assert.equal(P2MR_V14.allExposed, "94,014,109");
  assert.equal(P2MR_V14.p2pk, "44,634");
  assert.equal(P2MR_V14.p2pkh, "17,455,108");
  assert.equal(P2MR_V14.p2wpkh, "22,193,221");
  assert.equal(P2MR_V14.p2tr, "54,321,146");
  assert.equal(P2MR_V14.nullTest, "0/840");
  assert.equal(P2MR_V14.pValue, "0.0011890606420927466");
  assert.equal(P2MR_V14.envelopeRows, "162/162");
  assert.equal(P2MR_V14.delayedExact, "432/432");
  assert.equal(P2MR_V14.closedRowBlocks, "341,018");
  assert.equal(P2MR_V14.closedRowDays, "2,368.180556");
  assert.equal(P2MR_V14.feeOnlyLow, "0.016030562");
  assert.equal(P2MR_V14.feeOnlyHigh, "0.333396448");
  assert.equal(P2MR_V14.feeOnlyLowPct, "1.603%");
  assert.equal(P2MR_V14.feeOnlyHighPct, "33.340%");
  assert.equal(P2MR_V14.coverageScenarios, "216");
  assert.equal(P2MR_V14.jointRows, "5,184");
  assert.equal(P2MR_V14.runId, "2026-12-21-1711-p2mr-mainnet-bounds-v14");
  assert.equal(P2MR_V14.source, "BlockSavvy/qrclib-v3r1t4s PR #9");
  assert.equal(P2MR_V14.preregSha256, "b8f2973a80e1a995dac952fbaa73ab4ef23e1947b73c7df1e0367acb63c22b54");
  assert.equal(P2MR_V14.sourceZipSha256, "4a50dd5cde25bee63b3b022d7059644b897ae9e1feb4923dd2d69effc96e352b");
  assert.equal(P2MR_V14.nullReceiptSha256, "fe540f8bcb9bd09835838bb43846c7a4fc5afe3a9c4129288cce5da186e15b1e");

  assert.equal(HASH_WALLET_V10.p0States, "239/725/153/477");
  assert.equal(HASH_WALLET_V10.cp, "209/209");
  assert.equal(HASH_WALLET_V10.sweep, "24/24");
  assert.equal(HASH_WALLET_V10.defects, "13/13");
  assert.equal(HASH_WALLET_V10.nullTest, "0/462");
  assert.equal(HASH_WALLET_V10.pValue, "1/463");
  assert.equal(HASH_WALLET_V10.source, "BlockSavvy/qrclib-v3r1t4s PR #6 merged");

  assert.equal(JPEG_V5.mldsaR0, "1,759 B");
  assert.equal(JPEG_V5.mldsaL0k16, "2,136 B");
  assert.equal(JPEG_V5.mldsaR4, "2,911 B");
  assert.equal(JPEG_V5.mldsaR5, "3,199 B");
  assert.equal(JPEG_V5.slhdsa, "16,480 B");
  assert.equal(JPEG_V5.shrincsStateless, "5,072 B");
  assert.equal(JPEG_V5.shrincsStatefulCompliant, "0 B");
  assert.equal(JPEG_V5.shrincsStatefulMaliciousR, "16 B");
  assert.equal(JPEG_V5.shrincsStatefulMaliciousRCtr, "17 B");
  assert.equal(JPEG_V5.mbReduction, "288 B");
  assert.equal(JPEG_V5.d2Gap, "1,037 B");
  assert.equal(JPEG_V5.nullTest, "0/3,600");
  assert.equal(JPEG_V5.pValue, "0.0002777");
  assert.equal(JPEG_V5.runId, "2026-12-23-0620-jpeg-resistance-v5");
  assert.equal(JPEG_V5.source, "BlockSavvy/qrclib-v3r1t4s PR #11");
  assert.equal(JPEG_V5.preregSha256, "b4ae9cc2c7be164e0a6930f0815ce9ecf00a734ef47120ee35d11d85eb36c844");
  assert.equal(JPEG_V5.nullReceiptSha256, "315de191c5cf3f36c26474e19f0b27c8e8cb16f245a5a8fe193bc3cfa685f6bf");

  assert.match(PRODUCTION_FIREWALL, /Production Crypto Firewall/);
  assert.match(PRODUCTION_FIREWALL, /research-only/);
  assert.match(PRODUCTION_FIREWALL, /NIST FIPS 203\/204\/205/);
});

test("the research panel labels P2MR v14 CONFIRMED and keeps the fee screen conditional", () => {
  const panel = readFileSync(new URL("../components/lab-progress.tsx", import.meta.url), "utf8");
  const data = readFileSync(new URL("./lab-progress.ts", import.meta.url), "utf8");
  assert.match(panel, /P2MR_V14\.status/);
  assert.match(panel, /HASH_WALLET_V10\.status/);
  assert.match(panel, /JPEG_V5\.status/);
  assert.equal(panel.includes("JPEG_V2"), false);
  assert.match(panel, /conditional/i);
  assert.match(panel, /not causal|NOT CAUSAL/i);
  assert.match(panel, /UNKNOWN/);
  assert.match(panel, /BIP-360/);
  assert.match(panel, /BIP-363/);
  assert.match(panel, /v13 failed/);
  assert.match(panel, /never rescued/);
  assert.match(panel, /CryptoFirewall/);
  assert.match(panel, /Research-only/);
  assert.equal(panel.includes("P2MR_V11"), false);
  assert.equal(panel.includes("68.7%"), false);
  assert.equal(panel.includes("430/432"), false);
  assert.equal(/\bfetch\s*\(/.test(panel), false);
  assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(panel), false);
  assert.equal(/\bfetch\s*\(/.test(data), false);
  assert.equal(data.includes("P2MR_V11"), false);
});
