"""Shared vectors for the browser workbench.

The JSON files are the contract between this module and web/lib. A change to a
score, a sighash, or a v2 statement has to change the vector on purpose.
"""

import base64
import json
import re
from pathlib import Path

import pytest

from qrclib.bitcoin import PQAttestationSigner, SpendContext
from qrclib.exposure import RULES, classify_outputs
from qrclib.hybrid import sign_keys_from_seed

_ROOT = Path(__file__).resolve().parents[1] / "tests" / "vectors"


def _load(name: str) -> dict:
    return json.loads((_ROOT / name).read_text())


def test_exposure_rules_and_cases_match_the_classifier():
    data = _load("exposure_cases.json")
    assert [(rule.id, rule.score, rule.title, rule.text) for rule in RULES] == [
        (rule["id"], rule["score"], rule["title"], rule["text"]) for rule in data["rules"]
    ]
    assert any("unknown, not checked" in rule.text for rule in RULES)
    for case in data["cases"]:
        report = classify_outputs(case["text"], case["raw_tx_hex"], ignore_reveals=case["ignore_reveals"])
        assert report.set_score == case["set_score"]
        assert report.set_rule_id == case["set_rule_id"]
        assert report.tx_error == case["tx_error"]
        assert len(report.items) == len(case["items"])
        for item, expected in zip(report.items, case["items"], strict=True):
            assert item.source == expected["source"]
            assert item.index == expected["index"]
            assert item.label == expected["label"]
            assert item.kind == expected["kind"]
            assert item.score == expected["score"]
            assert item.rule_id == expected["rule_id"]
            assert item.reason == expected["reason"]
            assert item.chain_status == expected["chain_status"]
            assert list(item.citations) == expected["citations"]
            assert item.script_hex == expected["script_hex"]
            assert item.network == expected["network"]
            assert item.reuse_count == expected["reuse_count"]
            assert item.value_sats == expected["value_sats"]
            assert item.outpoint == expected["outpoint"]
            if item.kind in {"p2pkh", "p2wpkh", "p2sh", "p2wsh", "p2tr", "p2pk", "bare-multisig"} and item.score != 70:
                assert item.chain_status == "unknown, not checked"
        if case["name"] in {"wif-refused", "xpub-refused", "hex32-hidden"}:
            rendered = json.dumps(case["items"])
            assert case["text"] not in rendered


def test_browser_statement_bytes_match_the_signer():
    data = _load("attest_crosscheck.json")
    signing = sign_keys_from_seed(bytes(range(64)))
    assert signing.public_key.hex() == data["hybrid_public_key"]
    for name, context in (("p2wpkh", SpendContext.P2WPKH), ("p2tr", SpendContext.P2TR)):
        case = data[name]
        signer = PQAttestationSigner(bytes.fromhex(case["secret"]), signing, context)
        attestation = signer.attest_psbt(base64.b64decode(case["psbt_base64"]), timestamp=data["timestamp"])
        assert signer.address == case["address"]
        assert signer.script_pubkey.hex() == case["script"]
        assert signer.btc_public_key.hex() == case["pubkey"]
        assert attestation.digest.hex() == case["digest"]
        assert attestation.signing_bytes().hex() == case["signing_bytes"]
        assert attestation.signing_bytes().startswith(b"QRCL-BTC-ATTEST-v2\n")
        assert attestation.verify()


def test_browser_refusal_strings_match_the_signer():
    data = _load("attest_crosscheck.json")
    signing = sign_keys_from_seed(bytes(range(64)))
    wpkh = PQAttestationSigner(bytes.fromhex(data["p2wpkh"]["secret"]), signing, SpendContext.P2WPKH)
    tap = PQAttestationSigner(bytes.fromhex(data["p2tr"]["secret"]), signing, SpendContext.P2TR)
    expected = {
        "p2wsh": "P2WSH is not supported",
        "p2sh": "P2SH is not supported",
        "p2sh_p2wpkh": "P2SH-P2WPKH is not supported",
        "annex": "the annex is not supported",
        "sighash_single": "only SIGHASH_ALL (1) is implemented for BIP-143",
        "merkle": "this signer only attests a Taproot key path with an empty script tree",
        "script_path": "Taproot script-path PSBT fields are not supported",
        "version2": "PSBT version 2 is not supported",
    }
    for name, message in expected.items():
        signer = tap if name in {"merkle", "script_path"} else wpkh
        with pytest.raises(ValueError, match=re.escape(message)):
            signer.attest_psbt(base64.b64decode(data["refuse"][name]))
