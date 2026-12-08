import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { classifyOutputs } from "./exposure.ts";
import {
  BASE_ASSUMPTIONS,
  EXAMPLE_LISTUNSPENT,
  amountSentence,
  buildHygieneView,
  formatHygieneContext,
  parseCoinFile,
  type AmountSplit,
  type HygieneView,
} from "./hygiene.ts";

const XPUB = "xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2";
const XPRV = "xprv6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2";
const WIF = "KwFfpDsaF7yxCELuyrH9gP5XL7TAt5b9HPWC1xCQbmrxvhJgMQHb";
const HEX32 = "1111111111111111111111111111111111111111111111111111111111111111";
const P2WPKH = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const TX = "a".repeat(64);

function flat(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item));
}

function viewOf(input: { paste?: string; rawTxHex?: string; ignoreReveals?: boolean; fileText?: string | null } = {}): HygieneView {
  return buildHygieneView({
    paste: input.paste ?? "",
    rawTxHex: input.rawTxHex ?? "",
    ignoreReveals: input.ignoreReveals ?? false,
    fileText: input.fileText ?? null,
  });
}

function group(view: HygieneView, id: string) {
  return view.groups.find((item) => item.id === id);
}

test("listunspent JSON keeps bitcoin decimals exact and separates a missing amount", () => {
  const parsed = parseCoinFile(`[
    {"txid":"${TX}","vout":0,"address":"${P2WPKH}","amount":0.01500000},
    {"txid":"${"b".repeat(64)}","vout":1,"address":"${P2WPKH}","amount":0.00000001},
    {"txid":"${"c".repeat(64)}","vout":2,"scriptPubKey":"76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac","amount":50.00000000,"label":"genesis style"},
    {"txid":"${"d".repeat(64)}","vout":3,"address":"1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"}
  ]`);
  assert.equal(parsed.error, null);
  assert.equal(parsed.kind, "listunspent");
  assert.equal(parsed.coins.length, 4);
  assert.equal(parsed.coins[0].amountSats, 1_500_000n);
  assert.equal(parsed.coins[1].amountSats, 1n);
  assert.equal(parsed.coins[2].amountSats, 5_000_000_000n);
  assert.equal(parsed.coins[3].amountSats, null);
  assert.equal(parsed.coins[0].unspent, "stated unspent in the exported file; not verified by this page");
  assert.match(parsed.notes.join(" "), /converted to satoshis/);
});

test("a JSON-RPC envelope is accepted and an error envelope is not echoed", () => {
  const ok = parseCoinFile(
    `{"result":[{"txid":"${TX}","vout":0,"address":"${P2WPKH}","amount":0.5}],"error":null,"id":"listunspent"}`,
  );
  assert.equal(ok.error, null);
  assert.equal(ok.coins[0].amountSats, 50_000_000n);
  const secret = `${XPUB} should not leak`;
  const bad = parseCoinFile(`{"result":null,"error":{"code":-1,"message":"${secret}"},"id":1}`);
  assert.match(bad.error ?? "", /error/);
  assert.equal(bad.coins.length, 0);
  assert.equal(flat(bad).includes(XPUB), false);
  assert.equal(flat(bad).includes(secret), false);
});

test("malformed input is refused without a zero total", () => {
  const broken = parseCoinFile("{");
  assert.equal(broken.kind, "malformed");
  assert.equal(broken.coins.length, 0);
  assert.match(broken.error ?? "", /did not parse/);
  assert.doesNotMatch(broken.error ?? "", /0 sats/);
  const shape = parseCoinFile("{\"wallet\":true}");
  assert.equal(shape.coins.length, 0);
  assert.match(shape.error ?? "", /not Bitcoin Core listunspent/);
  const both = parseCoinFile("amount_sats,amount_btc\n1,1\n");
  assert.match(both.error ?? "", /both amount_sats and amount_btc/);
  assert.equal(both.coins.length, 0);
  const wide = parseCoinFile(`${P2WPKH},${TX},0,1,label,extra`);
  assert.equal(wide.coins.length, 0);
  assert.equal(wide.refusals.length, 1);
  assert.match(wide.refusals[0].reason, /documented CSV/);
  assert.equal(flat(wide).includes("extra"), false);
  const badAmount = viewOf({
    fileText: `address_or_script,txid,vout,amount_sats,label\n${P2WPKH},${TX},0,not-a-number,example`,
  });
  assert.equal(badAmount.fileError, null);
  assert.equal(badAmount.coinCount, 1);
  assert.equal(badAmount.groups[0]?.amounts.unknownCount, 1);
  assert.equal(badAmount.groups[0]?.amounts.knownSats, 0n);
  assert.match(badAmount.groups[0]?.amountText ?? "", /plus 1 coin whose value is unknown/);
  assert.doesNotMatch(badAmount.groups[0]?.amountText ?? "", /^0 sats$/);
});

test("xpub, xprv, WIF, descriptors, and a 32-byte hex line are not displayed", () => {
  const cases = [
    XPUB,
    XPRV,
    WIF,
    HEX32,
    `wpkh(${XPUB}/0/0)`,
    `sh(wpkh(${XPRV}/0/0))`,
    `ypub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2`,
  ];
  for (const secret of cases) {
    const parsed = parseCoinFile(secret);
    assert.equal(flat(parsed).includes(secret), false, secret.slice(0, 12));
    assert.equal(parsed.coins.length, 0, secret.slice(0, 12));
    const pasted = viewOf({ paste: secret });
    assert.equal(flat(pasted).includes(secret), false, secret.slice(0, 12));
    assert.equal(pasted.groups.every((item) => item.ruleId === null), true, secret.slice(0, 12));
  }
  const row = parseCoinFile(`${WIF},${TX},0,1,savings`);
  assert.equal(flat(row).includes(WIF), false);
  assert.equal(flat(row).includes("savings"), false);
  assert.equal(row.coins.length, 0);
  const hiddenScript = parseCoinFile(
    `[{"txid":"${TX}","vout":0,"scriptPubKey":"${HEX32}","address":"${P2WPKH}","amount":1,"desc":"pk(${XPUB})"}]`,
  );
  assert.equal(hiddenScript.coins.length, 1);
  assert.equal(hiddenScript.coins[0].body, P2WPKH);
  assert.equal(flat(hiddenScript).includes(HEX32), false);
  assert.equal(flat(hiddenScript).includes(XPUB), false);
  assert.match(hiddenScript.notes.join(" "), /not displayed/);
});

test("the documented CSV reads satoshis, a decimal bare amount as bitcoin, and a quoted label", () => {
  const csv = [
    "address_or_script,txid,vout,amount_sats,label",
    `${P2WPKH},${TX},1,1500000,"gift, savings"`,
    `0014751e76e8199196d454941c45d1b3a323f1433bd6,${"b".repeat(64)},0,,second`,
  ].join("\n");
  const parsed = parseCoinFile(csv);
  assert.equal(parsed.error, null);
  assert.equal(parsed.coins.length, 2);
  assert.equal(parsed.coins[0].amountSats, 1_500_000n);
  assert.equal(parsed.coins[0].label, "gift, savings");
  assert.equal(parsed.coins[0].outpoint, `${TX}:1`);
  assert.equal(parsed.coins[0].unspent, "unknown, not checked");
  assert.equal(parsed.coins[1].amountSats, null);
  assert.match(parsed.notes.join(" "), /amount_sats were read as satoshis/);
  const bare = parseCoinFile(`${P2WPKH},${TX},0,0.01500000`);
  assert.equal(bare.coins[0].amountSats, 1_500_000n);
  assert.match(bare.notes.join(" "), /decimal point was read as bitcoin/);
  const whole = parseCoinFile(`${P2WPKH},${TX},0,1500000`);
  assert.equal(whole.coins[0].amountSats, 1_500_000n);
  assert.match(whole.notes.join(" "), /whole-number CSV amount was read as satoshis/);
});

test("the example file groups by rule, detects reuse, and keeps known and unknown apart", () => {
  const view = viewOf({ fileText: EXAMPLE_LISTUNSPENT });
  assert.equal(view.fileError, null);
  assert.equal(view.coinCount, 5);
  assert.equal(flat(view).includes(XPUB), false);
  assert.match(view.fileNotes.join(" "), /extended key/);
  assert.match(view.fileNotes.join(" "), /not displayed/);
  assert.deepEqual(
    view.groups.map((item) => item.id),
    ["R1", "R3", "R5", "R6"],
  );
  assert.equal(group(view, "R1")?.amounts.knownSats, 100_000_000n);
  assert.equal(group(view, "R1")?.amounts.unknownCount, 0);
  assert.equal(group(view, "R3")?.amounts.knownSats, 10_000n);
  assert.equal(group(view, "R5")?.amounts.knownSats, 1_500_000n);
  assert.equal(group(view, "R5")?.amounts.unknownCount, 1);
  assert.equal(group(view, "R5")?.amountText, "1,500,000 sats known, plus 1 coin whose value is unknown");
  assert.equal(group(view, "R6")?.amounts.knownSats, 5_000_000_000n);
  assert.equal(view.exposedAtRest.knownSats, 100_010_000n);
  assert.equal(view.exposedAtRest.unknownCount, 0);
  assert.equal(view.exposedAtRestText, "100,010,000 sats known, plus 0 coins whose value is unknown");
  assert.equal(amountSentence(view.exposedAtRest), "100010000 sats known, plus 0 coins whose value is unknown");
  assert.notEqual(view.exposedAtRestText, "100,010,000 sats");
  assert.equal("totalSats" in view, false);
  assert.equal("totalSats" in view.exposedAtRest, false);
  assert.equal(view.reuse.length, 1);
  assert.equal(view.reuse[0].count, 2);
  assert.equal(view.reuse[0].amounts.knownSats, 1_500_000n);
  assert.equal(view.reuse[0].amounts.unknownCount, 1);
  assert.equal(view.setRuleId, "R1");
  assert.equal(view.setScore, 100);
  assert.match(view.highestRuleText, /not a hygiene score/);
  assert.match(view.p2trText, /not a hygiene improvement/);
  assert.equal(view.p2mrLabel, "BIP-360 is a Draft; assumes BIP-360 activation [HYP]");
  assert.equal(view.tool02Href, "/workbench?tool=02&hygiene_exposed_sats=100010000&hygiene_exposed_unknown=0");
  const r1 = group(view, "R1");
  assert.equal(r1?.coins[0].unspent.includes("stated unspent"), true);
  assert.match(r1?.guidance ?? "", /does not sign/);
  assert.match(r1?.guidance ?? "", /fresh address that has not been used/);
});

test("reuse is counted across the paste and the file, and a supplied transaction can reveal a key", () => {
  const file = `[{"txid":"${TX}","vout":1,"address":"${P2WPKH}","amount":0.01000000}]`;
  const view = viewOf({ paste: P2WPKH, fileText: file });
  assert.equal(view.reuse.length, 1);
  assert.equal(view.reuse[0].count, 2);
  assert.equal(group(view, "R5")?.coins.length, 2);
  assert.equal(group(view, "R5")?.amounts.knownSats, 1_000_000n);
  assert.equal(group(view, "R5")?.amounts.unknownCount, 1);
  const origins = group(view, "R5")?.coins.map((coin) => coin.origin).sort();
  assert.deepEqual(origins, ["from your exported file; not verified by this page", "pasted by user"]);

  const vectors = JSON.parse(readFileSync(new URL("../../tests/vectors/exposure_cases.json", import.meta.url), "utf8")) as {
    cases: Array<{ name: string; text: string; raw_tx_hex: string | null; ignore_reveals: boolean }>;
  };
  const reveal = vectors.cases.find((item) => item.name === "reveal-p2wpkh");
  assert.ok(reveal);
  const revealed = viewOf({ paste: reveal.text, rawTxHex: reveal.raw_tx_hex ?? "", ignoreReveals: false });
  assert.equal(revealed.setRuleId, "R4");
  assert.equal(group(revealed, "R4")?.coins[0].chainStatus, "revealed in the supplied transaction");
  const ignored = viewOf({ paste: reveal.text, rawTxHex: reveal.raw_tx_hex ?? "", ignoreReveals: true });
  assert.notEqual(ignored.setRuleId, "R4");
});

test("paste-only hygiene matches Tool 01 coin for coin", () => {
  const data = JSON.parse(readFileSync(new URL("../../tests/vectors/exposure_cases.json", import.meta.url), "utf8")) as {
    cases: Array<{
      name: string;
      text: string;
      raw_tx_hex: string | null;
      ignore_reveals: boolean;
    }>;
  };
  for (const item of data.cases) {
    const report = classifyOutputs(item.text, item.raw_tx_hex, item.ignore_reveals);
    const view = viewOf({ paste: item.text, rawTxHex: item.raw_tx_hex ?? "", ignoreReveals: item.ignore_reveals });
    assert.equal(view.coinCount, report.items.length, item.name);
    assert.equal(view.setScore, report.setScore, item.name);
    assert.equal(view.setRuleId, report.setRuleId, item.name);
    assert.equal(view.txError, report.txError, item.name);
    const coins = view.groups.flatMap((entry) => entry.coins);
    report.items.forEach((expected) => {
      const key = `${expected.source}-${expected.index}-${expected.scriptHex ?? expected.label}`;
      const coin = coins.find((candidate) => candidate.key === key);
      assert.ok(coin, `${item.name} ${key}`);
      assert.equal(coin.ruleId, expected.ruleId, item.name);
      assert.equal(coin.score, expected.score, item.name);
      assert.equal(coin.kind, expected.kind, item.name);
      assert.equal(coin.chainStatus, expected.chainStatus, item.name);
      assert.equal(coin.label, expected.label, item.name);
      assert.equal(coin.reuseCount, expected.reuseCount, item.name);
      assert.equal(coin.scriptHex, expected.scriptHex, item.name);
    });
    if (item.name === "wif-refused" || item.name === "xpub-refused" || item.name === "hex32-hidden") {
      assert.equal(flat(view).includes(item.text), false, item.name);
    }
  }
});

test("assumptions name P2MR and P2TR, and empty categories are not called zero", () => {
  const p2mr = BASE_ASSUMPTIONS.find((item) => item.id === "p2mr");
  assert.equal(p2mr?.label, "BIP-360 is a Draft; assumes BIP-360 activation [HYP]");
  assert.match(BASE_ASSUMPTIONS.find((item) => item.id === "p2tr")?.text ?? "", /Moving to P2TR is not a hygiene improvement/);
  const lone = viewOf({ paste: P2WPKH });
  assert.match(lone.exposedAtRestText, /No coin in this load is exposed at rest/);
  assert.doesNotMatch(lone.exposedAtRestText, /0 sats known/);
  assert.equal(lone.tool02Href, null);
  const split: AmountSplit = { knownSats: 5n, knownCount: 1, unknownCount: 0 };
  assert.match(amountSentence(split), /plus 0 coins whose value is unknown/);
  assert.notEqual(amountSentence(split), "5 sats");
});

test("Tool 02 context is display text and Tool 04 source does not call the network", () => {
  assert.equal(formatHygieneContext(""), null);
  assert.equal(formatHygieneContext("?tool=02"), null);
  const note = formatHygieneContext("?tool=02&hygiene_exposed_sats=100010000&hygiene_exposed_unknown=1");
  assert.match(note ?? "", /100010000 sats known, plus 1 coin whose value is unknown/);
  assert.match(note ?? "", /display only/);
  assert.match(note ?? "", /not scaled/);
  assert.match(note ?? "", /assumes BIP-360 activation/);
  assert.match(formatHygieneContext("?hygiene_exposed_sats=1.5&hygiene_exposed_unknown=0") ?? "", /No exposed amount is shown/);

  const files = ["hygiene.ts", "unsigned-plan.ts", "../components/hygiene-tool.tsx"];
  for (const name of files) {
    const source = readFileSync(new URL(name, import.meta.url), "utf8");
    assert.equal(/\bfetch\s*\(/.test(source), false, name);
    assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(source), false, name);
    assert.equal(/from\s+["'][^"']*\/psbt["']/.test(source), false, name);
    assert.equal(/from\s+["']\.\/psbt["']/.test(source), false, name);
    assert.equal(/from\s+["'][^"']*blockspace/.test(source), false, name);
    assert.equal(/QuantumProtectedWallet/.test(source), false, name);
    assert.equal(/\bparseFloat\s*\(/.test(source), false, name);
    assert.equal(/\bsign(?:Idx)?\s*\(/.test(source), false, name);
    assert.equal(/\bfinalize(?:Idx)?\s*\(/.test(source), false, name);
  }
  const plan = readFileSync(new URL("unsigned-plan.ts", import.meta.url), "utf8");
  assert.match(plan, /@scure\/btc-signer/);
  assert.doesNotMatch(plan, /\bWIF\b|\bgetAddress\b|randomPrivateKey/);
  const tool02 = readFileSync(new URL("../components/blockspace-tool.tsx", import.meta.url), "utf8");
  assert.match(tool02, /formatHygieneContext/);
  assert.match(tool02, /data-testid="hygiene-context"/);
  assert.equal(/\bfetch\s*\(/.test(tool02), false);
  assert.equal(/XMLHttpRequest|WebSocket|sendBeacon/.test(tool02), false);
  assert.doesNotMatch(tool02, /assessClaim\(\{[^}]*hygiene/);
});
