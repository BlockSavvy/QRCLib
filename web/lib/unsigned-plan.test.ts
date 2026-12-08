import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { Transaction } from "@scure/btc-signer";
import { encodeSegwitAddress } from "./btc.ts";
import { classifyOutputs } from "./exposure.ts";
import { EXAMPLE_LISTUNSPENT, buildHygieneView } from "./hygiene.ts";
import { parsePsbt, previewSighash, toHex } from "./psbt.ts";
import {
  DUST_SATS,
  buildUnsignedPlan,
  defaultSpendKeys,
  estimateWeight,
  quoteFee,
  readDestination,
  type SpendCoin,
} from "./unsigned-plan.ts";

const P2WPKH = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const P2WSH = "bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3";
const P2TR = "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0";
const P2PKH = "1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH";
const P2SH = "3CNHUhP3uyB9EUtRLsmvFUmvGdjGdkTxJw";
const TESTNET_P2WPKH = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const BAD_CHECKSUM = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5";
const XPUB = "xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2";
const WIF = "KwFfpDsaF7yxCELuyrH9gP5XL7TAt5b9HPWC1xCQbmrxvhJgMQHb";

function scriptOf(address: string): string {
  const item = classifyOutputs(address).items[0];
  assert.ok(item?.scriptHex, address);
  return item.scriptHex;
}

function coin(partial: Partial<SpendCoin> & Pick<SpendCoin, "key" | "amountSats">): SpendCoin {
  return {
    scriptHex: scriptOf(P2WPKH),
    outpoint: `${"ab".repeat(32)}:1`,
    network: "mainnet",
    kind: "p2wpkh",
    ...partial,
  };
}

function planOf(overrides: Partial<Parameters<typeof buildUnsignedPlan>[0]> = {}) {
  const spent = coin({ key: "one", amountSats: 100_000n });
  return buildUnsignedPlan({
    coins: [spent],
    rawTxHex: "",
    destination: P2PKH,
    feeRate: "1",
    selectedKeys: [spent.key],
    ...overrides,
  });
}

function coreDust(outputSize: number, witness: boolean): bigint {
  const overhead = witness ? 32 + 4 + 1 + Math.floor(107 / 4) + 4 : 32 + 4 + 1 + 107 + 4;
  return BigInt((outputSize + overhead) * 3);
}

function fieldsFor(base64: string, inputCount: number, outputCount: number) {
  const raw = Uint8Array.from(Buffer.from(base64, "base64"));
  let offset = 5;
  const compact = (): number => {
    const first = raw[offset];
    offset += 1;
    if (first < 0xfd) return first;
    if (first === 0xfd) {
      const value = raw[offset] + (raw[offset + 1] << 8);
      offset += 2;
      return value;
    }
    const view = new DataView(raw.buffer, raw.byteOffset + offset, 4);
    offset += 4;
    return view.getUint32(0, true);
  };
  const take = (size: number) => {
    const slice = raw.slice(offset, offset + size);
    offset += size;
    return slice;
  };
  const readMap = () => {
    const keys: number[] = [];
    for (;;) {
      const keyLen = compact();
      if (keyLen === 0) return keys;
      keys.push(take(keyLen)[0]);
      take(compact());
    }
  };
  const global = readMap();
  const inputs = Array.from({ length: inputCount }, () => readMap());
  const outputs = Array.from({ length: outputCount }, () => readMap());
  assert.equal(offset, raw.length);
  return { global, inputs, outputs };
}

test("dust limits follow Bitcoin Core's default 3 sat/vB formula", () => {
  assert.equal(DUST_SATS.p2pkh, coreDust(34, false));
  assert.equal(DUST_SATS.p2sh, coreDust(32, false));
  assert.equal(DUST_SATS.p2wpkh, coreDust(31, true));
  assert.equal(DUST_SATS.p2wsh, coreDust(43, true));
  assert.equal(DUST_SATS.p2tr, coreDust(43, true));
  assert.equal(DUST_SATS.p2pkh, 546n);
  assert.equal(DUST_SATS.p2wpkh, 294n);
});

test("fee, change, and dust use the typed rate and fail closed", () => {
  // One P2WPKH input (41 non-witness + 108 witness) and one P2PKH output (34).
  // Overhead is 10 non-witness bytes, plus the 2-byte segwit marker.
  // Weight = (10 + 41 + 34) * 4 + 108 + 2 = 450. vsize = 112.5. Fee at 1 sat/vB rounds up to 113.
  assert.equal(estimateWeight(["p2wpkh"], "p2pkh"), 450);
  const quote = quoteFee(450, "1", 100_000n, DUST_SATS.p2pkh);
  assert.equal(quote.ok, true);
  if (!quote.ok) return;
  assert.equal(quote.feeSats, 113n);
  assert.equal(quote.destinationSats, 99_887n);
  assert.equal(quote.changeSats, 0n);
  const fractional = quoteFee(450, "1.5", 100_000n, DUST_SATS.p2pkh);
  assert.equal(fractional.ok && fractional.feeSats, 169n);
  const negative = quoteFee(450, "1", 100n, DUST_SATS.p2pkh);
  assert.equal(negative.ok, false);
  if (negative.ok) return;
  assert.ok(negative.destinationSats !== null && negative.destinationSats < 0n);
  assert.match(negative.error, /negative/);
  const dust = quoteFee(450, "1", 600n, DUST_SATS.p2pkh);
  assert.equal(dust.ok, false);
  if (dust.ok) return;
  assert.match(dust.error, /dust/i);
  assert.match(quoteFee(450, "-1", 100_000n, 546n).ok ? "" : quoteFee(450, "-1", 100_000n, 546n).error, /negative/);
  assert.match(quoteFee(450, "", 100_000n, 546n).ok ? "" : quoteFee(450, "", 100_000n, 546n).error, /does not choose/);
});

test("each active address type is accepted, and P2MR, the wrong network, and a bad checksum are not", () => {
  const cases = [
    [P2PKH, "p2pkh"],
    [P2SH, "p2sh"],
    [P2WPKH, "p2wpkh"],
    [P2WSH, "p2wsh"],
    [P2TR, "p2tr"],
  ] as const;
  for (const [address, type] of cases) {
    const decoded = readDestination(address, "mainnet");
    assert.equal(decoded.ok, true, address);
    if (!decoded.ok) continue;
    assert.equal(decoded.destination.type, type);
    assert.equal(decoded.destination.network, "mainnet");
    assert.equal(decoded.destination.scriptHex, scriptOf(address));
  }
  const p2mr = encodeSegwitAddress("bc", 2, new Uint8Array(32).fill(2));
  const rejected = readDestination(p2mr, "mainnet");
  assert.equal(rejected.ok, false);
  if (!rejected.ok) {
    assert.match(rejected.error, /BIP-360/);
    assert.match(rejected.error, /Draft/);
    assert.match(rejected.error, /\[HYP\]/);
    assert.match(rejected.error, /hypothetical/);
    assert.equal(rejected.error.includes(p2mr), false);
  }
  const wrong = readDestination(TESTNET_P2WPKH, "mainnet");
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.match(wrong.error, /testnet/);
  const checksum = readDestination(BAD_CHECKSUM, "mainnet");
  assert.equal(checksum.ok, false);
  if (!checksum.ok) {
    assert.match(checksum.error, /checksum/);
    assert.doesNotMatch(checksum.error, /BIP-360/);
  }
  const secret = readDestination(XPUB, "mainnet");
  assert.equal(secret.ok, false);
  if (!secret.ok) assert.equal(secret.error.includes(XPUB), false);
  const wif = readDestination(WIF, "mainnet");
  assert.equal(wif.ok, false);
  if (!wif.ok) assert.equal(wif.error.includes(WIF), false);
  const descriptor = readDestination(`wpkh(${XPUB}/0/0)`, "mainnet");
  assert.equal(descriptor.ok, false);
  if (!descriptor.ok) assert.equal(descriptor.error.includes(XPUB), false);
});

test("a fixed fixture round-trips through an independent decoder and is deterministic", () => {
  const first = planOf();
  const second = planOf();
  assert.equal(first.status, "ready");
  assert.equal(first.weight, 450);
  assert.equal(first.vsizeText, "112.5");
  assert.equal(first.feeSats, 113n);
  assert.equal(first.destinationSats, 99_887n);
  assert.equal(first.changeSats, 0n);
  assert.equal(first.psbtBase64, second.psbtBase64);
  assert.ok(first.psbtBase64);
  const frozen = readFileSync(new URL("./unsigned-plan.fixture.b64", import.meta.url), "utf8").trim();
  assert.equal(first.psbtBase64, frozen);
  const parsed = parsePsbt(first.psbtBase64);
  assert.equal(parsed.tx.version, 2);
  assert.equal(parsed.tx.locktime, 0);
  assert.equal(parsed.tx.inputs.length, 1);
  assert.equal(parsed.tx.outputs.length, 1);
  assert.equal(parsed.tx.outputs[0].value, 99_887);
  assert.equal(toHex(parsed.tx.outputs[0].script), scriptOf(P2PKH));
  assert.equal(parsed.tx.inputs[0].utxoKnown, true);
  assert.equal(parsed.tx.inputs[0].value, 100_000);
  assert.equal(toHex(parsed.tx.inputs[0].script), scriptOf(P2WPKH));
  assert.equal(toHex(parsed.tx.inputs[0].prevTxid), bytesToHex(hexToBytes("ab".repeat(32)).reverse()));
  assert.equal(parsed.tx.inputs[0].prevVout, 1);
  assert.equal(parsed.inputs[0].sighashType, null);
  assert.equal(parsed.inputs[0].redeemScript, null);
  const fields = fieldsFor(first.psbtBase64, 1, 1);
  assert.deepEqual(fields.global, [0x00]);
  assert.deepEqual(fields.inputs, [[0x01]]);
  assert.deepEqual(fields.outputs, [[]]);
  const preview = previewSighash(parsed, 0);
  assert.equal(preview.kind, 2);
  assert.equal(preview.hashType, 1);
  assert.match(first.notes.join(" "), /unsigned/);
  assert.match(first.notes.join(" "), /fresh address/);
  assert.match(first.notes.join(" "), /not from the output type/);
});

test("an unknown value is left out, and a negative or dust result writes no PSBT", () => {
  const known = coin({ key: "known", amountSats: 100_000n, outpoint: `${"aa".repeat(32)}:0` });
  const unknown = coin({ key: "unknown", amountSats: null, outpoint: `${"bb".repeat(32)}:0` });
  const mixed = buildUnsignedPlan({
    coins: [known, unknown],
    rawTxHex: "",
    destination: P2WPKH,
    feeRate: "1",
    selectedKeys: [known.key, unknown.key],
  });
  assert.equal(mixed.status, "ready");
  assert.equal(mixed.included.length, 1);
  assert.equal(mixed.included[0].key, "known");
  assert.equal(mixed.excluded.length, 1);
  assert.match(mixed.excluded[0].reason, /unknown, not checked/);
  assert.match(mixed.excluded[0].reason, /not treated as zero/);
  const parsed = parsePsbt(mixed.psbtBase64 ?? "");
  assert.equal(parsed.tx.inputs.length, 1);
  assert.equal(parsed.tx.inputs[0].value, 100_000);
  const negative = planOf({ coins: [coin({ key: "one", amountSats: 100n })], selectedKeys: ["one"] });
  assert.equal(negative.status, "refused");
  assert.equal(negative.psbtBase64, null);
  assert.equal(negative.psbtBytes, null);
  assert.match(negative.error ?? "", /negative/);
  const dusty = planOf({ coins: [coin({ key: "one", amountSats: 600n })], selectedKeys: ["one"] });
  assert.equal(dusty.status, "refused");
  assert.equal(dusty.psbtBytes, null);
  assert.match(dusty.error ?? "", /dust/i);
  const rate = planOf({ feeRate: "-2" });
  assert.equal(rate.psbtBytes, null);
  assert.match(rate.error ?? "", /negative/);
});

test("segwit inputs get witness_utxo, and non_witness_utxo is attached only from the supplied raw transaction", () => {
  const script = hexToBytes(scriptOf(P2WPKH));
  const prev = new Transaction({ version: 2, lockTime: 0 });
  prev.addInput({ txid: "11".repeat(32), index: 0, sequence: 0xffffffff });
  prev.addOutput({ script, amount: 100_000n });
  const raw = bytesToHex(prev.toBytes(true, false));
  const spent = coin({ key: "segwit", amountSats: 100_000n, outpoint: `${prev.id}:0`, scriptHex: bytesToHex(script) });
  const withRaw = buildUnsignedPlan({
    coins: [spent],
    rawTxHex: raw,
    destination: P2PKH,
    feeRate: "1",
    selectedKeys: [spent.key],
  });
  assert.equal(withRaw.status, "ready");
  assert.equal(withRaw.included[0].witnessUtxo, true);
  assert.equal(withRaw.included[0].nonWitnessUtxo, true);
  const fields = fieldsFor(withRaw.psbtBase64 ?? "", 1, 1);
  assert.deepEqual(fields.inputs[0].slice().sort(), [0x00, 0x01]);
  const parsed = parsePsbt(withRaw.psbtBase64 ?? "");
  assert.equal(parsed.tx.inputs[0].value, 100_000);
  assert.equal(toHex(parsed.tx.inputs[0].script), bytesToHex(script));

  const legacyScript = hexToBytes(scriptOf(P2PKH));
  const legacyPrev = new Transaction({ version: 2, lockTime: 0 });
  legacyPrev.addInput({ txid: "22".repeat(32), index: 0, sequence: 0xffffffff });
  legacyPrev.addOutput({ script: legacyScript, amount: 50_000n });
  const legacyRaw = bytesToHex(legacyPrev.toBytes(true, false));
  const legacy = coin({
    key: "legacy",
    amountSats: 50_000n,
    outpoint: `${legacyPrev.id}:0`,
    scriptHex: bytesToHex(legacyScript),
    kind: "p2pkh",
  });
  const missing = buildUnsignedPlan({
    coins: [legacy],
    rawTxHex: "",
    destination: P2WPKH,
    feeRate: "1",
    selectedKeys: [legacy.key],
  });
  assert.equal(missing.status, "refused");
  assert.equal(missing.psbtBytes, null);
  assert.match(missing.excluded[0]?.reason ?? "", /non_witness_utxo/);
  const legacyPlan = buildUnsignedPlan({
    coins: [legacy],
    rawTxHex: legacyRaw,
    destination: P2WPKH,
    feeRate: "1",
    selectedKeys: [legacy.key],
  });
  assert.equal(legacyPlan.status, "ready");
  assert.equal(legacyPlan.included[0].witnessUtxo, false);
  assert.equal(legacyPlan.included[0].nonWitnessUtxo, true);
  assert.equal(legacyPlan.changeSats, 0n);
  const legacyFields = fieldsFor(legacyPlan.psbtBase64 ?? "", 1, 1);
  assert.deepEqual(legacyFields.inputs, [[0x00]]);
  const legacyParsed = parsePsbt(legacyPlan.psbtBase64 ?? "");
  assert.equal(legacyParsed.tx.inputs[0].value, 50_000);
  assert.equal(toHex(legacyParsed.tx.inputs[0].script), bytesToHex(legacyScript));
});

test("the example load can produce an unsigned PSBT and leaves the unknown coin out", () => {
  const view = buildHygieneView({ paste: "", rawTxHex: "", ignoreReveals: false, fileText: EXAMPLE_LISTUNSPENT });
  const coins = view.groups.flatMap((group) => group.coins);
  const keys = defaultSpendKeys(coins, "");
  const selected = coins.filter((item) => keys.includes(item.key));
  assert.deepEqual(selected.map((item) => item.kind).sort(), ["p2tr", "p2wpkh"]);
  assert.equal(coins.some((item) => item.amountSats === null && !keys.includes(item.key)), true);
  const plan = buildUnsignedPlan({
    coins,
    rawTxHex: "",
    destination: P2WSH,
    feeRate: "2",
    selectedKeys: coins.map((item) => item.key),
  });
  assert.equal(plan.status, "ready");
  assert.equal(plan.changeSats, 0n);
  assert.equal(plan.included.length, 2);
  assert.ok(plan.excluded.some((item) => /unknown, not checked/.test(item.reason)));
  assert.ok(plan.excluded.some((item) => /non_witness_utxo/.test(item.reason)));
  assert.match(plan.notes.join(" "), /P2TR is not a hygiene improvement|not a hygiene improvement|rule R3/);
  const parsed = parsePsbt(plan.psbtBase64 ?? "");
  assert.equal(parsed.tx.inputs.length, 2);
  assert.equal(parsed.tx.outputs.length, 1);
  assert.equal(toHex(parsed.tx.outputs[0].script), scriptOf(P2WSH));
  assert.equal(parsed.tx.outputs[0].value, Number(plan.destinationSats));
  const inputSum = plan.included.reduce((sum, item) => sum + item.amountSats, 0n);
  assert.equal(plan.destinationSats, inputSum - (plan.feeSats ?? 0n));
  const fields = fieldsFor(plan.psbtBase64 ?? "", 2, 1);
  for (const input of fields.inputs) assert.deepEqual(input, [0x01]);
  assert.equal(plan.psbtBytes && plan.psbtBytes[0], 0x70);
});

test("a P2TR destination is allowed and is not described as a hygiene improvement", () => {
  const plan = planOf({ destination: P2TR });
  assert.equal(plan.status, "ready");
  assert.equal(plan.destination?.type, "p2tr");
  assert.match(plan.notes.join(" "), /not a hygiene improvement/);
  assert.match(plan.notes.join(" "), /not from the output type/);
  const parsed = parsePsbt(plan.psbtBase64 ?? "");
  assert.equal(toHex(parsed.tx.outputs[0].script), scriptOf(P2TR));
});
