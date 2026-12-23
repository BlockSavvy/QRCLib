# Implementation

QRCLib does not implement lattice arithmetic. `cryptography` 48 and later
does, in Rust, and that is the only backend. ML-KEM-512 is not in that
wheel; 768 and 1024 are. ML-DSA-44, 65, and 87 are.

## X-Wing

`qrclib.hybrid` follows draft-connolly-cfrg-xwing-kem (dated 2026-09-23):

1. `SHAKE256(sk, 96)` splits into a 64-byte ML-KEM seed (`d || z`) and a
   32-byte X25519 scalar.
2. Encapsulation draws a fresh X25519 ephemeral, appends its public key to
   the ML-KEM-768 ciphertext, and combines with SHA3-256.
3. The label is the six bytes `5c2e2f2f5e5c`.

A frozen combiner vector lives in `tests/test_primitives.py`. Key generation
from a fixed seed is deterministic. Encapsulation is not.

## Hybrid signature

`QRCL-HYBRID-SIGN-v1` signs

```
domain || len(context) || context || message
```

with ML-DSA-65 (empty internal context) and Ed25519, and concatenates the
signatures (3309 + 64). The public key is the concatenation of the raw
public keys (1952 + 32). The secret is the two seeds (32 + 32).

## Envelope bytes

`QRS1` seals are X-Wing ciphertext, AES-256-GCM, and a hybrid signature over
the prefix plus associated data. The data key is `HKDF-SHA256` with salt
`qrclib-v1` and info `qrclib-seal-v1`.

`QRLHE1` adds a TenSEAL public context and one CKKS ciphertext per number.
The secret context is itself a `QRS1` seal with associated data `lhe-secret`.
Evaluation (`QRLHR1`) does not carry a signature. See `SECURITY.md` for the
semi-honest agent.

CKKS parameters: polynomial degree 8192, coefficient moduli `[50, 30, 50]`,
scale `2^30`. Addition and plaintext multiplication only, so no Galois keys
and no relinearization keys. That is why the public context stays under a
megabyte instead of tens of megabytes. It is also why the only filters on
offer are plaintext masks the agent already knows.

## Mailbox

`QRM2` frames an offer and a packet:

```
QRM2 || type || uint32be payload_len || payload || hybrid signature
```

Type `1` is an offer. Its payload is an X-Wing ciphertext (1120 bytes), and the
signature context is `qrclib-mailbox-offer-v2`. Type `2` is a packet. Its
payload is a 12-byte nonce followed by an AES-256-GCM ciphertext, and the
signature context is `qrclib-mailbox-packet-v2`. The signature covers the
magic, the type, the length, and the payload. Bytes that do not start with
`QRM2` are rejected as an unsupported mailbox version. The previous
unversioned layout is not read.

The session key is still `HKDF-SHA256` with salt `qrclib-v1` and info
`qrclib-session-v1`. Packet associated data is still `qrclib-msg-v1`. The
hybrid signature algorithm is unchanged.

## Bitcoin statements

`QuantumProtectedWallet` signs `QRCL-BTC-ATTEST-v1` over a display-order txid,
a compressed secp256k1 key, the hybrid public key, and a timestamp. That
layout is unchanged.

`PQAttestationSigner` signs `QRCL-BTC-ATTEST-v2`. The fields are a context
byte (`1` P2WPKH, `2` P2TR), a digest kind (`1` txid, `2` BIP-143, `3`
BIP-341), the 32-byte digest, the scriptPubKey, the same 33-byte compressed
key, the hybrid public key, and the timestamp. The hybrid signature wrapped
around that message is still ML-DSA-65 concatenated with Ed25519. P2WPKH and
P2TR scripts and sighashes follow BIP-141, BIP-143, BIP-340, BIP-341, and
BIP-174. PSBT version 2, script-path Taproot, and BIP-143 hash types other
than `SIGHASH_ALL` are refused. `qrclib.exposure` repeats those script
recognizers for a score the Bitcoin Lab shows in full. It does not query a node.
Tool 01 is that classifier. Tool 02 copies published day counts from
`web/data/p2mr_blockspace_tool02_v7.json` and does not recompute them. Tool 03
is the browser attestation studio. Tool 04 reuses the Tool 01 labels on a
paste or a local file. In the browser it can write an unsigned BIP-174
version-0 PSBT for coins whose value and script are known. You sign that PSBT
elsewhere. The page does not sign, broadcast, or read the chain. The Python
library does not build this PSBT. Research figures on the Lab keep the panel
status each run recorded: P2MR v14 and JPEG v5 are `CONFIRMED` at full claim
level, and the hash-wallet result remains `CONFIRMED_PARTIAL`. They stay behind
the production crypto firewall. See [bitcoin-lab.md](bitcoin-lab.md),
[p2mr-migration-bounds.md](p2mr-migration-bounds.md), and
[jpeg-resistance-bounds.md](jpeg-resistance-bounds.md).
