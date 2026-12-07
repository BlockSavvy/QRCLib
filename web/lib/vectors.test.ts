import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { attestationMessage, signerFromSecret, type BtcSigner, type DigestKind } from "./btc.ts";
import { classifyOutputs, EXPOSURE_RULES } from "./exposure.ts";
import { bip143Sighash, bip341Sighash, fromHex, inspectTransaction, parsePsbt, p2wpkhScriptCode, preparePsbtSighash, toHex, type BitcoinTx } from "./psbt.ts";
import type { HybridSignKeys } from "./pq.ts";

const root = new URL("../../tests/vectors/", import.meta.url);

function load(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(name, root), "utf8")) as Record<string, unknown>;
}

function signing(publicKeyHex: string): HybridSignKeys {
  return { publicKey: fromHex(publicKeyHex), mldsaSecret: new Uint8Array(), edSecret: new Uint8Array() };
}

test("exposure rules and cases match the shared spec", () => {
  const data = load("exposure_cases.json");
  const rules = data.rules as Array<{ id: string; score: number; title: string; text: string }>;
  assert.deepEqual(
    EXPOSURE_RULES.map((rule) => [rule.id, rule.score, rule.title, rule.text]),
    rules.map((rule) => [rule.id, rule.score, rule.title, rule.text]),
  );
  const cases = data.cases as Array<{
    name: string;
    text: string;
    raw_tx_hex: string | null;
    ignore_reveals: boolean;
    set_score: number | null;
    set_rule_id: string | null;
    tx_error: string | null;
    items: Array<Record<string, unknown>>;
  }>;
  for (const item of cases) {
    const report = classifyOutputs(item.text, item.raw_tx_hex, item.ignore_reveals);
    assert.equal(report.setScore, item.set_score, item.name);
    assert.equal(report.setRuleId, item.set_rule_id, item.name);
    assert.equal(report.txError, item.tx_error, item.name);
    assert.equal(report.items.length, item.items.length, item.name);
    item.items.forEach((expected, index) => {
      const got = report.items[index];
      assert.equal(got.source, expected.source, item.name);
      assert.equal(got.index, expected.index, item.name);
      assert.equal(got.label, expected.label, `${item.name} label`);
      assert.equal(got.kind, expected.kind, item.name);
      assert.equal(got.score, expected.score, item.name);
      assert.equal(got.ruleId, expected.rule_id, item.name);
      assert.equal(got.reason, expected.reason, `${item.name} reason`);
      assert.equal(got.chainStatus, expected.chain_status, item.name);
      assert.deepEqual(got.citations, expected.citations, item.name);
      assert.equal(got.scriptHex, expected.script_hex, item.name);
      assert.equal(got.network, expected.network, item.name);
      assert.equal(got.reuseCount, expected.reuse_count, item.name);
      assert.equal(got.valueSats, expected.value_sats, item.name);
      assert.equal(got.outpoint, expected.outpoint, item.name);
    });
    if (item.name === "wif-refused" || item.name === "xpub-refused" || item.name === "hex32-hidden") {
      assert.equal(JSON.stringify(report.items).includes(item.text), false, item.name);
    }
  }
});

test("psbt sighashes and v2 statements match PQAttestationSigner", () => {
  const data = load("attest_crosscheck.json");
  const stamp = data.timestamp as string;
  const keys = signing(data.hybrid_public_key as string);
  for (const name of ["p2wpkh", "p2tr"] as const) {
    const item = data[name] as {
      secret: string;
      address: string;
      script: string;
      pubkey: string;
      psbt_base64: string;
      digest: string;
      signing_bytes: string;
      kind: DigestKind;
      context: "p2wpkh" | "p2tr";
      input_index: number;
    };
    const signer: BtcSigner = signerFromSecret(fromHex(item.secret), name, keys);
    assert.equal(signer.address, item.address);
    assert.equal(toHex(signer.script), item.script);
    assert.equal(toHex(signer.publicKey), item.pubkey);
    const prepared = preparePsbtSighash(parsePsbt(item.psbt_base64), item.input_index, signer);
    assert.equal(toHex(prepared.digest), item.digest, name);
    assert.equal(prepared.kind, item.kind, name);
    const message = attestationMessage(signer, prepared.kind, prepared.digest, stamp);
    assert.equal(toHex(message), item.signing_bytes, name);
    assert.equal(new TextDecoder().decode(message.subarray(0, 19)), "QRCL-BTC-ATTEST-v2\n");
  }
});

test("published BIP-143 and BIP-341 sighashes match", () => {
  const data = load("attest_crosscheck.json");
  const bip143 = data.bip143 as {
    sighash: string;
    unsigned_hex: string;
    input_index: number;
    value: number;
    script_code: string;
  };
  const inspected = inspectTransaction(fromHex(bip143.unsigned_hex));
  const tx: BitcoinTx = {
    ...inspected.tx,
    inputs: inspected.tx.inputs.map((input, index) =>
      index === bip143.input_index ? { ...input, value: bip143.value, utxoKnown: true, script: fromHex("00141d0f172a0ecb48aee1be1f2687d2963ae33f71a1") } : input,
    ),
  };
  assert.equal(toHex(bip143Sighash(tx, bip143.input_index, fromHex(bip143.script_code))), bip143.sighash);
  assert.equal(toHex(p2wpkhScriptCode(tx.inputs[bip143.input_index].script)), bip143.script_code);

  const bip341 = data.bip341 as {
    sighash: string;
    unsigned_hex: string;
    utxos: Array<{ value: number; script: string }>;
    input_index: number;
    hash_type: number;
  };
  const tap = inspectTransaction(fromHex(bip341.unsigned_hex));
  const tapTx: BitcoinTx = {
    ...tap.tx,
    inputs: tap.tx.inputs.map((input, index) => ({
      ...input,
      value: bip341.utxos[index].value,
      script: fromHex(bip341.utxos[index].script),
      utxoKnown: true,
    })),
  };
  assert.equal(toHex(bip341Sighash(tapTx, bip341.input_index, bip341.hash_type)), bip341.sighash);
});

test("the browser refuses the same PSBTs the Python signer refuses", () => {
  const data = load("attest_crosscheck.json");
  const keys = signing(data.hybrid_public_key as string);
  const wpkh = signerFromSecret(fromHex((data.p2wpkh as { secret: string }).secret), "p2wpkh", keys);
  const tap = signerFromSecret(fromHex((data.p2tr as { secret: string }).secret), "p2tr", keys);
  const expected: Record<string, string> = {
    p2wsh: "P2WSH is not supported",
    p2sh: "P2SH is not supported",
    p2sh_p2wpkh: "P2SH-P2WPKH is not supported",
    annex: "the annex is not supported",
    sighash_single: "only SIGHASH_ALL (1) is implemented for BIP-143",
    merkle: "this signer only attests a Taproot key path with an empty script tree",
    script_path: "Taproot script-path PSBT fields are not supported",
    version2: "PSBT version 2 is not supported",
  };
  const refused = data.refuse as Record<string, string>;
  for (const [name, message] of Object.entries(expected)) {
    const signer = name === "merkle" || name === "script_path" ? tap : wpkh;
    assert.throws(() => preparePsbtSighash(parsePsbt(refused[name]), 0, signer), new RegExp(message.replace(/[()]/g, "\\$&")), name);
  }
});
