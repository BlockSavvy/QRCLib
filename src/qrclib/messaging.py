"""Two-party messages over a long-term X-Wing key.

Wire format ``QRM2``. An offer and a packet each start with that magic, a
type byte, and a 4-byte payload length. The hybrid signature covers the
whole prefix, and each type has its own signature context. Bytes that do
not start with ``QRM2`` are an unsupported mailbox version and are rejected.

This is not forward secret. A later compromise of the recipient's X-Wing
secret decrypts recorded offers. Rotate the key pair to bound that window.
"""

from __future__ import annotations

import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from qrclib.errors import InvalidSeal, VerificationFailed
from qrclib.hybrid import (
    HYBRID_SIGN_SIG_LEN,
    XWING_CT_LEN,
    KemKeyPair,
    SignKeyPair,
    decapsulate,
    encapsulate,
    generate_kem_keys,
    generate_sign_keys,
    sign,
    verify,
)
from qrclib.kdf import hkdf_sha256

_INFO = b"qrclib-session-v1"
_AAD = b"qrclib-msg-v1"

MAILBOX_MAGIC = b"QRM2"
MAILBOX_OFFER_TYPE = 1
MAILBOX_PACKET_TYPE = 2
OFFER_CONTEXT = b"qrclib-mailbox-offer-v2"
PACKET_CONTEXT = b"qrclib-mailbox-packet-v2"

_HEAD = len(MAILBOX_MAGIC) + 1 + 4
_NONCE_LEN = 12
_TAG_LEN = 16
_CONTEXTS = {
    MAILBOX_OFFER_TYPE: OFFER_CONTEXT,
    MAILBOX_PACKET_TYPE: PACKET_CONTEXT,
}


class Mailbox:
    def __init__(self, name: str, kem: KemKeyPair | None = None, signing: SignKeyPair | None = None):
        if not isinstance(name, str) or not name:
            raise ValueError("name must be a non-empty string")
        self.name = name
        self.kem = kem or generate_kem_keys()
        self.signing = signing or generate_sign_keys()
        self._key: bytes | None = None
        self._peer_sign: bytes | None = None

    def offer(self, peer_kem_public: bytes) -> bytes:
        """Encapsulate to a peer and sign the framed ciphertext. Sets the local session key."""
        ciphertext, shared = encapsulate(peer_kem_public)
        framed = _frame(self.signing.secret_key, MAILBOX_OFFER_TYPE, ciphertext)
        self._key = hkdf_sha256(shared, _INFO)
        return framed

    def accept(self, offer_blob: bytes, peer_sign_public: bytes) -> None:
        """Verify an offer, decapsulate, and remember the peer's signing key."""
        try:
            payload = _open(
                offer_blob,
                MAILBOX_OFFER_TYPE,
                peer_sign_public,
                signature_error="offer signature rejected",
            )
        except InvalidSeal as exc:
            raise VerificationFailed(str(exc)) from exc
        if len(payload) != XWING_CT_LEN:
            raise VerificationFailed("offer has the wrong length")
        try:
            shared = decapsulate(self.kem.secret_key, payload)
        except ValueError as exc:
            raise VerificationFailed("offer rejected") from exc
        self._key = hkdf_sha256(shared, _INFO)
        self._peer_sign = bytes(peer_sign_public)

    def bind_peer(self, peer_sign_public: bytes) -> None:
        """Caller of ``offer`` must bind the peer signing key before reading replies."""
        self._peer_sign = bytes(peer_sign_public)

    def encrypt(self, plaintext: bytes) -> bytes:
        key = self._require_key()
        if isinstance(plaintext, str):
            plaintext = plaintext.encode("utf-8")
        nonce = secrets.token_bytes(_NONCE_LEN)
        body = AESGCM(key).encrypt(nonce, plaintext, _AAD)
        return _frame(self.signing.secret_key, MAILBOX_PACKET_TYPE, nonce + body)

    def decrypt(self, packet: bytes) -> bytes:
        key = self._require_key()
        if self._peer_sign is None:
            raise VerificationFailed("peer signing key is not bound")
        payload = _open(
            packet,
            MAILBOX_PACKET_TYPE,
            self._peer_sign,
            signature_error="message signature rejected",
        )
        if len(payload) < _NONCE_LEN + _TAG_LEN:
            raise InvalidSeal("truncated message")
        try:
            return AESGCM(key).decrypt(payload[:_NONCE_LEN], payload[_NONCE_LEN:], _AAD)
        except InvalidTag as exc:
            raise InvalidSeal("message decryption failed") from exc

    def _require_key(self) -> bytes:
        if self._key is None:
            raise VerificationFailed("no session yet")
        return self._key


def _frame(secret_key: bytes, kind: int, payload: bytes) -> bytes:
    prefix = MAILBOX_MAGIC + bytes((kind,)) + len(payload).to_bytes(4, "big") + payload
    return prefix + sign(secret_key, prefix, _CONTEXTS[kind])


def _open(blob: bytes, kind: int, peer_public: bytes, *, signature_error: str) -> bytes:
    """Return the payload of an authenticated ``QRM2`` message of ``kind``.

    Session state is not touched. Callers decide what the payload means.
    """
    try:
        raw = bytes(blob)
    except TypeError as exc:
        raise VerificationFailed("mailbox message must be bytes") from exc
    if len(raw) < len(MAILBOX_MAGIC) or raw[: len(MAILBOX_MAGIC)] != MAILBOX_MAGIC:
        raise VerificationFailed("unsupported mailbox version")
    if len(raw) < _HEAD + HYBRID_SIGN_SIG_LEN:
        raise InvalidSeal("truncated message")
    if raw[len(MAILBOX_MAGIC)] != kind:
        raise VerificationFailed("unexpected mailbox message type")
    payload_len = int.from_bytes(raw[len(MAILBOX_MAGIC) + 1 : _HEAD], "big")
    end = _HEAD + payload_len
    if end + HYBRID_SIGN_SIG_LEN != len(raw):
        raise VerificationFailed("mailbox message length mismatch")
    prefix = raw[:end]
    signature = raw[end:]
    if not verify(peer_public, prefix, signature, context=_CONTEXTS[kind]):
        raise VerificationFailed(signature_error)
    return prefix[_HEAD:]
