"""Off-chain hybrid attestation for a Bitcoin digest.

Run: python examples/bitcoin_protection_example.py
"""

from qrclib.bitcoin import GUIDANCE, PQAttestationSigner, QuantumProtectedWallet, SpendContext


def main() -> None:
    signer = PQAttestationSigner.generate(SpendContext.P2WPKH)
    attestation = signer.attest_txid("11" * 32, timestamp="2026-10-08T17:00:00Z")
    print("context", signer.context.name)
    print("address", signer.address)
    print("hybrid signature bytes", len(attestation.signature))
    print("verifies", attestation.verify())
    print("op_return script", attestation.op_return_script().hex())

    taproot = PQAttestationSigner.generate(SpendContext.P2TR)
    print("taproot address", taproot.address)

    legacy = QuantumProtectedWallet.generate()
    old = legacy.protect_transaction("11" * 32, timestamp="2026-10-08T17:00:00Z")
    print("legacy p2pkh", legacy.btc_address, "verifies", old.verify())
    for line in GUIDANCE:
        print("-", line)


if __name__ == "__main__":
    main()
