/**
 * Watch-only hygiene view (Workbench Tool 04).
 *
 * Classification is Tool 01's `classifyOutputs`. This file does not score
 * scripts on its own and does not derive keys. Unsigned PSBT export lives in
 * unsigned-plan.ts. This file does not serialize a transaction.
 * A file is parsed only from text the caller already has. Nothing is fetched.
 */
import { CHAIN_UNKNOWN, EXPOSURE_RULES, classifyOutputs, type ExposureItem } from "./exposure";

const MAX_MONEY = 21_000_000n * 100_000_000n;
const RULE_ORDER = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "unscored"] as const;

const NOTE_LISTUNSPENT_UNIT =
  "Bitcoin Core listunspent amounts were read as bitcoin and converted to satoshis. [from your exported file; not verified by this page]";
const NOTE_EXTENDED =
  "A descriptor containing an extended key was in this file. It was not parsed, not derived, and not displayed.";
const NOTE_WIF = "A WIF private key was in this file. It was not accepted and it is not displayed.";
const NOTE_DESCRIPTOR = "An output descriptor was in this file. It was not parsed and is not displayed.";
const NOTE_HEX32 = "A 32-byte hex field was not used as a key, was not looked up, and is not displayed.";
const NOTE_AMOUNT_IGNORED =
  "An amount in this file was not used. That coin's value is unknown, not checked. Nothing was treated as zero.";
const NOTE_CSV_SATS = "CSV amounts named amount_sats were read as satoshis. [user-entered file]";
const NOTE_CSV_BTC = "CSV amounts named amount_btc were read as bitcoin and converted to satoshis. [user-entered file]";
const NOTE_CSV_DECIMAL = "A CSV amount with a decimal point was read as bitcoin. [user-entered file]";
const NOTE_CSV_WHOLE = "A whole-number CSV amount was read as satoshis. [user-entered file]";
const NOTE_OUTPOINT = "An outpoint was not a 64-character txid plus a whole vout, so it was not shown.";
const NOTE_FIELDS =
  "Fields other than address, scriptPubKey, txid, vout, amount, and label were not used to score a coin. Descriptors, redeem scripts, and witness scripts were not parsed and are not displayed.";
const NOTE_LONG_LABEL = "A label longer than 120 characters was omitted and is not displayed.";

const REFUSE_EXTENDED =
  "An extended public or private key was on this row. It was not derived, not looked up, and not displayed.";
const REFUSE_WIF = "A WIF private key was on this row. It was not accepted and it is not displayed.";
const REFUSE_HEX32 = "This row is 32 bytes of hex. It was not used as a key, it was not looked up, and it is not displayed.";
const REFUSE_DESCRIPTOR = "A descriptor was on this row. It was not parsed and is not displayed.";
const REFUSE_SHAPE = "This row has no address or scriptPubKey, so it was not classified. Its value was not treated as zero.";
const REFUSE_COLUMNS =
  "This row does not match the documented CSV columns, so it was not classified. Its value was not treated as zero.";

const FILE_ORIGIN = "from your exported file; not verified by this page";
const PASTE_ORIGIN = "pasted by user";
const TX_ORIGIN = "from the transaction you supplied";
const UNSPENT_FILE = "stated unspent in the exported file; not verified by this page";

const P2MR_LABEL = "BIP-360 is a Draft; assumes BIP-360 activation [HYP]";
const P2TR_TEXT =
  "Moving to P2TR is not a hygiene improvement, because the key is in the output (Tool 01 rule R3). The hygiene gain comes from moving coins off a reused or exposed-pubkey address to a fresh address that has not been used, not from the output type.";

export const BASE_ASSUMPTIONS: Assumption[] = [
  {
    id: "watch-only",
    label: "Watch-only",
    text: "This page holds no private key, derives no key, signs nothing, and broadcasts nothing. It can write an unsigned BIP-174 version-0 PSBT from the coins on this page. You sign that PSBT in your own wallet.",
  },
  {
    id: "no-network",
    label: "No network",
    text: "The only inputs are text you paste and a file you load from this computer. Nothing is fetched. Chain history outside that load is unknown, not checked.",
  },
  {
    id: "files",
    label: "Files are not verified",
    text: "A Bitcoin Core listunspent file or the documented CSV is from your exported file, not verified by this page. listunspent amounts are bitcoin, converted here to satoshis. A listunspent row is stated unspent in that file. A CSV row has no unspent flag: unknown, not checked.",
  },
  {
    id: "csv-units",
    label: "CSV amount units [user-entered file]",
    text: "amount_sats is satoshis. amount_btc is bitcoin. A bare amount with a decimal point is bitcoin. A bare whole number is satoshis. An empty amount is unknown, not checked, not zero.",
  },
  {
    id: "unknown",
    label: "Unknown is not zero",
    text: 'A value that was not in the load stays unknown. Totals say "X sats known, plus N coins whose value is unknown." They are not folded into one number.',
  },
  {
    id: "no-score",
    label: "No new score",
    text: "Each coin keeps the Tool 01 rule it already has. Scores are not added. They are not a probability. This view does not add a hygiene score.",
  },
  {
    id: "secrets",
    label: "Extended keys refused",
    text: "xpub, xprv, and the other extended-key prefixes, a WIF, and any descriptor that contains one, are refused and are not displayed. Descriptors are not parsed. A line that is only 32 bytes of hex is not displayed.",
  },
  {
    id: "p2tr",
    label: "Tool 01 rule R3",
    text: P2TR_TEXT,
  },
  {
    id: "p2mr",
    label: P2MR_LABEL,
    text: "Pay-to-Merkle-Root (P2MR) is not an output this view creates. The note is informational. BIP-360 says P2MR targets long exposure. Short exposure can remain while a spend waits in the mempool.",
  },
  {
    id: "short",
    label: "Short exposure",
    text: "A fresh, unused hash-locked address (P2WPKH, P2PKH, P2SH, or P2WSH) avoids long exposure until that address is spent. Spending it reveals the key while the transaction waits to be mined. The unsigned PSBT is that spend. This page does not sign it and does not broadcast it.",
  },
  {
    id: "reuse-limit",
    label: "Reuse in this load only",
    text: "Address and hash reuse are counted only inside the paste, the file, and a transaction you supplied. Reuse elsewhere on chain is unknown, not checked.",
  },
  {
    id: "labels",
    label: "Pasted labels [user-entered]",
    text: "A value or outpoint you paste is a label. It is not looked up.",
  },
  {
    id: "tool02",
    label: "Tool 02 is display only",
    text: "A link can hand the exposed-at-rest figure (rules R1, R2, and R3) to Tool 02. Those bounds stay the published network-wide S_struct figures. They are research-only, CONFIRMED_PARTIAL, and assume BIP-360 activation. They are not scaled to these coins.",
  },
];

const GUIDANCE: Record<string, string> = {
  R1: `The public key is already in this output. A fresh, unused hash-locked address avoids long exposure until that address is spent. It does not remove short exposure while a spend waits in the mempool. ${P2TR_TEXT} An unsigned PSBT for that move can be written on this page. This page does not sign it and does not broadcast it.`,
  R2: `The public keys are already in this output. A fresh, unused hash-locked address avoids long exposure until that address is spent. It does not remove short exposure while a spend waits in the mempool. ${P2TR_TEXT} An unsigned PSBT for that move can be written on this page. This page does not sign it and does not broadcast it.`,
  R3: `${P2TR_TEXT} A fresh, unused hash-locked address avoids long exposure until that address is spent. It does not remove short exposure at spend time. A script tree, if there is one, is not visible from the output. An unsigned PSBT for that move can be written on this page. This page does not sign it and does not broadcast it.`,
  R4: "A transaction you supplied reveals the key for this hash. Other coins on the same hash are exposed by that reveal. Moving the remaining coins to a fresh hash-locked address avoids further long exposure until that address is spent. An unsigned PSBT for that move can be written on this page. This page does not sign it and does not broadcast it.",
  R5: "This hash appears more than once in what you loaded. Spending any one copy would reveal the key for the others. A fresh address for each new coin avoids that. Whether any copy was already spent on chain is unknown, not checked, unless a transaction you supplied shows the reveal.",
  R6: "The output publishes a hash, not a public key. The key stays hidden until a spend reveals it. History beyond this page is unknown, not checked.",
  R7: "OP_RETURN is not a spendable public key. There is no coin to move.",
  unscored: "This line was not scored. It was not treated as safe, and it was not treated as zero.",
};

const WHAT_WOULD_CHANGE: Record<string, string> = {
  R1: "The key is in the output. More chain data would not hide it. This page does not look anything up.",
  R2: "The keys are in the output. More chain data would not hide them. This page does not look anything up.",
  R3: "The tweaked key is in the output. A script tree, if there is one, is not in the scriptPubKey. This page does not look it up.",
  R4: "Only the transaction you supplied was read. The rest of the chain was not checked.",
  R5: "Reuse here is only inside this load. Supply a spending transaction if you want this page to read a reveal. Otherwise the chain stays unknown, not checked.",
  R6: "Supply a spending transaction to check this hash, or leave the history unknown, not checked.",
  R7: "A spend would not change this. OP_RETURN is not a public key.",
  unscored: "Paste an address or a scriptPubKey. An extended key stays refused and is not displayed.",
};

export type Assumption = { id: string; label: string; text: string };

export type AmountSplit = {
  knownSats: bigint;
  knownCount: number;
  unknownCount: number;
};

export type FileRefusal = { scope: string; reason: string };

export type FileCoin = {
  body: string;
  amountSats: bigint | null;
  outpoint: string | null;
  label: string | null;
  unspent: string;
};

export type FileParse = {
  kind: "listunspent" | "csv" | "empty" | "malformed";
  coins: FileCoin[];
  refusals: FileRefusal[];
  notes: string[];
  error: string | null;
};

export type HygieneCoin = {
  key: string;
  origin: string;
  ruleId: string | null;
  score: number | null;
  kind: string;
  label: string;
  scriptHex: string | null;
  network: string | null;
  chainStatus: string;
  reason: string;
  citations: string[];
  reuseCount: number;
  amountSats: bigint | null;
  amountSource: string;
  outpoint: string | null;
  fileLabel: string | null;
  unspent: string;
};

export type HygieneGroup = {
  id: string;
  ruleId: string | null;
  score: number | null;
  title: string;
  guidance: string;
  whatWouldChange: string;
  coins: HygieneCoin[];
  amounts: AmountSplit;
  amountText: string;
};

export type ReuseGroup = {
  scriptHex: string;
  count: number;
  networks: string[];
  labels: string[];
  outpoints: string[];
  amounts: AmountSplit;
  amountText: string;
};

export type HygieneView = {
  groups: HygieneGroup[];
  reuse: ReuseGroup[];
  exposedAtRest: AmountSplit;
  exposedAtRestText: string;
  revealedText: string;
  reusedText: string;
  hashOnlyText: string;
  assumptions: Assumption[];
  fileNotes: string[];
  refusals: FileRefusal[];
  fileError: string | null;
  txError: string | null;
  setScore: number | null;
  setRuleId: string | null;
  highestRuleText: string;
  tool02Href: string | null;
  coinCount: number;
  p2trText: string;
  p2mrLabel: string;
};

export type HygieneInput = {
  paste: string;
  rawTxHex: string;
  ignoreReveals: boolean;
  fileText: string | null;
};

const EXAMPLE_XPUB = "xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2";

/** Bundled sample. Loaded in memory. It is not fetched. */
export const EXAMPLE_LISTUNSPENT = `[
  {
    "txid": "${"d".repeat(64)}",
    "vout": 0,
    "scriptPubKey": "210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798ac",
    "amount": 1.00000000,
    "confirmations": 1,
    "spendable": true,
    "label": "example p2pk",
    "desc": "pk(${EXAMPLE_XPUB})"
  },
  {
    "txid": "${"c".repeat(64)}",
    "vout": 2,
    "address": "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
    "amount": 0.00010000,
    "label": "example p2tr"
  },
  {
    "txid": "${"a".repeat(64)}",
    "vout": 1,
    "address": "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    "amount": 0.01500000,
    "label": "example receive"
  },
  {
    "txid": "${"b".repeat(64)}",
    "vout": 0,
    "address": "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    "label": "example receive again"
  },
  {
    "txid": "${"e".repeat(64)}",
    "vout": 0,
    "address": "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
    "amount": 50.00000000,
    "label": "example p2pkh"
  }
]
`;

export function groupDigits(value: bigint): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function amountSentence(split: AmountSplit, grouped = false): string {
  const known = grouped ? groupDigits(split.knownSats) : split.knownSats.toString();
  const noun = split.unknownCount === 1 ? "coin" : "coins";
  return `${known} sats known, plus ${split.unknownCount} ${noun} whose value is unknown`;
}

export function tool02Href(split: AmountSplit): string {
  const params = new URLSearchParams({
    tool: "02",
    hygiene_exposed_sats: split.knownSats.toString(),
    hygiene_exposed_unknown: String(split.unknownCount),
  });
  return `/workbench?${params.toString()}`;
}

/** Display-only sentence for Tool 02. The numbers are not used as a bound. */
export function formatHygieneContext(search: string): string | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const sats = params.get("hygiene_exposed_sats");
  const unknown = params.get("hygiene_exposed_unknown");
  if (sats === null && unknown === null) return null;
  const whole = /^(0|[1-9]\d{0,24})$/;
  if (sats === null || unknown === null || !whole.test(sats) || !whole.test(unknown)) {
    return "A hygiene-view link did not carry a whole number of satoshis and an unknown count. No exposed amount is shown. The bounds on this page are unchanged. They are not scaled to these coins.";
  }
  const noun = unknown === "1" ? "coin" : "coins";
  return `Hygiene view context, display only. Exposed at rest (Tool 01 rules R1, R2, and R3): ${sats} sats known, plus ${unknown} ${noun} whose value is unknown. This figure is not used in the bounds. The bounds are network-wide for S_struct and are not scaled to these coins. Research-only. assumes BIP-360 activation. CONFIRMED_PARTIAL.`;
}

function emptySplit(): AmountSplit {
  return { knownSats: 0n, knownCount: 0, unknownCount: 0 };
}

function addAmount(split: AmountSplit, amount: bigint | null): AmountSplit {
  if (amount === null) return { ...split, unknownCount: split.unknownCount + 1 };
  return { ...split, knownSats: split.knownSats + amount, knownCount: split.knownCount + 1 };
}

function splitOf(coins: HygieneCoin[]): AmountSplit {
  return coins.reduce((split, coin) => addAmount(split, coin.amountSats), emptySplit());
}

function countLines(text: string): number {
  if (text === "") return 0;
  const lines = text.split(/\r\n|\n|\r/);
  if (lines[lines.length - 1] === "" && /[\r\n]$/.test(text)) lines.pop();
  return lines.length;
}

function secretKind(text: string): "extended" | "wif" | "hex32" | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes("\n")) {
    if (!trimmed.includes("\n")) return null;
    for (const line of trimmed.split(/\r\n|\n|\r/)) {
      const kind = secretKind(line);
      if (kind === "extended" || kind === "wif") return kind;
    }
    return null;
  }
  const maybeExtended = /[xyztuv]p(?:ub|rv)/i.test(trimmed);
  const maybeHex32 = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const maybeWif = /[1-9A-HJ-NP-Za-km-z]{26,}/.test(trimmed);
  if (!maybeExtended && !maybeHex32 && !maybeWif) return null;
  const reason = classifyOutputs(trimmed).items[0]?.reason ?? "";
  if (reason.includes("extended public or private key")) return "extended";
  if (reason.includes("WIF private key")) return "wif";
  if (reason.includes("32 bytes of hex")) return "hex32";
  return null;
}

function isDescriptor(text: string): boolean {
  return /^(addr|raw|pkh|pk|sh|wsh|wpkh|tr|combo|multi|sortedmulti|musig|thresh)\s*\(/i.test(text.trim());
}

function cleanScript(text: string): string | null {
  const compact = text.replace(/\s+/g, "");
  if (compact.length > 0 && compact.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(compact)) return compact;
  return null;
}

function parseBtc(text: string): { sats: bigint } | { error: true } {
  const trimmed = text.trim();
  if (trimmed.startsWith("-") || !/^\d+(\.\d+)?$/.test(trimmed)) return { error: true };
  const [whole, frac = ""] = trimmed.split(".");
  if (frac.length > 8 || whole.length > 16) return { error: true };
  const fracSats = frac.length === 0 ? 0n : BigInt(frac.padEnd(8, "0"));
  const sats = BigInt(whole) * 100_000_000n + fracSats;
  if (sats > MAX_MONEY) return { error: true };
  return { sats };
}

function parseSats(text: string): { sats: bigint } | { error: true } {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed) || trimmed.length > 17) return { error: true };
  const sats = BigInt(trimmed);
  if (sats > MAX_MONEY) return { error: true };
  return { sats };
}

function quoteJsonAmounts(input: string): string {
  let out = "";
  let index = 0;
  while (index < input.length) {
    if (input[index] !== '"') {
      out += input[index];
      index += 1;
      continue;
    }
    const start = index;
    index += 1;
    let key = "";
    while (index < input.length) {
      if (input[index] === "\\") {
        index += 2;
        continue;
      }
      if (input[index] === '"') break;
      key += input[index];
      index += 1;
    }
    const quoted = input.slice(start, Math.min(index + 1, input.length));
    index += 1;
    if (key !== "amount" || index > input.length) {
      out += quoted;
      continue;
    }
    let cursor = index;
    while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
    if (input[cursor] === ":") {
      cursor += 1;
      while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
    }
    if (input[cursor] === '"') {
      out += quoted;
      continue;
    }
    const match = /^-?(?:\d+\.\d+|\d+|\.\d+)(?:[eE][+-]?\d+)?/.exec(input.slice(cursor));
    if (!match) {
      out += quoted;
      continue;
    }
    out += `${quoted}${input.slice(index, cursor)}"${match[0]}"`;
    index = cursor + match[0].length;
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function walkSecrets(value: unknown, flags: { extended: boolean; wif: boolean; descriptor: boolean }, key: string | null = null): void {
  if (typeof value === "string") {
    const kind = secretKind(value);
    if (kind === "extended") flags.extended = true;
    if (kind === "wif") flags.wif = true;
    if (key === "desc" || key === "parent_descs" || isDescriptor(value)) flags.descriptor = true;
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkSecrets(item, flags, key);
    return;
  }
  if (isRecord(value)) {
    for (const [childKey, child] of Object.entries(value)) walkSecrets(child, flags, childKey);
  }
}

function notesFromFlags(flags: { extended: boolean; wif: boolean; descriptor: boolean }): string[] {
  const notes: string[] = [];
  if (flags.extended) notes.push(NOTE_EXTENDED);
  else if (flags.descriptor) notes.push(NOTE_DESCRIPTOR);
  if (flags.wif) notes.push(NOTE_WIF);
  return notes;
}

function scanLooseSecrets(text: string): string[] {
  const flags = { extended: false, wif: false, descriptor: false };
  for (const line of text.split(/\r\n|\n|\r/)) {
    const kind = secretKind(line);
    if (kind === "extended") flags.extended = true;
    if (kind === "wif") flags.wif = true;
  }
  return notesFromFlags(flags);
}

function usableBody(text: string): "ok" | "extended" | "wif" | "hex32" | "descriptor" | "empty" {
  const trimmed = text.trim();
  if (!trimmed) return "empty";
  const kind = secretKind(trimmed);
  if (kind === "extended") return "extended";
  if (kind === "wif") return "wif";
  if (kind === "hex32") return "hex32";
  if (isDescriptor(trimmed)) return "descriptor";
  return "ok";
}

function refusalFor(status: Exclude<ReturnType<typeof usableBody>, "ok" | "empty">): string {
  if (status === "extended") return REFUSE_EXTENDED;
  if (status === "wif") return REFUSE_WIF;
  if (status === "hex32") return REFUSE_HEX32;
  return REFUSE_DESCRIPTOR;
}

function pickBody(script: string, address: string): { body: string } | { refusal: string } {
  const cleaned = cleanScript(script);
  if (cleaned && cleaned.length !== 64) return { body: cleaned };
  const addressStatus = usableBody(address);
  if (addressStatus === "ok") return { body: address.trim() };
  if (cleaned && cleaned.length === 64) return { refusal: REFUSE_HEX32 };
  if (addressStatus !== "empty") return { refusal: refusalFor(addressStatus) };
  if (script.trim()) return { refusal: REFUSE_SHAPE };
  return { refusal: REFUSE_SHAPE };
}

function readOutpoint(txid: string, vout: string): { outpoint: string | null; dropped: boolean } {
  const id = txid.trim();
  const index = vout.trim();
  if (!id && !index) return { outpoint: null, dropped: false };
  if (!/^[0-9a-fA-F]{64}$/.test(id) || !/^\d+$/.test(index)) return { outpoint: null, dropped: true };
  const parsed = BigInt(index);
  if (parsed > 0xffffffffn) return { outpoint: null, dropped: true };
  return { outpoint: `${id.toLowerCase()}:${parsed.toString()}`, dropped: false };
}

function safeLabel(text: string, notes: Set<string>): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const kind = secretKind(trimmed);
  if (kind === "extended") {
    notes.add(NOTE_EXTENDED);
    return null;
  }
  if (kind === "wif") {
    notes.add(NOTE_WIF);
    return null;
  }
  if (kind === "hex32") {
    notes.add(NOTE_HEX32);
    return null;
  }
  if (trimmed.length > 120) {
    notes.add(NOTE_LONG_LABEL);
    return null;
  }
  return trimmed;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : "";
}

function amountField(value: unknown): { text: string | null; unreadable: boolean } {
  if (value === undefined || value === null || value === "") return { text: null, unreadable: false };
  if (typeof value === "string") return { text: value, unreadable: false };
  return { text: null, unreadable: true };
}

function malformed(message: string, text: string): FileParse {
  return { kind: "malformed", coins: [], refusals: [], notes: scanLooseSecrets(text), error: message };
}

function parseListunspentValue(value: unknown, raw: string): FileParse {
  const notes = new Set<string>();
  const flags = { extended: false, wif: false, descriptor: false };
  walkSecrets(value, flags);
  for (const note of notesFromFlags(flags)) notes.add(note);
  let rows: unknown[] | null = null;
  if (Array.isArray(value)) rows = value;
  else if (isRecord(value) && ("result" in value || "error" in value)) {
    if ("error" in value && value.error !== null && value.error !== undefined) {
      return malformed("This file is a JSON-RPC response with an error. No coin was read. Nothing was treated as zero.", raw);
    }
    if (Array.isArray(value.result)) rows = value.result;
    else if (value.result === null) {
      return { kind: "listunspent", coins: [], refusals: [], notes: [...notes], error: "The listunspent result is empty. No coin was read. Nothing was treated as zero." };
    }
  } else if (isRecord(value) && (typeof value.scriptPubKey === "string" || typeof value.address === "string" || typeof value.txid === "string")) {
    rows = [value];
  }
  if (!rows) {
    return malformed("This JSON is not Bitcoin Core listunspent output. No coin was read. Nothing was treated as zero.", raw);
  }
  if (rows.length === 0) {
    return {
      kind: "listunspent",
      coins: [],
      refusals: [],
      notes: [...notes],
      error: "The listunspent list is empty. No coin was read. Nothing was treated as zero.",
    };
  }
  notes.add(NOTE_FIELDS);
  const coins: FileCoin[] = [];
  const refusals: FileRefusal[] = [];
  let converted = false;
  rows.forEach((row, index) => {
    const scope = `listunspent item ${index + 1}`;
    if (!isRecord(row)) {
      refusals.push({ scope, reason: "This item is not an object, so it was not classified. Its value was not treated as zero." });
      return;
    }
    const script = stringField(row.scriptPubKey);
    const address = stringField(row.address);
    const picked = pickBody(script, address);
    if ("refusal" in picked) {
      refusals.push({ scope, reason: picked.refusal });
      if (picked.refusal === REFUSE_HEX32) notes.add(NOTE_HEX32);
      return;
    }
    const amount = amountField(row.amount);
    let amountSats: bigint | null = null;
    if (amount.unreadable) {
      notes.add(NOTE_AMOUNT_IGNORED);
    } else if (amount.text !== null) {
      const parsed = parseBtc(amount.text);
      if ("error" in parsed) notes.add(NOTE_AMOUNT_IGNORED);
      else {
        amountSats = parsed.sats;
        converted = true;
      }
    }
    const txid = stringField(row.txid);
    const vout = typeof row.vout === "number" && Number.isInteger(row.vout) ? String(row.vout) : stringField(row.vout);
    const outpoint = readOutpoint(txid, vout);
    if (outpoint.dropped) notes.add(NOTE_OUTPOINT);
    coins.push({
      body: picked.body,
      amountSats,
      outpoint: outpoint.outpoint,
      label: safeLabel(stringField(row.label), notes),
      unspent: UNSPENT_FILE,
    });
  });
  if (converted) notes.add(NOTE_LISTUNSPENT_UNIT);
  return { kind: "listunspent", coins, refusals, notes: [...notes], error: null };
}

function parseListunspent(text: string): FileParse {
  let value: unknown;
  try {
    value = JSON.parse(quoteJsonAmounts(text));
  } catch {
    return malformed("This file starts like JSON but did not parse. No coin was read. Nothing was treated as zero.", text);
  }
  return parseListunspentValue(value, text);
}

type CsvColumns = {
  body: number;
  txid: number;
  vout: number;
  amount: number;
  label: number;
  unit: "btc" | "sats" | "bare";
};

function headerAlias(cell: string): string | null {
  const name = cell.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    address: "body",
    address_or_script: "body",
    script: "body",
    scriptpubkey: "body",
    script_pub_key: "body",
    txid: "txid",
    vout: "vout",
    amount: "amount",
    amount_sats: "amount_sats",
    amount_btc: "amount_btc",
    label: "label",
  };
  return aliases[name] ?? null;
}

function parseCsvRecords(text: string): { rows: { number: number; cells: string[] }[]; comments: string[] } {
  const rows: { number: number; cells: string[] }[] = [];
  const comments: string[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let rowNumber = 1;
  const pushRow = () => {
    if (row.some((item) => item.trim() !== "") || cell.trim() !== "") {
      row.push(cell);
      const first = row[0]?.trim() ?? "";
      if (first.startsWith("#")) comments.push(row.join(","));
      else rows.push({ number: rowNumber, cells: row });
    }
    row = [];
    cell = "";
    rowNumber += 1;
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      pushRow();
      continue;
    }
    cell += char;
  }
  if (cell.length > 0 || row.length > 0) pushRow();
  return { rows, comments };
}

function columnsFromHeader(cells: string[]): { columns: CsvColumns; error: string | null } | null {
  if (!cells.some((cell) => headerAlias(cell))) return null;
  if (cells.some((cell) => cell.trim() !== "" && !headerAlias(cell))) return null;
  const columns: CsvColumns = { body: -1, txid: -1, vout: -1, amount: -1, label: -1, unit: "bare" };
  cells.forEach((cell, index) => {
    const alias = headerAlias(cell);
    if (alias === "body") columns.body = index;
    if (alias === "txid") columns.txid = index;
    if (alias === "vout") columns.vout = index;
    if (alias === "label") columns.label = index;
    if (alias === "amount") columns.amount = index;
    if (alias === "amount_sats") {
      columns.amount = index;
      columns.unit = "sats";
    }
    if (alias === "amount_btc") {
      columns.amount = index;
      columns.unit = "btc";
    }
  });
  const sats = cells.some((cell) => headerAlias(cell) === "amount_sats");
  const btc = cells.some((cell) => headerAlias(cell) === "amount_btc");
  if (sats && btc) {
    return { columns, error: "This CSV names both amount_sats and amount_btc. No row was read. Nothing was treated as zero." };
  }
  return { columns, error: null };
}

const POSITIONAL: CsvColumns = { body: 0, txid: 1, vout: 2, amount: 3, label: 4, unit: "bare" };

function cellAt(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) return "";
  return cells[index] ?? "";
}

function parseCsv(text: string): FileParse {
  const { rows, comments } = parseCsvRecords(text);
  const notes = new Set<string>(scanLooseSecrets(comments.join("\n")));
  if (rows.length === 0) {
    return {
      kind: "csv",
      coins: [],
      refusals: [],
      notes: [...notes],
      error: "This CSV has no coin rows. No coin was read. Nothing was treated as zero.",
    };
  }
  const header = columnsFromHeader(rows[0].cells);
  if (header?.error) return { kind: "malformed", coins: [], refusals: [], notes: [...notes], error: header.error };
  const columns = header?.columns ?? POSITIONAL;
  if (header && columns.body < 0) {
    return {
      kind: "malformed",
      coins: [],
      refusals: [],
      notes: [...notes],
      error: "This CSV has no address or scriptPubKey column. No row was read. Nothing was treated as zero.",
    };
  }
  const data = header ? rows.slice(1) : rows;
  if (header && columns.unit === "sats") notes.add(NOTE_CSV_SATS);
  if (header && columns.unit === "btc") notes.add(NOTE_CSV_BTC);
  const coins: FileCoin[] = [];
  const refusals: FileRefusal[] = [];
  for (const record of data) {
    const scope = `CSV row ${record.number}`;
    if (!header && record.cells.length > 5) {
      refusals.push({ scope, reason: REFUSE_COLUMNS });
      continue;
    }
    const material = record.cells.some((cell) => {
      const kind = secretKind(cell);
      return kind === "extended" || kind === "wif";
    });
    if (material) {
      const kind = record.cells.map((cell) => secretKind(cell)).find((item) => item === "extended" || item === "wif");
      refusals.push({ scope, reason: kind === "wif" ? REFUSE_WIF : REFUSE_EXTENDED });
      if (kind === "wif") notes.add(NOTE_WIF);
      else notes.add(NOTE_EXTENDED);
      continue;
    }
    const bodyCell = cellAt(record.cells, columns.body);
    const picked = cleanScript(bodyCell) ? pickBody(bodyCell, "") : pickBody("", bodyCell);
    if ("refusal" in picked) {
      refusals.push({ scope, reason: picked.refusal });
      if (picked.refusal === REFUSE_HEX32) notes.add(NOTE_HEX32);
      continue;
    }
    const amountRaw = cellAt(record.cells, columns.amount);
    let amountSats: bigint | null = null;
    if (amountRaw.trim()) {
      const read = columns.unit === "sats" ? parseSats(amountRaw) : columns.unit === "btc" ? parseBtc(amountRaw) : amountRaw.includes(".") ? parseBtc(amountRaw) : parseSats(amountRaw);
      if ("error" in read) notes.add(NOTE_AMOUNT_IGNORED);
      else {
        amountSats = read.sats;
        if (columns.unit === "bare" && amountRaw.includes(".")) notes.add(NOTE_CSV_DECIMAL);
        if (columns.unit === "bare" && !amountRaw.includes(".")) notes.add(NOTE_CSV_WHOLE);
      }
    }
    const outpoint = readOutpoint(cellAt(record.cells, columns.txid), cellAt(record.cells, columns.vout));
    if (outpoint.dropped) notes.add(NOTE_OUTPOINT);
    coins.push({
      body: picked.body,
      amountSats,
      outpoint: outpoint.outpoint,
      label: safeLabel(cellAt(record.cells, columns.label), notes),
      unspent: CHAIN_UNKNOWN,
    });
  }
  return { kind: "csv", coins, refusals, notes: [...notes], error: null };
}

export function parseCoinFile(text: string): FileParse {
  const stripped = text.replace(/^\uFEFF/, "").trim();
  if (!stripped) {
    return { kind: "empty", coins: [], refusals: [], notes: [], error: "The file is empty. No coin was read. Nothing was treated as zero." };
  }
  if (stripped.startsWith("{") || stripped.startsWith("[")) return parseListunspent(stripped);
  return parseCsv(stripped);
}

function combine(paste: string, fileLines: string[]): { text: string; fileStart: number | null } {
  if (fileLines.length === 0) return { text: paste, fileStart: null };
  const block = fileLines.join("\n");
  if (paste === "") return { text: block, fileStart: 1 };
  const text = paste.endsWith("\n") ? `${paste}${block}` : `${paste}\n${block}`;
  return { text, fileStart: countLines(paste) + 1 };
}

function coinFromItem(item: ExposureItem, origin: string, amountSats: bigint | null, amountSource: string, outpoint: string | null, fileLabel: string | null, unspent: string): HygieneCoin {
  return {
    key: `${item.source}-${item.index}-${item.scriptHex ?? item.label}`,
    origin,
    ruleId: item.ruleId,
    score: item.score,
    kind: item.kind,
    label: item.label,
    scriptHex: item.scriptHex,
    network: item.network,
    chainStatus: item.chainStatus,
    reason: item.reason,
    citations: item.citations,
    reuseCount: item.reuseCount,
    amountSats,
    amountSource,
    outpoint,
    fileLabel,
    unspent,
  };
}

function categoryText(coins: HygieneCoin[], emptyText: string): string {
  if (coins.length === 0) return emptyText;
  return amountSentence(splitOf(coins), true);
}

export function buildHygieneView(input: HygieneInput): HygieneView {
  const parsed = input.fileText === null ? null : parseCoinFile(input.fileText);
  const fileCoins = parsed?.coins ?? [];
  const combined = combine(input.paste, fileCoins.map((coin) => coin.body));
  const report = classifyOutputs(combined.text, input.rawTxHex.trim() ? input.rawTxHex : null, input.ignoreReveals);
  const coins: HygieneCoin[] = report.items.map((item) => {
    if (item.source === "line" && combined.fileStart !== null && item.index >= combined.fileStart) {
      const meta = fileCoins[item.index - combined.fileStart];
      if (meta) {
        return coinFromItem(item, FILE_ORIGIN, meta.amountSats, meta.amountSats === null ? CHAIN_UNKNOWN : FILE_ORIGIN, meta.outpoint, meta.label, meta.unspent);
      }
    }
    if (item.source === "tx-output") {
      const amount = item.valueSats === null ? null : BigInt(item.valueSats);
      return coinFromItem(item, TX_ORIGIN, amount, amount === null ? CHAIN_UNKNOWN : TX_ORIGIN, item.outpoint, null, CHAIN_UNKNOWN);
    }
    const amount = item.valueSats === null ? null : BigInt(item.valueSats);
    return coinFromItem(item, PASTE_ORIGIN, amount, amount === null ? CHAIN_UNKNOWN : "user-entered", item.outpoint, null, CHAIN_UNKNOWN);
  });
  const groups: HygieneGroup[] = [];
  for (const id of RULE_ORDER) {
    const grouped = coins.filter((coin) => (coin.ruleId ?? "unscored") === id);
    if (grouped.length === 0) continue;
    const rule = EXPOSURE_RULES.find((item) => item.id === id);
    const amounts = splitOf(grouped);
    groups.push({
      id,
      ruleId: id === "unscored" ? null : id,
      score: id === "unscored" ? null : rule?.score ?? null,
      title: rule?.title ?? "Not scored",
      guidance: GUIDANCE[id] ?? GUIDANCE.unscored,
      whatWouldChange: WHAT_WOULD_CHANGE[id] ?? WHAT_WOULD_CHANGE.unscored,
      coins: grouped,
      amounts,
      amountText: amountSentence(amounts, true),
    });
  }
  const reuse: ReuseGroup[] = [];
  const seen = new Set<string>();
  for (const coin of coins) {
    if (!coin.scriptHex || coin.reuseCount < 2 || seen.has(coin.scriptHex)) continue;
    seen.add(coin.scriptHex);
    const copies = coins.filter((item) => item.scriptHex === coin.scriptHex && item.reuseCount >= 2);
    const amounts = splitOf(copies);
    reuse.push({
      scriptHex: coin.scriptHex,
      count: copies.length,
      networks: [...new Set(copies.map((item) => item.network).filter((network): network is string => network !== null))],
      labels: [...new Set(copies.map((item) => item.label))],
      outpoints: copies.map((item) => item.outpoint).filter((outpoint): outpoint is string => outpoint !== null),
      amounts,
      amountText: amountSentence(amounts, true),
    });
  }
  const exposedCoins = coins.filter((coin) => coin.ruleId === "R1" || coin.ruleId === "R2" || coin.ruleId === "R3");
  const revealedCoins = coins.filter((coin) => coin.ruleId === "R4");
  const reusedCoins = coins.filter((coin) => coin.ruleId === "R5");
  const hashCoins = coins.filter((coin) => coin.ruleId === "R6");
  const exposedAtRest = splitOf(exposedCoins);
  const fileNotes = parsed?.notes ?? [];
  const dynamic: Assumption[] = fileNotes.map((text, index) => ({
    id: `file-${index + 1}`,
    label: "This file",
    text,
  }));
  const highestRuleText =
    report.setScore === null
      ? "No scored coin. An unscored line is not zero."
      : `Highest Tool 01 rule in this load: ${report.setRuleId} · ${report.setScore}. This is the highest single rule. It is not a sum, not a hygiene score, and not a probability.`;
  return {
    groups,
    reuse,
    exposedAtRest,
    exposedAtRestText:
      exposedCoins.length === 0
        ? "No coin in this load is exposed at rest under rules R1, R2, or R3. Coins you did not load are unknown, not checked. This is not a claim that anything else is safe."
        : amountSentence(exposedAtRest, true),
    revealedText: categoryText(revealedCoins, "No coin in this load is rule R4. A reveal outside a transaction you supplied is unknown, not checked."),
    reusedText: categoryText(reusedCoins, "No hash in this load is repeated. Reuse elsewhere on chain is unknown, not checked."),
    hashOnlyText: categoryText(hashCoins, "No coin in this load is a lone hash (rule R6)."),
    assumptions: [...BASE_ASSUMPTIONS, ...dynamic],
    fileNotes,
    refusals: parsed?.refusals ?? [],
    fileError: parsed?.error ?? null,
    txError: report.txError,
    setScore: report.setScore,
    setRuleId: report.setRuleId,
    highestRuleText,
    tool02Href: exposedCoins.length > 0 ? tool02Href(exposedAtRest) : null,
    coinCount: coins.length,
    p2trText: P2TR_TEXT,
    p2mrLabel: P2MR_LABEL,
  };
}
