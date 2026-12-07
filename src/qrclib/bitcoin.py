"""Off-chain hybrid attestation of a Bitcoin digest.

Bitcoin consensus still verifies ECDSA or Schnorr on secp256k1. An ML-DSA-65
signature is 3,309 bytes and does not fit in an 80-byte OP_RETURN, so this
module does not make a transaction unspendable by a quantum adversary.

What it does:

* Hold a secp256k1 key and a QRCL hybrid signing key side by side.
* Sign a statement that binds that hybrid key to a 32-byte Bitcoin digest.
* Publish the 32-byte SHA-256 commitment. The script ``OP_RETURN PUSH32``
  is 34 bytes. The hybrid signature stays off chain.

The digest is one of three standard values, and the statement says which:

* a transaction id, display order (the 32 bytes of the txid hex)
* a BIP-143 signature hash for a P2WPKH input (``SIGHASH_ALL`` only)
* a BIP-341 key-path signature hash for a P2TR input with no script tree
  and no annex

PSBT support parses BIP-174 version 0 and, for the input being attested,
computes that same sighash. It does not add a field to the PSBT and it does
not produce a consensus signature.

What it does not do:

* It does not change what miners accept.
* A quantum adversary who recovers the secp256k1 secret from a revealed
  public key can still produce a consensus-valid signature.
* A txid commitment does not prove the signer controls an input of that
  transaction. A sighash commitment covers the input digest defined by
  BIP-143 or BIP-341, and only the hash types implemented here.
* P2SH-wrapped SegWit, P2WSH, Taproot script-path spends, the annex,
  PSBT version 2, and BIP-143 hash types other than ``SIGHASH_ALL`` are
  refused rather than approximated.

Formats, called out so they are not mistaken for a new scheme:

* The hybrid signature is unchanged: ML-DSA-65 (3,309 bytes) concatenated
  with Ed25519 (64 bytes), over ``QRCL-HYBRID-SIGN-v1`` with an empty
  context. See ``qrclib.hybrid``.
* ``QuantumProtectedWallet`` still signs ``QRCL-BTC-ATTEST-v1`` for a legacy
  P2PKH address. Those bytes are not the v2 statement.
* ``PQAttestationSigner`` signs a new message, ``QRCL-BTC-ATTEST-v2``.
  That is domain separation for the output type and the digest kind.
  It is not a new signature algorithm and not a new Bitcoin script version.
* secp256k1 secrets stay 32-byte scalars. Public keys in the statement stay
  the 33-byte SEC compressed encoding. The P2TR output key is the 32-byte
  x-only key from BIP-341 with an empty Merkle root.
"""

from __future__ import annotations

import base64
import hashlib
import re
import warnings
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import IntEnum

from cryptography.hazmat.primitives.asymmetric import ec

from qrclib.hybrid import HYBRID_SIGN_PK_LEN, HYBRID_SIGN_SIG_LEN, HYBRID_SIGN_SK_LEN, SignKeyPair, generate_sign_keys, sign, verify

_TX_RE = re.compile(r"^[0-9a-fA-F]{64}$")
_ALPHABET = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
_BECH32_CONST = 1
_BECH32M_CONST = 0x2BC830A3
_SECP256K1_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
_MAX_MONEY = 21_000_000 * 100_000_000
_V1_DOMAIN = b"QRCL-BTC-ATTEST-v1\n"
_V2_DOMAIN = b"QRCL-BTC-ATTEST-v2\n"
_PSBT_MAGIC = b"psbt\xff"

SIGHASH_DEFAULT = 0x00
SIGHASH_ALL = 0x01
SIGHASH_NONE = 0x02
SIGHASH_SINGLE = 0x03
SIGHASH_ANYONECANPAY = 0x80
_TAPROOT_HASH_TYPES = frozenset({0x00, 0x01, 0x02, 0x03, 0x81, 0x82, 0x83})

# BIP-371 key types. Script-path fields are detected so they can be refused.
_PSBT_IN_NON_WITNESS_UTXO = 0x00
_PSBT_IN_WITNESS_UTXO = 0x01
_PSBT_IN_SIGHASH_TYPE = 0x03
_PSBT_IN_REDEEM_SCRIPT = 0x04
_PSBT_IN_FINAL_SCRIPTWITNESS = 0x08
_PSBT_IN_TAP_SCRIPT_SIG = 0x14
_PSBT_IN_TAP_LEAF_SCRIPT = 0x15
_PSBT_IN_TAP_INTERNAL_KEY = 0x17
_PSBT_IN_TAP_MERKLE_ROOT = 0x18
_PSBT_GLOBAL_UNSIGNED_TX = 0x00
_PSBT_GLOBAL_VERSION = 0xFB

GUIDANCE = (
    "This attestation is off-chain. Miners will not see the ML-DSA signature.",
    "OP_RETURN can carry the 32-byte commitment (script is 34 bytes), not the 3,373-byte hybrid signature.",
    "A quantum break of secp256k1 still produces a consensus-valid spend once the public key is revealed.",
    "P2WPKH and P2TR change which bytes are committed. They do not change what miners accept.",
    "A txid commitment does not prove control of an input. A BIP-143 or BIP-341 sighash commitment covers that input's standard digest.",
    "Do not reuse addresses. Move coins when a post-quantum output type activates.",
    "QuantumProtectedWallet is the legacy P2PKH statement. New code should use PQAttestationSigner.",
)


class SpendContext(IntEnum):
    """Which standard output the statement is about."""

    P2WPKH = 1
    P2TR = 2


class DigestKind(IntEnum):
    """Which standard 32-byte value was signed. The byte is part of the v2 statement."""

    TXID = 1
    BIP143 = 2
    BIP341 = 3


def _u32(value: int, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 0xFFFFFFFF:
        raise ValueError(f"{name} must be a uint32")
    return value


def _money(value: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= _MAX_MONEY:
        raise ValueError("value must be a satoshi amount from 0 through 21_000_000 BTC")
    return value


def _as_bytes(value: bytes, length: int | None = None, name: str = "bytes") -> bytes:
    if isinstance(value, str) or not isinstance(value, (bytes, bytearray, memoryview)):
        raise TypeError(f"{name} must be bytes")
    raw = bytes(value)
    if length is not None and len(raw) != length:
        raise ValueError(f"{name} must be {length} bytes")
    return raw


def _hash256(data: bytes) -> bytes:
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()


def _sha256(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def _tagged_hash(tag: str, data: bytes) -> bytes:
    """BIP-340 tagged hash. Used for TapTweak and TapSighash, not as a new tag of our own."""
    hashed = _sha256(tag.encode("ascii"))
    return _sha256(hashed + hashed + data)


def _hash160(data: bytes) -> bytes:
    return hashlib.new("ripemd160", hashlib.sha256(data).digest()).digest()


def _compact(n: int) -> bytes:
    if n < 0:
        raise ValueError("compact size is negative")
    if n < 0xFD:
        return bytes((n,))
    if n <= 0xFFFF:
        return b"\xfd" + n.to_bytes(2, "little")
    if n <= 0xFFFFFFFF:
        return b"\xfe" + n.to_bytes(4, "little")
    return b"\xff" + n.to_bytes(8, "little")


def _ser_script(script: bytes) -> bytes:
    return _compact(len(script)) + script


class _Reader:
    def __init__(self, data: bytes):
        self.data = data
        self.i = 0

    def remaining(self) -> int:
        return len(self.data) - self.i

    def take(self, n: int) -> bytes:
        if n < 0 or self.i + n > len(self.data):
            raise ValueError("truncated Bitcoin data")
        chunk = self.data[self.i : self.i + n]
        self.i += n
        return chunk

    def u32(self) -> int:
        return int.from_bytes(self.take(4), "little")

    def u64(self) -> int:
        return int.from_bytes(self.take(8), "little")

    def compact(self) -> int:
        first = self.take(1)[0]
        if first < 0xFD:
            return first
        if first == 0xFD:
            return int.from_bytes(self.take(2), "little")
        if first == 0xFE:
            return int.from_bytes(self.take(4), "little")
        return int.from_bytes(self.take(8), "little")


def _b58encode(data: bytes) -> str:
    number = int.from_bytes(data, "big")
    chars = bytearray()
    while number:
        number, rem = divmod(number, 58)
        chars.append(_ALPHABET[rem])
    pad = 0
    for byte in data:
        if byte == 0:
            pad += 1
        else:
            break
    return (_ALPHABET[:1] * pad + bytes(reversed(chars))).decode("ascii")


def _bech32_polymod(values: list[int]) -> int:
    generator = (0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3)
    chk = 1
    for value in values:
        top = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ value
        for i in range(5):
            if (top >> i) & 1:
                chk ^= generator[i]
    return chk


def _bech32_hrp_expand(hrp: str) -> list[int]:
    return [ord(c) >> 5 for c in hrp] + [0] + [ord(c) & 31 for c in hrp]


def _bech32_checksum(hrp: str, data: list[int], const: int) -> list[int]:
    polymod = _bech32_polymod(_bech32_hrp_expand(hrp) + data + [0, 0, 0, 0, 0, 0]) ^ const
    return [(polymod >> 5 * (5 - i)) & 31 for i in range(6)]


def _convertbits(data: bytes, from_bits: int, to_bits: int) -> list[int]:
    acc = 0
    bits = 0
    ret: list[int] = []
    maxv = (1 << to_bits) - 1
    max_acc = (1 << (from_bits + to_bits - 1)) - 1
    for value in data:
        acc = ((acc << from_bits) | value) & max_acc
        bits += from_bits
        while bits >= to_bits:
            bits -= to_bits
            ret.append((acc >> bits) & maxv)
    if bits:
        ret.append((acc << (to_bits - bits)) & maxv)
    return ret


def encode_segwit_address(hrp: str, version: int, program: bytes) -> str:
    """BIP-173 for witness v0, BIP-350 (bech32m) for witness v1 and above."""
    if not hrp or hrp != hrp.lower():
        raise ValueError("human-readable part must be lowercase")
    version = _u32(version, "witness version")
    if version > 16:
        raise ValueError("witness version must be 0 through 16")
    program = _as_bytes(program, name="witness program")
    if not 2 <= len(program) <= 40:
        raise ValueError("witness program must be 2 to 40 bytes")
    if version == 0 and len(program) not in (20, 32):
        raise ValueError("a version 0 witness program must be 20 or 32 bytes")
    data = [version] + _convertbits(program, 8, 5)
    const = _BECH32_CONST if version == 0 else _BECH32M_CONST
    combined = data + _bech32_checksum(hrp, data, const)
    return hrp + "1" + "".join(_BECH32_CHARSET[d] for d in combined)


def _convertbits_strict(data: list[int], from_bits: int, to_bits: int) -> bytes | None:
    """BIP-173 conversion with padding rejected. Used when decoding, not encoding."""
    acc = 0
    bits = 0
    out = bytearray()
    maxv = (1 << to_bits) - 1
    max_acc = (1 << (from_bits + to_bits - 1)) - 1
    for value in data:
        if value < 0 or value >> from_bits:
            return None
        acc = ((acc << from_bits) | value) & max_acc
        bits += from_bits
        while bits >= to_bits:
            bits -= to_bits
            out.append((acc >> bits) & maxv)
    if bits >= from_bits or ((acc << (to_bits - bits)) & maxv):
        return None
    return bytes(out)


def decode_segwit_address(address: str) -> tuple[str, int, bytes]:
    """BIP-173 for witness v0, BIP-350 for witness v1 and above.

    Returns ``(human-readable part, witness version, program)``. The
    human-readable part is not required to be ``bc``; callers that only
    accept Bitcoin payment addresses check that themselves. Mixed case,
    a bad checksum, a non-zero padding bit, and a version 0 program that
    is not 20 or 32 bytes are rejected. Version 0 must be Bech32. Version
    1 and above must be Bech32m.
    """
    if not isinstance(address, str) or not address:
        raise ValueError("address must be a string")
    if any(ord(char) < 33 or ord(char) > 126 for char in address):
        raise ValueError("address has a non-printable character")
    if address.lower() != address and address.upper() != address:
        raise ValueError("address mixes upper and lower case")
    text = address.lower()
    if len(text) > 90:
        raise ValueError("address is longer than 90 characters")
    split_at = text.rfind("1")
    if split_at < 1 or split_at + 7 > len(text):
        raise ValueError("address is missing a separator or a checksum")
    hrp = text[:split_at]
    try:
        data = [_BECH32_CHARSET.index(char) for char in text[split_at + 1 :]]
    except ValueError as exc:
        raise ValueError("address has a character outside the bech32 set") from exc
    polymod = _bech32_polymod(_bech32_hrp_expand(hrp) + data)
    if polymod == _BECH32_CONST:
        spec = "bech32"
    elif polymod == _BECH32M_CONST:
        spec = "bech32m"
    else:
        raise ValueError("address checksum does not match")
    version = data[0]
    if version > 16:
        raise ValueError("witness version must be 0 through 16")
    program = _convertbits_strict(data[1:-6], 5, 8)
    if program is None:
        raise ValueError("witness program padding is invalid")
    if not 2 <= len(program) <= 40:
        raise ValueError("witness program must be 2 to 40 bytes")
    if version == 0 and len(program) not in (20, 32):
        raise ValueError("a version 0 witness program must be 20 or 32 bytes")
    if version == 0 and spec != "bech32":
        raise ValueError("a version 0 address must use bech32, not bech32m")
    if version > 0 and spec != "bech32m":
        raise ValueError("a version 1 or higher address must use bech32m, not bech32")
    return hrp, version, program


def p2pkh_address(compressed_pubkey: bytes) -> str:
    if len(compressed_pubkey) != 33 or compressed_pubkey[0] not in (2, 3):
        raise ValueError("expected a 33-byte compressed secp256k1 public key")
    payload = b"\x00" + _hash160(compressed_pubkey)
    checksum = hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4]
    return _b58encode(payload + checksum)


def p2wpkh_script(compressed_pubkey: bytes) -> bytes:
    """BIP-141 native P2WPKH scriptPubKey: OP_0 PUSH20 HASH160(pubkey)."""
    if len(compressed_pubkey) != 33 or compressed_pubkey[0] not in (2, 3):
        raise ValueError("expected a 33-byte compressed secp256k1 public key")
    return b"\x00\x14" + _hash160(compressed_pubkey)


def p2wpkh_script_code(script_pubkey: bytes) -> bytes:
    """BIP-143 scriptCode for a P2WPKH scriptPubKey. Not itself a scriptPubKey."""
    script_pubkey = _as_bytes(script_pubkey, name="scriptPubKey")
    if len(script_pubkey) != 22 or script_pubkey[:2] != b"\x00\x14":
        raise ValueError("expected a P2WPKH scriptPubKey")
    return b"\x76\xa9\x14" + script_pubkey[2:] + b"\x88\xac"


def p2tr_script(output_key: bytes) -> bytes:
    """BIP-341 scriptPubKey: OP_1 PUSH32 <x-only output key>."""
    output_key = _as_bytes(output_key, 32, "taproot output key")
    return b"\x51\x20" + output_key


def p2wpkh_address(compressed_pubkey: bytes, hrp: str = "bc") -> str:
    return encode_segwit_address(hrp, 0, p2wpkh_script(compressed_pubkey)[2:])


def p2tr_address(output_key: bytes, hrp: str = "bc") -> str:
    return encode_segwit_address(hrp, 1, output_key)


def _compressed_pubkey(secret: bytes) -> tuple[int, bytes]:
    """Return ``(scalar, SEC compressed pubkey)`` for a 32-byte secp256k1 secret."""
    raw = _as_bytes(secret, 32, "secp256k1 secret")
    scalar = int.from_bytes(raw, "big")
    if not 1 <= scalar < _SECP256K1_N:
        raise ValueError("secp256k1 secret is out of range")
    point = ec.derive_private_key(scalar, ec.SECP256K1()).public_key().public_numbers()
    prefix = 2 if point.y % 2 == 0 else 3
    return scalar, bytes((prefix,)) + point.x.to_bytes(32, "big")


def taproot_output_key(secret: bytes) -> bytes:
    """BIP-341 key-path output key for an empty script tree.

    The tweak is ``hash_TapTweak(xonly_internal_key)`` as specified when there
    is no Merkle root. The returned 32 bytes are the x coordinate of
    ``P + tG``. This function does not build a script tree.
    """
    scalar, compressed = _compressed_pubkey(secret)
    xonly = compressed[1:]
    even_scalar = scalar if compressed[0] == 2 else _SECP256K1_N - scalar
    tweak = int.from_bytes(_tagged_hash("TapTweak", xonly), "big")
    if tweak >= _SECP256K1_N:
        raise ValueError("taproot tweak is outside the secp256k1 group order")
    tweaked = (even_scalar + tweak) % _SECP256K1_N
    if tweaked == 0:
        raise ValueError("taproot output key is the point at infinity")
    point = ec.derive_private_key(tweaked, ec.SECP256K1()).public_key().public_numbers()
    return point.x.to_bytes(32, "big")


@dataclass(frozen=True)
class TxOut:
    value: int
    script_pubkey: bytes

    def __post_init__(self) -> None:
        object.__setattr__(self, "value", _money(self.value))
        script = _as_bytes(self.script_pubkey, name="scriptPubKey")
        if len(script) > 10_000:
            raise ValueError("scriptPubKey is longer than 10,000 bytes")
        object.__setattr__(self, "script_pubkey", script)


@dataclass(frozen=True)
class TxIn:
    """One input. ``prev_txid`` is internal byte order, the order used in the wire outpoint.

    ``utxo_known`` is false when the value and script were not supplied, which
    is the case for a parsed unsigned transaction before its UTXOs are attached.
    A value of zero can be a real UTXO, so zero alone does not mean missing.
    """

    prev_txid: bytes
    prev_vout: int
    sequence: int
    value: int
    script_pubkey: bytes
    utxo_known: bool = True

    def __post_init__(self) -> None:
        object.__setattr__(self, "prev_txid", _as_bytes(self.prev_txid, 32, "prev_txid"))
        object.__setattr__(self, "prev_vout", _u32(self.prev_vout, "prev_vout"))
        object.__setattr__(self, "sequence", _u32(self.sequence, "sequence"))
        object.__setattr__(self, "value", _money(self.value))
        script = _as_bytes(self.script_pubkey, name="scriptPubKey")
        if len(script) > 10_000:
            raise ValueError("scriptPubKey is longer than 10,000 bytes")
        object.__setattr__(self, "script_pubkey", script)
        if not isinstance(self.utxo_known, bool):
            raise TypeError("utxo_known must be a bool")


@dataclass(frozen=True)
class BitcoinTx:
    version: int
    inputs: tuple[TxIn, ...]
    outputs: tuple[TxOut, ...]
    locktime: int

    def __post_init__(self) -> None:
        object.__setattr__(self, "version", _u32(self.version, "version"))
        object.__setattr__(self, "locktime", _u32(self.locktime, "locktime"))
        if not isinstance(self.inputs, tuple) or not all(isinstance(item, TxIn) for item in self.inputs):
            raise TypeError("inputs must be a tuple of TxIn")
        if not isinstance(self.outputs, tuple) or not all(isinstance(item, TxOut) for item in self.outputs):
            raise TypeError("outputs must be a tuple of TxOut")
        if len(self.inputs) > 100_000 or len(self.outputs) > 100_000:
            raise ValueError("transaction has too many inputs or outputs")


def attach_utxos(tx: BitcoinTx, utxos: Sequence[TxOut]) -> BitcoinTx:
    """Copy ``tx`` with each input's spent output filled in, in input order."""
    if len(utxos) != len(tx.inputs):
        raise ValueError("expected one UTXO per input")
    inputs = tuple(
        TxIn(inp.prev_txid, inp.prev_vout, inp.sequence, utxo.value, utxo.script_pubkey, True)
        for inp, utxo in zip(tx.inputs, utxos, strict=True)
    )
    return BitcoinTx(tx.version, inputs, tx.outputs, tx.locktime)


def serialize_unsigned_transaction(tx: BitcoinTx) -> bytes:
    """Legacy serialization with empty scriptSigs and no witness.

    This is the unsigned transaction stored in a version-0 PSBT. It is not the
    serialization of a transaction that already has scriptSigs, and it is not a
    txid of a signed transaction.
    """
    parts = [tx.version.to_bytes(4, "little"), _compact(len(tx.inputs))]
    for inp in tx.inputs:
        parts.append(inp.prev_txid + inp.prev_vout.to_bytes(4, "little") + b"\x00" + inp.sequence.to_bytes(4, "little"))
    parts.append(_compact(len(tx.outputs)))
    for out in tx.outputs:
        parts.append(out.value.to_bytes(8, "little") + _ser_script(out.script_pubkey))
    parts.append(tx.locktime.to_bytes(4, "little"))
    return b"".join(parts)


def _parse_raw_tx(data: bytes, *, allow_witness: bool) -> tuple[BitcoinTx, bytes, tuple[InspectedInput, ...]]:
    if len(data) > 4_000_000:
        raise ValueError("transaction is larger than 4,000,000 bytes")
    reader = _Reader(data)
    version = reader.u32()
    witness = False
    if reader.remaining() >= 2 and reader.data[reader.i] == 0 and reader.data[reader.i + 1] != 0:
        witness = True
        if not allow_witness:
            raise ValueError("PSBT unsigned transaction must be legacy serialization without a witness")
        reader.take(2)
    n_in = reader.compact()
    if n_in > 100_000:
        raise ValueError("too many inputs")
    inputs: list[TxIn] = []
    inspected: list[InspectedInput] = []
    legacy_inputs = bytearray()
    for _ in range(n_in):
        prev = reader.take(32)
        vout = reader.u32()
        script_len = reader.compact()
        if script_len > 10_000:
            raise ValueError("scriptSig is longer than 10,000 bytes")
        script_sig = reader.take(script_len)
        sequence = reader.u32()
        inputs.append(TxIn(prev, vout, sequence, 0, b"", False))
        inspected.append(InspectedInput(script_sig, ()))
        legacy_inputs += prev + vout.to_bytes(4, "little") + _ser_script(script_sig) + sequence.to_bytes(4, "little")
    n_out = reader.compact()
    if n_out > 100_000:
        raise ValueError("too many outputs")
    outputs: list[TxOut] = []
    legacy_outputs = bytearray()
    for _ in range(n_out):
        value = reader.u64()
        script_len = reader.compact()
        if script_len > 10_000:
            raise ValueError("scriptPubKey is longer than 10,000 bytes")
        script = reader.take(script_len)
        outputs.append(TxOut(value, script))
        legacy_outputs += value.to_bytes(8, "little") + _ser_script(script)
    if witness:
        for index in range(n_in):
            stack = reader.compact()
            if stack > 100_000:
                raise ValueError("witness stack is too large")
            items: list[bytes] = []
            for _item in range(stack):
                item_len = reader.compact()
                if item_len > 4_000_000:
                    raise ValueError("witness item is too large")
                items.append(reader.take(item_len))
            inspected[index] = InspectedInput(inspected[index].script_sig, tuple(items))
    locktime = reader.u32()
    if reader.remaining():
        raise ValueError("trailing bytes in transaction")
    legacy = (
        version.to_bytes(4, "little")
        + _compact(n_in)
        + bytes(legacy_inputs)
        + _compact(n_out)
        + bytes(legacy_outputs)
        + locktime.to_bytes(4, "little")
    )
    return BitcoinTx(version, tuple(inputs), tuple(outputs), locktime), _hash256(legacy), tuple(inspected)


def parse_transaction(raw: bytes) -> tuple[BitcoinTx, bytes]:
    """Parse a serialized transaction.

    Returns ``(tx, txid)``. ``txid`` is the BIP-141 identifier in internal
    byte order (double SHA-256 of the non-witness serialization). Input values
    and previous scriptPubKeys are not in the transaction; ``utxo_known`` is
    false until :func:`attach_utxos`.
    """
    raw = _as_bytes(raw, name="transaction")
    tx, txid, _inspected = _parse_raw_tx(raw, allow_witness=True)
    return tx, txid


def inspect_transaction(raw: bytes) -> tuple[BitcoinTx, bytes, tuple[InspectedInput, ...]]:
    """Parse a transaction and keep the scriptSigs and witnesses.

    ``parse_transaction`` drops those bytes because a sighash does not use
    them. The exposure auditor does: a supplied spend can show a public key
    that the output script only committed to as a hash. ``txid`` is still
    internal byte order.
    """
    raw = _as_bytes(raw, name="transaction")
    return _parse_raw_tx(raw, allow_witness=True)


def _ser_outpoint(inp: TxIn) -> bytes:
    return inp.prev_txid + inp.prev_vout.to_bytes(4, "little")


def _ser_output(out: TxOut) -> bytes:
    return out.value.to_bytes(8, "little") + _ser_script(out.script_pubkey)


def bip143_sighash(tx: BitcoinTx, input_index: int, script_code: bytes, hash_type: int = SIGHASH_ALL) -> bytes:
    """BIP-143 signature hash. Only ``SIGHASH_ALL`` (1) is implemented.

    ``script_code`` for P2WPKH is ``DUP HASH160 PUSH20 <hash> EQUALVERIFY CHECKSIG``,
    not the witness program. Other hash types raise, so a caller cannot get a
    zeroed ``hashSequence`` or ``hashOutputs`` from a partial implementation.
    """
    if hash_type != SIGHASH_ALL:
        raise ValueError("only SIGHASH_ALL (1) is implemented for BIP-143")
    if not tx.inputs or not 0 <= input_index < len(tx.inputs):
        raise ValueError("input index out of range")
    spent = tx.inputs[input_index]
    if not spent.utxo_known:
        raise ValueError("BIP-143 sighash needs the value of the output being spent")
    script_code = _as_bytes(script_code, name="scriptCode")
    if len(script_code) > 10_000:
        raise ValueError("scriptCode is longer than 10,000 bytes")
    # BIP-143 midstates are double SHA-256. BIP-341 midstates are not.
    hash_prevouts = _hash256(b"".join(_ser_outpoint(inp) for inp in tx.inputs))
    hash_sequence = _hash256(b"".join(inp.sequence.to_bytes(4, "little") for inp in tx.inputs))
    hash_outputs = _hash256(b"".join(_ser_output(out) for out in tx.outputs))
    preimage = b"".join(
        (
            tx.version.to_bytes(4, "little"),
            hash_prevouts,
            hash_sequence,
            _ser_outpoint(spent),
            _ser_script(script_code),
            spent.value.to_bytes(8, "little"),
            spent.sequence.to_bytes(4, "little"),
            hash_outputs,
            tx.locktime.to_bytes(4, "little"),
            hash_type.to_bytes(4, "little"),
        )
    )
    return _hash256(preimage)


def _require_taproot_script(script: bytes) -> None:
    if len(script) != 34 or script[:2] != b"\x51\x20":
        raise ValueError("BIP-341 key-path sighash requires a Taproot scriptPubKey on the signed input")


def bip341_sighash(tx: BitcoinTx, input_index: int, hash_type: int = SIGHASH_DEFAULT) -> bytes:
    """BIP-341 key-path sighash with no annex and ``ext_flag = 0``.

    Accepts the hash types defined in BIP-341: 0x00, 0x01, 0x02, 0x03, 0x81,
    0x82, and 0x83. The signed input must be a Taproot scriptPubKey. Other
    inputs may be any standard script, because the common midstates cover them.
    Script-path extensions (BIP-342) and the annex are not appended.
    """
    if hash_type not in _TAPROOT_HASH_TYPES:
        raise ValueError("hash type is not a BIP-341 key-path sighash type")
    if not tx.inputs or not 0 <= input_index < len(tx.inputs):
        raise ValueError("input index out of range")
    if any(not inp.utxo_known for inp in tx.inputs):
        raise ValueError("BIP-341 sighash needs every input amount and scriptPubKey")
    base_type = hash_type & 0x03
    if base_type == SIGHASH_SINGLE and input_index >= len(tx.outputs):
        raise ValueError("SIGHASH_SINGLE requires an output at the same index as the input")
    _require_taproot_script(tx.inputs[input_index].script_pubkey)
    # Single SHA-256, per BIP-341. Not the double SHA-256 used by BIP-143.
    message = bytearray((hash_type,))
    message += tx.version.to_bytes(4, "little")
    message += tx.locktime.to_bytes(4, "little")
    anyone = hash_type & SIGHASH_ANYONECANPAY == SIGHASH_ANYONECANPAY
    if not anyone:
        message += _sha256(b"".join(_ser_outpoint(inp) for inp in tx.inputs))
        message += _sha256(b"".join(inp.value.to_bytes(8, "little") for inp in tx.inputs))
        message += _sha256(b"".join(_ser_script(inp.script_pubkey) for inp in tx.inputs))
        message += _sha256(b"".join(inp.sequence.to_bytes(4, "little") for inp in tx.inputs))
    if base_type not in (SIGHASH_NONE, SIGHASH_SINGLE):
        message += _sha256(b"".join(_ser_output(out) for out in tx.outputs))
    message.append(0)  # ext_flag = 0, annex absent
    spent = tx.inputs[input_index]
    if anyone:
        message += _ser_outpoint(spent)
        message += spent.value.to_bytes(8, "little")
        message += _ser_script(spent.script_pubkey)
        message += spent.sequence.to_bytes(4, "little")
    else:
        message += input_index.to_bytes(4, "little")
    if base_type == SIGHASH_SINGLE:
        message += _sha256(_ser_output(tx.outputs[input_index]))
    # The sighash epoch 0x00 is outside SigMsg and inside the tagged hash.
    return _tagged_hash("TapSighash", b"\x00" + bytes(message))


@dataclass(frozen=True)
class InspectedInput:
    """scriptSig and witness from a supplied transaction. Not used for sighash."""

    script_sig: bytes
    witness: tuple[bytes, ...]


@dataclass(frozen=True)
class PsbtInput:
    sighash_type: int | None
    tap_internal_key: bytes | None
    tap_merkle_root: bytes | None
    has_script_path: bool
    redeem_script: bytes | None = None
    has_annex: bool = False


@dataclass(frozen=True)
class Psbt:
    """A parsed BIP-174 version-0 PSBT, reduced to what an attestation needs.

    Unknown keys are ignored, as BIP-174 requires. Proprietary keys are
    ignored too. No key is written back.
    """

    tx: BitcoinTx
    inputs: tuple[PsbtInput, ...]


def _parse_witness_stack(raw: bytes) -> tuple[bytes, ...]:
    reader = _Reader(raw)
    count = reader.compact()
    if count > 100_000:
        raise ValueError("witness stack is too large")
    items: list[bytes] = []
    for _ in range(count):
        item_len = reader.compact()
        if item_len > 4_000_000:
            raise ValueError("witness item is too large")
        items.append(reader.take(item_len))
    if reader.remaining():
        raise ValueError("trailing bytes in final script witness")
    return tuple(items)


def _witness_has_annex(items: tuple[bytes, ...]) -> bool:
    """BIP-341: the annex is present only when the stack has at least two items
    and the last item begins with 0x50. A lone signature that happens to begin
    with 0x50 is not an annex.
    """
    return len(items) >= 2 and bool(items[-1]) and items[-1][0] == 0x50


def _is_p2wpkh_script(script: bytes) -> bool:
    return len(script) == 22 and script[:2] == b"\x00\x14"


def _is_p2wsh_script(script: bytes) -> bool:
    return len(script) == 34 and script[:2] == b"\x00\x20"


def _is_p2sh_script(script: bytes) -> bool:
    return len(script) == 23 and script[:2] == b"\xa9\x14" and script.endswith(b"\x87")


def _parse_witness_utxo(raw: bytes) -> TxOut:
    if len(raw) < 9:
        raise ValueError("witness UTXO is truncated")
    value = int.from_bytes(raw[:8], "little")
    reader = _Reader(raw[8:])
    script_len = reader.compact()
    script = reader.take(script_len)
    if reader.remaining():
        raise ValueError("trailing bytes in witness UTXO")
    return TxOut(value, script)


def _read_psbt_map(reader: _Reader) -> list[tuple[bytes, bytes]]:
    items: list[tuple[bytes, bytes]] = []
    seen: set[bytes] = set()
    while True:
        key_len = reader.compact()
        if key_len == 0:
            return items
        if key_len > 10_000:
            raise ValueError("PSBT key is too long")
        key = reader.take(key_len)
        if key in seen:
            raise ValueError("duplicate key in a PSBT map")
        seen.add(key)
        value_len = reader.compact()
        if value_len > 4_000_000:
            raise ValueError("PSBT value is too long")
        items.append((key, reader.take(value_len)))


def _psbt_bytes(psbt: bytes | str) -> bytes:
    if isinstance(psbt, str):
        text = "".join(psbt.split())
        hex_chars = set("0123456789abcdefABCDEF")
        if text and set(text) <= hex_chars and len(text) % 2 == 0:
            try:
                raw = bytes.fromhex(text)
            except ValueError:
                raw = b""
            if raw.startswith(_PSBT_MAGIC):
                return raw
        padded = text + "=" * ((4 - len(text) % 4) % 4)
        try:
            raw = base64.b64decode(padded, validate=True)
        except Exception as exc:
            raise ValueError("PSBT must be bytes, hex, or base64") from exc
        return raw
    return _as_bytes(psbt, name="PSBT")


def _utxo_from_previous(raw_tx: bytes, prev_txid: bytes, vout: int) -> TxOut:
    previous, txid, _inspected = _parse_raw_tx(raw_tx, allow_witness=True)
    if txid != prev_txid:
        raise ValueError("non-witness UTXO txid does not match the outpoint")
    if vout >= len(previous.outputs):
        raise ValueError("outpoint index is outside the previous transaction")
    return previous.outputs[vout]


def parse_psbt(psbt: bytes | str) -> Psbt:
    """Parse a BIP-174 version-0 PSBT. Version 2 is rejected."""
    raw = _psbt_bytes(psbt)
    if len(raw) > 4_000_000:
        raise ValueError("PSBT is larger than 4,000,000 bytes")
    if not raw.startswith(_PSBT_MAGIC):
        raise ValueError("PSBT magic is missing")
    reader = _Reader(raw[len(_PSBT_MAGIC) :])
    try:
        global_map = _read_psbt_map(reader)
    except ValueError as exc:
        raise ValueError(f"could not parse the PSBT global map: {exc}") from exc
    unsigned: bytes | None = None
    for key, value in global_map:
        kind = key[0]
        if kind == _PSBT_GLOBAL_UNSIGNED_TX:
            if len(key) != 1:
                raise ValueError("PSBT unsigned-transaction key must be a single type byte")
            unsigned = value
        elif kind == _PSBT_GLOBAL_VERSION:
            if len(key) != 1 or len(value) != 4:
                raise ValueError("PSBT version is malformed")
            version = int.from_bytes(value, "little")
            if version != 0:
                raise ValueError(f"PSBT version {version} is not supported")
    if unsigned is None:
        raise ValueError("PSBT is missing the unsigned transaction")
    try:
        tx, _txid, _inspected = _parse_raw_tx(unsigned, allow_witness=False)
    except ValueError as exc:
        raise ValueError(f"could not parse the PSBT unsigned transaction: {exc}") from exc
    if not tx.inputs:
        raise ValueError("PSBT transaction has no inputs")
    resolved: list[TxIn] = []
    metas: list[PsbtInput] = []
    for index, inp in enumerate(tx.inputs):
        try:
            pairs = _read_psbt_map(reader)
        except ValueError as exc:
            raise ValueError(f"could not parse PSBT input {index}: {exc}") from exc
        non_witness: bytes | None = None
        witness: TxOut | None = None
        sighash_type: int | None = None
        internal: bytes | None = None
        merkle: bytes | None = None
        script_path = False
        redeem: bytes | None = None
        final_witness: tuple[bytes, ...] | None = None
        for key, value in pairs:
            kind = key[0]
            if kind == _PSBT_IN_NON_WITNESS_UTXO and len(key) == 1:
                non_witness = value
            elif kind == _PSBT_IN_WITNESS_UTXO and len(key) == 1:
                witness = _parse_witness_utxo(value)
            elif kind == _PSBT_IN_SIGHASH_TYPE and len(key) == 1:
                if len(value) != 4:
                    raise ValueError("PSBT sighash type must be 4 bytes")
                sighash_type = int.from_bytes(value, "little")
            elif kind == _PSBT_IN_REDEEM_SCRIPT and len(key) == 1:
                redeem = value
            elif kind == _PSBT_IN_FINAL_SCRIPTWITNESS and len(key) == 1:
                final_witness = _parse_witness_stack(value)
            elif kind == _PSBT_IN_TAP_INTERNAL_KEY and len(key) == 1:
                if len(value) != 32:
                    raise ValueError("PSBT taproot internal key must be 32 bytes")
                internal = value
            elif kind == _PSBT_IN_TAP_MERKLE_ROOT and len(key) == 1:
                if len(value) not in (0, 32):
                    raise ValueError("PSBT taproot merkle root must be empty or 32 bytes")
                merkle = value
            elif kind in (_PSBT_IN_TAP_LEAF_SCRIPT, _PSBT_IN_TAP_SCRIPT_SIG):
                script_path = True
        utxo = witness
        if non_witness is not None:
            previous_out = _utxo_from_previous(non_witness, inp.prev_txid, inp.prev_vout)
            if utxo is not None and (utxo.value != previous_out.value or utxo.script_pubkey != previous_out.script_pubkey):
                raise ValueError("witness UTXO does not match the previous transaction output")
            utxo = previous_out if utxo is None else utxo
        if utxo is None:
            resolved.append(inp)
        else:
            resolved.append(TxIn(inp.prev_txid, inp.prev_vout, inp.sequence, utxo.value, utxo.script_pubkey, True))
        metas.append(
            PsbtInput(
                sighash_type,
                internal,
                merkle,
                script_path,
                redeem,
                _witness_has_annex(final_witness) if final_witness is not None else False,
            )
        )
    for index in range(len(tx.outputs)):
        try:
            _read_psbt_map(reader)
        except ValueError as exc:
            raise ValueError(f"could not parse PSBT output {index}: {exc}") from exc
    if reader.remaining():
        raise ValueError("trailing bytes in PSBT")
    return Psbt(BitcoinTx(tx.version, tuple(resolved), tx.outputs, tx.locktime), tuple(metas))


def _stamp(timestamp: str | None) -> str:
    return timestamp or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _check_stamp(timestamp: str) -> bytes:
    try:
        raw = timestamp.encode("ascii")
    except UnicodeEncodeError as exc:
        raise ValueError("timestamp must be ASCII") from exc
    if len(raw) > 80:
        raise ValueError("timestamp is too long")
    return raw


@dataclass
class ContextAttestation:
    """An off-chain hybrid signature over a v2 statement.

    ``verify`` checks that signature. It does not re-derive the Taproot output
    key and it does not ask the Bitcoin network whether the digest exists.
    """

    context: SpendContext
    kind: DigestKind
    digest: bytes
    script_pubkey: bytes
    btc_public_key: bytes
    hybrid_public_key: bytes
    signature: bytes
    timestamp: str

    def signing_bytes(self) -> bytes:
        if not isinstance(self.context, SpendContext) or not isinstance(self.kind, DigestKind):
            raise ValueError("unknown attestation context or digest kind")
        allowed = {
            SpendContext.P2WPKH: {DigestKind.TXID, DigestKind.BIP143},
            SpendContext.P2TR: {DigestKind.TXID, DigestKind.BIP341},
        }
        if self.kind not in allowed[self.context]:
            raise ValueError("this digest kind does not belong to this output context")
        digest = _as_bytes(self.digest, 32, "digest")
        script = _as_bytes(self.script_pubkey, name="scriptPubKey")
        pubkey = _as_bytes(self.btc_public_key, 33, "btc public key")
        hybrid = _as_bytes(self.hybrid_public_key, HYBRID_SIGN_PK_LEN, "hybrid public key")
        if len(script) > 255:
            raise ValueError("scriptPubKey is too long to length-prefix")
        stamp = _check_stamp(self.timestamp)
        return (
            _V2_DOMAIN
            + bytes((int(self.context), int(self.kind)))
            + digest
            + bytes((len(script),))
            + script
            + pubkey
            + hybrid
            + bytes((len(stamp),))
            + stamp
        )

    def verify(self) -> bool:
        try:
            return verify(self.hybrid_public_key, self.signing_bytes(), self.signature)
        except (ValueError, TypeError):
            return False

    def commitment(self) -> bytes:
        """32 bytes. Bind this, not the signature, into a chain that has no room."""
        return hashlib.sha256(self.signing_bytes() + self.signature).digest()

    def op_return_script(self) -> bytes:
        return bytes((0x6A, 0x20)) + self.commitment()


class PQAttestationSigner:
    """Hybrid signer for a P2WPKH or key-path P2TR output.

    The secp256k1 secret is used to derive the output script and then dropped.
    This object cannot produce a consensus signature. The hybrid signing key
    is retained because that is what signs the off-chain statement.

    Addresses are mainnet (``bc``). The script itself does not contain the
    human-readable prefix.
    """

    def __init__(self, btc_secret: bytes, signing: SignKeyPair, context: SpendContext):
        if context not in (SpendContext.P2WPKH, SpendContext.P2TR):
            raise ValueError("context must be P2WPKH or P2TR")
        if len(signing.public_key) != HYBRID_SIGN_PK_LEN or len(signing.secret_key) != HYBRID_SIGN_SK_LEN:
            raise ValueError("hybrid signing key must be an ML-DSA-65/Ed25519 pair")
        _scalar, compressed = _compressed_pubkey(btc_secret)
        self.context = context
        self.signing = signing
        self.btc_public_key = compressed
        self.internal_xonly = compressed[1:]
        if context is SpendContext.P2WPKH:
            self.output_key: bytes | None = None
            self.script_pubkey = p2wpkh_script(compressed)
            self.address = p2wpkh_address(compressed)
        else:
            output = taproot_output_key(btc_secret)
            self.output_key = output
            self.script_pubkey = p2tr_script(output)
            self.address = p2tr_address(output)

    @classmethod
    def generate(cls, context: SpendContext = SpendContext.P2WPKH) -> PQAttestationSigner:
        private = ec.generate_private_key(ec.SECP256K1())
        secret = private.private_numbers().private_value.to_bytes(32, "big")
        return cls(secret, generate_sign_keys(), context)

    def public_info(self) -> dict[str, str]:
        info = {
            "context": self.context.name,
            "address": self.address,
            "script_pubkey": self.script_pubkey.hex(),
            "btc_public_key": self.btc_public_key.hex(),
            "hybrid_public_key": self.signing.public_key.hex(),
        }
        if self.output_key is not None:
            info["output_key"] = self.output_key.hex()
        return info

    def _attest(self, digest: bytes, kind: DigestKind, timestamp: str | None) -> ContextAttestation:
        draft = ContextAttestation(
            context=self.context,
            kind=kind,
            digest=digest,
            script_pubkey=self.script_pubkey,
            btc_public_key=self.btc_public_key,
            hybrid_public_key=self.signing.public_key,
            signature=b"",
            timestamp=_stamp(timestamp),
        )
        signature = sign(self.signing.secret_key, draft.signing_bytes())
        if len(signature) != HYBRID_SIGN_SIG_LEN:
            raise RuntimeError("unexpected hybrid signature length")
        draft.signature = signature
        return draft

    def attest_txid(self, txid: str, timestamp: str | None = None) -> ContextAttestation:
        """Attest the 32 display-order bytes of a txid hex string.

        Display order is the order block explorers print. It is not the byte
        order of an outpoint. This does not prove the txid exists or that this
        key can spend it.
        """
        if not isinstance(txid, str) or not _TX_RE.match(txid):
            raise ValueError("txid must be 64 hex characters")
        return self._attest(bytes.fromhex(txid), DigestKind.TXID, timestamp)

    def attest_transaction(
        self,
        tx: BitcoinTx,
        input_index: int,
        *,
        hash_type: int | None = None,
        timestamp: str | None = None,
    ) -> ContextAttestation:
        """Attest the BIP-143 or BIP-341 sighash of one input.

        The spent scriptPubKey must be this signer's script. A P2WPKH signer
        uses BIP-143 with ``SIGHASH_ALL`` unless ``hash_type`` is passed, and
        then only ``SIGHASH_ALL`` is accepted. A P2TR signer uses BIP-341 key
        path with ``SIGHASH_DEFAULT`` unless ``hash_type`` is passed.
        """
        if not isinstance(tx, BitcoinTx):
            raise TypeError("tx must be a BitcoinTx")
        if not 0 <= input_index < len(tx.inputs):
            raise ValueError("input index out of range")
        spent = tx.inputs[input_index]
        if _is_p2wsh_script(spent.script_pubkey):
            raise ValueError("P2WSH is not supported")
        if _is_p2sh_script(spent.script_pubkey):
            raise ValueError("P2SH is not supported")
        if not spent.utxo_known or spent.script_pubkey != self.script_pubkey:
            raise ValueError("the input being attested does not spend this signer's output")
        if self.context is SpendContext.P2WPKH:
            chosen = SIGHASH_ALL if hash_type is None else hash_type
            digest = bip143_sighash(tx, input_index, p2wpkh_script_code(self.script_pubkey), chosen)
            kind = DigestKind.BIP143
        else:
            chosen = SIGHASH_DEFAULT if hash_type is None else hash_type
            digest = bip341_sighash(tx, input_index, chosen)
            kind = DigestKind.BIP341
        return self._attest(digest, kind, timestamp)

    def attest_psbt(self, psbt: bytes | str, input_index: int = 0, timestamp: str | None = None) -> ContextAttestation:
        """Attest the sighash of one input in a version-0 PSBT.

        The PSBT is not modified. A missing sighash type means ``SIGHASH_ALL``
        for P2WPKH (BIP-174) and ``SIGHASH_DEFAULT`` for P2TR (BIP-341). When
        both a non-witness UTXO and a witness UTXO are present, they must
        describe the same output. Script-path fields, a non-empty Merkle root,
        P2SH, P2SH-P2WPKH, P2SH-P2WSH, and P2WSH are rejected. A final witness
        is an annex only when it has at least two items and the last begins
        with ``0x50`` (BIP-341); that input is rejected. If no final witness
        is present, the annex is assumed absent.
        """
        parsed = parse_psbt(psbt)
        if not 0 <= input_index < len(parsed.inputs):
            raise ValueError("input index out of range")
        info = parsed.inputs[input_index]
        if info.has_annex:
            raise ValueError("the annex is not supported")
        if info.has_script_path:
            raise ValueError("Taproot script-path PSBT fields are not supported")
        if info.tap_merkle_root:
            raise ValueError("this signer only attests a Taproot key path with an empty script tree")
        script = parsed.tx.inputs[input_index].script_pubkey
        if _is_p2wsh_script(script):
            raise ValueError("P2WSH is not supported")
        if _is_p2sh_script(script):
            if info.redeem_script is not None and _hash160(info.redeem_script) != script[2:22]:
                raise ValueError("redeem script does not match the P2SH scriptPubKey")
            if info.redeem_script is not None and _is_p2wpkh_script(info.redeem_script):
                raise ValueError("P2SH-P2WPKH is not supported")
            if info.redeem_script is not None and _is_p2wsh_script(info.redeem_script):
                raise ValueError("P2SH-P2WSH is not supported")
            raise ValueError("P2SH is not supported")
        if self.context is SpendContext.P2TR and info.tap_internal_key not in (None, self.internal_xonly):
            raise ValueError("PSBT taproot internal key does not match this signer")
        return self.attest_transaction(parsed.tx, input_index, hash_type=info.sighash_type, timestamp=timestamp)


@dataclass
class Attestation:
    """Legacy P2PKH statement. The byte layout is ``QRCL-BTC-ATTEST-v1``."""

    tx_hash: str
    btc_public_key: bytes
    btc_address: str
    hybrid_public_key: bytes
    signature: bytes
    timestamp: str

    def signing_bytes(self) -> bytes:
        if not _TX_RE.match(self.tx_hash):
            raise ValueError("txid must be 64 hex characters")
        stamp = _check_stamp(self.timestamp)
        return (
            _V1_DOMAIN
            + bytes.fromhex(self.tx_hash)
            + self.btc_public_key
            + self.hybrid_public_key
            + bytes([len(stamp)])
            + stamp
        )

    def verify(self) -> bool:
        try:
            return verify(self.hybrid_public_key, self.signing_bytes(), self.signature)
        except (ValueError, TypeError):
            return False

    def commitment(self) -> bytes:
        """32 bytes. Bind this, not the signature, into a chain that has no room."""
        return hashlib.sha256(self.signing_bytes() + self.signature).digest()

    def op_return_script(self) -> bytes:
        commitment = self.commitment()
        return bytes((0x6A, 0x20)) + commitment


class QuantumProtectedWallet:
    """Legacy P2PKH txid attestation.

    .. deprecated::
        Use :class:`PQAttestationSigner` with :class:`SpendContext.P2WPKH` or
        :class:`SpendContext.P2TR`. This class still signs the v1 statement and
        still derives a mainnet P2PKH address. The statement bytes and the
        hybrid signature layout are unchanged.
    """

    def __init__(self, btc_secret: bytes, signing: SignKeyPair):
        warnings.warn(
            "QuantumProtectedWallet attests a legacy P2PKH txid with QRCL-BTC-ATTEST-v1. "
            "Use PQAttestationSigner with SpendContext.P2WPKH or SpendContext.P2TR. "
            "The v1 statement and the hybrid signature layout are unchanged.",
            DeprecationWarning,
            stacklevel=2,
        )
        if len(btc_secret) != 32:
            raise ValueError("secp256k1 secret must be 32 bytes")
        self._btc_secret = bytes(btc_secret)
        self.signing = signing
        _scalar, compressed = _compressed_pubkey(self._btc_secret)
        self.btc_public_key = compressed
        self.btc_address = p2pkh_address(self.btc_public_key)

    @classmethod
    def generate(cls) -> QuantumProtectedWallet:
        private = ec.generate_private_key(ec.SECP256K1())
        secret = private.private_numbers().private_value.to_bytes(32, "big")
        return cls(secret, generate_sign_keys())

    def protect_transaction(self, tx_hash: str, timestamp: str | None = None) -> Attestation:
        if not isinstance(tx_hash, str) or not _TX_RE.match(tx_hash):
            raise ValueError("txid must be 64 hex characters")
        stamp = _stamp(timestamp)
        draft = Attestation(
            tx_hash=tx_hash.lower(),
            btc_public_key=self.btc_public_key,
            btc_address=self.btc_address,
            hybrid_public_key=self.signing.public_key,
            signature=b"",
            timestamp=stamp,
        )
        signature = sign(self.signing.secret_key, draft.signing_bytes())
        if len(signature) != HYBRID_SIGN_SIG_LEN:
            raise RuntimeError("unexpected hybrid signature length")
        draft.signature = signature
        return draft

    def public_info(self) -> dict[str, str]:
        return {
            "btc_address": self.btc_address,
            "btc_public_key": self.btc_public_key.hex(),
            "hybrid_public_key": self.signing.public_key.hex(),
        }
