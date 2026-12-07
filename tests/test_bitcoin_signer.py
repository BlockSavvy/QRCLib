"""PQAttestationSigner, and the Bitcoin digests it is allowed to commit to.

The sighash and address checks are the published BIP-143 and BIP-341 vectors.
They lock the standard constructions. They are not a new scheme.
"""

import hashlib

import pytest

from qrclib.bitcoin import (
    GUIDANCE,
    SIGHASH_ALL,
    SIGHASH_DEFAULT,
    SIGHASH_SINGLE,
    Attestation,
    BitcoinTx,
    ContextAttestation,
    DigestKind,
    PQAttestationSigner,
    QuantumProtectedWallet,
    SpendContext,
    TxIn,
    TxOut,
    attach_utxos,
    bip143_sighash,
    bip341_sighash,
    encode_segwit_address,
    p2wpkh_script,
    p2wpkh_script_code,
    parse_psbt,
    parse_transaction,
    serialize_unsigned_transaction,
)
from qrclib.hybrid import HYBRID_SIGN_SIG_LEN, sign_keys_from_seed

_BIP143_SIGHASH = "c37af31116d1b27caf68aae9e3ac82f1477929014d5b917657d0eb49478cb670"
_BIP143_PUBKEY = bytes.fromhex("025476c2e83188368da1ff3e292e7acafcdb3566bb0ad253f62fc70f07aeee6357")
_BIP143_UNSIGNED = bytes.fromhex(
    "0100000002fff7f7881a8099afa6940d42d1e7f6362bec38171ea3edf433541db4e4ad969f"
    "0000000000eeffffffef51e1b804cc89d182d279655c3aa89e815b1b309fe287d9b2b55d57"
    "b90ec68a0100000000ffffffff02202cb206000000001976a9148280b37df378db99f66f85"
    "c95a783a76ac7a6d5988ac9093510d000000001976a9143bde42dbee7e4dbe6a21b2d50ce2"
    "f0167faa815988ac11000000"
)

# BIP-341 wallet vector, key-path input 0, SIGHASH_SINGLE, empty script tree.
_TAP_SECRET = bytes.fromhex("6b973d88838f27366ed61c9ad6367663045cb456e28335c109e30717ae0c6baa")
_TAP_ADDRESS = "bc1p2wsldez5mud2yam29q22wgfh9439spgduvct83k3pm50fcxa5dps59h4z5"
_TAP_SCRIPT = "512053a1f6e454df1aa2776a2814a721372d6258050de330b3c6d10ee8f4e0dda343"
_TAP_SIGHASH = "2514a6272f85cfa0f45eb907fcb0d121b808ed37c6ea160a5a9046ed5526d555"
_TAP_UNSIGNED = bytes.fromhex(
    "02000000097de20cbff686da83a54981d2b9bab3586f4ca7e48f57f5b55963115f3b334e9c"
    "010000000000000000d7b7cab57b1393ace2d064f4d4a2cb8af6def61273e127517d44759b"
    "6dafdd990000000000fffffffff8e1f583384333689228c5d28eac13366be082dc57441760"
    "d957275419a418420000000000fffffffff0689180aa63b30cb162a73c6d2a38b7eeda2a83"
    "ece74310fda0843ad604853b0100000000feffffffaa5202bdf6d8ccd2ee0f0202afbbb746"
    "1d9264a25e5bfd3c5a52ee1239e0ba6c0000000000feffffff956149bdc66faa968eb2be2d"
    "2faa29718acbfe3941215893a2a3446d32acd050000000000000000000e664b9773b88c09c"
    "32cb70a2a3e4da0ced63b7ba3b22f848531bbb1d5d5f4c94010000000000000000e9aa6b8e"
    "6c9de67619e6a3924ae25696bb7b694bb677a632a74ef7eadfd4eabf0000000000ffffffff"
    "a778eb6a263dc090464cd125c466b5a99667720b1c110468831d058aa1b82af10100000000"
    "ffffffff0200ca9a3b000000001976a91406afd46bcdfd22ef94ac122aa11f241244a37ecc"
    "88ac807840cb0000000020ac9a87f5594be208f8532db38cff670c450ed2fea8fcdefcc9a6"
    "63f78bab962b0065cd1d"
)
_TAP_UTXOS = (
    (420_000_000, "512053a1f6e454df1aa2776a2814a721372d6258050de330b3c6d10ee8f4e0dda343"),
    (462_000_000, "5120147c9c57132f6e7ecddba9800bb0c4449251c92a1e60371ee77557b6620f3ea3"),
    (294_000_000, "76a914751e76e8199196d454941c45d1b3a323f1433bd688ac"),
    (504_000_000, "5120e4d810fd50586274face62b8a807eb9719cef49c04177cc6b76a9a4251d5450e"),
    (630_000_000, "512091b64d5324723a985170e4dc5a0f84c041804f2cd12660fa5dec09fc21783605"),
    (378_000_000, "00147dd65592d0ab2fe0d0257d571abf032cd9db93dc"),
    (672_000_000, "512075169f4001aa68f15bbed28b218df1d0a62cbbcf1188c6665110c293c907b831"),
    (546_000_000, "5120712447206d7a5238acc7ff53fbe94a3b64539ad291c7cdbc490b7577e4b17df5"),
    (588_000_000, "512077e30a5522dd9f894c3f8b8bd4c4b2cf82ca7da8a3ea6a239655c39c050ab220"),
)


def _hybrid():
    return sign_keys_from_seed(bytes(range(64)))


def _bip143_tx() -> BitcoinTx:
    first_value = int.from_bytes(bytes.fromhex("202cb20600000000"), "little")
    second_value = int.from_bytes(bytes.fromhex("9093510d00000000"), "little")
    return BitcoinTx(
        version=1,
        inputs=(
            TxIn(
                bytes.fromhex("fff7f7881a8099afa6940d42d1e7f6362bec38171ea3edf433541db4e4ad969f"),
                0,
                0xFFFFFFEE,  # wire bytes eeffffff, little-endian
                625_000_000,
                bytes.fromhex("2103c9f4836b9a4f77fc0d81f7bcb01b7f1b35916864b9476c241ce9fc198bd25432ac"),
            ),
            TxIn(
                bytes.fromhex("ef51e1b804cc89d182d279655c3aa89e815b1b309fe287d9b2b55d57b90ec68a"),
                1,
                0xFFFFFFFF,
                600_000_000,
                p2wpkh_script(_BIP143_PUBKEY),
            ),
        ),
        outputs=(
            TxOut(first_value, bytes.fromhex("76a9148280b37df378db99f66f85c95a783a76ac7a6d5988ac")),
            TxOut(second_value, bytes.fromhex("76a9143bde42dbee7e4dbe6a21b2d50ce2f0167faa815988ac")),
        ),
        locktime=0x11,
    )


def _tap_tx() -> BitcoinTx:
    parsed, _txid = parse_transaction(_TAP_UNSIGNED)
    utxos = tuple(TxOut(value, bytes.fromhex(script)) for value, script in _TAP_UTXOS)
    return attach_utxos(parsed, utxos)


def test_bech32_and_bech32m_addresses_match_the_bips():
    program = bytes.fromhex("751e76e8199196d454941c45d1b3a323f1433bd6")
    assert encode_segwit_address("bc", 0, program) == "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"
    assert p2wpkh_script(_BIP143_PUBKEY).hex() == "00141d0f172a0ecb48aee1be1f2687d2963ae33f71a1"
    signer = PQAttestationSigner(_TAP_SECRET, _hybrid(), SpendContext.P2TR)
    assert signer.address == _TAP_ADDRESS
    assert signer.script_pubkey.hex() == _TAP_SCRIPT
    assert signer.output_key is not None
    assert signer.internal_xonly.hex() == "d6889cb081036e0faefa3a35157ad71086b123b2b144b649798b494c300a961d"
    assert "_btc_secret" not in signer.__dict__


def test_bip143_sighash_matches_the_native_p2wpkh_vector():
    script_code = bytes.fromhex("76a9141d0f172a0ecb48aee1be1f2687d2963ae33f71a188ac")
    tx = _bip143_tx()
    assert p2wpkh_script_code(tx.inputs[1].script_pubkey) == script_code
    assert bip143_sighash(tx, 1, script_code).hex() == _BIP143_SIGHASH
    parsed, _txid = parse_transaction(_BIP143_UNSIGNED)
    inputs = list(parsed.inputs)
    inputs[1] = TxIn(inputs[1].prev_txid, inputs[1].prev_vout, inputs[1].sequence, 600_000_000, tx.inputs[1].script_pubkey)
    reparsed = BitcoinTx(parsed.version, tuple(inputs), parsed.outputs, parsed.locktime)
    assert bip143_sighash(reparsed, 1, script_code).hex() == _BIP143_SIGHASH
    with pytest.raises(ValueError, match="SIGHASH_ALL"):
        bip143_sighash(tx, 1, script_code, hash_type=SIGHASH_SINGLE)


def test_bip341_key_path_sighash_matches_the_wallet_vector():
    tx = _tap_tx()
    assert bip341_sighash(tx, 0, SIGHASH_SINGLE).hex() == _TAP_SIGHASH
    assert bip341_sighash(tx, 0, SIGHASH_DEFAULT) != bip341_sighash(tx, 0, SIGHASH_ALL)
    with pytest.raises(ValueError, match="not a BIP-341"):
        bip341_sighash(tx, 0, 0x04)


def test_p2wpkh_signer_attests_txid_and_bip143_and_rejects_a_foreign_input():
    signer = PQAttestationSigner(bytes(range(1, 33)), _hybrid(), SpendContext.P2WPKH)
    assert signer.address.startswith("bc1q")
    assert signer.script_pubkey.startswith(b"\x00\x14")
    attestation = signer.attest_txid("ab" * 32, timestamp="2026-10-08T17:00:00Z")
    assert attestation.verify()
    assert attestation.kind is DigestKind.TXID
    assert attestation.signing_bytes().startswith(b"QRCL-BTC-ATTEST-v2\n")
    assert len(attestation.signature) == HYBRID_SIGN_SIG_LEN
    assert attestation.commitment() == hashlib.sha256(attestation.signing_bytes() + attestation.signature).digest()
    assert attestation.op_return_script()[:2] == bytes((0x6A, 0x20))
    assert len(attestation.op_return_script()) == 34
    flipped = ContextAttestation(
        attestation.context,
        attestation.kind,
        attestation.digest,
        attestation.script_pubkey,
        attestation.btc_public_key,
        attestation.hybrid_public_key,
        bytes(reversed(attestation.signature)),
        attestation.timestamp,
    )
    assert not flipped.verify()

    tx = _bip143_tx()
    own = TxIn(
        tx.inputs[1].prev_txid,
        tx.inputs[1].prev_vout,
        tx.inputs[1].sequence,
        tx.inputs[1].value,
        signer.script_pubkey,
    )
    owned = BitcoinTx(tx.version, (tx.inputs[0], own), tx.outputs, tx.locktime)
    signed = signer.attest_transaction(owned, 1, timestamp="2026-10-08T17:00:00Z")
    assert signed.verify()
    assert signed.kind is DigestKind.BIP143
    assert signed.digest == bip143_sighash(owned, 1, p2wpkh_script_code(signer.script_pubkey))
    with pytest.raises(ValueError, match="does not spend"):
        signer.attest_transaction(tx, 1)
    with pytest.raises(ValueError, match="64 hex"):
        signer.attest_txid("zz")


def test_p2tr_signer_attests_the_bip341_digest_for_its_own_output():
    signer = PQAttestationSigner(_TAP_SECRET, _hybrid(), SpendContext.P2TR)
    tx = _tap_tx()
    attestation = signer.attest_transaction(tx, 0, hash_type=SIGHASH_SINGLE, timestamp="2026-10-08T17:00:00Z")
    assert attestation.verify()
    assert attestation.kind is DigestKind.BIP341
    assert attestation.digest.hex() == _TAP_SIGHASH
    assert attestation.context is SpendContext.P2TR
    with pytest.raises(ValueError, match="does not spend"):
        PQAttestationSigner(bytes(range(1, 33)), _hybrid(), SpendContext.P2WPKH).attest_transaction(
            tx, 0, hash_type=SIGHASH_SINGLE
        )


def _psbt(tx: BitcoinTx, witness: TxOut, previous: bytes | None = None, sighash: int | None = None) -> bytes:
    body = b"psbt\xff"
    body += b"\x01\x00" + _compact(len(serialize_unsigned_transaction(tx))) + serialize_unsigned_transaction(tx)
    body += b"\x00"
    witness_raw = witness.value.to_bytes(8, "little") + _compact(len(witness.script_pubkey)) + witness.script_pubkey
    body += b"\x01\x01" + _compact(len(witness_raw)) + witness_raw
    if previous is not None:
        body += b"\x01\x00" + _compact(len(previous)) + previous
    if sighash is not None:
        body += b"\x01\x03" + _compact(4) + sighash.to_bytes(4, "little")
    body += b"\x00"
    body += b"\x00"
    return body


def _compact(n: int) -> bytes:
    if n < 0xFD:
        return bytes((n,))
    return b"\xfd" + n.to_bytes(2, "little")


def test_psbt_commitment_uses_the_standard_sighash_and_checks_the_previous_tx():
    signer = PQAttestationSigner(bytes(range(1, 33)), _hybrid(), SpendContext.P2WPKH)
    previous_out = TxOut(50_000, signer.script_pubkey)
    previous = BitcoinTx(
        version=1,
        inputs=(TxIn(b"\x11" * 32, 0, 0xFFFFFFFF, 60_000, b"\x00\x14" + b"\x22" * 20),),
        outputs=(previous_out,),
        locktime=0,
    )
    previous_raw = serialize_unsigned_transaction(previous)
    previous_txid = hashlib.sha256(hashlib.sha256(previous_raw).digest()).digest()
    spending = BitcoinTx(
        version=2,
        inputs=(TxIn(previous_txid, 0, 0xFFFFFFFE, previous_out.value, signer.script_pubkey),),
        outputs=(TxOut(40_000, b"\x51\x20" + b"\x33" * 32),),
        locktime=7,
    )
    parsed = parse_psbt(_psbt(spending, previous_out, previous_raw))
    assert parsed.tx.inputs[0].script_pubkey == signer.script_pubkey
    attestation = signer.attest_psbt(_psbt(spending, previous_out, previous_raw), timestamp="2026-10-08T17:00:00Z")
    assert attestation.verify()
    assert attestation.kind is DigestKind.BIP143
    assert attestation.digest == bip143_sighash(spending, 0, p2wpkh_script_code(signer.script_pubkey), SIGHASH_ALL)

    lied = TxOut(49_000, signer.script_pubkey)
    with pytest.raises(ValueError, match="does not match"):
        signer.attest_psbt(_psbt(spending, lied, previous_raw))

    explicit = signer.attest_psbt(_psbt(spending, previous_out, sighash=SIGHASH_ALL), timestamp="2026-10-08T17:00:00Z")
    assert explicit.digest == attestation.digest
    with pytest.raises(ValueError, match="SIGHASH_ALL"):
        signer.attest_psbt(_psbt(spending, previous_out, sighash=SIGHASH_SINGLE))


def test_p2tr_psbt_defaults_to_sighash_default_and_refuses_a_script_tree():
    signer = PQAttestationSigner(_TAP_SECRET, _hybrid(), SpendContext.P2TR)
    spending = BitcoinTx(
        version=2,
        inputs=(TxIn(b"\x44" * 32, 1, 0xFFFFFFFF, 420_000_000, signer.script_pubkey),),
        outputs=(TxOut(10_000, b"\x00\x14" + b"\x55" * 20),),
        locktime=0,
    )
    attestation = signer.attest_psbt(_psbt(spending, TxOut(420_000_000, signer.script_pubkey)), timestamp="2026-10-08T17:00:00Z")
    assert attestation.kind is DigestKind.BIP341
    assert attestation.digest == bip341_sighash(spending, 0, SIGHASH_DEFAULT)

    body = _psbt(spending, TxOut(420_000_000, signer.script_pubkey))
    # Insert a 32-byte merkle root into the input map, before the map terminator.
    root = b"\x01\x18" + _compact(32) + (b"\xab" * 32)
    cut = body.rfind(b"\x00\x00")
    with pytest.raises(ValueError, match="script tree"):
        signer.attest_psbt(body[:cut] + root + body[cut:])


def test_legacy_v1_statement_is_unchanged_and_deprecated():
    signing = _hybrid()
    with pytest.deprecated_call(match="QRCL-BTC-ATTEST-v1"):
        wallet = QuantumProtectedWallet(bytes(range(1, 33)), signing)
    attestation = wallet.protect_transaction("ab" * 32, timestamp="2026-10-08T17:00:00Z")
    raw = attestation.signing_bytes()
    assert isinstance(attestation, Attestation)
    assert raw.startswith(b"QRCL-BTC-ATTEST-v1\n")
    assert not raw.startswith(b"QRCL-BTC-ATTEST-v2\n")
    assert len(raw) == 19 + 32 + 33 + 1984 + 1 + 20
    assert hashlib.sha256(raw).hexdigest() == "d42f92f611ecef66330c320820e0be84dab6483f043a41e5cd73d948d209adfa"
    assert attestation.verify()
    assert attestation.btc_address.startswith("1")
    assert len(attestation.signature) == 3373
    assert any("OP_RETURN" in line for line in GUIDANCE)
    with pytest.raises(ValueError):
        wallet.protect_transaction("zz")
