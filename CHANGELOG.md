# Changelog

## Unreleased

### JPEG v5

The Lab progress panel, homepage research card, README, Bitcoin Lab notes,
and security notes now record JPEG-Resistance Witness Bounds v5 as
`CONFIRMED` at full claim level (run `2026-12-23-0620-jpeg-resistance-v5`),
replacing the v2 `CONFIRMED_PARTIAL` entry. New public writeup:
`docs/jpeg-resistance-bounds.md`. Production signing and key generation are
unchanged.

### P2MR v14

The Lab progress panel, README, Bitcoin Lab notes, and security notes now
record P2MR Mainnet Migration Bounds v14 as `CONFIRMED` at full claim level
(run `2026-12-21-1711-p2mr-mainnet-bounds-v14`). Tool 02 still copies the
vendored v7 day-count export. Production signing and key generation are
unchanged.

### Documentation

The README, Bitcoin Lab notes, security notes, and package metadata now match
the live site at https://pqcl.aiya.sh and the Lab at
https://pqcl.aiya.sh/workbench. Tools 01–04, the production crypto firewall,
and the `CONFIRMED_PARTIAL` research highlights are documented from the
current Lab. Production signing and key generation are unchanged.

### Bitcoin Lab

The demo now opens with a primary Bitcoin Lab button in the header and above the fold. Tools 01–04 are a tab row on `/workbench`. The Lab also shows the verified PQCL research results as `CONFIRMED_PARTIAL`, with the production crypto firewall note. Production signing and key generation are unchanged.

### Mailbox

Offers and packets use wire format `QRM2`. The frame is the magic `QRM2`, a type byte (`1` offer, `2` packet), a 4-byte payload length, the payload, and a hybrid signature over that prefix. Offers are signed under the context `qrclib-mailbox-offer-v2`. Packets are signed under `qrclib-mailbox-packet-v2`. Unversioned mailbox bytes are rejected with `VerificationFailed: unsupported mailbox version`.

The hybrid signature algorithm, the Bitcoin attestation statements, the session HKDF info (`qrclib-session-v1`), and the packet AEAD associated data (`qrclib-msg-v1`) are unchanged.
