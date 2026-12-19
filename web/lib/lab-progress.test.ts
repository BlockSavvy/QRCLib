import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  HASH_WALLET_V10,
  JPEG_V2,
  LAB_RESULTS,
  LAB_STATUS,
  P2MR_V11,
  PRODUCTION_FIREWALL,
} from "./lab-progress.ts";

test("lab results stay CONFIRMED_PARTIAL and use only the verified figures", () => {
  assert.equal(LAB_STATUS, "CONFIRMED_PARTIAL");
  for (const result of LAB_RESULTS) {
    assert.equal(result.status, "CONFIRMED_PARTIAL");
    assert.notEqual(result.status, "CONFIRMED");
  }

  assert.equal(P2MR_V11.snapshotBlock, "961,000");
  assert.equal(P2MR_V11.snapshotDate, "2026-08-04 UTC");
  assert.equal(P2MR_V11.strictlyExposed, "93,793,652");
  assert.equal(P2MR_V11.allExposed, "94,014,109");
  assert.equal(P2MR_V11.p2shTracked, "5,653,074");
  assert.equal(P2MR_V11.p2wshTracked, "433,119");
  assert.equal(P2MR_V11.nullTest, "0/480");
  assert.equal(P2MR_V11.pValue, "0.002079");
  assert.equal(P2MR_V11.envelopeRows, "162");
  assert.equal(P2MR_V11.shrincsWorstSoloDays, "979");
  assert.equal(P2MR_V11.shrincsMiddleDays, "926");
  assert.equal(P2MR_V11.shrincsBestPooledDays, "200");
  assert.equal(P2MR_V11.shrincsReduction, "~4.9x");
  assert.equal(P2MR_V11.delayedExact, "430/432");
  assert.equal(P2MR_V11.delayedWithinOne, "2");
  assert.equal(P2MR_V11.shrincsDeadlineBlocks, "69,375");
  assert.equal(P2MR_V11.shrincsDeadlineDays, "481.8");
  assert.equal(P2MR_V11.counterexampleLeft, "67,536");
  assert.equal(P2MR_V11.counterexampleRight, "67,539");
  assert.equal(P2MR_V11.counterexampleWu, "400,000");
  assert.equal(P2MR_V11.feeLow, "68.7%");
  assert.equal(P2MR_V11.feeHigh, "98.4%");
  assert.equal(P2MR_V11.source, "BlockSavvy/qrclib-v3r1t4s PR #7");

  assert.equal(HASH_WALLET_V10.p0States, "239/725/153/477");
  assert.equal(HASH_WALLET_V10.cp, "209/209");
  assert.equal(HASH_WALLET_V10.sweep, "24/24");
  assert.equal(HASH_WALLET_V10.defects, "13/13");
  assert.equal(HASH_WALLET_V10.nullTest, "0/462");
  assert.equal(HASH_WALLET_V10.pValue, "1/463");
  assert.equal(HASH_WALLET_V10.source, "BlockSavvy/qrclib-v3r1t4s PR #6 merged");

  assert.equal(JPEG_V2.l0, "1,759 B");
  assert.equal(JPEG_V2.l5, "3,199 B");
  assert.equal(JPEG_V2.ubz, "7.7341 b/B");
  assert.equal(JPEG_V2.c1, "16,480 B");
  assert.equal(JPEG_V2.nullTest, "0/1,560");
  assert.equal(JPEG_V2.pValue, "0.001314");
  assert.equal(JPEG_V2.source, "BlockSavvy/qrclib-v3r1t4s PR #5 merged");

  assert.match(PRODUCTION_FIREWALL, /Production Crypto Firewall/);
  assert.match(PRODUCTION_FIREWALL, /research-only/);
  assert.match(PRODUCTION_FIREWALL, /NIST FIPS 203\/204\/205/);
});

test("the research panel labels the fee screen as conditional and retrospective", () => {
  const panel = readFileSync(new URL("../components/lab-progress.tsx", import.meta.url), "utf8");
  const data = readFileSync(new URL("./lab-progress.ts", import.meta.url), "utf8");
  assert.match(panel, /P2MR_V11\.status/);
  assert.match(panel, /HASH_WALLET_V10\.status/);
  assert.match(panel, /JPEG_V2\.status/);
  assert.match(panel, /conditional/);
  assert.match(panel, /retrospective/);
  assert.match(panel, /not a causal|NOT CAUSAL/i);
  assert.match(panel, /CryptoFirewall/);
  assert.equal(panel.includes('status: "CONFIRMED"'), false);
  assert.equal(/\bCONFIRMED\b(?!_PARTIAL)/.test(panel.replaceAll("CONFIRMED_PARTIAL", "")), false);
  assert.equal(/\bfetch\s*\(/.test(panel), false);
  assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(panel), false);
  assert.equal(/\bfetch\s*\(/.test(data), false);
});
