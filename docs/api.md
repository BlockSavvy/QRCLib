# API

Install: `pip install -e .` from a checkout, or `pip install cryptography` plus
this package. CKKS: `pip install -e '.[fhe]'`.

Defaults are ML-KEM-768, ML-DSA-65, X-Wing, and the hybrid signature.
New code should call `qrclib.hybrid`.

## Key establishment

```python
from qrclib.hybrid import generate_kem_keys, encapsulate, decapsulate

public, secret = generate_kem_keys()          # 1216-byte pk, 32-byte sk
ciphertext, shared = encapsulate(public)      # 1120-byte ct, 32-byte secret
assert decapsulate(secret, ciphertext) == shared
```

Pure ML-KEM, when a protocol already has its own combiner:

```python
from qrclib.kem import generate_keys, encapsulate, decapsulate

public, secret = generate_keys()              # ML-KEM-768
public, secret = generate_keys("ML-KEM-1024")
ciphertext, shared = encapsulate(public)
assert decapsulate(secret, ciphertext) == shared
```

Secret keys carry a one-byte suite tag. Public keys and ciphertexts are raw
FIPS bytes. `encapsulate` returns `(ciphertext, shared_secret)`.

## Signatures

```python
from qrclib.hybrid import generate_sign_keys, sign, verify

public, secret = generate_sign_keys()         # ML-DSA-65 || Ed25519
signature = sign(secret, b"msg", context=b"app-v1")
assert verify(public, b"msg", signature, context=b"app-v1")
```

Pure ML-DSA:

```python
from qrclib.dsa import generate_keys, sign, verify

public, secret = generate_keys()              # ML-DSA-65
public, secret = generate_keys("ML-DSA-44")   # or "ML-DSA-87"
assert verify(public, b"msg", sign(secret, b"msg"))
```

`verify` returns `False` on failure. It does not raise.

## Seal and mailbox

```python
from qrclib.seal import seal, open_seal
blob = seal(recipient_public, b"payload", sender_secret, aad=b"file-id")
open_seal(recipient_secret, blob, sender_public, aad=b"file-id")
```

```python
from qrclib.messaging import Mailbox
alice, bob = Mailbox("alice"), Mailbox("bob")
offer = alice.offer(bob.kem.public_key)
alice.bind_peer(bob.signing.public_key)
bob.accept(offer, alice.signing.public_key)
assert bob.decrypt(alice.encrypt(b"hi")) == b"hi"
```

The mailbox frame is `QRM2`: magic, a type byte (`1` offer, `2` packet), a 4-byte payload length, the payload, and a hybrid signature over that prefix. The offer signature context is `qrclib-mailbox-offer-v2`. The packet context is `qrclib-mailbox-packet-v2`. Session HKDF info stays `qrclib-session-v1`, and the packet AEAD associated data stays `qrclib-msg-v1`. Bytes without the `QRM2` magic raise `VerificationFailed: unsupported mailbox version`.

## CKKS envelope

```python
from qrclib.hybrid import generate_kem_keys, generate_sign_keys
from qrclib.lhe import seal, evaluate, open_result

recipient, sender = generate_kem_keys(), generate_sign_keys()
env = seal([1.5, 2.5, 3.0], recipient.public_key, sender.secret_key)
result = evaluate(env, "mean", sender.public_key)   # no recipient secret
value = open_result(env, result, recipient.secret_key, sender.public_key)
```

Allowed ops: `sum`, `mean`, `shift`, `scale`, `mask`. Results are approximate.
The agent holding only `(env, sender_public)` cannot open the values.

## Bitcoin attestation

New code should use `PQAttestationSigner`. It derives a mainnet P2WPKH or
key-path P2TR script, then hybrid-signs a v2 statement over a txid or a
standard sighash. The hybrid signature layout is unchanged. The v2 message is
new, and it is not a new signature algorithm.

```python
from qrclib.bitcoin import PQAttestationSigner, SpendContext
signer = PQAttestationSigner.generate(SpendContext.P2WPKH)
att = signer.attest_txid("ab" * 32)
assert att.verify()
script = att.op_return_script()   # 34 bytes: OP_RETURN PUSH32 commitment

# BIP-143 SIGHASH_ALL, or BIP-341 key path from a version-0 PSBT.
# att = signer.attest_transaction(tx, 0)
# att = signer.attest_psbt(psbt_bytes, 0)
```

`QuantumProtectedWallet` still signs the v1 P2PKH statement. Constructing it
raises `DeprecationWarning`. Those statement bytes are unchanged.

P2WPKH sighashes other than `SIGHASH_ALL`, Taproot script paths, the annex,
P2SH, P2SH-P2WPKH, P2WSH, and PSBT version 2 are refused. A txid commitment
does not prove spend control. See `SECURITY.md`. This is not a consensus change.

`qrclib.exposure.classify_outputs` labels addresses and scriptPubKeys you
already have. It does not read the chain. A hash-only output is reported as
`unknown, not checked` unless the transaction you passed reveals the key.

The Bitcoin Lab at `/workbench` is documented in [bitcoin-lab.md](bitcoin-lab.md).
Tool 01 is this classifier. Tool 03 is the browser form of
`PQAttestationSigner`. Tool 04 can write an unsigned BIP-174 version-0 PSBT
in the browser from those labels. That export is not a Python call. It does
not sign, and it does not broadcast. xpubs, xprvs, and WIF keys are refused.

## Names that moved

| 0.1 | 1.0 |
| --- | --- |
| `src.kyber.generate_keys()` dicts | `qrclib.kem.generate_keys()` raw bytes, or `qrclib.kyber` as an alias |
| `src.dilithium` private-then-public dicts | `qrclib.dsa`, public key first |
| NTT helpers in `utils` | removed |
| Fake forward secrecy | not claimed |
