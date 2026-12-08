"""Seals, mailboxes, and the Bitcoin attestation."""

import json
from pathlib import Path

import pytest

from qrclib.bitcoin import GUIDANCE, QuantumProtectedWallet
from qrclib.errors import InvalidSeal, VerificationFailed
from qrclib.hybrid import (
    HYBRID_SIGN_SIG_LEN,
    XWING_CT_LEN,
    encapsulate,
    generate_kem_keys,
    generate_sign_keys,
    sign,
)
from qrclib.messaging import Mailbox
from qrclib.seal import open_seal, seal


def test_seal_roundtrip_and_tamper():
    recipient = generate_kem_keys()
    sender = generate_sign_keys()
    blob = seal(recipient.public_key, b"column-7", sender.secret_key, aad=b"file")
    assert open_seal(recipient.secret_key, blob, sender.public_key, aad=b"file") == b"column-7"
    with pytest.raises(InvalidSeal):
        open_seal(recipient.secret_key, blob, sender.public_key, aad=b"other")
    flipped = bytearray(blob)
    flipped[20] ^= 0x01
    with pytest.raises(InvalidSeal):
        open_seal(recipient.secret_key, bytes(flipped), sender.public_key, aad=b"file")


def test_mailbox():
    alice = Mailbox("alice")
    bob = Mailbox("bob")
    offer = alice.offer(bob.kem.public_key)
    alice.bind_peer(bob.signing.public_key)
    bob.accept(offer, alice.signing.public_key)
    packet = alice.encrypt("meet at dock 4")
    assert bob.decrypt(packet) == b"meet at dock 4"
    reply = bob.encrypt(b"copy")
    assert alice.decrypt(reply) == b"copy"
    forged = bytearray(packet)
    forged[12] ^= 0x01
    with pytest.raises((InvalidSeal, VerificationFailed)):
        bob.decrypt(bytes(forged))


def _plaintext_lengths() -> list[int]:
    """Plaintext sizes through a few thousand bytes, plus frame boundaries."""
    lengths = set(range(0, 5001))
    packet_body = 12 + 16
    for delta in (-1, 0, 1):
        candidate = XWING_CT_LEN - packet_body + delta
        if candidate >= 0:
            lengths.add(candidate)
    lengths.update({HYBRID_SIGN_SIG_LEN, XWING_CT_LEN, 8192})
    return sorted(lengths)


def test_mailbox_packets_stay_distinct_from_offers():
    """No packet is accepted as an offer, and that attempt leaves the session usable."""
    alice = Mailbox("alice")
    bob = Mailbox("bob")
    alice.bind_peer(bob.signing.public_key)
    bob.accept(alice.offer(bob.kem.public_key), alice.signing.public_key)
    for size in _plaintext_lengths():
        packet = alice.encrypt(bytes(size))
        with pytest.raises((InvalidSeal, VerificationFailed)):
            bob.accept(packet, alice.signing.public_key)
        assert bob.decrypt(packet) == bytes(size)


def test_mailbox_type_is_covered_by_the_signature():
    """The type byte is inside the signed prefix."""
    from qrclib.messaging import MAILBOX_MAGIC, MAILBOX_OFFER_TYPE, MAILBOX_PACKET_TYPE

    alice = Mailbox("alice")
    bob = Mailbox("bob")
    bob.accept(alice.offer(bob.kem.public_key), alice.signing.public_key)
    alice.bind_peer(bob.signing.public_key)
    size = XWING_CT_LEN - (12 + 16)
    packet = alice.encrypt(bytes(size))
    assert packet[: len(MAILBOX_MAGIC)] == MAILBOX_MAGIC
    assert packet[len(MAILBOX_MAGIC)] == MAILBOX_PACKET_TYPE
    forged = bytearray(packet)
    forged[len(MAILBOX_MAGIC)] = MAILBOX_OFFER_TYPE
    with pytest.raises(VerificationFailed, match="offer signature rejected"):
        bob.accept(bytes(forged), alice.signing.public_key)
    assert bob.decrypt(packet) == bytes(size)
    assert bob.decrypt(alice.encrypt(b"next")) == b"next"


def test_mailbox_offer_is_not_a_packet():
    alice = Mailbox("alice")
    bob = Mailbox("bob")
    offer = alice.offer(bob.kem.public_key)
    alice.bind_peer(bob.signing.public_key)
    bob.accept(offer, alice.signing.public_key)
    with pytest.raises(VerificationFailed, match="unexpected mailbox message type"):
        bob.decrypt(offer)
    assert bob.decrypt(alice.encrypt(b"ok")) == b"ok"


def test_unversioned_mailbox_messages_are_rejected():
    alice = Mailbox("alice")
    bob = Mailbox("bob")
    ciphertext, _shared = encapsulate(bob.kem.public_key)
    legacy_offer = ciphertext + sign(alice.signing.secret_key, ciphertext)
    with pytest.raises(VerificationFailed, match="unsupported mailbox version"):
        bob.accept(legacy_offer, alice.signing.public_key)

    bob.accept(alice.offer(bob.kem.public_key), alice.signing.public_key)
    alice.bind_peer(bob.signing.public_key)
    legacy_packet = b"\x00" * 12 + b"\x11" * 32
    legacy_packet += sign(alice.signing.secret_key, legacy_packet)
    with pytest.raises(VerificationFailed, match="unsupported mailbox version"):
        bob.decrypt(legacy_packet)
    assert bob.decrypt(alice.encrypt(b"still")) == b"still"


def test_mailbox_frame_vector_matches_the_browser_contract():
    from qrclib.hybrid import sign_keys_from_seed, verify
    from qrclib.messaging import (
        MAILBOX_OFFER_TYPE,
        MAILBOX_PACKET_TYPE,
        OFFER_CONTEXT,
        PACKET_CONTEXT,
        _frame,
    )

    vector_path = Path(__file__).resolve().parents[1] / "tests" / "vectors" / "mailbox_frame.json"
    data = json.loads(vector_path.read_text())
    keys = sign_keys_from_seed(bytes.fromhex(data["seed_hex"]))
    assert keys.public_key.hex() == data["public_key_hex"]
    assert data["offer_context"] == OFFER_CONTEXT.decode()
    assert data["packet_context"] == PACKET_CONTEXT.decode()
    cases = (
        (MAILBOX_OFFER_TYPE, OFFER_CONTEXT, "offer_payload_hex", "offer_wire_hex"),
        (MAILBOX_PACKET_TYPE, PACKET_CONTEXT, "packet_payload_hex", "packet_wire_hex"),
    )
    for kind, context, payload_key, wire_key in cases:
        payload = bytes.fromhex(data[payload_key])
        wire = bytes.fromhex(data[wire_key])
        # ML-DSA signing is hedged, so only the prefix is stable across runs.
        assert _frame(keys.secret_key, kind, payload)[:-HYBRID_SIGN_SIG_LEN] == wire[:-HYBRID_SIGN_SIG_LEN]
        prefix, signature = wire[:-HYBRID_SIGN_SIG_LEN], wire[-HYBRID_SIGN_SIG_LEN:]
        assert verify(keys.public_key, prefix, signature, context=context)
        assert not verify(keys.public_key, prefix, signature)
        flipped = bytearray(prefix)
        flipped[4] ^= 0x03
        assert not verify(keys.public_key, bytes(flipped), signature, context=context)


def test_bitcoin_attestation_commitment_fits_op_return():
    with pytest.deprecated_call():
        wallet = QuantumProtectedWallet.generate()
    txid = "ab" * 32
    attestation = wallet.protect_transaction(txid, timestamp="2026-10-08T17:00:00Z")
    assert attestation.verify()
    assert attestation.btc_address.startswith("1")
    assert len(attestation.signature) == 3373
    assert len(attestation.commitment()) == 32
    script = attestation.op_return_script()
    assert script[:2] == bytes((0x6A, 0x20))
    assert len(script) == 34
    assert len(script) <= 80
    broken = attestation
    broken.signature = bytes(reversed(attestation.signature))
    assert not broken.verify()
    with pytest.raises(ValueError):
        wallet.protect_transaction("zz")
    assert any("OP_RETURN" in line for line in GUIDANCE)
