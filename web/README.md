# QRCLib web demo

Deployed at [https://pqcl.aiya.sh](https://pqcl.aiya.sh). The Bitcoin Lab is
[https://pqcl.aiya.sh/workbench](https://pqcl.aiya.sh/workbench).

The browser runs X-Wing and the hybrid signature with `@noble/post-quantum`,
matching `qrclib.hybrid`. The messages page builds the same `QRM2` mailbox
frame as `qrclib.messaging`. Hashes use `@noble/hashes`.

`/workbench` is the Bitcoin Lab:

- Tool 01 classifies scripts you paste. Nothing is looked up.
- Tool 02 shows published blockspace bounds from a vendored export and an
  Attack Lab that refuses a day count under the published floor. The Lab
  progress panel records the verified block-961,000 mainnet snapshot as P2MR
  v14 `CONFIRMED` at full claim level.
- Tool 03 attests a txid, or a version-0 PSBT sighash, for a P2WPKH or P2TR
  script and shows the 34-byte `OP_RETURN`.
- Tool 04 is a watch-only hygiene view of a paste or a local file. It can
  write an unsigned BIP-174 PSBT with `@scure/btc-signer`. You sign that
  PSBT in your own wallet. The page does not broadcast, and it refuses
  xpubs, xprvs, and WIF keys.

The Lab also shows the verified PQCL research results with the panel status
each run recorded (P2MR v14 and JPEG v5 `CONFIRMED`; the hash-wallet result
`CONFIRMED_PARTIAL`),
with the production crypto firewall note. Pages that do
that work carry a Zero-Network line. The envelope page does not: CKKS is not
evaluated here. Run `python examples/lhe_example.py` after
`pip install -e '.[fhe]'`.

See [docs/bitcoin-lab.md](../docs/bitcoin-lab.md) for the tool notes.

```bash
npm install
npm run dev
npm run lint
npm run test:vectors
npm run build
```
