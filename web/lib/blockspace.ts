/**
 * Tool 02 display model.
 *
 * Day counts are copied from the vendored export. This file does not rescale a
 * bound, fill in a share, or turn a weight cap into days. Comparisons use
 * exact decimal arithmetic.
 */
import exportJson from "../data/p2mr_blockspace_tool02_v7.json";

export const blockspaceExport = exportJson;

/** sha256 of web/data/p2mr_blockspace_tool02_v7.json, byte for byte. */
export const EXPORT_SHA256 = "e8f94c21644dd0ffe90adfce34290a63e29d0649409ac5a96f5306a63c609443";

/**
 * Panel result for this run. The export's status field predates the panel.
 * The page shows this constant and quotes the field beside it.
 */
export const PANEL_STATUS = "CONFIRMED_PARTIAL" as const;

export const STATEMENT = "Research estimate only. Not production guidance. Nothing here signs or moves bitcoin.";
export const OUT_OF_SCOPE = "Queueing and fees are out of scope.";

/**
 * Block-template caps named for these bounds. They are not day counts, and no
 * day count on the page is derived from them.
 */
export const TEMPLATE_CAPS = {
  universalWu: "3992000",
  coreWu: "3991999",
  coreSigops: "79599",
  consensusWu: "4000000",
  consensusSigops: "80000",
} as const;

export const SHARES = ["0.10", "0.25", "0.50", "1.00"] as const;
export type Share = (typeof SHARES)[number];
export type Target = "p2mr" | "pqb";
export type Packing = "universal" | "structural" | "consensus" | "no-consolidation" | "core-assembler" | "p2ms20";

export const SHARE_PERCENT: Record<Share, string> = {
  "0.10": "10",
  "0.25": "25",
  "0.50": "50",
  "1.00": "100",
};

export const SHARE_LABEL: Record<Share, string> = {
  "0.10": "10% of every block",
  "0.25": "25% of every block",
  "0.50": "50% of every block",
  "1.00": "100% of every block",
};

export const labels = blockspaceExport.labels;

export const record = {
  status: PANEL_STATUS,
  exportStatus: blockspaceExport.status,
  runId: blockspaceExport.run_id,
  preregSha256: blockspaceExport.prereg_sha256,
  exportSha256: EXPORT_SHA256,
  boundsJsonSha256: blockspaceExport.bounds_json_sha256,
  gateCommit: blockspaceExport.gate_commit,
  firewall: blockspaceExport.firewall,
  schema: blockspaceExport.schema,
  hypNote: blockspaceExport.hyp_note,
  units: blockspaceExport.units,
  set: blockspaceExport.set,
  p2mrLabel: blockspaceExport.p2mr_label,
  lbLabel: blockspaceExport.lb_label,
  statement: STATEMENT,
  outOfScope: OUT_OF_SCOPE,
};

type Rat = { n: bigint; d: bigint };

function parseDec(input: string): Rat | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input.trim());
  if (!match) return null;
  const frac = match[2] ?? "";
  if (frac.length > 12) return null;
  const d = 10n ** BigInt(frac.length);
  const n = BigInt(match[1]) * d + BigInt(frac || "0");
  return { n, d };
}

function cmpRat(a: Rat, b: Rat): -1 | 0 | 1 {
  const left = a.n * b.d;
  const right = b.n * a.d;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function cmpDays(a: string, b: string): -1 | 0 | 1 | null {
  const left = parseDec(a);
  const right = parseDec(b);
  if (!left || !right) return null;
  return cmpRat(left, right);
}

export function groupDigits(value: string): string {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(value);
  if (!match) return value;
  const grouped = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${match[1]}${grouped}${match[3] ?? ""}`;
}

export function dayText(value: string): string {
  return `${groupDigits(value)} d`;
}

const PUBLISHED: { share: Share; percent: Rat; fraction: Rat }[] = [
  { share: "0.10", percent: { n: 10n, d: 1n }, fraction: { n: 1n, d: 10n } },
  { share: "0.25", percent: { n: 25n, d: 1n }, fraction: { n: 1n, d: 4n } },
  { share: "0.50", percent: { n: 50n, d: 1n }, fraction: { n: 1n, d: 2n } },
  { share: "1.00", percent: { n: 100n, d: 1n }, fraction: { n: 1n, d: 1n } },
];

/** Exact match to a published share. 10, 25, 50, 100, or the same fraction. */
export function parseShare(input: string): Share | null {
  const raw = input.trim();
  if (!raw) return null;
  const asPercent = raw.endsWith("%");
  const body = (asPercent ? raw.slice(0, -1) : raw).trim();
  const value = parseDec(body);
  if (!value) return null;
  for (const row of PUBLISHED) {
    if (asPercent) {
      if (cmpRat(value, row.percent) === 0) return row.share;
    } else if (cmpRat(value, row.percent) === 0 || cmpRat(value, row.fraction) === 0) {
      return row.share;
    }
  }
  return null;
}

export function targetTitle(target: Target): string {
  return target === "p2mr" ? "S_struct → P2MR" : "S_struct → one Fireblocks PQB vault per UTXO";
}

export function boundNames(): { universal: string; structural: string; upper: string } {
  return {
    universal: labels.LB_universal,
    structural: "LB structural",
    upper: "UB",
  };
}

export interface Headline {
  share: Share;
  shareLabel: string;
  target: Target;
  targetTitle: string;
  bip360: string;
  outOfScope: string;
  units: string;
  set: string;
  lbUniversal: string;
  lbStructural: string;
  ub: string;
  ubBlocks: string | null;
  lbConsensus: string | null;
  lbNoConsolidation: string | null;
  sensP2ms20Ub: string | null;
  fieldUniversal: string;
  fieldStructural: string;
  fieldUpper: string;
}

export function headline(target: Target, share: Share): Headline {
  const common = {
    share,
    shareLabel: SHARE_LABEL[share],
    target,
    targetTitle: targetTitle(target),
    bip360: record.p2mrLabel,
    outOfScope: record.outOfScope,
    units: record.units,
    set: record.set,
  };
  if (target === "p2mr") {
    const row = blockspaceExport.s_struct[share];
    return {
      ...common,
      lbUniversal: row.LB_universal,
      lbStructural: row.LB_structural,
      ub: row.UB,
      ubBlocks: row.UB_blocks,
      lbConsensus: row.LB_consensus_universal,
      lbNoConsolidation: row.LB_no_consolidation,
      sensP2ms20Ub: row.SENS_P2MS20_UB,
      fieldUniversal: "LB_universal",
      fieldStructural: "LB_structural",
      fieldUpper: "UB",
    };
  }
  const row = blockspaceExport.s_struct_to_pqb[share];
  return {
    ...common,
    lbUniversal: row.LB_universal_1to1,
    lbStructural: row.LB_structural_1to1,
    ub: row.UB,
    ubBlocks: null,
    lbConsensus: null,
    lbNoConsolidation: null,
    sensP2ms20Ub: null,
    fieldUniversal: "LB_universal_1to1",
    fieldStructural: "LB_structural_1to1",
    fieldUpper: "UB",
  };
}

export function displayedTriple(target: Target, share: Share): string {
  const row = headline(target, share);
  return `${groupDigits(row.lbUniversal)} / ${groupDigits(row.lbStructural)} / ${groupDigits(row.ub)}`;
}

/** Whole days from an export decimal. Already-whole values stay put. */
function wholeDay(value: string, direction: "down" | "up"): string {
  const parsed = parseDec(value);
  if (!parsed) return value;
  const whole = parsed.n / parsed.d;
  if (parsed.n % parsed.d === 0n || direction === "down") return whole.toString();
  return (whole + 1n).toString();
}

/** One sentence. The numbers are the export decimals, floored or ceiled. Not new fields. */
export function labSummaryNote(): string {
  const parts = SHARES.map((share) => {
    const row = headline("p2mr", share);
    const lb = wholeDay(row.lbUniversal, "down");
    const structural = wholeDay(row.lbStructural, "down");
    const ub = wholeDay(row.ub, "up");
    return `${SHARE_PERCENT[share]}% ${lb}/${structural}/${ub}`;
  });
  return `The lab summary rounds lower bounds down and upper bounds up to whole days (S_struct → P2MR: ${parts.join(", ")}).`;
}

export function envelopeAbcMatchesStruct(): boolean {
  return SHARES.every((share) => {
    const full = blockspaceExport.s_struct[share];
    const abc = blockspaceExport.s_struct_envelope_ABC[share];
    return full.LB_universal === abc.LB_universal && full.LB_structural === abc.LB_structural && full.UB === abc.UB;
  });
}

export interface CreateRow {
  scheme: string;
  hyp: boolean;
  lb: string;
  lbNoConsolidation: string;
  ub: string;
  sensChangeUb: string;
}

export interface SpendRow {
  scheme: string;
  hyp: boolean;
  lb: string;
  lbNoConsolidation: string;
  ub: string;
  sensDepthUb: string | null;
}

function isHyp(scheme: string): boolean {
  return scheme.includes("[HYP]");
}

export function createRows(share: Share): CreateRow[] {
  return Object.entries(blockspaceExport.per_1M_create).map(([scheme, byShare]) => {
    const row = byShare[share];
    return {
      scheme,
      hyp: isHyp(scheme),
      lb: row.LB,
      lbNoConsolidation: row.LB_no_consolidation,
      ub: row.UB,
      sensChangeUb: row.SENS_CHANGE_UB,
    };
  });
}

export function spendRows(share: Share): SpendRow[] {
  return Object.entries(blockspaceExport.per_1M_spend).map(([scheme, byShare]) => {
    const row = byShare[share];
    return {
      scheme,
      hyp: isHyp(scheme),
      lb: row.LB,
      lbNoConsolidation: row.LB_no_consolidation,
      ub: row.UB,
      sensDepthUb: "SENS_DEPTH_UB" in row ? row.SENS_DEPTH_UB : null,
    };
  });
}

export interface Mark {
  name: string;
  value: string;
  tone: "brass" | "brass2" | "alarm";
}

export interface BarRow {
  id: string;
  label: string;
  hyp: boolean;
  caption: string;
  marks: Mark[];
}

export function migrationBars(target: Target): BarRow[] {
  const names = boundNames();
  return SHARES.map((share) => {
    const row = headline(target, share);
    return {
      id: share,
      label: SHARE_LABEL[share],
      hyp: false,
      caption: displayedTriple(target, share),
      marks: [
        { name: names.universal, value: row.lbUniversal, tone: "brass" },
        { name: names.structural, value: row.lbStructural, tone: "brass2" },
        { name: names.upper, value: row.ub, tone: "alarm" },
      ],
    };
  });
}

export function spendBars(share: Share): BarRow[] {
  return spendRows(share).map((row) => ({
    id: row.scheme,
    label: row.hyp ? row.scheme.replace(/\s*\[HYP\]$/, "") : row.scheme,
    hyp: row.hyp,
    caption: `${groupDigits(row.lb)} – ${groupDigits(row.ub)}`,
    marks: [
      { name: "LB", value: row.lb, tone: "brass" },
      { name: "UB", value: row.ub, tone: "alarm" },
    ],
  }));
}

export function capNote(): string {
  return [
    `Lower bounds use ${groupDigits(TEMPLATE_CAPS.universalWu)} WU, labelled "${labels.LB_universal}".`,
    `Upper bounds use the Core assembler cap of ${groupDigits(TEMPLATE_CAPS.coreWu)} WU and ${groupDigits(TEMPLATE_CAPS.coreSigops)} sigops.`,
    `Consensus stays a sensitivity: "${labels.LB_consensus_universal}" (${groupDigits(TEMPLATE_CAPS.consensusWu)} WU, ${groupDigits(TEMPLATE_CAPS.consensusSigops)} sigops).`,
    "Day counts on this page are the export's own figures.",
  ].join(" ");
}

export function packingOptions(): { id: Packing; label: string }[] {
  return [
    { id: "universal", label: `${labels.LB_universal} · ${groupDigits(TEMPLATE_CAPS.universalWu)} WU` },
    { id: "structural", label: "LB structural" },
    { id: "consensus", label: labels.LB_consensus_universal },
    { id: "no-consolidation", label: labels.LB_no_consolidation },
    {
      id: "core-assembler",
      label: `Core assembler upper bound · ${groupDigits(TEMPLATE_CAPS.coreWu)} WU / ${groupDigits(TEMPLATE_CAPS.coreSigops)} sigops`,
    },
    { id: "p2ms20", label: labels.SENS_P2MS20_UB },
  ];
}

export type VerdictKind =
  | "unpublished-share"
  | "bad-claim"
  | "missing-field"
  | "below-floor"
  | "below-alternate-floor"
  | "under-universal"
  | "inside"
  | "above-ceiling";

export interface Verdict {
  kind: VerdictKind;
  shareText: string;
  share: Share | null;
  shareLabel: string | null;
  target: Target;
  targetTitle: string;
  packing: Packing;
  packingLabel: string;
  claimText: string;
  floorName: string | null;
  floor: string | null;
  universal: string | null;
  structural: string | null;
  upper: string | null;
  consensus: string | null;
  noConsolidation: string | null;
  p2ms20: string | null;
  blocks: string | null;
  lowest: string | null;
  underUniversal: boolean | null;
}

function packingLabel(packing: Packing): string {
  return packingOptions().find((item) => item.id === packing)?.label ?? packing;
}

function lowestOf(values: (string | null)[]): string | null {
  const present = values.filter((value): value is string => Boolean(value));
  if (!present.length) return null;
  return present.reduce((best, value) => (cmpDays(best, value) === 1 ? value : best));
}

function emptyVerdict(input: { target: Target; shareText: string; packing: Packing; claimText: string }, kind: VerdictKind): Verdict {
  return {
    kind,
    shareText: input.shareText.trim(),
    share: null,
    shareLabel: null,
    target: input.target,
    targetTitle: targetTitle(input.target),
    packing: input.packing,
    packingLabel: packingLabel(input.packing),
    claimText: input.claimText.trim(),
    floorName: null,
    floor: null,
    universal: null,
    structural: null,
    upper: null,
    consensus: null,
    noConsolidation: null,
    p2ms20: null,
    blocks: null,
    lowest: null,
    underUniversal: null,
  };
}

export function assessClaim(input: { target: Target; shareText: string; packing: Packing; claimText: string }): Verdict {
  const share = parseShare(input.shareText);
  if (!share) return emptyVerdict(input, "unpublished-share");
  const row = headline(input.target, share);
  const names = boundNames();
  const claim = parseDec(input.claimText);
  const withRow = (kind: VerdictKind, extra: Partial<Verdict>): Verdict => ({
    ...emptyVerdict(input, kind),
    share,
    shareLabel: SHARE_LABEL[share],
    universal: row.lbUniversal,
    structural: row.lbStructural,
    upper: row.ub,
    consensus: row.lbConsensus,
    noConsolidation: row.lbNoConsolidation,
    p2ms20: row.sensP2ms20Ub,
    blocks: row.ubBlocks,
    lowest: lowestOf([row.lbUniversal, row.lbStructural, row.ub, row.lbConsensus, row.lbNoConsolidation, row.sensP2ms20Ub]),
    underUniversal: claim ? cmpRat(claim, parseDec(row.lbUniversal) as Rat) < 0 : null,
    ...extra,
  });

  if (!claim) return withRow("bad-claim", { underUniversal: null });

  const under = (value: string) => cmpRat(claim, parseDec(value) as Rat) < 0;
  const above = (value: string) => cmpRat(claim, parseDec(value) as Rat) > 0;

  if (input.packing === "consensus" && !row.lbConsensus) return withRow("missing-field", {});
  if (input.packing === "no-consolidation" && !row.lbNoConsolidation) return withRow("missing-field", {});
  if (input.packing === "p2ms20" && !row.sensP2ms20Ub) return withRow("missing-field", {});

  if (input.packing === "universal" || input.packing === "core-assembler") {
    if (under(row.lbUniversal)) return withRow("below-floor", { floorName: names.universal, floor: row.lbUniversal });
    if (above(row.ub)) return withRow("above-ceiling", { floorName: names.upper, floor: row.ub });
    return withRow("inside", {});
  }

  if (input.packing === "structural" || input.packing === "no-consolidation") {
    const floor = input.packing === "structural" ? row.lbStructural : (row.lbNoConsolidation as string);
    const floorName = input.packing === "structural" ? names.structural : labels.LB_no_consolidation;
    if (under(row.lbUniversal)) return withRow("below-floor", { floorName: names.universal, floor: row.lbUniversal });
    if (under(floor)) return withRow("below-alternate-floor", { floorName, floor });
    if (above(row.ub)) return withRow("above-ceiling", { floorName: names.upper, floor: row.ub });
    return withRow("inside", {});
  }

  if (input.packing === "consensus") {
    const sensitivity = row.lbConsensus as string;
    if (under(sensitivity)) return withRow("below-floor", { floorName: labels.LB_consensus_universal, floor: sensitivity });
    if (under(row.lbUniversal)) return withRow("under-universal", { floorName: names.universal, floor: row.lbUniversal });
    if (above(row.ub)) return withRow("above-ceiling", { floorName: names.upper, floor: row.ub });
    return withRow("inside", {});
  }

  if (under(row.lbUniversal)) return withRow("below-floor", { floorName: names.universal, floor: row.lbUniversal });
  if (above(row.ub)) return withRow("above-ceiling", { floorName: names.upper, floor: row.ub });
  return withRow("inside", {});
}

function scopeLines(): string[] {
  return [record.p2mrLabel, record.outOfScope];
}

function where(verdict: Verdict): string {
  return `At ${verdict.shareLabel}, ${verdict.targetTitle}`;
}

function claimPhrase(claim: string): string {
  return `${claim} ${cmpDays(claim, "1") === 0 ? "day" : "days"}`;
}

export function explain(verdict: Verdict): string[] {
  if (verdict.kind === "unpublished-share") {
    const shown = verdict.shareText.slice(0, 40);
    return [
      shown ? `No published row for "${shown}".` : "Enter a share.",
      "The export has rows for 10%, 25%, 50%, and 100% of every block only.",
      "The export has no formula that makes another share exact. This page uses the published rows only.",
    ];
  }
  if (verdict.kind === "bad-claim") {
    return ["Enter a day count in digits.", "The lab compares that count with a published bound."];
  }
  if (verdict.kind === "missing-field") {
    return [
      `${verdict.packingLabel} has no day count for ${verdict.targetTitle} at ${verdict.shareLabel}.`,
      `Published bounds at this share: ${displayedTriple(verdict.target, verdict.share as Share)} d.`,
      ...scopeLines(),
    ];
  }

  const universal = groupDigits(verdict.universal as string);
  const upper = groupDigits(verdict.upper as string);
  const claim = verdict.claimText;
  const lines: string[] = [];

  if (verdict.kind === "below-floor") {
    lines.push(`${where(verdict)}: ${claimPhrase(claim)} is under the published floor of ${groupDigits(verdict.floor as string)} days (${verdict.floorName}).`);
    if (verdict.lowest && cmpDays(claim, verdict.lowest) === -1) {
      lines.push(`The lowest day count in the export for this share and target is ${groupDigits(verdict.lowest)} days.`);
    }
    if (verdict.floor === verdict.universal) {
      lines.push(`That floor is labelled "${labels.LB_universal}" and uses ${groupDigits(TEMPLATE_CAPS.universalWu)} WU.`);
    }
    if (verdict.packing === "consensus") {
      lines.push(`The export labels this figure "${labels.LB_consensus_universal}". It stays a sensitivity.`);
      lines.push(
        `The sensitivity cap is ${groupDigits(TEMPLATE_CAPS.consensusWu)} WU and ${groupDigits(TEMPLATE_CAPS.consensusSigops)} sigops.`,
      );
      if (verdict.floor !== verdict.universal) {
        lines.push(`The universal (default template) lower bound at this share is ${universal} days.`);
      }
    }
    if (verdict.consensus && verdict.packing !== "consensus") {
      lines.push(
        `The consensus sensitivity at this share is ${groupDigits(verdict.consensus)} days, labelled "${labels.LB_consensus_universal}". The lower bound stays the universal (default template) figure.`,
      );
    }
    if (!verdict.consensus && verdict.floor === verdict.universal) {
      lines.push("Consensus sensitivity is unpublished for this target.");
    }
    if (verdict.packing !== "core-assembler") {
      lines.push(`The published upper bound at this share is ${upper} days.`);
    }
  } else if (verdict.kind === "below-alternate-floor") {
    lines.push(`${where(verdict)}: ${claimPhrase(claim)} is under the published floor of ${groupDigits(verdict.floor as string)} days (${verdict.floorName}).`);
    const relation = cmpDays(claim, verdict.universal as string);
    lines.push(
      relation === 0
        ? `The universal (default template) lower bound stays ${universal} days, and this claim meets it.`
        : `The universal (default template) lower bound stays ${universal} days, and this claim is above it.`,
    );
  } else if (verdict.kind === "under-universal") {
    lines.push(`${where(verdict)}: ${claimPhrase(claim)} is under the universal (default template) lower bound of ${universal} days.`);
    lines.push(
      `The consensus sensitivity is ${groupDigits(verdict.consensus as string)} days, labelled "${labels.LB_consensus_universal}". The lower bound stays the universal (default template) figure.`,
    );
    lines.push(
      `The sensitivity cap is ${groupDigits(TEMPLATE_CAPS.consensusWu)} WU and ${groupDigits(TEMPLATE_CAPS.consensusSigops)} sigops.`,
    );
  } else if (verdict.kind === "inside") {
    lines.push(`${where(verdict)}: ${claimPhrase(claim)} sits in the published envelope, ${universal} to ${upper} days.`);
    lines.push(`The universal (default template) lower bound stays ${universal} days.`);
  } else {
    lines.push(`${where(verdict)}: ${claimPhrase(claim)} is above the published upper bound of ${upper} days.`);
    if (verdict.blocks) lines.push(`The export records ${groupDigits(verdict.blocks)} blocks for that upper bound.`);
    lines.push(`The universal (default template) lower bound stays ${universal} days.`);
  }

  if (verdict.packing === "core-assembler") {
    lines.push(
      `The Core assembler cap of ${groupDigits(TEMPLATE_CAPS.coreWu)} WU and ${groupDigits(TEMPLATE_CAPS.coreSigops)} sigops is the cap on the upper bound (${upper} days).`,
    );
    lines.push("That cap is the upper-bound template. The lower bound stays where the export printed it.");
  }
  if (verdict.packing === "p2ms20" && verdict.p2ms20) {
    lines.push(
      `Bare multisig m = 20 is published as an upper sensitivity of ${groupDigits(verdict.p2ms20)} days ("${labels.SENS_P2MS20_UB}").`,
    );
  }
  lines.push(...scopeLines());
  return lines;
}
