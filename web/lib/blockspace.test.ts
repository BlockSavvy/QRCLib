import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  EXPORT_SHA256,
  PANEL_STATUS,
  SHARES,
  STATEMENT,
  assessClaim,
  capNote,
  cmpDays,
  createRows,
  displayedTriple,
  envelopeAbcMatchesStruct,
  explain,
  groupDigits,
  headline,
  labSummaryNote,
  parseShare,
  record,
  spendRows,
} from "./blockspace.ts";
import exportJson from "../data/p2mr_blockspace_tool02_v7.json";

const fileUrl = new URL("../data/p2mr_blockspace_tool02_v7.json", import.meta.url);
const fileBytes = readFileSync(fileUrl);

const P2MR = {
  "0.10": ["155.8", "190.4", "462.7", "66623", "155.5", "391.9", "694.3"],
  "0.25": ["62.3", "76.1", "184.8", "26599", "62.2", "156.7", "275.1"],
  "0.50": ["31.1", "38.0", "92.3", "13291", "31.1", "78.3", "137.2"],
  "1.00": ["15.5", "19.0", "46.2", "6644", "15.5", "39.1", "68.5"],
} as const;

const PQB = {
  "0.10": ["18052.8", "18087.4", "28045.2"],
  "0.25": ["7221.1", "7234.9", "10935.0"],
  "0.50": ["3610.5", "3617.4", "5422.0"],
  "1.00": ["1805.2", "1808.7", "2699.8"],
} as const;

const SPEND_10 = {
  "SHRINCS-stateful [HYP]": ["13.7", "89.7"],
  "SHRINCS-stateless [HYP]": ["104.7", "110.4"],
  "ML-DSA-44 [HYP]": ["68.3", "73.1"],
  "ML-DSA-65 [HYP]": ["94.9", "100.4"],
  "SLH-DSA-SHA2-128f [HYP]": ["301.2", "319.2"],
  PQB: ["2.8", "112.7"],
} as const;

test("the vendored export hash and panel status stay put", () => {
  assert.equal(createHash("sha256").update(fileBytes).digest("hex"), EXPORT_SHA256);
  assert.equal(record.exportSha256, EXPORT_SHA256);
  assert.equal(PANEL_STATUS, "CONFIRMED_PARTIAL");
  assert.equal(record.status, "CONFIRMED_PARTIAL");
  assert.equal(exportJson.status, "PROMISING (pre-panel; no skeptic has reviewed this run; not claimable)");
  assert.notEqual(record.status, exportJson.status);
  assert.equal(record.runId, "2026-12-07-1916-p2mr-blockspace-v7");
  assert.equal(record.preregSha256, "cd890c9e42d9087616f89b4a94dac48f50ed48ad2561b6a153f264b20e338b6d");
  assert.equal(record.p2mrLabel, "assumes BIP-360 activation");
  assert.equal(STATEMENT, "Research estimate only. Not production guidance. Nothing here signs or moves bitcoin.");
  assert.equal(record.outOfScope, "Queueing and fees are out of scope.");
  assert.equal(envelopeAbcMatchesStruct(), true);
});

test("displayed S_struct and PQB bounds equal the export", () => {
  for (const share of SHARES) {
    const shown = headline("p2mr", share);
    const raw = exportJson.s_struct[share];
    const [lb, structural, ub, blocks, consensus, nocons, p2ms] = P2MR[share];
    assert.equal(shown.lbUniversal, raw.LB_universal);
    assert.equal(shown.lbStructural, raw.LB_structural);
    assert.equal(shown.ub, raw.UB);
    assert.equal(shown.ubBlocks, raw.UB_blocks);
    assert.equal(shown.lbConsensus, raw.LB_consensus_universal);
    assert.equal(shown.lbNoConsolidation, raw.LB_no_consolidation);
    assert.equal(shown.sensP2ms20Ub, raw.SENS_P2MS20_UB);
    assert.equal(shown.lbUniversal, lb);
    assert.equal(shown.lbStructural, structural);
    assert.equal(shown.ub, ub);
    assert.equal(shown.ubBlocks, blocks);
    assert.equal(shown.lbConsensus, consensus);
    assert.equal(shown.lbNoConsolidation, nocons);
    assert.equal(shown.sensP2ms20Ub, p2ms);
    assert.equal(shown.bip360, "assumes BIP-360 activation");

    const pqb = headline("pqb", share);
    const rawPqb = exportJson.s_struct_to_pqb[share];
    const [pqbLb, pqbStructural, pqbUb] = PQB[share];
    assert.equal(pqb.lbUniversal, rawPqb.LB_universal_1to1);
    assert.equal(pqb.lbStructural, rawPqb.LB_structural_1to1);
    assert.equal(pqb.ub, rawPqb.UB);
    assert.equal(pqb.lbUniversal, pqbLb);
    assert.equal(pqb.lbStructural, pqbStructural);
    assert.equal(pqb.ub, pqbUb);
    assert.equal(pqb.ubBlocks, null);
    assert.equal(pqb.lbConsensus, null);
  }

  assert.equal(displayedTriple("p2mr", "0.10"), "155.8 / 190.4 / 462.7");
  assert.equal(
    labSummaryNote(),
    "The lab summary rounds lower bounds down and upper bounds up to whole days (S_struct → P2MR: 10% 155/190/463, 25% 62/76/185, 50% 31/38/93, 100% 15/19/47).",
  );
  assert.equal(displayedTriple("p2mr", "0.25"), "62.3 / 76.1 / 184.8");
  assert.equal(displayedTriple("p2mr", "0.50"), "31.1 / 38.0 / 92.3");
  assert.equal(displayedTriple("p2mr", "1.00"), "15.5 / 19.0 / 46.2");
  assert.equal(displayedTriple("pqb", "0.10"), "18,052.8 / 18,087.4 / 28,045.2");
  assert.equal(groupDigits(headline("p2mr", "0.10").ubBlocks as string), "66,623");
});

test("per-1M create and spend rows equal the export, and PQ schemes stay [HYP]", () => {
  for (const share of SHARES) {
    const created = createRows(share);
    assert.deepEqual(
      created.map((row) => [row.scheme, row.lb, row.lbNoConsolidation, row.ub, row.sensChangeUb]),
      Object.entries(exportJson.per_1M_create).map(([scheme, byShare]) => [
        scheme,
        byShare[share].LB,
        byShare[share].LB_no_consolidation,
        byShare[share].UB,
        byShare[share].SENS_CHANGE_UB,
      ]),
    );
    const spent = spendRows(share);
    assert.deepEqual(
      spent.map((row) => row.scheme),
      Object.keys(exportJson.per_1M_spend),
    );
    for (const row of spent) {
      const raw = exportJson.per_1M_spend[row.scheme as keyof typeof exportJson.per_1M_spend][share];
      assert.equal(row.lb, raw.LB);
      assert.equal(row.lbNoConsolidation, raw.LB_no_consolidation);
      assert.equal(row.ub, raw.UB);
      if (row.scheme === "PQB") {
        assert.equal(row.hyp, false);
        assert.equal(row.sensDepthUb, null);
      } else {
        assert.equal(row.hyp, true);
        assert.match(row.scheme, /\[HYP\]$/);
        assert.equal(row.sensDepthUb, "SENS_DEPTH_UB" in raw ? raw.SENS_DEPTH_UB : null);
      }
    }
  }

  const atTen = spendRows("0.10");
  for (const [scheme, [lb, ub]] of Object.entries(SPEND_10)) {
    const row = atTen.find((item) => item.scheme === scheme);
    assert.ok(row, scheme);
    assert.equal(row.lb, lb);
    assert.equal(row.ub, ub);
  }
  const createTen = createRows("0.10");
  assert.equal(createTen.find((row) => row.scheme === "P2MR")?.lb, "2.9");
  assert.equal(createTen.find((row) => row.scheme === "P2MR")?.ub, "7.8");
  assert.equal(createTen.find((row) => row.scheme === "PQB")?.lb, "327.5");
  assert.equal(createTen.find((row) => row.scheme === "PQB")?.ub, "509.7");
});

test("shares match exactly and claims are compared, not recomputed", () => {
  assert.deepEqual(SHARES, ["0.10", "0.25", "0.50", "1.00"]);
  assert.equal(parseShare("10"), "0.10");
  assert.equal(parseShare("10%"), "0.10");
  assert.equal(parseShare("0.1"), "0.10");
  assert.equal(parseShare("0.10"), "0.10");
  assert.equal(parseShare("25"), "0.25");
  assert.equal(parseShare("0.25"), "0.25");
  assert.equal(parseShare("50"), "0.50");
  assert.equal(parseShare("0.5"), "0.50");
  assert.equal(parseShare("100"), "1.00");
  assert.equal(parseShare("100%"), "1.00");
  assert.equal(parseShare("1"), "1.00");
  assert.equal(parseShare("1%"), null);
  assert.equal(parseShare("15"), null);
  assert.equal(parseShare("0.15"), null);
  assert.equal(parseShare("0.2"), null);
  assert.equal(cmpDays("462.70", "462.7"), 0);
  assert.equal(cmpDays("155.6", "155.5"), 1);
  assert.equal(cmpDays("18052.8", "28045.2"), -1);

  const under = assessClaim({ target: "p2mr", shareText: "10", packing: "universal", claimText: "100" });
  assert.equal(under.kind, "below-floor");
  assert.equal(under.floor, "155.8");
  assert.equal(under.lowest, "155.5");
  const underText = explain(under).join("\n");
  assert.match(underText, /155\.8/);
  assert.match(underText, /155\.5/);
  assert.match(underText, /3,992,000 WU/);
  assert.match(underText, /assumes BIP-360 activation/);
  assert.match(underText, /Queueing and fees are out of scope/);
  assert.doesNotMatch(underText, /assumption-free/i);

  const inside = assessClaim({ target: "p2mr", shareText: "10%", packing: "universal", claimText: "200" });
  assert.equal(inside.kind, "inside");
  assert.match(explain(inside).join(" "), /155\.8 to 462\.7/);

  const above = assessClaim({ target: "p2mr", shareText: "10", packing: "universal", claimText: "500" });
  assert.equal(above.kind, "above-ceiling");
  assert.equal(above.blocks, "66623");
  assert.match(explain(above).join(" "), /66,623 blocks/);

  const alternate = assessClaim({ target: "p2mr", shareText: "10", packing: "structural", claimText: "170" });
  assert.equal(alternate.kind, "below-alternate-floor");
  assert.equal(alternate.floor, "190.4");
  assert.equal(alternate.underUniversal, false);

  const both = assessClaim({ target: "p2mr", shareText: "10", packing: "structural", claimText: "100" });
  assert.equal(both.kind, "below-floor");
  assert.equal(both.floor, "155.8");

  const between = assessClaim({ target: "p2mr", shareText: "10", packing: "consensus", claimText: "155.6" });
  assert.equal(between.kind, "under-universal");
  assert.equal(between.consensus, "155.5");
  assert.equal(between.universal, "155.8");

  const underSens = assessClaim({ target: "p2mr", shareText: "10", packing: "consensus", claimText: "155.4" });
  assert.equal(underSens.kind, "below-floor");
  assert.equal(underSens.floor, "155.5");

  const tied = assessClaim({ target: "p2mr", shareText: "50", packing: "consensus", claimText: "31.1" });
  assert.equal(tied.kind, "inside");
  const underTied = assessClaim({ target: "p2mr", shareText: "50", packing: "consensus", claimText: "31" });
  assert.equal(underTied.kind, "below-floor");
  assert.equal(underTied.floor, "31.1");

  const unpublished = assessClaim({ target: "p2mr", shareText: "15", packing: "universal", claimText: "10" });
  assert.equal(unpublished.kind, "unpublished-share");
  assert.equal(unpublished.universal, null);
  assert.doesNotMatch(explain(unpublished).join(" "), /\d+\.\d/);

  const pqb = assessClaim({ target: "pqb", shareText: "0.10", packing: "universal", claimText: "1" });
  assert.equal(pqb.kind, "below-floor");
  assert.equal(pqb.floor, "18052.8");
  assert.equal(pqb.lowest, "18052.8");
  const pqbText = explain(pqb).join(" ");
  assert.match(pqbText, /18,052\.8/);
  assert.match(pqbText, /28,045\.2/);
  assert.match(pqbText, /assumes BIP-360 activation/);

  const missing = assessClaim({ target: "pqb", shareText: "10", packing: "consensus", claimText: "1" });
  assert.equal(missing.kind, "missing-field");
  assert.match(explain(missing).join(" "), /18,052\.8 \/ 18,087\.4 \/ 28,045\.2/);

  const core = assessClaim({ target: "p2mr", shareText: "10", packing: "core-assembler", claimText: "1" });
  assert.equal(core.kind, "below-floor");
  assert.equal(core.floor, "155.8");
  const coreText = explain(core).join(" ");
  assert.match(coreText, /3,991,999 WU/);
  assert.match(coreText, /79,599 sigops/);
  assert.match(coreText, /462\.7/);

  const nocons = assessClaim({ target: "p2mr", shareText: "10", packing: "no-consolidation", claimText: "200" });
  assert.equal(nocons.kind, "below-alternate-floor");
  assert.equal(nocons.floor, "391.9");

  assert.match(capNote(), /3,992,000/);
  assert.match(capNote(), /3,991,999/);
  assert.match(capNote(), /79,599/);
  assert.match(capNote(), /4,000,000/);
  assert.match(capNote(), /80,000/);
  assert.match(capNote(), /universal \(default template\) lower bound/);
  assert.doesNotMatch(capNote(), /\d+\.\d/);
});

test("the page source does not hardcode day counts or call the network", () => {
  const lib = readFileSync(new URL("./blockspace.ts", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../components/blockspace-tool.tsx", import.meta.url), "utf8");
  const chart = readFileSync(new URL("../components/bounds-chart.tsx", import.meta.url), "utf8");
  for (const figure of ["155.8", "190.4", "462.7", "18052.8", "28045.2", "66623", "13.7", "89.7"]) {
    assert.equal(lib.includes(figure), false, figure);
    assert.equal(ui.includes(figure), false, figure);
    assert.equal(chart.includes(figure), false, figure);
  }
  for (const src of [lib, ui, chart]) {
    assert.equal(/assumption-free/i.test(src), false);
    assert.equal(/\bfetch\s*\(/.test(src), false);
    assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(src), false);
  }
  assert.equal(ui.includes("displayedTriple"), true);
  assert.equal(ui.includes('data-testid="bound-triple"'), true);
  assert.equal(ui.includes('data-testid="hyp-badge"'), true);
  assert.equal(ui.includes(STATEMENT), false);
  assert.match(ui, /record\.statement/);
  assert.match(ui, /record\.p2mrLabel|head\.bip360/);
  assert.match(ui, /labSummaryNote\(\)/);
  assert.match(ui, /export file status field \(written before the panel ran\)/);
  assert.match(ui, /Null test: 739 bound-affecting decoys, 0 accepted, p = 1\/740 \(from the lab run&apos;s claim package, not this export\)\./);
  assert.equal(ui.includes("still reads"), false);
  assert.equal(ui.includes("PROMISING"), false);
});
