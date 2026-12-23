# Security

## The old pure-Python code was not a cryptosystem

Versions before 1.0 shipped `src/kyber.py` and `src/dilithium.py` that looked
like Kyber and Dilithium and were not. Encapsulation stored the message next
to a hash of a seed. Signatures were `SHA-256(seed || message || nonce)`.
Several failure paths returned fresh random bytes and still claimed success.
Nothing in that tree was constant-time, correct, or safe to ship.

Those implementations have been deleted. 1.0 is a thin wrapper:

| Primitive | Implementation |
| --- | --- |
| ML-KEM-768 / ML-KEM-1024 (FIPS 203) | `cryptography` ≥ 48 (Rust / AWS-LC backend) |
| ML-DSA-44 / 65 / 87 (FIPS 204) | same |
| X25519, Ed25519, AES-256-GCM, HKDF, SHA3, SHAKE | same |
| X-Wing | this repo, on top of those primitives, following draft-connolly-cfrg-xwing-kem (2026-09-23) |
| CKKS envelope | TenSEAL / Microsoft SEAL, optional |

Do not vendor a second pure-Python lattice implementation "for platforms
without wheels." If the wheel is missing, fail closed.

## Production Crypto Firewall

Production Crypto Firewall: research bounds and estimators are research-only.
Production QRCLib ships only NIST FIPS 203/204/205 and peer-reviewed Bitcoin
standards. PQCL Lab research wins feed benchmarks, estimators, formal proofs,
and BIP/Delving drafts. They never become unstandardized signing code.

The live Bitcoin Lab at https://pqcl.aiya.sh/workbench shows those research
results with the panel status each run recorded. P2MR v14 is `CONFIRMED` at
full claim level, and JPEG v5 is `CONFIRMED` at full claim level. The
hash-wallet result remains `CONFIRMED_PARTIAL`.
Neither label is production guidance.

## What "hybrid" means here

* **X-Wing** remains confidential if either ML-KEM-768 or X25519 does, in the
  sense of the X-Wing proof. The combiner is SHA3-256 over both secrets, the
  X25519 ciphertext, the X25519 public key, and the six-byte label. Do not
  replace it with XOR or concatenation.
* **QRCL-HYBRID-SIGN-v1** requires both the ML-DSA-65 signature and the
  Ed25519 signature. Forging it means forging both. Verifiers must check both
  halves. A deployment that checks only one has thrown the construction away.

## Two threats

A quantum computer and a future shortcut in structured math are different
failures.

* Against a quantum computer, the hybrid is the point. Shor's algorithm hits
  the curve. ML-DSA-65 is there so that hit is not enough. X-Wing is the same
  idea for key agreement: ML-KEM-768 or X25519, either one.
* Against a shortcut in lattices, the hybrid does not help. Both halves are
  structured. The hash-based answer is SLH-DSA (FIPS 205). `cryptography` 50
  ships ML-KEM and ML-DSA and does not ship SLH-DSA. This library will not
  vendor a second implementation. The browser demo at `/hash` runs
  SLH-DSA-SHA2-128f from `@noble/post-quantum` so the size is visible:
  17,088 bytes, against 3,373 for the hybrid. Hash-based signatures are the
  conservative choice today. They are not the smaller one. They become the
  efficient one only if lattice parameters have to grow a long way. NIST has
  not published that growth. ML-KEM-1024 and ML-DSA-87 are the largest
  standardized sets, and they are already in `qrclib.kem` and `qrclib.dsa`.
  Do not invent a parameter set "ten times larger."
* Key agreement cannot move to hashes. That is a theorem, not a preference.
  X-Wing stays the default. Do not fork the CFRG draft into a private hybrid.

The CKKS envelope is in the lattice family this second threat is about. It is
a short-horizon computation, not archival storage.

Kyber and Dilithium names in `qrclib.kyber` and `qrclib.dilithium` are aliases
onto ML-KEM-768 and ML-DSA-65. They are not Round-3 wire formats.

## Bitcoin

`qrclib.bitcoin` does not make a coin quantum-safe. Consensus still checks
secp256k1. The hybrid signature does not fit in an OP_RETURN. The 32-byte
commitment does. A quantum adversary who sees a secp256k1 public key can still
produce a signature miners will accept. The attestation is a policy tool for
heirs, exchanges, and cosigners, not a consensus rule. See the module docstring.

`PQAttestationSigner` can name a P2WPKH or key-path P2TR output and can commit
to a BIP-143 or BIP-341 sighash, or to the display-order txid. That changes
which bytes are signed. It does not change what miners accept, and it does
not create a consensus signature. `QuantumProtectedWallet` remains the legacy
P2PKH statement.

`qrclib.exposure` does not look up an address. If a spend was not in the
bytes you passed, the result says the history is unknown and was not checked.
An extended key is refused rather than derived.

The Bitcoin Lab at `/workbench` has four tools. Tool 01 is the exposure
auditor. Tool 02 shows published blockspace bounds and an Attack Lab. Tool 03
is the attestation and PSBT proof studio. Tool 04 is a watch-only hygiene
view: it can write an unsigned PSBT from those labels, holds no key, and
refuses xpubs, xprvs, and WIF keys. The PSBT has no signature. You sign it
somewhere else. None of these tools makes coins quantum-safe. See
[docs/bitcoin-lab.md](docs/bitcoin-lab.md).

## Lattice envelope

The CKKS path is approximate and optional. The computation agent is assumed
semi-honest: it can substitute a result ciphertext, and the recipient cannot
tell from the cryptography alone. The envelope signature stops an outsider
from changing the signed policy. It does not stop the agent. Parameters are
fixed (`n = 8192`, moduli `[50, 30, 50]`, scale `2^30`) and are not a general
FHE product. Do not put more than 16 values in, and do not feed it secrets you
cannot tolerate being approximate.

The long-term X-Wing mailbox is not forward secret. Mailbox version `QRM2` puts a message type in the signed prefix and uses a separate signature context for an offer and a packet. Unversioned mailbox bytes are rejected.

## Reporting

Report vulnerabilities privately to the maintainers of
https://github.com/BlockSavvy/QRCLib before opening a public issue.
This library is MIT-licensed and is not warranted fit for any particular
custody or protocol deployment.
