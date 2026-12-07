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
 * v2 txid statement. Field order matches qrclib.bitcoin.ContextAttestation:
 * domain, context, kind, 32-byte display-order txid, script, compressed
 * pubkey, hybrid public key, timestamp. Kind 1 is a txid. This file does not
 * compute BIP-143 or BIP-341 sighashes.
 */
export function txidMessage(signer: BtcSigner, txidHex: string, timestamp: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(txidHex)) throw new Error("txid must be 64 hex characters");
  const stamp = utf8(timestamp);
  if (stamp.length > 80) throw new Error("timestamp is too long");
  const digest = Uint8Array.from(txidHex.match(/../g)!.map((byte) => parseInt(byte, 16)));
  return concat(
    V2,
    Uint8Array.of(signer.context === "p2wpkh" ? 1 : 2, 1),
    digest,
    Uint8Array.of(signer.script.length),
    signer.script,
    signer.publicKey,
    signer.signing.publicKey,
    Uint8Array.of(stamp.length),
    stamp,
  );
}

export function attestTxid(signer: BtcSigner, txidHex: string, timestamp: string): TxidAttestation {
  const message = txidMessage(signer, txidHex, timestamp);
  const signature = hybridSign(signer.signing, message);
  const commitment = sha256(concat(message, signature));
  return { message, signature, commitment, script: concat(Uint8Array.of(0x6a, 0x20), commitment) };
}
