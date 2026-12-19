# QRCLib

Post-quantum primitives for Python, wrapped rather than reimplemented.

ML-KEM (FIPS 203) and ML-DSA (FIPS 204) come from
[pyca/cryptography](https://cryptography.io) 48 or newer. The recommended
calls are hybrid: X-Wing (ML-KEM-768 + X25519) for key establishment, and
ML-DSA-65 + Ed25519 for signatures. An optional CKKS envelope
([TenSEAL](https://github.com/OpenMined/TenSEAL)) lets a computation agent
sum or average numbers it cannot read.

The pure-Python Kyber and Dilithium files in earlier revisions were teaching
stubs. They hashed stand-ins and returned them as ciphertexts. They have been
removed. Read [SECURITY.md](SECURITY.md) before using this for anything real.

## Install

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"          # tests
pip install -e ".[fhe]"          # CKKS envelope, optional
```

Python 3.10+. No system C library to compile: `cryptography` ships wheels.

## Use

```python
from qrclib.hybrid import (
    generate_kem_keys, encapsulate, decapsulate,
    generate_sign_keys, sign, verify,
)

public, secret = generate_kem_keys()
ciphertext, shared = encapsulate(public)
assert decapsulate(secret, ciphertext) == shared

verify_key, sign_key = generate_sign_keys()
signature = sign(sign_key, b"hello")
assert verify(verify_key, b"hello", signature)
```

Pure ML-KEM-768 / ML-KEM-1024 and ML-DSA-44 / 65 / 87 are in `qrclib.kem` and
`qrclib.dsa`. `qrclib.kyber` and `qrclib.dilithium` are names only: the bytes
are FIPS 203 and 204, not Round-3 Kyber or Dilithium.

| Call | Sizes |
| --- | --- |
| X-Wing public / secret / ciphertext | 1216 / 32 / 1120 |
| Hybrid signature public / secret / signature | 1984 / 64 / 3373 |
| ML-KEM-768 public / ciphertext | 1184 / 1088 |
| ML-DSA-65 public / signature | 1952 / 3309 |

`encapsulate` returns `(ciphertext, shared_secret)`.

## Examples

From the repository root, after `pip install -e .`:

```bash
python examples/key_exchange_example.py
python examples/signature_example.py
python examples/secure_messaging.py
python examples/secure_file_storage.py
python examples/blockchain_example.py
python examples/bitcoin_protection_example.py
python examples/web_api_example.py
python examples/lhe_example.py          # needs the fhe extra
pytest -q
```

The Bitcoin example signs an off-chain attestation and prints a 34-byte
`OP_RETURN` commitment. `PQAttestationSigner` does this for a P2WPKH or
key-path P2TR output. `QuantumProtectedWallet` is the older P2PKH statement
and warns on use. Neither changes Bitcoin consensus. The workbench hygiene
view is separate: it classifies coins you paste or load from a file, and it can write an unsigned BIP-174 PSBT for you to sign elsewhere. It holds no key and it does not broadcast.
The messaging
example is not forward secret. The lattice example is approximate and assumes
a semi-honest agent. All three limits are spelled out in
[SECURITY.md](SECURITY.md) and [docs/api.md](docs/api.md).

## Demo

The Next.js app in [`web/`](web/) is what [pqcl.aiya.sh](https://pqcl.aiya.sh) deploys.
The browser runs the same X-Wing and hybrid signature constructions as `qrclib.hybrid` (`@noble/post-quantum`),
and hashes with `@noble/hashes`.
`/hash` runs SLH-DSA-SHA2-128f in the browser only. `cryptography` 50 does not ship FIPS 205, and this
library does not vendor a second copy. The mailbox wire format is `QRM2`: an offer and a packet carry
an explicit type covered by the hybrid signature, and unversioned mailbox bytes are rejected. The
mailbox is not forward secret. The Bitcoin Lab classifies
scripts you paste, shows published blockspace bounds from a vendored research export, shows verified PQCL Lab progress labelled `CONFIRMED_PARTIAL`, can commit 32 bytes for a P2WPKH or P2TR sighash, and can show a watch-only hygiene view of a paste or a local file. That view can also write an unsigned version-0 PSBT. You sign it in your own wallet. The page holds no key, does not broadcast, and does not read the chain. It does
not change consensus. Pages that run that cryptography in the browser are marked Zero-Network. The envelope page
is not, because CKKS stays in `examples/lhe_example.py`.

## Layout

```
src/qrclib/kem.py        ML-KEM
src/qrclib/dsa.py        ML-DSA
src/qrclib/hybrid.py     X-Wing and the hybrid signature
src/qrclib/seal.py       AES-GCM under X-Wing, signed
src/qrclib/messaging.py  two-party mailbox
src/qrclib/bitcoin.py    off-chain P2WPKH and P2TR attestation
src/qrclib/exposure.py   quantum-exposure labels for scripts you already have
src/qrclib/lhe.py        CKKS envelope (optional)
```

Screenshots of the previous demo UI are in `screenshots/archive/`. They are
not the current pages. The same files used to be served from
`web/public/screenshots/` and were removed from there; nothing in the app
referenced them.

## License

MIT. Copyright (c) 2024 BlockSavvy. See [LICENSE](LICENSE).
