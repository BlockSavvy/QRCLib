import { secp256k1, schnorr } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concat, generateHybridSign, hybridSign, utf8, type HybridSignKeys } from "./pq";

const ORDER = secp256k1.Point.Fn.ORDER;
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;
const V2 = utf8("QRCL-BTC-ATTEST-v2\n");

export type SpendContextName = "p2wpkh" | "p2tr";

/** v2 statement kind. 1 txid, 2 BIP-143, 3 BIP-341. The byte is part of the statement. */
export type DigestKind = 1 | 2 | 3;

export type BtcSigner = {
  context: SpendContextName;
  publicKey: Uint8Array;
  script: Uint8Array;
  address: string;
  outputKey: Uint8Array | null;
  signing: HybridSignKeys;
};

export type TxidAttestation = {
  message: Uint8Array;
  signature: Uint8Array;
  commitment: Uint8Array;
  script: Uint8Array;
};

function bytesToNum(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) + BigInt(byte);
  return value;
}

function polymod(values: number[]): number {
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i += 1) {
      if ((top >>> i) & 1) chk ^= generator[i];
    }
  }
  return chk >>> 0;
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (const char of hrp) out.push(char.charCodeAt(0) >> 5);
  out.push(0);
  for (const char of hrp) out.push(char.charCodeAt(0) & 31);
  return out;
}

function checksum(hrp: string, data: number[], constant: number): number[] {
  const polymodValue = polymod(hrpExpand(hrp).concat(data, [0, 0, 0, 0, 0, 0])) ^ constant;
  const out: number[] = [];
  for (let i = 0; i < 6; i += 1) out.push((polymodValue >>> (5 * (5 - i))) & 31);
  return out;
}

function convertBits(data: Uint8Array): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = 31;
  const maxAcc = (1 << (8 + 5 - 1)) - 1;
  for (const value of data) {
    acc = ((acc << 8) | value) & maxAcc;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & maxv);
    }
  }
  if (bits) out.push((acc << (5 - bits)) & maxv);
  return out;
}

/** BIP-173 for witness v0, BIP-350 bech32m for witness v1. */
export function encodeSegwitAddress(hrp: string, version: number, program: Uint8Array): string {
  if (!hrp || hrp !== hrp.toLowerCase()) throw new Error("human-readable part must be lowercase");
  if (version < 0 || version > 16) throw new Error("witness version must be 0 through 16");
  if (program.length < 2 || program.length > 40) throw new Error("witness program must be 2 to 40 bytes");
  if (version === 0 && program.length !== 20 && program.length !== 32) {
    throw new Error("a version 0 witness program must be 20 or 32 bytes");
  }
  const data = [version, ...convertBits(program)];
  const combined = data.concat(checksum(hrp, data, version === 0 ? BECH32_CONST : BECH32M_CONST));
  return hrp + "1" + combined.map((value) => CHARSET[value]).join("");
}

function convertBitsStrict(data: number[]): Uint8Array | null {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = 255;
  const maxAcc = (1 << (5 + 8 - 1)) - 1;
  for (const value of data) {
    if (value < 0 || value >> 5) return null;
    acc = ((acc << 5) | value) & maxAcc;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & maxv);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & maxv)) return null;
  return Uint8Array.from(out);
}

/** BIP-173 for witness v0, BIP-350 for witness v1 and above. */
export function decodeSegwitAddress(address: string): { hrp: string; version: number; program: Uint8Array } {
  if (!address) throw new Error("address must be a string");
  if ([...address].some((char) => char.charCodeAt(0) < 33 || char.charCodeAt(0) > 126)) {
    throw new Error("address has a non-printable character");
  }
  if (address.toLowerCase() !== address && address.toUpperCase() !== address) {
    throw new Error("address mixes upper and lower case");
  }
  const text = address.toLowerCase();
  if (text.length > 90) throw new Error("address is longer than 90 characters");
  const splitAt = text.lastIndexOf("1");
  if (splitAt < 1 || splitAt + 7 > text.length) throw new Error("address is missing a separator or a checksum");
  const hrp = text.slice(0, splitAt);
  const data: number[] = [];
  for (const char of text.slice(splitAt + 1)) {
    const value = CHARSET.indexOf(char);
    if (value < 0) throw new Error("address has a character outside the bech32 set");
    data.push(value);
  }
  const polymodValue = polymod(hrpExpand(hrp).concat(data));
  const spec = polymodValue === BECH32_CONST ? "bech32" : polymodValue === BECH32M_CONST ? "bech32m" : "";
  if (!spec) throw new Error("address checksum does not match");
  const version = data[0];
  if (version > 16) throw new Error("witness version must be 0 through 16");
  const program = convertBitsStrict(data.slice(1, -6));
  if (!program) throw new Error("witness program padding is invalid");
  if (program.length < 2 || program.length > 40) throw new Error("witness program must be 2 to 40 bytes");
  if (version === 0 && program.length !== 20 && program.length !== 32) {
    throw new Error("a version 0 witness program must be 20 or 32 bytes");
  }
  if (version === 0 && spec !== "bech32") throw new Error("a version 0 address must use bech32, not bech32m");
  if (version > 0 && spec !== "bech32m") throw new Error("a version 1 or higher address must use bech32m, not bech32");
  return { hrp, version, program };
}

function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

export function compressedPublicKey(secret: Uint8Array): Uint8Array {
  if (secret.length !== 32) throw new Error("secp256k1 secret must be 32 bytes");
  const scalar = bytesToNum(secret);
  if (scalar <= 0n || scalar >= ORDER) throw new Error("secp256k1 secret is out of range");
  const compressed = secp256k1.getPublicKey(secret, true);
  if (compressed.length !== 33) throw new Error("expected a compressed secp256k1 public key");
  return compressed;
}

/** BIP-341 output key for an empty script tree. Not a script-path tweak. */
export function taprootOutputKey(secret: Uint8Array): Uint8Array {
  const compressed = compressedPublicKey(secret);
  const scalar = bytesToNum(secret);
  const xonly = compressed.subarray(1);
  const even = compressed[0] === 2 ? scalar : (ORDER - scalar) % ORDER;
  const tweakHash = schnorr.utils.taggedHash("TapTweak", xonly);
  if (!(tweakHash instanceof Uint8Array)) throw new Error("tagged hash did not return bytes");
  const tweak = bytesToNum(tweakHash);
  if (tweak >= ORDER) throw new Error("taproot tweak is outside the group order");
  const tweaked = (even + tweak) % ORDER;
  if (tweaked === 0n) throw new Error("taproot output key is the point at infinity");
  const point = secp256k1.Point.BASE.multiply(tweaked);
  const output = schnorr.utils.pointToBytes(point);
  if (!(output instanceof Uint8Array) || output.length !== 32) throw new Error("taproot output key must be 32 bytes");
  return output;
}

export function p2wpkhScript(publicKey: Uint8Array): Uint8Array {
  if (publicKey.length !== 33) throw new Error("expected a compressed secp256k1 public key");
  return concat(Uint8Array.of(0x00, 0x14), hash160(publicKey));
}

export function p2trScript(outputKey: Uint8Array): Uint8Array {
  if (outputKey.length !== 32) throw new Error("taproot output key must be 32 bytes");
  return concat(Uint8Array.of(0x51, 0x20), outputKey);
}

export function generateSigner(context: SpendContextName): BtcSigner {
  return signerFromSecret(secp256k1.utils.randomSecretKey(), context, generateHybridSign());
}

export function signerFromSecret(secret: Uint8Array, context: SpendContextName, signing: HybridSignKeys): BtcSigner {
  const publicKey = compressedPublicKey(secret);
  if (context === "p2wpkh") {
    const script = p2wpkhScript(publicKey);
    return {
      context,
      publicKey,
      script,
      address: encodeSegwitAddress("bc", 0, script.subarray(2)),
      outputKey: null,
      signing,
    };
  }
  const outputKey = taprootOutputKey(secret);
  const script = p2trScript(outputKey);
  return {
    context,
    publicKey,
    script,
    address: encodeSegwitAddress("bc", 1, outputKey),
    outputKey,
    signing,
  };
}

/**
 * v2 statement. Field order matches qrclib.bitcoin.ContextAttestation:
 * domain, context, kind, 32-byte digest, script, compressed pubkey, hybrid
 * public key, timestamp. Kind 1 is a display-order txid, 2 is BIP-143, 3 is
 * BIP-341. This does not change the hybrid signature wrapped around it.
 */
export function attestationMessage(signer: BtcSigner, kind: DigestKind, digest: Uint8Array, timestamp: string): Uint8Array {
  const allowed: DigestKind[] = signer.context === "p2wpkh" ? [1, 2] : [1, 3];
  if (!allowed.includes(kind)) throw new Error("this digest kind does not belong to this output context");
  if (digest.length !== 32) throw new Error("digest must be 32 bytes");
  if (signer.script.length > 255) throw new Error("scriptPubKey is too long to length-prefix");
  const stamp = utf8(timestamp);
  if (stamp.length > 80) throw new Error("timestamp is too long");
  return concat(
    V2,
    Uint8Array.of(signer.context === "p2wpkh" ? 1 : 2, kind),
    digest,
    Uint8Array.of(signer.script.length),
    signer.script,
    signer.publicKey,
    signer.signing.publicKey,
    Uint8Array.of(stamp.length),
    stamp,
  );
}

export function txidMessage(signer: BtcSigner, txidHex: string, timestamp: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(txidHex)) throw new Error("txid must be 64 hex characters");
  const digest = Uint8Array.from(txidHex.match(/../g)!.map((byte) => parseInt(byte, 16)));
  return attestationMessage(signer, 1, digest, timestamp);
}

export function attestDigest(signer: BtcSigner, kind: DigestKind, digest: Uint8Array, timestamp: string): TxidAttestation {
  const message = attestationMessage(signer, kind, digest, timestamp);
  const signature = hybridSign(signer.signing, message);
  const commitment = sha256(concat(message, signature));
  return { message, signature, commitment, script: concat(Uint8Array.of(0x6a, 0x20), commitment) };
}

export function attestTxid(signer: BtcSigner, txidHex: string, timestamp: string): TxidAttestation {
  const message = txidMessage(signer, txidHex, timestamp);
  const signature = hybridSign(signer.signing, message);
  const commitment = sha256(concat(message, signature));
  return { message, signature, commitment, script: concat(Uint8Array.of(0x6a, 0x20), commitment) };
}
