# QRCLib web demo

Deployed at [pqcl.aiya.sh](https://pqcl.aiya.sh).

The browser runs X-Wing and the hybrid signature with `@noble/post-quantum`, matching `qrclib.hybrid`.
Hashes use `@noble/hashes`. The Bitcoin Workbench attests a txid for a P2WPKH or P2TR script in the browser, classifies scripts you paste, and shows Tool 02 blockspace bounds from a vendored export.
Pages that do that work carry a Zero-Network line. The envelope page does not: CKKS is not evaluated here.
Run `python examples/lhe_example.py` after `pip install -e '.[fhe]'`.

```bash
npm install
npm run dev
```
