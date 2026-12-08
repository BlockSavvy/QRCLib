"""Lock the vendored Tool 02 export.

Day counts live in the JSON. The browser copies them. This test fails if the
file bytes, the published bounds, or the panel status drift.
"""

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPORT = ROOT / "web" / "data" / "p2mr_blockspace_tool02_v7.json"
MODEL = ROOT / "web" / "lib" / "blockspace.ts"

P2MR = {
    "0.10": ("155.8", "190.4", "462.7", "66623"),
    "0.25": ("62.3", "76.1", "184.8", "26599"),
    "0.50": ("31.1", "38.0", "92.3", "13291"),
    "1.00": ("15.5", "19.0", "46.2", "6644"),
}
PQB_10 = ("18052.8", "18087.4", "28045.2")
SPEND_10 = {
    "SHRINCS-stateful [HYP]": ("13.7", "89.7"),
    "SHRINCS-stateless [HYP]": ("104.7", "110.4"),
    "ML-DSA-44 [HYP]": ("68.3", "73.1"),
    "ML-DSA-65 [HYP]": ("94.9", "100.4"),
    "SLH-DSA-SHA2-128f [HYP]": ("301.2", "319.2"),
    "PQB": ("2.8", "112.7"),
}


def test_tool02_export_matches_the_published_bounds():
    raw = EXPORT.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == "e8f94c21644dd0ffe90adfce34290a63e29d0649409ac5a96f5306a63c609443"
    data = json.loads(raw)
    assert data["run_id"] == "2026-12-07-1916-p2mr-blockspace-v7"
    assert data["status"] == "PROMISING (pre-panel; no skeptic has reviewed this run; not claimable)"
    assert data["prereg_sha256"] == "cd890c9e42d9087616f89b4a94dac48f50ed48ad2561b6a153f264b20e338b6d"
    assert data["p2mr_label"] == "assumes BIP-360 activation"
    assert list(data["s_struct"]) == ["0.10", "0.25", "0.50", "1.00"]
    for share, (lb, structural, ub, blocks) in P2MR.items():
        row = data["s_struct"][share]
        assert (row["LB_universal"], row["LB_structural"], row["UB"], row["UB_blocks"]) == (lb, structural, ub, blocks)
    pqb = data["s_struct_to_pqb"]["0.10"]
    assert (pqb["LB_universal_1to1"], pqb["LB_structural_1to1"], pqb["UB"]) == PQB_10
    for scheme, (lb, ub) in SPEND_10.items():
        row = data["per_1M_spend"][scheme]["0.10"]
        assert (row["LB"], row["UB"]) == (lb, ub)
        if scheme != "PQB":
            assert scheme.endswith("[HYP]")
    model = MODEL.read_text()
    assert 'PANEL_STATUS = "CONFIRMED_PARTIAL"' in model
    assert "e8f94c21644dd0ffe90adfce34290a63e29d0649409ac5a96f5306a63c609443" in model
    assert "assumption-free" not in model.lower()
    assert "155.8" not in model
