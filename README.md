# QRCLib

QRCLib is a post-quantum library and a browser lab. Production calls wrap NIST
standards. The Bitcoin Lab classifies scripts
you paste, shows published migration bounds, commits 32 bytes without changing
consensus, and reviews coin hygiene. Miners still check secp256k1. None of
these tools makes coins quantum-safe.

- Live site: [https://pqcl.aiya.sh](https://pqcl.aiya.sh)
- Bitcoin Lab: [https://pqcl.aiya.sh/workbench](https://pqcl.aiya.sh/workbench)

## Production Crypto Firewall

Production Crypto Firewall: research bounds and estimators are research-only.
Production QRCLib ships only NIST FIPS 203/204/205 and peer-reviewed Bitcoin
standards. PQCL Lab research wins feed benchmarks, estimators, formal proofs,
and BIP/Delving drafts. They never become unstandardized signing code.

Read [SECURITY.md](SECURITY.md) before using this for anything real.

## Bitcoin Lab

The Next.js app in [`web/`](web/) is what [pqcl.aiya.sh](https://pqcl.aiya.sh)
deploys. `/workbench` is the Bitcoin Lab. Tools 01–04 run in the browser, hold
no spending key, do not broadcast, and do not read the chain. Full notes are
in [docs/bitcoin-lab.md](docs/bitcoin-lab.md).

| Tool | Name | What it does |
| --- | --- | --- |
| 01 | BTC Quantum Exposure Auditor | Paste addresses, scriptPubKeys, or outputs. The auditor labels whether a secp256k1 key is already public. Nothing is looked up. |
| 02 | Blockspace Estimator + P2MR Attack Lab | Shows published migration-day bounds and refuses a day count under the published floor. The Lab also records the verified mainnet snapshot at block 961,000. |
| 03 | Attestation & PSBT Proof Studio | Hybrid-signs a txid, or the BIP-143 / BIP-341 sighash of a version-0 PSBT, and shows the 34-byte `OP_RETURN`. The PSBT is not modified. |
| 04 | Watch-Only Quantum-Hygiene Wallet | Local paste or file import, Tool 01 labels, and an unsigned BIP-174 PSBT. You sign that PSBT elsewhere. xpubs, xprvs, and WIF keys are refused. |

Tool 02 day-count tables still copy the vendored export
`web/data/p2mr_blockspace_tool02_v7.json`. The block-961,000 mainnet census
sits in the Lab progress panel as P2MR v14 `CONFIRMED` research at full claim
level. Queueing and fees are out of scope for the v7 estimator tables. P2MR
bounds assume BIP-360 activation. Full notes are in
[docs/p2mr-migration-bounds.md](docs/p2mr-migration-bounds.md).

## Verified Research Highlights

Three panel-reviewed results sit in the Lab. P2MR v14 and JPEG v5 are
labelled `CONFIRMED`. The hash-wallet result remains labelled `CONFIRMED_PARTIAL`. None of them is production
guidance, and none of them changes Bitcoin consensus.

| Result | Status | Verified figures |
| --- | --- | --- |
| P2MR Mainnet Migration Bounds (v14) | `CONFIRMED` | Full claim level. Run `2026-12-21-1711-p2mr-mainnet-bounds-v14`. Null 0/840, `p = 0.0011890606420927466`. Block 961,000 mainnet snapshot (2026-08-04 UTC): strict reuse `93,793,652` outputs; all exposed `94,014,109` outputs (P2PK `44,634`; P2PKH `17,455,108`; P2WPKH `22,193,221`; P2TR `54,321,146`). Ownership envelope exact on `162/162` rows. Delayed arrivals exact on `432/432` rows. Closed all-exposed SHRINCS depth-1 10% detail row: `341,018` blocks = `2,368.180556` days. Fee-conditioned coverage without subsidy `0.016030562`–`0.333396448` (`1.603%`–`33.340%`); full unsponsored migration infeasible in all `216` scenarios. |
| Stateful Hash-Wallet Safety Invariants (v10) | `CONFIRMED_PARTIAL` | Null 0/462, `p = 1/463`. Independently verified TLA+ invariants: `209/209` critical properties, `24/24` sweeps, `13/13` injected defects caught. |
| JPEG-Resistance Witness Bounds (v5) | `CONFIRMED` | Full claim level. Run `2026-12-23-0620-jpeg-resistance-v5`. Null 0/3,600, `p = 0.0002777`. Per fixed public key, per signature: ML-DSA-65 honest key `R_0 = 1,759 B`, honest-key `L_0(16) = 2,136 B`, malicious key `R_5 = 3,199 B` (tight on the `z`-plane); SLH-DSA-SHA2-128f `16,480 B` tight; SHRINCS stateless `5,072 B` tight; SHRINCS stateful depth 1 `0 B` free-choice for a compliant signer, `16 B` / `17 B` for a malicious key holder. M-B consensus-verifiable `t1` check cuts the malicious-key maximum by `288 B` (to `2,911 B`). Honest-key ML-DSA-65 gap D2 open. |

P2MR v14 caveats, kept with the headline: best-case sponsored minimums assume
reserved block space and BIP-360 activation (144 blocks/day); the real wallet
ownership graph is `UNKNOWN` (bracketed `pool <= detail <= solo`); conditional
ARX fee-market elasticity is not causal (the short-run training CI includes
zero; the post-snapshot window 2026-08-04 to 2026-12-18 beats persistence);
SHRINCS is a draft (BIP-363) with an author-stated security target; WOTS+C and
Fireblocks PQB proxy security levels are `UNKNOWN`. Lineage: v12 was
`CONFIRMED_PARTIAL` (PR #8); v13 failed its null test (`40/840`) because of a
lab checker candidate-mode gap and is recorded as failed, never rescued; v14
is a fresh run on the unchanged package.

JPEG v5 caveats, kept with the headline: the honest-key ML-DSA-65 gap between
`L_0(16) = 2,136 B` and `UB_{0,z}(16) = 3,173 B` (`1,037 B`) remains open;
stuffed signatures are publicly decodable, and no stealth is claimed;
compliant-signer bounds do not constrain a malicious key holder; SHRINCS is a
draft (BIP-363). The stateful SHRINCS `16 B` / `17 B` rows independently
verify `shrincs.review` (2026-12-12/13). Lineage: v2 was
`CONFIRMED_PARTIAL`; v3 and v4 ended `CONFIRMED_PARTIAL` and are archived,
never rescued; v5 is a fresh run. Full notes are in
[docs/jpeg-resistance-bounds.md](docs/jpeg-resistance-bounds.md).

## Library

ML-KEM (FIPS 203) and ML-DSA (FIPS 204) come from
[pyca/cryptography](https://cryptography.io) 48 or newer. The recommended
calls are hybrid: X-Wing (ML-KEM-768 + X25519) for key establishment, and
ML-DSA-65 + Ed25519 for signatures. An optional CKKS envelope
([TenSEAL](https://github.com/OpenMined/TenSEAL)) lets a computation agent
sum or average numbers it cannot read.

`/hash` on the live site runs SLH-DSA-SHA2-128f (FIPS 205) in the browser.
`cryptography` 50 does not ship FIPS 205, and this library does not vendor a
second copy.

The pure-Python Kyber and Dilithium files in earlier revisions were teaching
stubs. They hashed stand-ins and returned them as ciphertexts. They have been
removed.

### Install

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"          # tests
pip install -e ".[fhe]"          # CKKS envelope, optional
```

Python 3.10+. No system C library to compile: `cryptography` ships wheels.

### Use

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

### Examples and tests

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
and warns on use. Neither changes Bitcoin consensus.

The messaging example is not forward secret. The lattice example is
approximate and assumes a semi-honest agent. Those limits are spelled out in
[SECURITY.md](SECURITY.md) and [docs/api.md](docs/api.md).

### Web app

```bash
cd web
npm install
npm run dev
npm run lint
npm run test:vectors
npm run build
```

The browser runs the same X-Wing and hybrid signature constructions as
`qrclib.hybrid` (`@noble/post-quantum`), and hashes with `@noble/hashes`.
The mailbox wire format is `QRM2`: an offer and a packet carry an explicit
type covered by the hybrid signature, and unversioned mailbox bytes are
rejected. The mailbox is not forward secret. Pages that run cryptography in
the browser are marked Zero-Network. The envelope page is not, because CKKS
stays in `examples/lhe_example.py`.

The other live pages are Exchange, Sign, Hash, Mail, the older P2PKH Bitcoin
page, and Envelope.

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
web/                     Next.js lab deployed at pqcl.aiya.sh
docs/                    API, implementation, Bitcoin Lab, P2MR v14, and JPEG v5 notes
```

## License

MIT. Copyright (c) 2024 BlockSavvy. See [LICENSE](LICENSE).
