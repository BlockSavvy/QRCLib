# QRCLib web demo

Deployed at [pqcl.aiya.sh](https://pqcl.aiya.sh).

The browser runs X-Wing and the hybrid signature with `@noble/post-quantum`, matching `qrclib.hybrid`.
The messages page builds the same `QRM2` mailbox frame as `qrclib.messaging`.
Hashes use `@noble/hashes`. The Bitcoin Lab (`/workbench`) attests a txid for a P2WPKH or P2TR script in the browser, classifies scripts you paste, shows Tool 02 blockspace bounds from a vendored export, shows verified PQCL Lab progress labelled `CONFIRMED_PARTIAL`, and shows a watch-only hygiene view of a paste or a local file. Tool 04 can write an unsigned BIP-174 PSBT with `@scure/btc-signer`. You sign that PSBT in your own wallet. The page does not broadcast.
Pages that do that work carry a Zero-Network line. The envelope page does not: CKKS is not evaluated here.
Run `python examples/lhe_example.py` after `pip install -e '.[fhe]'`.

```bash
npm install
npm run dev
```
