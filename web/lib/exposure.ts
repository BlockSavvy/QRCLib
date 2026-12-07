import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { decodeSegwitAddress } from "./btc";
import { equalBytes } from "./pq";
import { fromHex, inspectTransaction, toHex, type TxOut } from "./psbt";

export const CHAIN_UNKNOWN = "unknown, not checked";
export const CHAIN_REVEALED = "revealed in the supplied transaction";
export const CHAIN_NA = "not applicable";

const MAX_MONEY = 21_000_000 * 100_000_000;
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const HRP_NETWORK: Record<string, string> = { bc: "mainnet", tb: "testnet", bcrt: "regtest" };
const BASE58_P2PKH: Record<number, string> = { 0x00: "mainnet", 0x6f: "testnet" };
const BASE58_P2SH: Record<number, string> = { 0x05: "mainnet", 0xc4: "testnet" };
const WIF_VERSIONS = new Set([0x80, 0xef]);
const EXT_KEY = /(?<![a-z0-9])([xyztuv]p(?:ub|rv))[1-9A-HJ-NP-Za-km-z]{20,}/i;
const HASH_KINDS = new Set(["p2pkh", "p2wpkh", "p2sh", "p2wsh"]);

export type ExposureRule = { id: string; score: number; title: string; text: string };

export const EXPOSURE_RULES: ExposureRule[] = [
  {
    id: "R1",
    score: 100,
    title: "P2PK, key in the script",
    text: "Score 100. Pay-to-pubkey. The secp256k1 public key is in the scriptPubKey, so it is exposed now. This original output type has no BIP number. Spend history beyond what you pasted is unknown, not checked.",
  },
  {
    id: "R2",
    score: 100,
    title: "Bare multisig, keys in the script",
    text: "Score 100. Bare multisig. Every listed public key is in the scriptPubKey, so those keys are exposed now. Spend history beyond what you pasted is unknown, not checked.",
  },
  {
    id: "R3",
    score: 80,
    title: "P2TR tweaked output key",
    text: "Score 80. Pay-to-taproot (BIP-341). The scriptPubKey contains the tweaked output key. That key is enough for a key-path Schnorr spend (BIP-340). A script tree, if there is one, is not visible here. Whether this output has been spent on chain is unknown, not checked.",
  },
  {
    id: "R4",
    score: 70,
    title: "Key revealed in the supplied transaction",
    text: "Score 70. A transaction you supplied reveals the public key, or a script that contains it, for this hash. Only that transaction was read. The rest of the chain was not checked.",
  },
  {
    id: "R5",
    score: 40,
    title: "Same hash more than once in this paste",
    text: "Score 40. The same hash-locked script appears more than once in this paste, and no reveal was supplied. The key is not in the script. Spending any one copy would expose the others. Whether any copy was already spent or reused on chain is unknown, not checked.",
  },
  {
    id: "R6",
    score: 20,
    title: "Hash only, history not checked",
    text: "Score 20. P2PKH, P2WPKH, P2SH, or P2WSH. The output publishes a hash, not a public key. The key stays hidden until a spend reveals it. Address reuse would make that reveal count for every copy of the hash. Whether that has already happened on chain is unknown, not checked.",
  },
  {
    id: "R7",
    score: 0,
    title: "No spendable key",
    text: "Score 0. OP_RETURN, including OP_FALSE OP_RETURN. The output is not a spendable public key. Nothing was looked up.",
  },
];

const RULE_BY_ID = Object.fromEntries(EXPOSURE_RULES.map((rule) => [rule.id, rule]));

export type ExposureItem = {
  source: string;
  index: number;
  label: string;
  kind: string;
  score: number | null;
  ruleId: string | null;
  reason: string;
  chainStatus: string;
  citations: string[];
  scriptHex: string | null;
  network: string | null;
  reuseCount: number;
  valueSats: number | null;
  outpoint: string | null;
};

export type ExposureReport = {
  items: ExposureItem[];
  setScore: number | null;
  setRuleId: string | null;
  txError: string | null;
  ignoredReveals: boolean;
};

type Draft = {
  source: string;
  index: number;
  label: string;
  kind: string;
  script: Uint8Array | null;
  network: string | null;
  citations: string[];
  typeReason: string;
  valueSats: number | null;
  outpoint: string | null;
  refused: boolean;
};

type Reveals = { pubkeyH160: Set<string>; witnessSha256: Set<string>; redeemH160: Set<string> };

function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

function isHex(text: string): boolean {
  return text.length > 0 && text.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(text);
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r\n|\n|\r/);
  if (lines[lines.length - 1] === "" && /[\r\n]$/.test(text)) lines.pop();
  return lines;
}

function b58decode(text: string): Uint8Array {
  if (!text || [...text].some((char) => !ALPHABET.includes(char))) throw new Error("not base58");
  let number = 0n;
  for (const char of text) number = number * 58n + BigInt(ALPHABET.indexOf(char));
  let pad = 0;
  for (const char of text) {
    if (char === "1") pad += 1;
    else break;
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const body = number === 0n ? new Uint8Array() : fromHex(hex);
  const out = new Uint8Array(pad + body.length);
  out.set(body, pad);
  return out;
}

function b58check(text: string): Uint8Array {
  const raw = b58decode(text);
  if (raw.length < 5) throw new Error("base58 payload is too short");
  const body = raw.subarray(0, -4);
  const checksum = raw.subarray(-4);
  const digest = sha256(sha256(body)).subarray(0, 4);
  if (!equalBytes(digest, checksum)) throw new Error("base58 checksum does not match");
  return body.slice();
}

function isPubkey(data: Uint8Array): boolean {
  const compressed = data.length === 33 && (data[0] === 2 || data[0] === 3);
  const uncompressed = data.length === 65 && data[0] === 4;
  if (!compressed && !uncompressed) return false;
  try {
    secp256k1.Point.fromHex(toHex(data));
    return true;
  } catch {
    return false;
  }
}

function wifIn(text: string): boolean {
  const tokens = text.match(/[1-9A-HJ-NP-Za-km-z]{26,}/g) ?? [];
  for (const token of tokens) {
    try {
      const payload = b58check(token);
      if (WIF_VERSIONS.has(payload[0]) && (payload.length === 33 || payload.length === 34)) return true;
    } catch {
      continue;
    }
  }
  return false;
}

function dataPushes(script: Uint8Array): Uint8Array[] {
  const pushes: Uint8Array[] = [];
  let index = 0;
  while (index < script.length) {
    const opcode = script[index];
    index += 1;
    let length: number | null = null;
    if (opcode === 0) continue;
    if (opcode >= 1 && opcode <= 75) length = opcode;
    else if (opcode === 0x4c && index < script.length) {
      length = script[index];
      index += 1;
    } else if (opcode === 0x4d && index + 2 <= script.length) {
      length = script[index] + (script[index + 1] << 8);
      index += 2;
    } else if (opcode === 0x4e && index + 4 <= script.length) {
      length = script[index] + (script[index + 1] << 8) + (script[index + 2] << 16) + script[index + 3] * 0x1000000;
      index += 4;
    }
    if (length === null) continue;
    if (length < 0 || index + length > script.length) break;
    pushes.push(script.slice(index, index + length));
    index += length;
  }
  return pushes;
}

function p2pkKey(script: Uint8Array): Uint8Array | null {
  if (script.length === 35 && script[0] === 0x21 && script[34] === 0xac && isPubkey(script.subarray(1, 34))) return script.slice(1, 34);
  if (script.length === 67 && script[0] === 0x41 && script[66] === 0xac && isPubkey(script.subarray(1, 66))) return script.slice(1, 66);
  return null;
}

function bareMultisig(script: Uint8Array): [number, number] | null {
  if (script.length < 4 || script[script.length - 1] !== 0xae || script[0] < 0x51 || script[0] > 0x60) return null;
  const required = script[0] - 0x50;
  let index = 1;
  let count = 0;
  while (index < script.length - 1) {
    const push = script[index];
    const keyLen = push === 0x21 ? 33 : push === 0x41 ? 65 : 0;
    if (!keyLen) break;
    if (index + 1 + keyLen >= script.length) return null;
    if (!isPubkey(script.subarray(index + 1, index + 1 + keyLen))) return null;
    count += 1;
    index += 1 + keyLen;
  }
  if (index !== script.length - 2) return null;
  const nByte = script[index];
  if (nByte < 0x51 || nByte > 0x60) return null;
  const total = nByte - 0x50;
  if (!(required >= 1 && required <= total && total === count && count <= 16)) return null;
  return [required, total];
}

function blobHasPubkey(blob: Uint8Array): boolean {
  if (isPubkey(blob)) return true;
  if (p2pkKey(blob) || bareMultisig(blob)) return true;
  return dataPushes(blob).some((push) => isPubkey(push));
}

function witnessProgram(script: Uint8Array): { version: number; program: Uint8Array } | null {
  if (script.length < 4 || script.length > 42) return null;
  const versionByte = script[0];
  let version: number;
  if (versionByte === 0x00) version = 0;
  else if (versionByte >= 0x51 && versionByte <= 0x60) version = versionByte - 0x50;
  else return null;
  if (script[1] !== script.length - 2) return null;
  const program = script.slice(2);
  if (program.length < 2 || program.length > 40) return null;
  return { version, program };
}

function classifyScript(script: Uint8Array, fromAddress: boolean, network: string | null): { kind: string; typeReason: string; citations: string[] } {
  if (script[0] === 0x6a || (script.length >= 2 && script[0] === 0x00 && script[1] === 0x6a)) {
    return {
      kind: "op_return",
      typeReason: "This script begins with OP_RETURN, so it is not a spendable public key.",
      citations: ["OP_RETURN aborts evaluation. This is consensus, not a BIP."],
    };
  }
  if (script.length === 25 && script[0] === 0x76 && script[1] === 0xa9 && script[2] === 0x14 && script[23] === 0x88 && script[24] === 0xac) {
    const citations = ["Bitcoin script: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG."];
    if (fromAddress) citations.unshift(`Base58Check version ${network === "mainnet" ? "0x00" : "0x6f"}.`);
    return { kind: "p2pkh", typeReason: "This is pay-to-pubkey-hash. The output commits to HASH160 of the public key.", citations };
  }
  if (script.length === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87) {
    const citations = ["BIP-16."];
    if (fromAddress) citations.unshift(`Base58Check version ${network === "mainnet" ? "0x05" : "0xc4"}.`);
    return { kind: "p2sh", typeReason: "This is pay-to-script-hash (BIP-16). The redeem script is not in the output.", citations };
  }
  if (script.length === 22 && script[0] === 0x00 && script[1] === 0x14) {
    const citations = ["BIP-141."];
    if (fromAddress) citations.push("BIP-173.");
    return {
      kind: "p2wpkh",
      typeReason: "This is native pay-to-witness-pubkey-hash (BIP-141). The witness program is HASH160 of the compressed key.",
      citations,
    };
  }
  if (script.length === 34 && script[0] === 0x00 && script[1] === 0x20) {
    const citations = ["BIP-141."];
    if (fromAddress) citations.push("BIP-173.");
    return {
      kind: "p2wsh",
      typeReason: "This is native pay-to-witness-script-hash (BIP-141). The witness program is SHA256 of the witness script.",
      citations,
    };
  }
  if (script.length === 34 && script[0] === 0x51 && script[1] === 0x20) {
    return {
      kind: "p2tr",
      typeReason: "This is pay-to-taproot (BIP-341). The 32-byte tweaked output key is in the scriptPubKey.",
      citations: fromAddress ? ["BIP-341.", "BIP-350.", "BIP-340."] : ["BIP-341.", "BIP-340."],
    };
  }
  const key = p2pkKey(script);
  if (key) {
    const shape = key.length === 33 ? "compressed" : "uncompressed";
    return {
      kind: "p2pk",
      typeReason: `This is pay-to-pubkey. The ${shape} secp256k1 public key is in the scriptPubKey.`,
      citations: ["Bitcoin script: PUSH <pubkey> OP_CHECKSIG. The key is not hashed. No BIP number."],
    };
  }
  const multi = bareMultisig(script);
  if (multi) {
    return {
      kind: "bare-multisig",
      typeReason: `This is bare ${multi[0]}-of-${multi[1]} multisig. All ${multi[1]} public keys are in the scriptPubKey.`,
      citations: ["Bitcoin script: OP_m <pubkeys> OP_n OP_CHECKMULTISIG. The keys are not hashed."],
    };
  }
  const program = witnessProgram(script);
  if (program) {
    let detail: string;
    if (program.version === 1) {
      detail = `Witness version 1 with a ${program.program.length}-byte program. BIP-341 taproot is only the 32-byte program, so this was not scored as taproot. The program bytes were not treated as a public key.`;
    } else if (program.version === 0) {
      detail = `Witness version 0 with a ${program.program.length}-byte program. BIP-141 scores only the 20-byte and 32-byte programs. This one was not treated as a public key.`;
    } else {
      detail = `Witness version ${program.version} with a ${program.program.length}-byte program (BIP-141). No consensus meaning is assigned here. The program bytes were not treated as a public key.`;
    }
    return { kind: `witness-v${program.version}`, typeReason: detail, citations: ["BIP-141.", "BIP-341 only for a 32-byte version-1 program."] };
  }
  if ((script.length === 33 || script.length === 65) && isPubkey(script)) {
    return {
      kind: "bare-pubkey",
      typeReason:
        "This is a public key with no script opcodes. It is not an output script, so it was not scored as an on-chain output. The bytes you pasted are a public key, not a private key.",
      citations: ["A scriptPubKey would wrap this key in opcodes. This paste has only the key."],
    };
  }
  return {
    kind: "unknown",
    typeReason: "This hex is not a script type this tool recognizes. No score was assigned. It was not treated as safe.",
    citations: ["No matching standard script."],
  };
}

function scriptFromWitnessAddress(address: string): { script: Uint8Array; network: string; label: string } {
  const decoded = decodeSegwitAddress(address);
  const network = HRP_NETWORK[decoded.hrp];
  if (!network) throw new Error(`the human-readable part '${decoded.hrp}' is not bc, tb, or bcrt`);
  const versionByte = decoded.version === 0 ? 0x00 : 0x50 + decoded.version;
  const script = new Uint8Array(2 + decoded.program.length);
  script[0] = versionByte;
  script[1] = decoded.program.length;
  script.set(decoded.program, 2);
  return { script, network, label: address };
}

function scriptFromAddress(address: string): { script: Uint8Array; network: string; label: string } {
  const lowered = address.toLowerCase();
  if (lowered.startsWith("bc1") || lowered.startsWith("tb1") || lowered.startsWith("bcrt1")) return scriptFromWitnessAddress(address);
  let payload: Uint8Array;
  try {
    payload = b58check(address);
  } catch {
    throw new Error("this line is not a Bitcoin address or a scriptPubKey hex string");
  }
  if (payload.length !== 21) throw new Error("this base58 string is not a 20-byte P2PKH or P2SH address");
  const version = payload[0];
  const hash = payload.subarray(1);
  if (version in BASE58_P2PKH) {
    const script = new Uint8Array(25);
    script.set([0x76, 0xa9, 0x14], 0);
    script.set(hash, 3);
    script.set([0x88, 0xac], 23);
    return { script, network: BASE58_P2PKH[version], label: address };
  }
  if (version in BASE58_P2SH) {
    const script = new Uint8Array(23);
    script.set([0xa9, 0x14], 0);
    script.set(hash, 2);
    script[22] = 0x87;
    return { script, network: BASE58_P2SH[version], label: address };
  }
  throw new Error("this base58 version is not P2PKH or P2SH on mainnet or testnet");
}

function parseSats(text: string): number {
  if (!/^\d+$/.test(text)) throw new Error("the value must be a whole number of satoshis");
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > MAX_MONEY) throw new Error("the value is above 21_000_000 BTC");
  return value;
}

function parseOutpoint(text: string): string {
  const splitAt = text.indexOf(":");
  if (splitAt < 0) throw new Error("an outpoint must look like <64 hex txid>:<vout>");
  const txid = text.slice(0, splitAt);
  const vout = text.slice(splitAt + 1);
  if (!isHex(txid) || txid.length !== 64 || !/^\d+$/.test(vout)) throw new Error("an outpoint must look like <64 hex txid>:<vout>");
  if (Number(vout) > 0xffffffff) throw new Error("an output index must fit in 32 bits");
  return `${txid.toLowerCase()}:${Number(vout)}`;
}

function draftFromScript(
  script: Uint8Array,
  source: string,
  index: number,
  label: string,
  network: string | null,
  fromAddress: boolean,
  valueSats: number | null,
  outpoint: string | null,
): Draft {
  const classified = classifyScript(script, fromAddress, network);
  let typeReason = classified.typeReason;
  if (network === "testnet" && fromAddress && (classified.kind === "p2pkh" || classified.kind === "p2sh")) {
    typeReason += " The version byte is the testnet one. Regtest uses that same byte, and this tool cannot tell them apart.";
  }
  return {
    source,
    index,
    label,
    kind: classified.kind,
    script,
    network,
    citations: classified.citations,
    typeReason,
    valueSats,
    outpoint,
    refused: false,
  };
}

function refusal(index: number, reason: string, label?: string): Draft {
  return {
    source: "line",
    index,
    label: label ?? `Line ${index}`,
    kind: "refused",
    script: null,
    network: null,
    citations: [],
    typeReason: reason,
    valueSats: null,
    outpoint: null,
    refused: true,
  };
}

function draftLine(lineNumber: number, line: string): Draft | null {
  const text = line.trim();
  if (!text || text.startsWith("#")) return null;
  if (EXT_KEY.test(text)) {
    return refusal(
      lineNumber,
      "An extended public or private key was on this line. It was not derived, not looked up, and not displayed. Paste addresses or scriptPubKeys. Chain status: unknown, not checked.",
    );
  }
  if (wifIn(text)) {
    return refusal(lineNumber, "A WIF private key was on this line. It was not accepted and it is not displayed. Chain status: unknown, not checked.");
  }
  const parts = text.split(/\s+/);
  const shown = text.length <= 120 ? text : `${text.slice(0, 117)}...`;
  try {
    if (parts.length === 1 && isHex(parts[0]) && parts[0].length === 64) {
      return refusal(
        lineNumber,
        "This line is 32 bytes of hex. That can be a private key or a txid. It was not used as a key, it was not looked up, and it is not displayed. Chain status: unknown, not checked.",
      );
    }
    if (parts.length === 1 && isHex(parts[0])) {
      const script = fromHex(parts[0]);
      return draftFromScript(script, "line", lineNumber, toHex(script), null, false, null, null);
    }
    if (parts.length === 1) {
      const decoded = scriptFromAddress(parts[0]);
      return draftFromScript(decoded.script, "line", lineNumber, decoded.label, decoded.network, true, null, null);
    }
    if (parts.length === 2 && /^\d+$/.test(parts[0]) && isHex(parts[1])) {
      const script = fromHex(parts[1]);
      return draftFromScript(script, "line", lineNumber, toHex(script), null, false, parseSats(parts[0]), null);
    }
    if (parts.length === 3 && isHex(parts[2])) {
      const script = fromHex(parts[2]);
      return draftFromScript(script, "line", lineNumber, toHex(script), null, false, parseSats(parts[1]), parseOutpoint(parts[0]));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "could not read this line";
    return refusal(lineNumber, `${message}. Chain status: unknown, not checked.`, shown);
  }
  return refusal(
    lineNumber,
    "This line is not an address, a scriptPubKey, or an output (<sats> <script hex>, or <txid>:<vout> <sats> <script hex>). Chain status: unknown, not checked.",
    shown,
  );
}

function nestedKeyExposed(script: Uint8Array, pubkeyH160: Set<string>): boolean {
  return script.length === 22 && script[0] === 0x00 && script[1] === 0x14 && pubkeyH160.has(toHex(script.subarray(2)));
}

function collectReveals(raw: Uint8Array): { outputs: TxOut[]; reveals: Reveals } {
  const inspected = inspectTransaction(raw);
  const pubkeyH160 = new Set<string>();
  const stacks: Array<{ scriptSig: Uint8Array; witness: Uint8Array[] }> = [];
  for (const item of inspected.inspected) {
    let witness = item.witness;
    if (witness.length >= 2 && witness[witness.length - 1][0] === 0x50) witness = witness.slice(0, -1);
    stacks.push({ scriptSig: item.scriptSig, witness });
    for (const push of dataPushes(item.scriptSig)) if (isPubkey(push)) pubkeyH160.add(toHex(hash160(push)));
    for (const element of witness) if (isPubkey(element)) pubkeyH160.add(toHex(hash160(element)));
  }
  const witnessSha256 = new Set<string>();
  const redeemH160 = new Set<string>();
  for (const stack of stacks) {
    if (stack.witness.length) {
      const last = stack.witness[stack.witness.length - 1];
      const p2wpkhShape = isPubkey(last) && stack.witness.length === 2;
      if (!p2wpkhShape && (blobHasPubkey(last) || nestedKeyExposed(last, pubkeyH160))) witnessSha256.add(toHex(sha256(last)));
    }
    const pushes = dataPushes(stack.scriptSig);
    if (pushes.length) {
      const redeem = pushes[pushes.length - 1];
      if (blobHasPubkey(redeem) || nestedKeyExposed(redeem, pubkeyH160)) redeemH160.add(toHex(hash160(redeem)));
    }
  }
  return { outputs: inspected.tx.outputs, reveals: { pubkeyH160, witnessSha256, redeemH160 } };
}

function revealed(draft: Draft, reveals: Reveals): boolean {
  const script = draft.script;
  if (!script) return false;
  if (draft.kind === "p2pkh" || draft.kind === "p2wpkh") {
    const program = draft.kind === "p2pkh" ? script.subarray(3, 23) : script.subarray(2);
    return reveals.pubkeyH160.has(toHex(program));
  }
  if (draft.kind === "p2wsh") return reveals.witnessSha256.has(toHex(script.subarray(2)));
  if (draft.kind === "p2sh") return reveals.redeemH160.has(toHex(script.subarray(2, 22)));
  return false;
}

function labelSentence(draft: Draft): string {
  const parts: string[] = [];
  if (draft.valueSats !== null && draft.source === "tx-output") {
    parts.push(`The value in the supplied transaction is ${draft.valueSats} sats. The chain was not asked to confirm it.`);
  } else if (draft.valueSats !== null) parts.push(`The pasted value is ${draft.valueSats} sats. That label was not looked up.`);
  if (draft.outpoint) parts.push(`The pasted outpoint is ${draft.outpoint}. That label was not looked up.`);
  if (draft.network) parts.push(`Address network: ${draft.network}.`);
  else if (draft.source === "line" && draft.kind !== "refused" && draft.kind !== "bare-pubkey") {
    parts.push("No network. A scriptPubKey does not carry bc or tb.");
  }
  return parts.join(" ");
}

function sameScript(left: Uint8Array | null, right: Uint8Array | null): boolean {
  return left !== null && right !== null && equalBytes(left, right);
}

function reuseCount(draft: Draft, drafts: Draft[]): number {
  if (!draft.script || !HASH_KINDS.has(draft.kind)) return 0;
  const same = drafts.filter((other) => HASH_KINDS.has(other.kind) && sameScript(other.script, draft.script));
  const networks = new Set(same.map((other) => other.network).filter((network): network is string => network !== null));
  if (networks.size <= 1) return same.length;
  const unlabeled = same.filter((other) => other.network === null);
  if (draft.network === null) {
    let best = 0;
    for (const network of networks) best = Math.max(best, unlabeled.length + same.filter((other) => other.network === network).length);
    return best;
  }
  return same.filter((other) => other.network === null || other.network === draft.network).length;
}

function collapse(reason: string): string {
  return reason.split(/\s+/).filter(Boolean).join(" ");
}

function finish(drafts: Draft[], reveals: Reveals | null, ignoredReveals: boolean): ExposureItem[] {
  return drafts.map((draft) => {
    const reuse = reuseCount(draft, drafts);
    const wasRevealed = Boolean(reveals && revealed(draft, reveals));
    const extra = labelSentence(draft);
    let ruleId: string | null = null;
    let score: number | null = null;
    let chain = CHAIN_UNKNOWN;
    let reason = draft.typeReason;
    const unscored = draft.refused || draft.kind === "unknown" || draft.kind === "bare-pubkey" || draft.kind.startsWith("witness-v");
    if (unscored) {
      if (extra) reason = `${reason} ${extra}`;
      if (!reason.includes(CHAIN_UNKNOWN)) reason = `${reason} Chain status: unknown, not checked.`;
    } else if (draft.kind === "op_return") {
      ruleId = "R7";
      score = 0;
      chain = CHAIN_NA;
      reason = `${draft.typeReason} ${RULE_BY_ID.R7.text}`;
    } else if (draft.kind === "p2pk") {
      ruleId = "R1";
      score = 100;
      reason = `${draft.typeReason} The key is exposed now. Whether the output has been spent on chain is unknown, not checked.`;
    } else if (draft.kind === "bare-multisig") {
      ruleId = "R2";
      score = 100;
      reason = `${draft.typeReason} Those keys are exposed now. Whether the output has been spent on chain is unknown, not checked.`;
    } else if (draft.kind === "p2tr") {
      ruleId = "R3";
      score = 80;
      reason = `${draft.typeReason} A key-path spend needs only this tweaked key. Whether the output has been spent on chain is unknown, not checked.`;
    } else if (wasRevealed) {
      ruleId = "R4";
      score = 70;
      chain = CHAIN_REVEALED;
      reason = `${draft.typeReason} The transaction you supplied reveals the key material for this hash. Only that transaction was read. The rest of the chain was not checked.`;
    } else if (reuse > 1) {
      ruleId = "R5";
      score = 40;
      reason = `${draft.typeReason} This same hash appears ${reuse} times in what you pasted. The public key is still not in the script. Spending any one copy would expose the others. Whether any copy was already spent on chain is unknown, not checked.`;
    } else {
      ruleId = "R6";
      score = 20;
      reason = `${draft.typeReason} The public key is not in this script. Whether this hash was reused or already spent on chain is unknown, not checked.`;
    }
    if (ignoredReveals && HASH_KINDS.has(draft.kind)) {
      reason += " ScriptSigs and witnesses from the supplied transaction were ignored in this check.";
    }
    if (extra && draft.kind !== "unknown" && draft.kind !== "bare-pubkey" && draft.kind !== "refused" && !draft.kind.startsWith("witness-v")) {
      reason = `${reason} ${extra}`;
    }
    return {
      source: draft.source,
      index: draft.index,
      label: draft.label,
      kind: draft.kind,
      score,
      ruleId,
      reason: collapse(reason),
      chainStatus: chain,
      citations: draft.citations,
      scriptHex: draft.script ? toHex(draft.script) : null,
      network: draft.network,
      reuseCount: reuse,
      valueSats: draft.valueSats,
      outpoint: draft.outpoint,
    };
  });
}

/** A reason when `text` is a private or extended key. The text is not included. */
export function secretRefusal(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes("\n")) return null;
  const report = classifyOutputs(trimmed);
  const reason = report.items[0]?.reason ?? "";
  if (reason.includes("WIF private key") || reason.includes("extended public or private key")) return reason;
  if (reason.includes("32 bytes of hex")) {
    return "This is 32 bytes of hex, not a PSBT. It was not used as a key and it is not displayed.";
  }
  return null;
}

export function classifyOutputs(text: string, rawTxHex: string | null = null, ignoreReveals = false): ExposureReport {
  const drafts: Draft[] = [];
  splitLines(text).forEach((line, index) => {
    const draft = draftLine(index + 1, line);
    if (draft) drafts.push(draft);
  });
  let txError: string | null = null;
  let reveals: Reveals | null = null;
  if (rawTxHex && rawTxHex.trim()) {
    const compactHex = rawTxHex.replace(/\s+/g, "");
    if (!isHex(compactHex)) {
      txError = "The transaction hex is not even-length hex, so no output from it was classified and no witness was read.";
    } else {
      try {
        const collected = collectReveals(fromHex(compactHex));
        reveals = collected.reveals;
        collected.outputs.forEach((output, index) => {
          drafts.push(draftFromScript(output.script, "tx-output", index, toHex(output.script), null, false, output.value, null));
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "truncated Bitcoin data";
        txError = `The transaction did not parse (${message}), so no output from it was classified and no witness was read.`;
      }
    }
  }
  const items = finish(drafts, ignoreReveals ? null : reveals, ignoreReveals && reveals !== null);
  const scored = items.filter((item) => item.score !== null);
  const setScore = scored.length ? Math.max(...scored.map((item) => item.score as number)) : null;
  const setRuleId = scored.find((item) => item.score === setScore)?.ruleId ?? null;
  return { items, setScore, setRuleId, txError, ignoredReveals: ignoreReveals };
}
