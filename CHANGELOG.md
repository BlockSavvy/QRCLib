# Changelog

## Unreleased

### Mailbox

Offers and packets use wire format `QRM2`. The frame is the magic `QRM2`, a type byte (`1` offer, `2` packet), a 4-byte payload length, the payload, and a hybrid signature over that prefix. Offers are signed under the context `qrclib-mailbox-offer-v2`. Packets are signed under `qrclib-mailbox-packet-v2`. Unversioned mailbox bytes are rejected with `VerificationFailed: unsupported mailbox version`.

The hybrid signature algorithm, the Bitcoin attestation statements, the session HKDF info (`qrclib-session-v1`), and the packet AEAD associated data (`qrclib-msg-v1`) are unchanged.
