import { schnorr } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concat, equalBytes } from "./pq";
import { attestDigest, type BtcSigner, type DigestKind, type TxidAttestation } from "./btc";

const MAX_MONEY = 21_000_000 * 100_000_000;
const TAPROOT_HASH_TYPES = new Set([0x00, 0x01, 0x02, 0x03, 0x81, 0x82, 0x83]);
const SIGHASH_ALL = 0x01;
const SIGHASH_NONE = 0x02;
const SIGHASH_SINGLE = 0x03;
const SIGHASH_ANYONECANPAY = 0x80;
const PSBT_MAGIC = Uint8Array.of(0x70, 0x73, 0x62, 0x74, 0xff);

export type TxOut = { value: number; script: Uint8Array };
export type TxIn = {
  prevTxid: Uint8Array;
  prevVout: number;
  sequence: number;
  value: number;
  script: Uint8Array;
  utxoKnown: boolean;
};
export type BitcoinTx = { version: number; inputs: TxIn[]; outputs: TxOut[]; locktime: number };
export type InspectedInput = { scriptSig: Uint8Array; witness: Uint8Array[] };
export type PsbtInputMeta = {
  sighashType: number | null;
  tapInternalKey: Uint8Array | null;
  tapMerkleRoot: Uint8Array | null;
  hasScriptPath: boolean;
  redeemScript: Uint8Array | null;
  hasAnnex: boolean;
};
export type ParsedPsbt = { tx: BitcoinTx; inputs: PsbtInputMeta[] };

export type PreparedSighash = {
  digest: Uint8Array;
  kind: DigestKind;
  hashType: number;
  inputIndex: number;
};

class Reader {
  data: Uint8Array;
  i = 0;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  remaining(): number {
    return this.data.length - this.i;
  }

  take(n: number): Uint8Array {
    if (n < 0 || this.i + n > this.data.length) throw new Error("truncated Bitcoin data");
    const chunk = this.data.slice(this.i, this.i + n);
    this.i += n;
    return chunk;
  }

  u32(): number {
    const bytes = this.take(4);
    return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  }

  u64(): number {
    const bytes = this.take(8);
    const value = new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true);
    if (value > BigInt(MAX_MONEY)) throw new Error("value must be a satoshi amount from 0 through 21_000_000 BTC");
    return Number(value);
  }

  compact(): number {
    const first = this.take(1)[0];
    if (first < 0xfd) return first;
    if (first === 0xfd) {
      const bytes = this.take(2);
      return new DataView(bytes.buffer, bytes.byteOffset, 2).getUint16(0, true);
    }
    if (first === 0xfe) return this.u32();
    const wide = this.take(8);
    const value = new DataView(wide.buffer, wide.byteOffset, 8).getBigUint64(0, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("compact size is too large");
    return Number(value);
  }
}

export function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) throw new Error("expected even-length hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

function u64le(value: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(value), true);
  return out;
}

function compact(value: number): Uint8Array {
  if (value < 0xfd) return Uint8Array.of(value);
  if (value <= 0xffff) return concat(Uint8Array.of(0xfd), u32le(value).subarray(0, 2));
  if (value <= 0xffffffff) return concat(Uint8Array.of(0xfe), u32le(value));
  return concat(Uint8Array.of(0xff), u64le(value));
}

function serScript(script: Uint8Array): Uint8Array {
  return concat(compact(script.length), script);
}

function hash256(data: Uint8Array): Uint8Array {
  return sha256(sha256(data));
}

function tagged(tag: string, data: Uint8Array): Uint8Array {
  const out = schnorr.utils.taggedHash(tag, data);
  if (!(out instanceof Uint8Array)) throw new Error("tagged hash did not return bytes");
  return out;
}

function money(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_MONEY) {
    throw new Error("value must be a satoshi amount from 0 through 21_000_000 BTC");
  }
  return value;
}

export function isP2wpkhScript(script: Uint8Array): boolean {
  return script.length === 22 && script[0] === 0x00 && script[1] === 0x14;
}

export function isP2wshScript(script: Uint8Array): boolean {
  return script.length === 34 && script[0] === 0x00 && script[1] === 0x20;
}

export function isP2shScript(script: Uint8Array): boolean {
  return script.length === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87;
}

export function isP2trScript(script: Uint8Array): boolean {
  return script.length === 34 && script[0] === 0x51 && script[1] === 0x20;
}

export function p2wpkhScriptCode(script: Uint8Array): Uint8Array {
  if (!isP2wpkhScript(script)) throw new Error("expected a P2WPKH scriptPubKey");
  return concat(Uint8Array.of(0x76, 0xa9, 0x14), script.subarray(2), Uint8Array.of(0x88, 0xac));
}

function parseRawTx(data: Uint8Array, allowWitness: boolean): { tx: BitcoinTx; txid: Uint8Array; inspected: InspectedInput[] } {
  if (data.length > 4_000_000) throw new Error("transaction is larger than 4,000,000 bytes");
  const reader = new Reader(data);
  const version = reader.u32();
  let witness = false;
  if (reader.remaining() >= 2 && reader.data[reader.i] === 0 && reader.data[reader.i + 1] !== 0) {
    witness = true;
    if (!allowWitness) throw new Error("PSBT unsigned transaction must be legacy serialization without a witness");
    reader.take(2);
  }
  const nIn = reader.compact();
  if (nIn > 100_000) throw new Error("too many inputs");
  const inputs: TxIn[] = [];
  const inspected: InspectedInput[] = [];
  const legacyInputs: Uint8Array[] = [];
  for (let index = 0; index < nIn; index += 1) {
    const prev = reader.take(32);
    const vout = reader.u32();
    const scriptLen = reader.compact();
    if (scriptLen > 10_000) throw new Error("scriptSig is longer than 10,000 bytes");
    const scriptSig = reader.take(scriptLen);
    const sequence = reader.u32();
    inputs.push({ prevTxid: prev, prevVout: vout, sequence, value: 0, script: new Uint8Array(), utxoKnown: false });
    inspected.push({ scriptSig, witness: [] });
    legacyInputs.push(concat(prev, u32le(vout), serScript(scriptSig), u32le(sequence)));
  }
  const nOut = reader.compact();
  if (nOut > 100_000) throw new Error("too many outputs");
  const outputs: TxOut[] = [];
  const legacyOutputs: Uint8Array[] = [];
  for (let index = 0; index < nOut; index += 1) {
    const value = reader.u64();
    const scriptLen = reader.compact();
    if (scriptLen > 10_000) throw new Error("scriptPubKey is longer than 10,000 bytes");
    const script = reader.take(scriptLen);
    outputs.push({ value, script });
    legacyOutputs.push(concat(u64le(value), serScript(script)));
  }
  if (witness) {
    for (let index = 0; index < nIn; index += 1) {
      const stack = reader.compact();
      if (stack > 100_000) throw new Error("witness stack is too large");
      const items: Uint8Array[] = [];
      for (let item = 0; item < stack; item += 1) {
        const itemLen = reader.compact();
        if (itemLen > 4_000_000) throw new Error("witness item is too large");
        items.push(reader.take(itemLen));
      }
      inspected[index] = { scriptSig: inspected[index].scriptSig, witness: items };
    }
  }
  const locktime = reader.u32();
  if (reader.remaining()) throw new Error("trailing bytes in transaction");
  const legacy = concat(u32le(version), compact(nIn), ...legacyInputs, compact(nOut), ...legacyOutputs, u32le(locktime));
  return { tx: { version, inputs, outputs, locktime }, txid: hash256(legacy), inspected };
}

export function inspectTransaction(raw: Uint8Array): { tx: BitcoinTx; txid: Uint8Array; inspected: InspectedInput[] } {
  return parseRawTx(raw, true);
}

export function serializeUnsignedTransaction(tx: BitcoinTx): Uint8Array {
  const inputs = tx.inputs.map((input) => concat(input.prevTxid, u32le(input.prevVout), Uint8Array.of(0), u32le(input.sequence)));
  const outputs = tx.outputs.map((output) => concat(u64le(output.value), serScript(output.script)));
  return concat(u32le(tx.version), compact(tx.inputs.length), ...inputs, compact(tx.outputs.length), ...outputs, u32le(tx.locktime));
}

function concatAll(parts: Uint8Array[]): Uint8Array {
  return parts.length ? concat(...parts) : new Uint8Array();
}

function serOutpoint(input: TxIn): Uint8Array {
  return concat(input.prevTxid, u32le(input.prevVout));
}

function serOutput(output: TxOut): Uint8Array {
  return concat(u64le(output.value), serScript(output.script));
}

export function bip143Sighash(tx: BitcoinTx, inputIndex: number, scriptCode: Uint8Array, hashType = SIGHASH_ALL): Uint8Array {
  if (hashType !== SIGHASH_ALL) throw new Error("only SIGHASH_ALL (1) is implemented for BIP-143");
  if (!tx.inputs.length || inputIndex < 0 || inputIndex >= tx.inputs.length) throw new Error("input index out of range");
  const spent = tx.inputs[inputIndex];
  if (!spent.utxoKnown) throw new Error("BIP-143 sighash needs the value of the output being spent");
  if (scriptCode.length > 10_000) throw new Error("scriptCode is longer than 10,000 bytes");
  const hashPrevouts = hash256(concatAll(tx.inputs.map(serOutpoint)));
  const hashSequence = hash256(concatAll(tx.inputs.map((input) => u32le(input.sequence))));
  const hashOutputs = hash256(concatAll(tx.outputs.map(serOutput)));
  const preimage = concat(
    u32le(tx.version),
    hashPrevouts,
    hashSequence,
    serOutpoint(spent),
    serScript(scriptCode),
    u64le(spent.value),
    u32le(spent.sequence),
    hashOutputs,
    u32le(tx.locktime),
    u32le(hashType),
  );
  return hash256(preimage);
}

export function bip341Sighash(tx: BitcoinTx, inputIndex: number, hashType = 0x00): Uint8Array {
  if (!TAPROOT_HASH_TYPES.has(hashType)) throw new Error("hash type is not a BIP-341 key-path sighash type");
  if (!tx.inputs.length || inputIndex < 0 || inputIndex >= tx.inputs.length) throw new Error("input index out of range");
  if (tx.inputs.some((input) => !input.utxoKnown)) throw new Error("BIP-341 sighash needs every input amount and scriptPubKey");
  const baseType = hashType & 0x03;
  if (baseType === SIGHASH_SINGLE && inputIndex >= tx.outputs.length) {
    throw new Error("SIGHASH_SINGLE requires an output at the same index as the input");
  }
  const spent = tx.inputs[inputIndex];
  if (!isP2trScript(spent.script)) throw new Error("BIP-341 key-path sighash requires a Taproot scriptPubKey on the signed input");
  const parts: Uint8Array[] = [Uint8Array.of(hashType), u32le(tx.version), u32le(tx.locktime)];
  const anyone = (hashType & SIGHASH_ANYONECANPAY) === SIGHASH_ANYONECANPAY;
  if (!anyone) {
    parts.push(sha256(concatAll(tx.inputs.map(serOutpoint))));
    parts.push(sha256(concatAll(tx.inputs.map((input) => u64le(input.value)))));
    parts.push(sha256(concatAll(tx.inputs.map((input) => serScript(input.script)))));
    parts.push(sha256(concatAll(tx.inputs.map((input) => u32le(input.sequence)))));
  }
  if (baseType !== SIGHASH_NONE && baseType !== SIGHASH_SINGLE) parts.push(sha256(concatAll(tx.outputs.map(serOutput))));
  parts.push(Uint8Array.of(0));
  if (anyone) parts.push(serOutpoint(spent), u64le(spent.value), serScript(spent.script), u32le(spent.sequence));
  else parts.push(u32le(inputIndex));
  if (baseType === SIGHASH_SINGLE) parts.push(sha256(serOutput(tx.outputs[inputIndex])));
  return tagged("TapSighash", concat(Uint8Array.of(0x00), ...parts));
}

function parseWitnessUtxo(raw: Uint8Array): TxOut {
  if (raw.length < 9) throw new Error("witness UTXO is truncated");
  const reader = new Reader(raw.subarray(8));
  const valueBytes = raw.subarray(0, 8);
  const valueBig = new DataView(valueBytes.buffer, valueBytes.byteOffset, 8).getBigUint64(0, true);
  if (valueBig > BigInt(MAX_MONEY)) throw new Error("value must be a satoshi amount from 0 through 21_000_000 BTC");
  const scriptLen = reader.compact();
  const script = reader.take(scriptLen);
  if (reader.remaining()) throw new Error("trailing bytes in witness UTXO");
  return { value: Number(valueBig), script };
}

function parseWitnessStack(raw: Uint8Array): Uint8Array[] {
  const reader = new Reader(raw);
  const count = reader.compact();
  if (count > 100_000) throw new Error("witness stack is too large");
  const items: Uint8Array[] = [];
  for (let index = 0; index < count; index += 1) {
    const itemLen = reader.compact();
    if (itemLen > 4_000_000) throw new Error("witness item is too large");
    items.push(reader.take(itemLen));
  }
  if (reader.remaining()) throw new Error("trailing bytes in final script witness");
  return items;
}

function witnessHasAnnex(items: Uint8Array[]): boolean {
  return items.length >= 2 && items[items.length - 1].length > 0 && items[items.length - 1][0] === 0x50;
}

function readPsbtMap(reader: Reader): Array<[Uint8Array, Uint8Array]> {
  const items: Array<[Uint8Array, Uint8Array]> = [];
  const seen = new Set<string>();
  for (;;) {
    const keyLen = reader.compact();
    if (keyLen === 0) return items;
    if (keyLen > 10_000) throw new Error("PSBT key is too long");
    const key = reader.take(keyLen);
    const keyId = toHex(key);
    if (seen.has(keyId)) throw new Error("duplicate key in a PSBT map");
    seen.add(keyId);
    const valueLen = reader.compact();
    if (valueLen > 4_000_000) throw new Error("PSBT value is too long");
    items.push([key, reader.take(valueLen)]);
  }
}

function bytesFromPsbt(psbt: string): Uint8Array {
  const text = psbt.replace(/\s+/g, "");
  if (text && /^[0-9a-fA-F]+$/.test(text) && text.length % 2 === 0) {
    const raw = fromHex(text);
    if (raw.length >= PSBT_MAGIC.length && equalBytes(raw.subarray(0, PSBT_MAGIC.length), PSBT_MAGIC)) return raw;
  }
  const padded = text + "=".repeat((4 - (text.length % 4)) % 4);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(padded)) throw new Error("PSBT must be bytes, hex, or base64");
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("PSBT must be bytes, hex, or base64");
  }
  const raw = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) raw[index] = binary.charCodeAt(index);
  return raw;
}

function utxoFromPrevious(rawTx: Uint8Array, prevTxid: Uint8Array, vout: number): TxOut {
  const previous = parseRawTx(rawTx, true);
  if (!equalBytes(previous.txid, prevTxid)) throw new Error("non-witness UTXO txid does not match the outpoint");
  if (vout >= previous.tx.outputs.length) throw new Error("outpoint index is outside the previous transaction");
  return previous.tx.outputs[vout];
}

export function parsePsbt(psbt: string): ParsedPsbt {
  const raw = bytesFromPsbt(psbt);
  if (raw.length > 4_000_000) throw new Error("PSBT is larger than 4,000,000 bytes");
  if (raw.length < PSBT_MAGIC.length || !equalBytes(raw.subarray(0, PSBT_MAGIC.length), PSBT_MAGIC)) {
    throw new Error("PSBT magic is missing");
  }
  const reader = new Reader(raw.subarray(PSBT_MAGIC.length));
  let globalMap: Array<[Uint8Array, Uint8Array]>;
  try {
    globalMap = readPsbtMap(reader);
  } catch (error) {
    const message = error instanceof Error ? error.message : "truncated Bitcoin data";
    throw new Error(`could not parse the PSBT global map: ${message}`);
  }
  let unsigned: Uint8Array | null = null;
  for (const [key, value] of globalMap) {
    const kind = key[0];
    if (kind === 0x00) {
      if (key.length !== 1) throw new Error("PSBT unsigned-transaction key must be a single type byte");
      unsigned = value;
    } else if (kind === 0xfb) {
      if (key.length !== 1 || value.length !== 4) throw new Error("PSBT version is malformed");
      const version = new DataView(value.buffer, value.byteOffset, 4).getUint32(0, true);
      if (version !== 0) throw new Error(`PSBT version ${version} is not supported`);
    }
  }
  if (!unsigned) throw new Error("PSBT is missing the unsigned transaction");
  let parsed: ReturnType<typeof parseRawTx>;
  try {
    parsed = parseRawTx(unsigned, false);
  } catch (error) {
    const message = error instanceof Error ? error.message : "truncated Bitcoin data";
    throw new Error(`could not parse the PSBT unsigned transaction: ${message}`);
  }
  if (!parsed.tx.inputs.length) throw new Error("PSBT transaction has no inputs");
  const inputs: TxIn[] = [];
  const metas: PsbtInputMeta[] = [];
  for (let index = 0; index < parsed.tx.inputs.length; index += 1) {
    const input = parsed.tx.inputs[index];
    let pairs: Array<[Uint8Array, Uint8Array]>;
    try {
      pairs = readPsbtMap(reader);
    } catch (error) {
      const message = error instanceof Error ? error.message : "truncated Bitcoin data";
      throw new Error(`could not parse PSBT input ${index}: ${message}`);
    }
    let nonWitness: Uint8Array | null = null;
    let witness: TxOut | null = null;
    let sighashType: number | null = null;
    let internal: Uint8Array | null = null;
    let merkle: Uint8Array | null = null;
    let scriptPath = false;
    let redeem: Uint8Array | null = null;
    let finalWitness: Uint8Array[] | null = null;
    for (const [key, value] of pairs) {
      const kind = key[0];
      if (kind === 0x00 && key.length === 1) nonWitness = value;
      else if (kind === 0x01 && key.length === 1) witness = parseWitnessUtxo(value);
      else if (kind === 0x03 && key.length === 1) {
        if (value.length !== 4) throw new Error("PSBT sighash type must be 4 bytes");
        sighashType = new DataView(value.buffer, value.byteOffset, 4).getUint32(0, true);
      } else if (kind === 0x04 && key.length === 1) redeem = value;
      else if (kind === 0x08 && key.length === 1) finalWitness = parseWitnessStack(value);
      else if (kind === 0x17 && key.length === 1) {
        if (value.length !== 32) throw new Error("PSBT taproot internal key must be 32 bytes");
        internal = value;
      } else if (kind === 0x18 && key.length === 1) {
        if (value.length !== 0 && value.length !== 32) throw new Error("PSBT taproot merkle root must be empty or 32 bytes");
        merkle = value;
      } else if (kind === 0x14 || kind === 0x15) scriptPath = true;
    }
    let utxo = witness;
    if (nonWitness) {
      const previousOut = utxoFromPrevious(nonWitness, input.prevTxid, input.prevVout);
      if (utxo && (utxo.value !== previousOut.value || !equalBytes(utxo.script, previousOut.script))) {
        throw new Error("witness UTXO does not match the previous transaction output");
      }
      utxo = utxo ?? previousOut;
    }
    inputs.push(
      utxo
        ? { ...input, value: utxo.value, script: utxo.script, utxoKnown: true }
        : input,
    );
    metas.push({
      sighashType,
      tapInternalKey: internal,
      tapMerkleRoot: merkle,
      hasScriptPath: scriptPath,
      redeemScript: redeem,
      hasAnnex: finalWitness ? witnessHasAnnex(finalWitness) : false,
    });
  }
  for (let index = 0; index < parsed.tx.outputs.length; index += 1) {
    try {
      readPsbtMap(reader);
    } catch (error) {
      const message = error instanceof Error ? error.message : "truncated Bitcoin data";
      throw new Error(`could not parse PSBT output ${index}: ${message}`);
    }
  }
  if (reader.remaining()) throw new Error("trailing bytes in PSBT");
  return { tx: { ...parsed.tx, inputs }, inputs: metas };
}

function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

function rejectUnsupported(parsed: ParsedPsbt, inputIndex: number): { info: PsbtInputMeta; spent: TxIn } {
  if (inputIndex < 0 || inputIndex >= parsed.inputs.length) throw new Error("input index out of range");
  const info = parsed.inputs[inputIndex];
  const spent = parsed.tx.inputs[inputIndex];
  if (info.hasAnnex) throw new Error("the annex is not supported");
  if (info.hasScriptPath) throw new Error("Taproot script-path PSBT fields are not supported");
  if (info.tapMerkleRoot && info.tapMerkleRoot.length > 0) {
    throw new Error("this signer only attests a Taproot key path with an empty script tree");
  }
  if (isP2wshScript(spent.script)) throw new Error("P2WSH is not supported");
  if (isP2shScript(spent.script)) {
    if (info.redeemScript && !equalBytes(hash160(info.redeemScript), spent.script.subarray(2, 22))) {
      throw new Error("redeem script does not match the P2SH scriptPubKey");
    }
    if (info.redeemScript && isP2wpkhScript(info.redeemScript)) throw new Error("P2SH-P2WPKH is not supported");
    if (info.redeemScript && isP2wshScript(info.redeemScript)) throw new Error("P2SH-P2WSH is not supported");
    throw new Error("P2SH is not supported");
  }
  return { info, spent };
}

/** Sighash of one allowed input. Does not require a signer and does not write the PSBT. */
export function previewSighash(parsed: ParsedPsbt, inputIndex: number): PreparedSighash {
  const { info, spent } = rejectUnsupported(parsed, inputIndex);
  if (!spent.utxoKnown) {
    throw new Error("the PSBT input is missing a witness UTXO or a previous transaction, so the sighash cannot be computed");
  }
  if (isP2wpkhScript(spent.script)) {
    const hashType = info.sighashType === null ? SIGHASH_ALL : info.sighashType;
    return { digest: bip143Sighash(parsed.tx, inputIndex, p2wpkhScriptCode(spent.script), hashType), kind: 2, hashType, inputIndex };
  }
  if (isP2trScript(spent.script)) {
    const hashType = info.sighashType === null ? 0x00 : info.sighashType;
    return { digest: bip341Sighash(parsed.tx, inputIndex, hashType), kind: 3, hashType, inputIndex };
  }
  throw new Error("this input is not native P2WPKH or key-path P2TR");
}

/** Same refusals as PQAttestationSigner.attest_psbt, then the sighash. */
export function preparePsbtSighash(parsed: ParsedPsbt, inputIndex: number, signer: BtcSigner): PreparedSighash {
  const { info, spent } = rejectUnsupported(parsed, inputIndex);
  if (signer.context === "p2tr" && info.tapInternalKey && !equalBytes(info.tapInternalKey, signer.publicKey.subarray(1))) {
    throw new Error("PSBT taproot internal key does not match this signer");
  }
  if (!spent.utxoKnown || !equalBytes(spent.script, signer.script)) {
    throw new Error("the input being attested does not spend this signer's output");
  }
  return previewSighash(parsed, inputIndex);
}

export function attestPsbt(signer: BtcSigner, psbt: string, inputIndex: number, timestamp: string): TxidAttestation & PreparedSighash {
  const prepared = preparePsbtSighash(parsePsbt(psbt), inputIndex, signer);
  return { ...prepared, ...attestDigest(signer, prepared.kind, prepared.digest, timestamp) };
}

export function replaceInputAmount(parsed: ParsedPsbt, inputIndex: number, value: number): ParsedPsbt {
  const amount = money(value);
  const inputs = parsed.tx.inputs.map((input, index) => (index === inputIndex ? { ...input, value: amount } : input));
  return { ...parsed, tx: { ...parsed.tx, inputs } };
}

export function examplePsbtBase64(script: Uint8Array): string {
  const tx: BitcoinTx = {
    version: 2,
    locktime: 0,
    inputs: [
      {
        prevTxid: new Uint8Array(32).fill(0x11),
        prevVout: 0,
        sequence: 0xfffffffe,
        value: 50_000,
        script,
        utxoKnown: true,
      },
    ],
    outputs: [{ value: 40_000, script: concat(Uint8Array.of(0x6a, 0x20), new Uint8Array(32)) }],
  };
  const unsigned = serializeUnsignedTransaction(tx);
  const witnessRaw = concat(u64le(50_000), serScript(script));
  const body = concat(
    PSBT_MAGIC,
    Uint8Array.of(0x01, 0x00),
    compact(unsigned.length),
    unsigned,
    Uint8Array.of(0x00),
    Uint8Array.of(0x01, 0x01),
    compact(witnessRaw.length),
    witnessRaw,
    Uint8Array.of(0x00),
    Uint8Array.of(0x00),
  );
  let binary = "";
  for (const byte of body) binary += String.fromCharCode(byte);
  return btoa(binary);
}
