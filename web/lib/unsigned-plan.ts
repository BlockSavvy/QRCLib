/**
 * Unsigned BIP-174 version-0 PSBT for the watch-only hygiene view.
 *
 * @scure/btc-signer is used to check an address and to serialize the PSBT.
 * This file does not call a signing method, does not derive a key, and does
 * not broadcast. Nothing is fetched. The fee rate is the number the user types.
 */
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { base64, bech32, bech32m } from "@scure/base";
import { Address, NETWORK, OutScript, TEST_NETWORK, Transaction } from "@scure/btc-signer";
import { type BTC_NETWORK } from "@scure/btc-signer/utils.js";
import { secretRefusal } from "./exposure";

const MAX_MONEY = 21_000_000n * 100_000_000n;
const MAX_INPUTS = 100;
const DUST_RELAY_SAT_PER_VB = 3n;

export const DUST_SATS = {
  p2pkh: 546n,
  p2sh: 540n,
  p2wpkh: 294n,
  p2wsh: 330n,
  p2tr: 330n,
} as const;

const OUTPUT_BYTES = { p2pkh: 34, p2sh: 32, p2wpkh: 31, p2wsh: 43, p2tr: 43 } as const;

/** Non-witness bytes and witness bytes of one signed input, using a maximum standard signature. */
const INPUT_WEIGHT = {
  p2pkh: { nonWitness: 148, witness: 0 },
  p2pk: { nonWitness: 114, witness: 0 },
  p2wpkh: { nonWitness: 41, witness: 108 },
  p2tr: { nonWitness: 41, witness: 66 },
} as const;

export type OutputType = keyof typeof DUST_SATS;
export type InputKind = keyof typeof INPUT_WEIGHT;
export type BitcoinNetwork = "mainnet" | "testnet" | "regtest";

export type SpendCoin = {
  key: string;
  scriptHex: string | null;
  amountSats: bigint | null;
  outpoint: string | null;
  network: string | null;
  kind: string;
};

export type Destination = {
  address: string;
  network: BitcoinNetwork;
  type: OutputType;
  script: Uint8Array;
  scriptHex: string;
  dustSats: bigint;
};

export type IncludedInput = {
  key: string;
  outpoint: string;
  txid: string;
  vout: number;
  amountSats: bigint;
  scriptHex: string;
  kind: InputKind;
  witnessUtxo: boolean;
  nonWitnessUtxo: boolean;
};

export type ExcludedInput = {
  key: string;
  outpoint: string | null;
  reason: string;
};

export type UnsignedPlan = {
  status: "waiting" | "refused" | "ready";
  error: string | null;
  destination: Destination | null;
  included: IncludedInput[];
  excluded: ExcludedInput[];
  inputSats: bigint | null;
  weight: number | null;
  vsizeText: string | null;
  feeSats: bigint | null;
  destinationSats: bigint | null;
  changeSats: bigint | null;
  dustSats: bigint | null;
  psbtBase64: string | null;
  psbtBytes: Uint8Array | null;
  notes: string[];
};

type PreviousTx = {
  raw: Uint8Array;
  txid: string;
  outputs: { amount: bigint; script: Uint8Array }[];
};

type Prepared = {
  coin: SpendCoin;
  txid: string;
  vout: number;
  amountSats: bigint;
  script: Uint8Array;
  scriptHex: string;
  kind: InputKind;
  network: BitcoinNetwork | null;
  nonWitness: Uint8Array | null;
};

const REGTEST: BTC_NETWORK = { bech32: "bcrt", pubKeyHash: 0x6f, scriptHash: 0xc4, wif: 0xef };

const NETWORKS: { name: BitcoinNetwork; params: BTC_NETWORK }[] = [
  { name: "mainnet", params: NETWORK },
  { name: "testnet", params: TEST_NETWORK },
  { name: "regtest", params: REGTEST },
];

const ACTIVE_TYPE: Record<string, OutputType> = {
  pkh: "p2pkh",
  sh: "p2sh",
  wpkh: "p2wpkh",
  wsh: "p2wsh",
  tr: "p2tr",
};

const FRESH_ADDRESS =
  "The hygiene gain comes from moving coins off a reused or exposed-pubkey address to a fresh address that has not been used, not from the output type.";

const P2TR_DESTINATION =
  "Moving to P2TR is not a hygiene improvement, because the key is in the output (Tool 01 rule R3).";

function emptyPlan(status: UnsignedPlan["status"], error: string | null, notes: string[] = []): UnsignedPlan {
  return {
    status,
    error,
    destination: null,
    included: [],
    excluded: [],
    inputSats: null,
    weight: null,
    vsizeText: null,
    feeSats: null,
    destinationSats: null,
    changeSats: null,
    dustSats: null,
    psbtBase64: null,
    psbtBytes: null,
    notes,
  };
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  return Uint8Array.from(bytes);
}

export function formatVsize(weight: number): string {
  const whole = Math.floor(weight / 4);
  const remainder = weight % 4;
  if (remainder === 0) return String(whole);
  if (remainder === 1) return `${whole}.25`;
  if (remainder === 2) return `${whole}.5`;
  return `${whole}.75`;
}

export function estimateWeight(inputKinds: readonly InputKind[], output: OutputType): number {
  let nonWitness = 4 + 1 + 1 + 4;
  let witness = 0;
  for (const kind of inputKinds) {
    nonWitness += INPUT_WEIGHT[kind].nonWitness;
    witness += INPUT_WEIGHT[kind].witness;
  }
  nonWitness += OUTPUT_BYTES[output];
  if (witness > 0) witness += 2;
  return nonWitness * 4 + witness;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function parseFeeRate(text: string): { ok: true; num: bigint; den: bigint; label: string } | { ok: false; error: string } {
  const label = text.trim();
  if (!label) return { ok: false, error: "Enter a fee rate in satoshis per virtual byte. This page does not choose one." };
  if (label.startsWith("-")) return { ok: false, error: "The fee rate is negative. No PSBT was written." };
  if (!/^\d+(\.\d+)?$/.test(label)) {
    return { ok: false, error: "The fee rate must be a number of satoshis per virtual byte, such as 1 or 1.5. No PSBT was written." };
  }
  const [whole, frac = ""] = label.split(".");
  if (frac.length > 3) return { ok: false, error: "Use at most three decimal places. The fee is still a whole number of satoshis. No PSBT was written." };
  if (whole.length > 8) return { ok: false, error: "That fee rate is too large. No PSBT was written." };
  const den = 10n ** BigInt(frac.length || 0);
  const num = BigInt(whole) * den + (frac ? BigInt(frac) : 0n);
  return { ok: true, num, den, label };
}

export function quoteFee(
  weight: number,
  feeRate: string,
  inputSats: bigint,
  dustSats: bigint,
): { ok: true; feeSats: bigint; destinationSats: bigint; changeSats: 0n } | { ok: false; error: string; feeSats: bigint | null; destinationSats: bigint | null } {
  const rate = parseFeeRate(feeRate);
  if (!rate.ok) return { ok: false, error: rate.error, feeSats: null, destinationSats: null };
  const feeSats = ceilDiv(BigInt(weight) * rate.num, 4n * rate.den);
  const destinationSats = inputSats - feeSats;
  if (destinationSats < 0n) {
    return {
      ok: false,
      error: `The fee is ${feeSats.toString()} sats and the inputs sum to ${inputSats.toString()} sats, so the destination would receive a negative amount. No PSBT was written.`,
      feeSats,
      destinationSats,
    };
  }
  if (destinationSats < dustSats) {
    return {
      ok: false,
      error: `The destination would receive ${destinationSats.toString()} sats. That is below the dust limit of ${dustSats.toString()} sats for this output type. The limit uses Bitcoin Core's default dust relay rate of 3 sat/vB, applied on this page. It was not fetched. No PSBT was written.`,
      feeSats,
      destinationSats,
    };
  }
  return { ok: true, feeSats, destinationSats, changeSats: 0n };
}

function scriptKind(script: Uint8Array): OutputType | "p2pk" | null {
  if (script.length === 25 && script[0] === 0x76 && script[1] === 0xa9 && script[2] === 0x14 && script[23] === 0x88 && script[24] === 0xac) return "p2pkh";
  if (script.length === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87) return "p2sh";
  if (script.length === 22 && script[0] === 0x00 && script[1] === 0x14) return "p2wpkh";
  if (script.length === 34 && script[0] === 0x00 && script[1] === 0x20) return "p2wsh";
  if (script.length === 34 && script[0] === 0x51 && script[1] === 0x20) return "p2tr";
  if ((script.length === 35 && script[0] === 0x21 && script[34] === 0xac) || (script.length === 67 && script[0] === 0x41 && script[66] === 0xac)) return "p2pk";
  return null;
}

function parseScriptHex(text: string | null): Uint8Array | null {
  if (!text) return null;
  const compact = text.replace(/\s+/g, "");
  if (!compact || compact.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(compact)) return null;
  return hexToBytes(compact);
}

function parseOutpoint(text: string | null): { txid: string; vout: number } | null {
  if (!text) return null;
  const splitAt = text.indexOf(":");
  if (splitAt < 0) return null;
  const txid = text.slice(0, splitAt).toLowerCase();
  const voutText = text.slice(splitAt + 1);
  if (!/^[0-9a-f]{64}$/.test(txid) || !/^\d+$/.test(voutText)) return null;
  const vout = Number(voutText);
  if (!Number.isSafeInteger(vout) || vout < 0 || vout > 0xffffffff) return null;
  return { txid, vout };
}

function asNetwork(value: string | null): BitcoinNetwork | null {
  if (value === "mainnet" || value === "testnet" || value === "regtest") return value;
  return null;
}

function refuseDestinationSecrets(text: string): string | null {
  if (/[xyztuv]p(?:ub|rv)/i.test(text)) {
    return "An extended public or private key was in the destination. It was not derived, not looked up, and not displayed. No PSBT was written.";
  }
  const refused = secretRefusal(text);
  if (refused) return `${refused} No PSBT was written.`;
  if (/^(addr|raw|pkh|pk|sh|wsh|wpkh|tr|combo|multi|sortedmulti|musig|thresh)\s*\(/i.test(text.trim())) {
    return "A descriptor was not parsed and is not displayed. No PSBT was written.";
  }
  const words = text.trim().split(/\s+/);
  if ((words.length === 12 || words.length === 24) && words.every((word) => /^[a-zA-Z]+$/.test(word))) {
    return "A seed phrase was not accepted and is not displayed. No PSBT was written.";
  }
  return null;
}

function witnessProgram(address: string): { hrp: string; version: number; programLength: number } | null {
  const trimmed = address.trim();
  if (trimmed.toLowerCase() !== trimmed && trimmed.toUpperCase() !== trimmed) return null;
  const lower = trimmed.toLowerCase();
  try {
    const decoded = bech32m.decodeUnsafe(lower, 90) || bech32.decodeUnsafe(lower, 90);
    if (!decoded || decoded.words.length < 1) return null;
    const version = decoded.words[0];
    if (version === undefined || version > 16) return null;
    const program = bech32.fromWordsUnsafe(decoded.words.slice(1));
    if (!program) return null;
    const hrp = decoded.prefix.toLowerCase();
    if (hrp !== "bc" && hrp !== "tb" && hrp !== "bcrt") return null;
    return { hrp, version, programLength: program.length };
  } catch {
    return null;
  }
}

function p2mrError(): string {
  return "This destination is not an active output type. A 32-byte witness version 2 program is a hypothetical Pay-to-Merkle-Root address. BIP-360 is a Draft. [HYP] It is not accepted. No PSBT was written.";
}

function inactiveWitnessError(info: { version: number; programLength: number } | null): string | null {
  if (!info) return null;
  if (info.version === 2 && info.programLength === 32) return p2mrError();
  if (info.version > 1 || (info.version === 1 && info.programLength !== 32) || (info.version === 0 && info.programLength !== 20 && info.programLength !== 32)) {
    return "This destination is not an active output type. Active types are P2PKH, P2SH, P2WPKH, P2WSH, and P2TR. No PSBT was written.";
  }
  return null;
}

function decodeOn(address: string, network: BitcoinNetwork): Destination | null {
  const params = NETWORKS.find((item) => item.name === network)?.params;
  if (!params) return null;
  try {
    const decoded = Address(params).decode(address);
    const type = ACTIVE_TYPE[decoded.type];
    if (!type) return null;
    const script = copyBytes(OutScript.encode(decoded));
    return { address, network, type, script, scriptHex: bytesToHex(script), dustSats: DUST_SATS[type] };
  } catch {
    return null;
  }
}

export function readDestination(address: string, expected: BitcoinNetwork | null): { ok: true; destination: Destination } | { ok: false; error: string } {
  const trimmed = address.trim();
  if (!trimmed) return { ok: false, error: "Paste the destination address from your signing wallet. This page does not create one." };
  if (trimmed.includes("\n") || trimmed.includes(",")) return { ok: false, error: "Paste one destination address. No PSBT was written." };
  const secret = refuseDestinationSecrets(trimmed);
  if (secret) return { ok: false, error: secret };
  const witness = witnessProgram(trimmed);
  const inactive = inactiveWitnessError(witness);
  if (inactive) return { ok: false, error: inactive };
  if (expected) {
    const matched = decodeOn(trimmed, expected);
    if (matched) return { ok: true, destination: matched };
    const elsewhere = NETWORKS.map((item) => decodeOn(trimmed, item.name)).filter((item): item is Destination => item !== null);
    const other = elsewhere.find((item) => item.network !== expected) ?? elsewhere[0];
    if (other && other.network !== expected) {
      const sameVersionByte = expected !== "mainnet" && other.network !== "mainnet" && other.type !== "p2wpkh" && other.type !== "p2wsh" && other.type !== "p2tr";
      if (sameVersionByte && (expected === "testnet" || expected === "regtest") && (other.network === "testnet" || other.network === "regtest")) {
        return { ok: true, destination: { ...other, network: expected } };
      }
      return {
        ok: false,
        error: `This address is valid for ${other.network}. The selected coins are ${expected}. No PSBT was written.`,
      };
    }
    return { ok: false, error: "The destination address checksum does not match, or the address is not an active output type. No PSBT was written." };
  }
  for (const item of NETWORKS) {
    if (item.name === "regtest" && witness?.hrp !== "bcrt") continue;
    const decoded = decodeOn(trimmed, item.name);
    if (decoded) return { ok: true, destination: decoded };
  }
  return { ok: false, error: "The destination address checksum does not match, or the address is not an active output type. No PSBT was written." };
}

function readPrevious(rawTxHex: string): { ok: true; previous: PreviousTx | null } | { ok: false; error: string } {
  const compact = rawTxHex.replace(/\s+/g, "");
  if (!compact) return { ok: true, previous: null };
  if (!/^[0-9a-fA-F]+$/.test(compact) || compact.length % 2 !== 0) {
    return { ok: false, error: "The raw transaction hex did not parse, so no PSBT was written." };
  }
  try {
    const raw = hexToBytes(compact);
    const parsed = Transaction.fromRaw(raw, {
      allowUnknownInputs: true,
      allowUnknownOutputs: true,
      allowUnknownVersion: true,
      disableScriptCheck: true,
    });
    const outputs: PreviousTx["outputs"] = [];
    for (let index = 0; index < parsed.outputsLength; index += 1) {
      const output = parsed.getOutput(index);
      if (output.amount === undefined || output.script === undefined) throw new Error("output is missing");
      outputs.push({ amount: BigInt(output.amount), script: Uint8Array.from(output.script) });
    }
    return { ok: true, previous: { raw, txid: parsed.id, outputs } };
  } catch {
    return { ok: false, error: "The raw transaction hex did not parse, so no PSBT was written." };
  }
}

function prepareCoin(coin: SpendCoin, previous: PreviousTx | null): { ok: true; prepared: Prepared } | { ok: false; reason: string } {
  const outpoint = parseOutpoint(coin.outpoint);
  if (!outpoint) return { ok: false, reason: "This coin has no outpoint, so it cannot be an input. It was left out." };
  const script = parseScriptHex(coin.scriptHex);
  if (!script) return { ok: false, reason: "This coin's script is unknown, not checked. It was left out of the PSBT and was not treated as zero." };
  if (coin.amountSats === null) {
    return { ok: false, reason: "This coin's value is unknown, not checked. It was left out of the PSBT and was not treated as zero." };
  }
  if (coin.amountSats < 0n || coin.amountSats > MAX_MONEY) {
    return { ok: false, reason: "This coin's amount is not a spendable satoshi total. It was left out." };
  }
  const kind = scriptKind(script);
  if (kind === "p2sh" || kind === "p2wsh") {
    return {
      ok: false,
      reason: "The redeem script or witness script was not supplied, and this page does not parse one, so the signed size is unknown. This input was left out.",
    };
  }
  if (kind !== "p2pkh" && kind !== "p2pk" && kind !== "p2wpkh" && kind !== "p2tr") {
    return { ok: false, reason: "This script is not a spend this page can size. It was left out." };
  }
  const segwit = kind === "p2wpkh" || kind === "p2tr";
  let nonWitness: Uint8Array | null = null;
  if (previous && previous.txid === outpoint.txid) {
    const spent = previous.outputs[outpoint.vout];
    if (!spent) return { ok: false, reason: "The previous transaction does not have this output index. This input was left out." };
    if (!sameBytes(spent.script, script)) {
      return { ok: false, reason: "The previous transaction's script does not match this coin. This input was left out." };
    }
    if (spent.amount !== coin.amountSats) {
      return { ok: false, reason: "The previous transaction's output amount does not match the amount on this coin. This input was left out. Neither value was treated as zero." };
    }
    nonWitness = previous.raw;
  }
  if (!segwit && !nonWitness) {
    const why = previous
      ? "This input is not segwit. A signer needs the full previous transaction (non_witness_utxo). The raw transaction on this page is not that previous transaction, so this input was left out."
      : "This input is not segwit. A signer needs the full previous transaction (non_witness_utxo). Paste that transaction's raw hex, or leave this coin unchecked. This input was left out.";
    return { ok: false, reason: why };
  }
  return {
    ok: true,
    prepared: {
      coin,
      txid: outpoint.txid,
      vout: outpoint.vout,
      amountSats: coin.amountSats,
      script,
      scriptHex: bytesToHex(script),
      kind,
      network: asNetwork(coin.network),
      nonWitness,
    },
  };
}

export function eligibilityByKey(coins: readonly SpendCoin[], rawTxHex: string): Record<string, { eligible: boolean; reason: string | null }> {
  const previous = readPrevious(rawTxHex);
  const result: Record<string, { eligible: boolean; reason: string | null }> = {};
  for (const coin of coins) {
    if (!previous.ok) {
      const script = parseScriptHex(coin.scriptHex);
      const kind = script ? scriptKind(script) : null;
      const segwit = kind === "p2wpkh" || kind === "p2tr";
      result[coin.key] = segwit
        ? { eligible: true, reason: null }
        : { eligible: false, reason: previous.error };
      continue;
    }
    const prepared = prepareCoin(coin, previous.previous);
    result[coin.key] = prepared.ok ? { eligible: true, reason: null } : { eligible: false, reason: prepared.reason };
  }
  return result;
}

export function defaultSpendKeys(coins: readonly SpendCoin[], rawTxHex: string): string[] {
  const marks = eligibilityByKey(coins, rawTxHex);
  return coins.filter((coin) => marks[coin.key]?.eligible).map((coin) => coin.key);
}

function planNotes(destination: Destination, included: IncludedInput[], feeLabel: string): string[] {
  const notes = [
    "Watch-only. This PSBT is unsigned BIP-174 version 0. Sign it in your own wallet and check the destination there. This page does not broadcast.",
    `Fee rate: ${feeLabel} sat/vB, entered here. Nothing was fetched, and no rate was chosen for you.`,
    "The size estimates a standard signature: 72 bytes for a legacy or P2WPKH signature, and a 64-byte key-path signature for P2TR. A Taproot script-path spend is larger than this estimate.",
    "Change: 0 sats. No change output is created. This page does not create an address. The destination receives every satoshi that is not the fee.",
    `Dust is checked locally at Bitcoin Core's default of ${DUST_RELAY_SAT_PER_VB.toString()} sat/vB. The limit for this output is ${destination.dustSats.toString()} sats. It was not fetched.`,
    FRESH_ADDRESS,
    "Spending a hash-locked input reveals its public key while the transaction waits to be mined. Moving the coins does not remove that short exposure.",
  ];
  if (destination.type === "p2tr") notes.push(P2TR_DESTINATION);
  if (included.length > 1) notes.push("One transaction links these inputs. That is a privacy cost.");
  if (included.some((input) => input.kind === "p2tr")) {
    notes.push("A P2TR input is sized as a key-path spend. The tweaked key is already in that output (Tool 01 rule R3).");
  }
  return notes;
}

function serializePlan(inputs: Prepared[], destination: Destination, amount: bigint): Uint8Array {
  const tx = new Transaction({ version: 2, lockTime: 0, PSBTVersion: 0 });
  const ordered = [...inputs].sort((left, right) => left.txid.localeCompare(right.txid) || left.vout - right.vout);
  for (const input of ordered) {
    const segwit = input.kind === "p2wpkh" || input.kind === "p2tr";
    tx.addInput({
      txid: input.txid,
      index: input.vout,
      sequence: 0xffffffff,
      ...(segwit ? { witnessUtxo: { amount: input.amountSats, script: input.script } } : {}),
      ...(input.nonWitness ? { nonWitnessUtxo: input.nonWitness } : {}),
    });
  }
  tx.addOutput({ script: destination.script, amount });
  return tx.toPSBT(0);
}

export function buildUnsignedPlan(input: {
  coins: readonly SpendCoin[];
  rawTxHex: string;
  destination: string;
  feeRate: string;
  selectedKeys: readonly string[];
}): UnsignedPlan {
  const selected = new Set(input.selectedKeys);
  const chosen = input.coins.filter((coin) => selected.has(coin.key));
  const destinationText = input.destination.trim();
  const feeText = input.feeRate.trim();
  if (destinationText) {
    const secret = refuseDestinationSecrets(destinationText);
    if (secret) return emptyPlan("refused", secret);
  }
  if (feeText) {
    const rate = parseFeeRate(feeText);
    if (!rate.ok) return emptyPlan("refused", rate.error);
  }
  if (!destinationText || !feeText) {
    return emptyPlan("waiting", null, [
      "Paste one destination address from your signing wallet, and enter a fee rate in sat/vB. This page does not create an address and does not choose a fee.",
    ]);
  }
  if (chosen.length === 0) return emptyPlan("refused", "Select at least one coin. No PSBT was written.");
  const previous = readPrevious(input.rawTxHex);
  if (!previous.ok) return emptyPlan("refused", previous.error);
  const networks = new Set(chosen.map((coin) => asNetwork(coin.network)).filter((network): network is BitcoinNetwork => network !== null));
  if (networks.size > 1) {
    return emptyPlan("refused", "The selected coins are not all on the same network, so one destination cannot match them. Uncheck a network and try again. No PSBT was written.");
  }
  const expected = networks.values().next().value ?? null;
  const decoded = readDestination(destinationText, expected);
  if (!decoded.ok) return emptyPlan("refused", decoded.error);
  const included: Prepared[] = [];
  const excluded: ExcludedInput[] = [];
  const seen = new Set<string>();
  for (const coin of chosen) {
    const prepared = prepareCoin(coin, previous.previous);
    if (!prepared.ok) {
      excluded.push({ key: coin.key, outpoint: coin.outpoint, reason: prepared.reason });
      continue;
    }
    const id = `${prepared.prepared.txid}:${prepared.prepared.vout}`;
    if (seen.has(id)) {
      excluded.push({ key: coin.key, outpoint: coin.outpoint, reason: "This outpoint is already an input. The duplicate was left out." });
      continue;
    }
    seen.add(id);
    included.push(prepared.prepared);
  }
  if (included.length === 0) {
    return {
      ...emptyPlan("refused", "No selected coin could be included. Nothing was treated as zero. No PSBT was written."),
      destination: decoded.destination,
      excluded,
    };
  }
  if (included.length > MAX_INPUTS) return emptyPlan("refused", "Too many inputs for this page. No PSBT was written.");
  included.sort((left, right) => left.txid.localeCompare(right.txid) || left.vout - right.vout);
  const inputSats = included.reduce((sum, item) => sum + item.amountSats, 0n);
  if (inputSats > MAX_MONEY) return emptyPlan("refused", "The inputs sum to more than 21,000,000 BTC. No PSBT was written.");
  const weight = estimateWeight(included.map((item) => item.kind), decoded.destination.type);
  const quote = quoteFee(weight, feeText, inputSats, decoded.destination.dustSats);
  const includedView: IncludedInput[] = included.map((item) => ({
    key: item.coin.key,
    outpoint: `${item.txid}:${item.vout}`,
    txid: item.txid,
    vout: item.vout,
    amountSats: item.amountSats,
    scriptHex: item.scriptHex,
    kind: item.kind,
    witnessUtxo: item.kind === "p2wpkh" || item.kind === "p2tr",
    nonWitnessUtxo: item.nonWitness !== null,
  }));
  if (!quote.ok) {
    return {
      ...emptyPlan("refused", quote.error),
      destination: decoded.destination,
      included: includedView,
      excluded,
      inputSats,
      weight,
      vsizeText: formatVsize(weight),
      feeSats: quote.feeSats,
      destinationSats: quote.destinationSats,
      changeSats: null,
      dustSats: decoded.destination.dustSats,
    };
  }
  let psbtBytes: Uint8Array;
  try {
    psbtBytes = serializePlan(included, decoded.destination, quote.destinationSats);
  } catch {
    return emptyPlan("refused", "The unsigned PSBT could not be serialized. No file was written.");
  }
  return {
    status: "ready",
    error: null,
    destination: decoded.destination,
    included: includedView,
    excluded,
    inputSats,
    weight,
    vsizeText: formatVsize(weight),
    feeSats: quote.feeSats,
    destinationSats: quote.destinationSats,
    changeSats: quote.changeSats,
    dustSats: decoded.destination.dustSats,
    psbtBase64: base64.encode(psbtBytes),
    psbtBytes,
    notes: planNotes(decoded.destination, includedView, feeText),
  };
}
