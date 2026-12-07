"""Classify Bitcoin outputs by whether a secp256k1 key is already public.

Nothing in this module reads the chain. A hash-only output stays hidden until
some spend reveals the key. If that spend was not in the paste, the result
says ``unknown, not checked``. An extended key is refused. This module does
not derive addresses from an xpub and does not accept a private key.

The score is the rule id below. It is not a probability and not a forecast.
Unrecognized scripts are left unscored. They are not given a zero.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

from cryptography.hazmat.primitives.asymmetric import ec

from qrclib.bitcoin import BitcoinTx, decode_segwit_address, inspect_transaction

CHAIN_UNKNOWN = "unknown, not checked"
CHAIN_REVEALED = "revealed in the supplied transaction"
CHAIN_NA = "not applicable"

_MAX_MONEY = 21_000_000 * 100_000_000
_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_HRP_NETWORK = {"bc": "mainnet", "tb": "testnet", "bcrt": "regtest"}
_BASE58_P2PKH = {0x00: "mainnet", 0x6F: "testnet"}
_BASE58_P2SH = {0x05: "mainnet", 0xC4: "testnet"}
_WIF_VERSIONS = {0x80, 0xEF}
_EXT_KEY = re.compile(r"(?i)(?<![a-z0-9])([xyztuv]p(?:ub|rv))[1-9A-HJ-NP-Za-km-z]{20,}")
_HEX = re.compile(r"(?i)[0-9a-f]+")


@dataclass(frozen=True)
class ExposureRule:
    id: str
    score: int
    title: str
    text: str


RULES: tuple[ExposureRule, ...] = (
    ExposureRule(
        "R1",
        100,
        "P2PK, key in the script",
        "Score 100. Pay-to-pubkey. The secp256k1 public key is in the scriptPubKey, so it is exposed now. "
        "This original output type has no BIP number. Spend history beyond what you pasted is unknown, not checked.",
    ),
    ExposureRule(
        "R2",
        100,
        "Bare multisig, keys in the script",
        "Score 100. Bare multisig. Every listed public key is in the scriptPubKey, so those keys are exposed now. "
        "Spend history beyond what you pasted is unknown, not checked.",
    ),
    ExposureRule(
        "R3",
        80,
        "P2TR tweaked output key",
        "Score 80. Pay-to-taproot (BIP-341). The scriptPubKey contains the tweaked output key. That key is enough "
        "for a key-path Schnorr spend (BIP-340). A script tree, if there is one, is not visible here. Whether this "
        "output has been spent on chain is unknown, not checked.",
    ),
    ExposureRule(
        "R4",
        70,
        "Key revealed in the supplied transaction",
        "Score 70. A transaction you supplied reveals the public key, or a script that contains it, for this hash. "
        "Only that transaction was read. The rest of the chain was not checked.",
    ),
    ExposureRule(
        "R5",
        40,
        "Same hash more than once in this paste",
        "Score 40. The same hash-locked script appears more than once in this paste, and no reveal was supplied. "
        "The key is not in the script. Spending any one copy would expose the others. Whether any copy was already "
        "spent or reused on chain is unknown, not checked.",
    ),
    ExposureRule(
        "R6",
        20,
        "Hash only, history not checked",
        "Score 20. P2PKH, P2WPKH, P2SH, or P2WSH. The output publishes a hash, not a public key. The key stays "
        "hidden until a spend reveals it. Address reuse would make that reveal count for every copy of the hash. "
        "Whether that has already happened on chain is unknown, not checked.",
    ),
    ExposureRule(
        "R7",
        0,
        "No spendable key",
        "Score 0. OP_RETURN, including OP_FALSE OP_RETURN. The output is not a spendable public key. Nothing was looked up.",
    ),
)

_RULE_BY_ID = {rule.id: rule for rule in RULES}
_HASH_KINDS = frozenset({"p2pkh", "p2wpkh", "p2sh", "p2wsh"})


@dataclass(frozen=True)
class ExposureItem:
    source: str
    index: int
    label: str
    kind: str
    score: int | None
    rule_id: str | None
    reason: str
    chain_status: str
    citations: tuple[str, ...]
    script_hex: str | None
    network: str | None
    reuse_count: int
    value_sats: int | None
    outpoint: str | None


@dataclass(frozen=True)
class ExposureReport:
    items: tuple[ExposureItem, ...]
    set_score: int | None
    set_rule_id: str | None
    tx_error: str | None
    ignored_reveals: bool


@dataclass
class _Draft:
    source: str
    index: int
    label: str
    kind: str
    script: bytes | None
    network: str | None
    citations: tuple[str, ...]
    type_reason: str
    value_sats: int | None = None
    outpoint: str | None = None
    refused: bool = False


@dataclass
class _Reveals:
    pubkey_h160: set[bytes]
    witness_sha256: set[bytes]
    redeem_h160: set[bytes]


def _hash160(data: bytes) -> bytes:
    return hashlib.new("ripemd160", hashlib.sha256(data).digest()).digest()


def _sha256(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def _b58decode(text: str) -> bytes:
    if not text or any(char not in _ALPHABET for char in text):
        raise ValueError("not base58")
    number = 0
    for char in text:
        number = number * 58 + _ALPHABET.index(char)
    pad = 0
    for char in text:
        if char == "1":
            pad += 1
        else:
            break
    body = number.to_bytes((number.bit_length() + 7) // 8, "big") if number else b""
    return b"\x00" * pad + body


def _b58check(text: str) -> bytes:
    raw = _b58decode(text)
    if len(raw) < 5:
        raise ValueError("base58 payload is too short")
    body, checksum = raw[:-4], raw[-4:]
    if hashlib.sha256(hashlib.sha256(body).digest()).digest()[:4] != checksum:
        raise ValueError("base58 checksum does not match")
    return body


def _is_pubkey(data: bytes) -> bool:
    if len(data) == 33 and data[0] in (2, 3):
        encoded = data
    elif len(data) == 65 and data[0] == 4:
        encoded = data
    else:
        return False
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256K1(), encoded)
    except ValueError:
        return False
    return True


def _is_hex(text: str) -> bool:
    return bool(text) and len(text) % 2 == 0 and _HEX.fullmatch(text) is not None


def _wif_in(text: str) -> bool:
    for token in re.findall(r"[1-9A-HJ-NP-Za-km-z]{26,}", text):
        try:
            payload = _b58check(token)
        except ValueError:
            continue
        if payload[:1] and payload[0] in _WIF_VERSIONS and len(payload) in (33, 34):
            return True
    return False


def _data_pushes(script: bytes) -> list[bytes]:
    pushes: list[bytes] = []
    index = 0
    while index < len(script):
        opcode = script[index]
        index += 1
        if opcode == 0:
            continue
        if 1 <= opcode <= 75:
            length = opcode
        elif opcode == 0x4C and index < len(script):
            length = script[index]
            index += 1
        elif opcode == 0x4D and index + 2 <= len(script):
            length = int.from_bytes(script[index : index + 2], "little")
            index += 2
        elif opcode == 0x4E and index + 4 <= len(script):
            length = int.from_bytes(script[index : index + 4], "little")
            index += 4
        else:
            continue
        if length < 0 or index + length > len(script):
            break
        pushes.append(script[index : index + length])
        index += length
    return pushes


def _blob_has_pubkey(blob: bytes) -> bool:
    if _is_pubkey(blob):
        return True
    if _p2pk_key(blob) is not None or _bare_multisig(blob) is not None:
        return True
    return any(_is_pubkey(push) for push in _data_pushes(blob))


def _p2pk_key(script: bytes) -> bytes | None:
    if len(script) == 35 and script[0] == 0x21 and script[-1] == 0xAC and _is_pubkey(script[1:34]):
        return script[1:34]
    if len(script) == 67 and script[0] == 0x41 and script[-1] == 0xAC and _is_pubkey(script[1:66]):
        return script[1:66]
    return None


def _bare_multisig(script: bytes) -> tuple[int, int] | None:
    if len(script) < 4 or script[-1] != 0xAE or not 0x51 <= script[0] <= 0x60:
        return None
    required = script[0] - 0x50
    index = 1
    count = 0
    while index < len(script) - 1:
        push = script[index]
        if push == 0x21:
            key_len = 33
        elif push == 0x41:
            key_len = 65
        else:
            break
        if index + 1 + key_len >= len(script):
            return None
        if not _is_pubkey(script[index + 1 : index + 1 + key_len]):
            return None
        count += 1
        index += 1 + key_len
    if index != len(script) - 2:
        return None
    n_byte = script[index]
    if not 0x51 <= n_byte <= 0x60:
        return None
    total = n_byte - 0x50
    if not 1 <= required <= total == count <= 16:
        return None
    return required, total


def _witness_program(script: bytes) -> tuple[int, bytes] | None:
    if not 4 <= len(script) <= 42:
        return None
    version_byte = script[0]
    if version_byte == 0x00:
        version = 0
    elif 0x51 <= version_byte <= 0x60:
        version = version_byte - 0x50
    else:
        return None
    if script[1] != len(script) - 2:
        return None
    program = script[2:]
    if not 2 <= len(program) <= 40:
        return None
    return version, program


def _classify_script(script: bytes, *, from_address: bool, network: str | None) -> tuple[str, str, tuple[str, ...]]:
    if script[:1] == b"\x6a" or script[:2] == b"\x00\x6a":
        return (
            "op_return",
            "This script begins with OP_RETURN, so it is not a spendable public key.",
            ("OP_RETURN aborts evaluation. This is consensus, not a BIP.",),
        )
    if script == b"\x76\xa9\x14" + script[3:23] + b"\x88\xac" and len(script) == 25:
        cites = ("Bitcoin script: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG.",)
        if from_address:
            version = "0x00" if network == "mainnet" else "0x6f"
            cites = (f"Base58Check version {version}.",) + cites
        return "p2pkh", "This is pay-to-pubkey-hash. The output commits to HASH160 of the public key.", cites
    if len(script) == 23 and script[:2] == b"\xa9\x14" and script.endswith(b"\x87"):
        cites = ("BIP-16.",)
        if from_address:
            version = "0x05" if network == "mainnet" else "0xc4"
            cites = (f"Base58Check version {version}.",) + cites
        return "p2sh", "This is pay-to-script-hash (BIP-16). The redeem script is not in the output.", cites
    if len(script) == 22 and script[:2] == b"\x00\x14":
        cites = ("BIP-141.",)
        if from_address:
            cites = cites + ("BIP-173.",)
        return (
            "p2wpkh",
            "This is native pay-to-witness-pubkey-hash (BIP-141). The witness program is HASH160 of the compressed key.",
            cites,
        )
    if len(script) == 34 and script[:2] == b"\x00\x20":
        cites = ("BIP-141.",)
        if from_address:
            cites = cites + ("BIP-173.",)
        return (
            "p2wsh",
            "This is native pay-to-witness-script-hash (BIP-141). The witness program is SHA256 of the witness script.",
            cites,
        )
    if len(script) == 34 and script[:2] == b"\x51\x20":
        cites = ("BIP-341.", "BIP-340.")
        if from_address:
            cites = ("BIP-341.", "BIP-350.", "BIP-340.")
        return (
            "p2tr",
            "This is pay-to-taproot (BIP-341). The 32-byte tweaked output key is in the scriptPubKey.",
            cites,
        )
    key = _p2pk_key(script)
    if key is not None:
        shape = "compressed" if len(key) == 33 else "uncompressed"
        return (
            "p2pk",
            f"This is pay-to-pubkey. The {shape} secp256k1 public key is in the scriptPubKey.",
            ("Bitcoin script: PUSH <pubkey> OP_CHECKSIG. The key is not hashed. No BIP number.",),
        )
    multi = _bare_multisig(script)
    if multi is not None:
        required, total = multi
        return (
            "bare-multisig",
            f"This is bare {required}-of-{total} multisig. All {total} public keys are in the scriptPubKey.",
            ("Bitcoin script: OP_m <pubkeys> OP_n OP_CHECKMULTISIG. The keys are not hashed.",),
        )
    program = _witness_program(script)
    if program is not None:
        version, body = program
        if version == 1:
            detail = (
                f"Witness version 1 with a {len(body)}-byte program. BIP-341 taproot is only the 32-byte program, "
                "so this was not scored as taproot. The program bytes were not treated as a public key."
            )
        elif version == 0:
            detail = (
                f"Witness version 0 with a {len(body)}-byte program. BIP-141 scores only the 20-byte and 32-byte "
                "programs. This one was not treated as a public key."
            )
        else:
            detail = (
                f"Witness version {version} with a {len(body)}-byte program (BIP-141). No consensus meaning is "
                "assigned here. The program bytes were not treated as a public key."
            )
        return f"witness-v{version}", detail, ("BIP-141.", "BIP-341 only for a 32-byte version-1 program.")
    if len(script) in (33, 65) and _is_pubkey(script):
        return (
            "bare-pubkey",
            "This is a public key with no script opcodes. It is not an output script, so it was not scored as an on-chain output. "
            "The bytes you pasted are a public key, not a private key.",
            ("A scriptPubKey would wrap this key in opcodes. This paste has only the key.",),
        )
    return (
        "unknown",
        "This hex is not a script type this tool recognizes. No score was assigned. It was not treated as safe.",
        ("No matching standard script.",),
    )


def _script_from_witness_address(address: str) -> tuple[bytes, str, str]:
    hrp, version, program = decode_segwit_address(address)
    network = _HRP_NETWORK.get(hrp)
    if network is None:
        raise ValueError(f"the human-readable part {hrp!r} is not bc, tb, or bcrt")
    if version == 0:
        script = bytes((0x00, len(program))) + program
    else:
        script = bytes((0x50 + version, len(program))) + program
    return script, network, address


def _script_from_address(address: str) -> tuple[bytes, str, str]:
    lowered = address.lower()
    if lowered.startswith(("bc1", "tb1", "bcrt1")):
        return _script_from_witness_address(address)
    try:
        payload = _b58check(address)
    except ValueError as exc:
        raise ValueError("this line is not a Bitcoin address or a scriptPubKey hex string") from exc
    if len(payload) != 21:
        raise ValueError("this base58 string is not a 20-byte P2PKH or P2SH address")
    version_byte, hash160 = payload[0], payload[1:]
    if version_byte in _BASE58_P2PKH:
        return b"\x76\xa9\x14" + hash160 + b"\x88\xac", _BASE58_P2PKH[version_byte], address
    if version_byte in _BASE58_P2SH:
        return b"\xa9\x14" + hash160 + b"\x87", _BASE58_P2SH[version_byte], address
    raise ValueError("this base58 version is not P2PKH or P2SH on mainnet or testnet")


def _parse_sats(text: str) -> int:
    if not text.isdigit():
        raise ValueError("the value must be a whole number of satoshis")
    value = int(text)
    if value > _MAX_MONEY:
        raise ValueError("the value is above 21_000_000 BTC")
    return value


def _parse_outpoint(text: str) -> str:
    txid, separator, vout = text.partition(":")
    if not separator or not _is_hex(txid) or len(txid) != 64 or not vout.isdigit():
        raise ValueError("an outpoint must look like <64 hex txid>:<vout>")
    if int(vout) > 0xFFFFFFFF:
        raise ValueError("an output index must fit in 32 bits")
    return f"{txid.lower()}:{int(vout)}"


def _draft_from_script(
    script: bytes,
    *,
    source: str,
    index: int,
    label: str,
    network: str | None,
    from_address: bool,
    value_sats: int | None,
    outpoint: str | None,
) -> _Draft:
    kind, type_reason, citations = _classify_script(script, from_address=from_address, network=network)
    if network == "testnet" and from_address and kind in {"p2pkh", "p2sh"}:
        type_reason += " The version byte is the testnet one. Regtest uses that same byte, and this tool cannot tell them apart."
    return _Draft(
        source=source,
        index=index,
        label=label,
        kind=kind,
        script=script,
        network=network,
        citations=citations,
        type_reason=type_reason,
        value_sats=value_sats,
        outpoint=outpoint,
    )


def _refusal(source: str, index: int, reason: str, *, label: str | None = None) -> _Draft:
    return _Draft(
        source=source,
        index=index,
        label=label if label is not None else f"Line {index}",
        kind="refused",
        script=None,
        network=None,
        citations=(),
        type_reason=reason,
        refused=True,
    )


def _draft_line(line_number: int, line: str) -> _Draft | None:
    text = line.strip()
    if not text or text.startswith("#"):
        return None
    if _EXT_KEY.search(text):
        return _refusal(
            "line",
            line_number,
            "An extended public or private key was on this line. It was not derived, not looked up, and not displayed. "
            "Paste addresses or scriptPubKeys. Chain status: unknown, not checked.",
        )
    if _wif_in(text):
        return _refusal(
            "line",
            line_number,
            "A WIF private key was on this line. It was not accepted and it is not displayed. "
            "Chain status: unknown, not checked.",
        )
    parts = text.split()
    try:
        if len(parts) == 1 and _is_hex(parts[0]) and len(parts[0]) == 64:
            return _refusal(
                "line",
                line_number,
                "This line is 32 bytes of hex. That can be a private key or a txid. It was not used as a key, "
                "it was not looked up, and it is not displayed. Chain status: unknown, not checked.",
            )
        if len(parts) == 1 and _is_hex(parts[0]):
            script = bytes.fromhex(parts[0])
            return _draft_from_script(
                script,
                source="line",
                index=line_number,
                label=script.hex(),
                network=None,
                from_address=False,
                value_sats=None,
                outpoint=None,
            )
        if len(parts) == 1:
            script, network, address = _script_from_address(parts[0])
            return _draft_from_script(
                script,
                source="line",
                index=line_number,
                label=address,
                network=network,
                from_address=True,
                value_sats=None,
                outpoint=None,
            )
        if len(parts) == 2 and parts[0].isdigit() and _is_hex(parts[1]):
            return _draft_from_script(
                bytes.fromhex(parts[1]),
                source="line",
                index=line_number,
                label=bytes.fromhex(parts[1]).hex(),
                network=None,
                from_address=False,
                value_sats=_parse_sats(parts[0]),
                outpoint=None,
            )
        if len(parts) == 3 and _is_hex(parts[2]):
            return _draft_from_script(
                bytes.fromhex(parts[2]),
                source="line",
                index=line_number,
                label=bytes.fromhex(parts[2]).hex(),
                network=None,
                from_address=False,
                value_sats=_parse_sats(parts[1]),
                outpoint=_parse_outpoint(parts[0]),
            )
    except ValueError as exc:
        shown = text if len(text) <= 120 else text[:117] + "..."
        return _refusal("line", line_number, f"{exc}. Chain status: unknown, not checked.", label=shown)
    shown = text if len(text) <= 120 else text[:117] + "..."
    return _refusal(
        "line",
        line_number,
        "This line is not an address, a scriptPubKey, or an output "
        "(<sats> <script hex>, or <txid>:<vout> <sats> <script hex>). Chain status: unknown, not checked.",
        label=shown,
    )


def _nested_key_exposed(script: bytes, pubkey_h160: set[bytes]) -> bool:
    if len(script) == 22 and script[:2] == b"\x00\x14" and script[2:] in pubkey_h160:
        return True
    return False


def _collect_reveals(raw_tx: bytes) -> tuple[BitcoinTx, _Reveals]:
    tx, _txid, inspected = inspect_transaction(raw_tx)
    pubkey_h160: set[bytes] = set()
    stacks: list[tuple[bytes, tuple[bytes, ...]]] = []
    for item in inspected:
        witness = item.witness
        if len(witness) >= 2 and witness[-1][:1] == b"\x50":
            witness = witness[:-1]
        stacks.append((item.script_sig, witness))
        for push in _data_pushes(item.script_sig):
            if _is_pubkey(push):
                pubkey_h160.add(_hash160(push))
        for element in witness:
            if _is_pubkey(element):
                pubkey_h160.add(_hash160(element))
    witness_sha: set[bytes] = set()
    redeem_h160: set[bytes] = set()
    for script_sig, witness in stacks:
        if witness:
            last = witness[-1]
            p2wpkh_shape = _is_pubkey(last) and len(witness) == 2
            if not p2wpkh_shape and (_blob_has_pubkey(last) or _nested_key_exposed(last, pubkey_h160)):
                witness_sha.add(_sha256(last))
        pushes = _data_pushes(script_sig)
        if pushes:
            redeem = pushes[-1]
            if _blob_has_pubkey(redeem) or _nested_key_exposed(redeem, pubkey_h160):
                redeem_h160.add(_hash160(redeem))
    return tx, _Reveals(pubkey_h160, witness_sha, redeem_h160)


def _revealed(draft: _Draft, reveals: _Reveals) -> bool:
    script = draft.script
    if script is None:
        return False
    if draft.kind in {"p2pkh", "p2wpkh"}:
        program = script[3:23] if draft.kind == "p2pkh" else script[2:]
        return program in reveals.pubkey_h160
    if draft.kind == "p2wsh":
        return script[2:] in reveals.witness_sha256
    if draft.kind == "p2sh":
        return script[2:22] in reveals.redeem_h160
    return False


def _label_sentence(draft: _Draft) -> str:
    parts: list[str] = []
    if draft.value_sats is not None and draft.source == "tx-output":
        parts.append(f"The value in the supplied transaction is {draft.value_sats} sats. The chain was not asked to confirm it.")
    elif draft.value_sats is not None:
        parts.append(f"The pasted value is {draft.value_sats} sats. That label was not looked up.")
    if draft.outpoint is not None:
        parts.append(f"The pasted outpoint is {draft.outpoint}. That label was not looked up.")
    if draft.network:
        parts.append(f"Address network: {draft.network}.")
    elif draft.source == "line" and draft.kind not in {"refused", "bare-pubkey"}:
        parts.append("No network. A scriptPubKey does not carry bc or tb.")
    return " ".join(parts)


def _reuse_count(draft: _Draft, drafts: list[_Draft]) -> int:
    """How many paste entries share this hash on one network label.

    Mainnet and testnet can encode the same witness program. Those are not
    the same chain, so they are not counted as reuse of each other. A script
    with no network label matches every label of those same bytes.
    """
    if draft.script is None or draft.kind not in _HASH_KINDS:
        return 0
    same = [other for other in drafts if other.script == draft.script and other.kind in _HASH_KINDS]
    networks = {other.network for other in same if other.network}
    if len(networks) <= 1:
        return len(same)
    unlabeled = [other for other in same if other.network is None]
    if draft.network is None:
        return max(len(unlabeled) + sum(1 for other in same if other.network == network) for network in networks)
    return sum(1 for other in same if other.network in (None, draft.network))


def _finish(drafts: list[_Draft], reveals: _Reveals | None, *, ignored_reveals: bool) -> tuple[ExposureItem, ...]:
    items: list[ExposureItem] = []
    for draft in drafts:
        reuse = _reuse_count(draft, drafts)
        revealed = bool(reveals and not ignored_reveals and _revealed(draft, reveals))
        extra = _label_sentence(draft)
        if draft.refused or draft.kind in {"unknown", "bare-pubkey", "witness-v0", "witness-v1"} or draft.kind.startswith("witness-v"):
            rule_id = None
            score = None
            chain = CHAIN_UNKNOWN
            reason = draft.type_reason
            if extra:
                reason = f"{reason} {extra}"
            if "unknown, not checked" not in reason:
                reason = f"{reason} Chain status: unknown, not checked."
        elif draft.kind == "op_return":
            rule_id, score, chain = "R7", 0, CHAIN_NA
            reason = f"{draft.type_reason} {_RULE_BY_ID['R7'].text}"
        elif draft.kind == "p2pk":
            rule_id, score, chain = "R1", 100, CHAIN_UNKNOWN
            reason = f"{draft.type_reason} The key is exposed now. Whether the output has been spent on chain is unknown, not checked."
        elif draft.kind == "bare-multisig":
            rule_id, score, chain = "R2", 100, CHAIN_UNKNOWN
            reason = f"{draft.type_reason} Those keys are exposed now. Whether the output has been spent on chain is unknown, not checked."
        elif draft.kind == "p2tr":
            rule_id, score, chain = "R3", 80, CHAIN_UNKNOWN
            reason = (
                f"{draft.type_reason} A key-path spend needs only this tweaked key. "
                "Whether the output has been spent on chain is unknown, not checked."
            )
        elif revealed:
            rule_id, score, chain = "R4", 70, CHAIN_REVEALED
            reason = (
                f"{draft.type_reason} The transaction you supplied reveals the key material for this hash. "
                "Only that transaction was read. The rest of the chain was not checked."
            )
        elif reuse > 1:
            rule_id, score, chain = "R5", 40, CHAIN_UNKNOWN
            reason = (
                f"{draft.type_reason} This same hash appears {reuse} times in what you pasted. "
                "The public key is still not in the script. Spending any one copy would expose the others. "
                "Whether any copy was already spent on chain is unknown, not checked."
            )
        else:
            rule_id, score, chain = "R6", 20, CHAIN_UNKNOWN
            reason = (
                f"{draft.type_reason} The public key is not in this script. "
                "Whether this hash was reused or already spent on chain is unknown, not checked."
            )
        if ignored_reveals and draft.kind in _HASH_KINDS:
            reason += " ScriptSigs and witnesses from the supplied transaction were ignored in this check."
        if extra and draft.kind not in {"unknown", "bare-pubkey", "refused"} and not draft.kind.startswith("witness-v"):
            reason = f"{reason} {extra}"
        items.append(
            ExposureItem(
                source=draft.source,
                index=draft.index,
                label=draft.label,
                kind=draft.kind,
                score=score,
                rule_id=rule_id,
                reason=" ".join(reason.split()),
                chain_status=chain,
                citations=draft.citations,
                script_hex=None if draft.script is None else draft.script.hex(),
                network=draft.network,
                reuse_count=reuse,
                value_sats=draft.value_sats,
                outpoint=draft.outpoint,
            )
        )
    return tuple(items)


def classify_outputs(
    text: str,
    raw_tx_hex: str | None = None,
    *,
    ignore_reveals: bool = False,
) -> ExposureReport:
    """Classify pasted addresses, scriptPubKeys, and outputs.

    ``raw_tx_hex`` is optional and is the only transaction that is inspected.
    ``ignore_reveals`` drops scriptSigs and witnesses so a caller can watch a
    revealed key fall back to ``unknown, not checked``.
    """
    if not isinstance(text, str):
        raise TypeError("text must be a string")
    drafts: list[_Draft] = []
    for line_number, line in enumerate(text.splitlines(), start=1):
        draft = _draft_line(line_number, line)
        if draft is not None:
            drafts.append(draft)
    tx_error: str | None = None
    reveals: _Reveals | None = None
    if raw_tx_hex is not None and raw_tx_hex.strip():
        compact = "".join(raw_tx_hex.split())
        if not _is_hex(compact):
            tx_error = "The transaction hex is not even-length hex, so no output from it was classified and no witness was read."
        else:
            try:
                tx, reveals = _collect_reveals(bytes.fromhex(compact))
            except ValueError as exc:
                tx_error = (
                    f"The transaction did not parse ({exc}), so no output from it was classified and no witness was read."
                )
            else:
                for index, output in enumerate(tx.outputs):
                    drafts.append(
                        _draft_from_script(
                            output.script_pubkey,
                            source="tx-output",
                            index=index,
                            label=output.script_pubkey.hex(),
                            network=None,
                            from_address=False,
                            value_sats=output.value,
                            outpoint=None,
                        )
                    )
    items = _finish(drafts, None if ignore_reveals else reveals, ignored_reveals=ignore_reveals and reveals is not None)
    scored = [item for item in items if item.score is not None]
    set_score = max((item.score for item in scored), default=None)
    set_rule = next((item.rule_id for item in scored if item.score == set_score), None)
    return ExposureReport(items, set_score if isinstance(set_score, int) else None, set_rule, tx_error, ignore_reveals)
