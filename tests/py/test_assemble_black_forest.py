"""Tests for unranked BF 1v1 fetcher, aggregator wording, and assemble_black_forest (issue 2629)."""

from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from map_replay.aggregator import build_manifest_size_slice  # noqa: E402
from map_replay.assemble_black_forest import (  # noqa: E402
    _canonical_other_slices_sha256,
    assemble_black_forest_1v1,
    build_black_forest_1v1_model,
)
from map_replay.fetcher import search_replays  # noqa: E402


def _q(lo: float, p10: float, p50: float, p90: float, hi: float) -> dict[str, float]:
    return {"min": lo, "p10": p10, "p50": p50, "p90": p90, "max": hi}


def _dist_bundle(n: int, obs: int, st: dict[str, float], wk: dict[str, float]) -> dict:
    return {
        "sampleMatchCount": n,
        "observedCount": obs,
        "straight": st,
        "walkable": wk,
        "detourRatio": _q(1.01, 1.03, 1.08, 1.15, 1.25),
    }


def _make_report_and_slice(n: int = 32, *, normal: int = 26, explored: int = 6, deer_n: int = 17, side_choke: bool = False):
    entries = []
    for i in range(n):
        rev = "normal" if i < normal else "explored"
        entries.append({
            "matchId": str(530000000 + i),
            "profileId": "1001",
            "guid": f"00000000-0000-4000-8000-{i:012d}",
            "leaderboard": "unranked",
            "ratingBand": "any",
            "revealMap": rev,
            "playedAt": "2026-12-26",
            "build": 188329,
            "replaySha256": f"{i:064x}",
            "actualGridDim": 120,
        })
    reveal = {"normalMatchCount": normal, "exploredMatchCount": explored}
    manifest_slice = build_manifest_size_slice("black-forest", "1v1", entries)
    core_dist = _dist_bundle(n, n * 2, _q(7.0, 7.5, 8.2, 9.1, 10.5), _q(7.2, 7.8, 8.6, 9.6, 11.0))
    deer_dist = _dist_bundle(deer_n, deer_n * 2, _q(14.5, 14.9, 16.0, 18.2, 19.0), _q(16.0, 16.14, 17.07, 19.4, 20.11))
    choke_prof = {
        "sampleMatchCount": n,
        "observedCount": n,
        "isMultiSeedCalibrated": n >= 30,
        "noiseTreeIslandMinKeepTiles": 16,
        "channelCount": _q(1.0, 1.0, 1.0, 1.0, 1.0),
        "extraChannelOccurrenceRatio": {"count": 0, "total": n, "ratio": 0.0},
        "mainChokeWidthTiles": _q(3.0, 4.0, 5.0, 6.9, 9.0),
        "widthBucketRatios": {
            "narrowLe6": {"count": 28, "total": 32, "ratio": 0.875},
            "medium7To12": {"count": 4, "total": 32, "ratio": 0.125},
            "wideGt12": {"count": 0, "total": 32, "ratio": 0.0},
        },
        "chokePositionBias": _q(0.2, 0.3, 0.4, 0.48, 0.5),
        "detourRatio": _q(1.02, 1.04, 1.08, 1.16, 1.25),
        "homePondPresenceRatio": {"count": 32, "total": n * 2, "ratio": 0.5},
        "regularBoarCount": _q(2.0, 2.0, 2.0, 2.0, 2.0),
        "extraBoarCount": _q(2.0, 2.0, 2.0, 2.0, 2.0),
        "corridorWolfCount": _q(0.0, 0.0, 1.0, 2.0, 3.0),
        "revealMapBreakdown": reveal,
        "thinForestWallTiles": _q(5.0, 7.0, 12.0, 17.0, 20.0),
    }
    if side_choke:
        choke_prof["sideChokeWidthTiles"] = _q(2.0, 2.0, 4.0, 6.0, 8.0)
    else:
        choke_prof["sideChokeWidthTiles"] = None
    report = {
        "schemaVersion": 1,
        "generatedAt": "2026-12-26",
        "targetBuild": 188329,
        "mapId": "black-forest",
        "matchSize": "1v1",
        "sampleMatchCount": n,
        "isMultiSeedCalibrated": n >= 30,
        "revealMapBreakdown": reveal,
        "leaderboardSources": ["unranked"],
        "ratingBandsQueried": ["any"],
        "manifest": entries,
        "commonMetrics": {
            "roleBreakdown": {
                "solo": {
                    "sampleMatchCount": n,
                    "observedCount": n * 2,
                    "siteDistances": {
                        "woodFirst": core_dist,
                        "woodSecond": core_dist,
                        "berries": core_dist,
                        "boar": core_dist,
                        "deer": deer_dist,
                        "mainGold": core_dist,
                        "secondaryGold": core_dist,
                        "mainGoldToSecondaryGold": core_dist,
                        "mainStone": core_dist,
                    },
                }
            },
            "spatialRoutes": {
                "solo_to_enemy_choke": {
                    "fromRole": "solo", "toRole": "solo", "relationKind": "direct_enemy", "endpointKind": "choke_corridor",
                    **_dist_bundle(n, n * 2, _q(55.0, 60.0, 70.0, 82.0, 90.0), _q(62.0, 68.15, 80.51, 94.15, 104.0)),
                },
                "solo_to_relic_nearest": {
                    "fromRole": "solo", "toRole": "relic", "relationKind": "relic", "endpointKind": "relic",
                    **_dist_bundle(n, n * 2, _q(18.0, 22.0, 27.0, 32.0, 36.0), _q(20.0, 24.0, 29.0, 35.0, 40.0)),
                },
                "solo_to_relic_farthest": {
                    "fromRole": "solo", "toRole": "relic", "relationKind": "relic", "endpointKind": "relic",
                    **_dist_bundle(n, n * 2, _q(60.0, 68.0, 78.0, 88.0, 96.0), _q(66.0, 74.0, 86.0, 98.0, 108.0)),
                },
            },
            "goldExposureStats": {
                "sampleMatchCount": n,
                "observedCount": n * 2,
                "isMultiSeedCalibrated": n >= 30,
                "forwardCount": n,
                "backCount": n,
                "totalSpawns": n * 2,
                "forwardRatio": 0.5,
                "sectorCounts": {"forward": n, "side": 0, "back": n},
                "sectorRatios": {"forward": 0.5, "side": 0.0, "back": 0.5},
                "axialProjectionQuantiles": _q(-12.0, -8.0, 0.0, 8.0, 12.0),
            },
            "elevationProfile": {
                "sampleMatchCount": n,
                "observedCount": n * 2,
                "isMultiSeedCalibrated": n >= 30,
                "base15TileSlopeRatio": _q(0.0, 0.02, 0.05, 0.1, 0.2),
                "mainGoldElevationContrast": {"higherCount": 4, "flatCount": n * 2 - 8, "lowerCount": 4, "totalSpawns": n * 2, "higherRatio": 0.06, "flatRatio": 0.88, "lowerRatio": 0.06},
                "tcLocalMaxDeficitTiles": _q(0.0, 0.0, 1.0, 2.0, 3.0),
                "midfieldMaxElevationRange": _q(1.0, 2.0, 3.0, 5.0, 6.0),
            },
        },
        "mapSpecific": {"chokepointProfile": choke_prof},
    }
    return report, manifest_slice


class AssembleBlackForestTest(unittest.TestCase):
    def test_fetcher_unranked_scans_bands_and_reveal_modes(self) -> None:
        payloads: list[dict] = []

        def fake_urlopen(req, context=None, timeout=20):
            payloads.append(json.loads(req.data.decode("utf-8")))
            resp = mock.MagicMock()
            resp.read.return_value = json.dumps({"data": {"matches": []}}).encode("utf-8")
            resp.__enter__.return_value = resp
            return resp

        with mock.patch("map_replay.fetcher.urllib.request.urlopen", side_effect=fake_urlopen):
            search_replays("black-forest", "1v1", ["unranked"], ["1200-1400", "1400-1600"], max_candidates=20, allow_explored=True)

        self.assertEqual(len(payloads), 4)
        self.assertEqual({(p["ratingRange"], p["revealMap"]) for p in payloads}, {
            ("1200-1400", "normal"), ("1200-1400", "explored"),
            ("1400-1600", "normal"), ("1400-1600", "explored"),
        })
        for p in payloads:
            self.assertEqual((p["mapSize"], p["gameMode"], p["population"], p["aiPlayer"], p["allowCheats"], p["fullTechTree"]),
                             ("tiny", "random_map", 200, "false", False, False))

    def test_aggregator_unranked_note_avoids_ranked_and_official_claims(self) -> None:
        _, sl = _make_report_and_slice()
        self.assertIn("非排位标准 2 人局", sl["noteZh"])
        self.assertNotIn("官方录像", sl["noteZh"])
        self.assertNotIn("排位录像", sl["noteZh"])

    def test_three_layer_mixed_deer_branch_and_15_slice_zero_drift(self) -> None:
        doc = json.loads((REPO_ROOT / "data/game/mapModels.json").read_text(encoding="utf-8"))
        base_bf1 = next(m for m in doc["maps"] if m["mapId"] == "black-forest" and m["matchSize"] == "1v1")
        rep, sl = _make_report_and_slice(n=32, normal=26, explored=6, deer_n=17, side_choke=False)
        built = build_black_forest_1v1_model(base_bf1, rep, sl)

        # Layer 2 core metrics calibrated with P10/P50/P90
        choke_route = built["spatialRoutes"][0]["metric"]
        self.assertTrue(choke_route["samples"]["isMultiSeedCalibrated"])
        self.assertEqual(choke_route["provenance"]["kind"], "seed_measured")
        self.assertNotIn("assumptions", choke_route["provenance"])
        self.assertEqual(choke_route["walkableCompanion"]["range"], {"min": 68.15, "typical": 80.51, "max": 94.15})

        # sideChokeWidthTiles omitted, never null
        self.assertNotIn("sideChokeWidthTiles", built["chokepointProfile"])
        self.assertEqual(built["chokepointProfile"]["revealMapBreakdown"], {"normalMatchCount": 26, "exploredMatchCount": 6})

        # Layer 3 deer branch < 30 stays modeled_estimate with min/p50/max (NOT p10/p90)
        deer = built["distances"]["siteDeerFromTcTiles"]
        self.assertFalse(deer["samples"]["isMultiSeedCalibrated"])
        self.assertEqual(deer["samples"]["sampleMatchCount"], 17)
        self.assertEqual(deer["provenance"]["kind"], "modeled_estimate")
        self.assertTrue(len(deer["provenance"].get("assumptions") or []) > 0)
        self.assertEqual(deer["walkableCompanion"]["range"], {"min": 16.0, "typical": 17.07, "max": 20.11})
        self.assertNotEqual(deer["walkableCompanion"]["range"]["min"], 16.14)

        # Zero-drift across other 15 slices via temp file assembly
        with tempfile.TemporaryDirectory() as td:
            tdir = Path(td)
            rep_p, mf_p, mm_p = tdir / "rep.json", tdir / "mf.json", tdir / "mm.json"
            rep_p.write_text(json.dumps(rep, ensure_ascii=False), encoding="utf-8")
            mf_p.write_text(json.dumps({"schemaVersion": 1, "mapId": "black-forest", "generatedAt": "2026-12-26", "targetBuild": 188329, "sizes": {"1v1": sl}}, ensure_ascii=False), encoding="utf-8")
            mm_p.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
            before_hash = _canonical_other_slices_sha256(doc)
            assemble_black_forest_1v1(rep_p, mf_p, mm_p)
            after_doc = json.loads(mm_p.read_text(encoding="utf-8"))
            self.assertEqual(before_hash, _canonical_other_slices_sha256(after_doc))

    def test_rejects_all_visible_dup_guid_and_sub_32_delivery(self) -> None:
        doc = json.loads((REPO_ROOT / "data/game/mapModels.json").read_text(encoding="utf-8"))
        base_bf1 = next(m for m in doc["maps"] if m["mapId"] == "black-forest" and m["matchSize"] == "1v1")

        rep31, sl31 = _make_report_and_slice(n=31, normal=25, explored=6)
        with self.assertRaises(ValueError):
            build_black_forest_1v1_model(base_bf1, rep31, sl31)

        rep_av, sl_av = _make_report_and_slice(n=32, normal=26, explored=6)
        rep_av["manifest"][0]["revealMap"] = "all_visible"
        with self.assertRaises(ValueError):
            build_black_forest_1v1_model(base_bf1, rep_av, sl_av)

        rep_dup, sl_dup = _make_report_and_slice(n=32, normal=26, explored=6)
        rep_dup["manifest"][1]["guid"] = rep_dup["manifest"][0]["guid"]
        with self.assertRaises(ValueError):
            build_black_forest_1v1_model(base_bf1, rep_dup, sl_dup)

        rep_header, sl_header = _make_report_and_slice(n=32, normal=26, explored=6)
        rep_header["targetBuild"] = 185872
        with self.assertRaises(ValueError):
            build_black_forest_1v1_model(base_bf1, rep_header, sl_header)

        # Missing deer -> unknown with range null
        rep_nodeer, sl_nodeer = _make_report_and_slice(n=32, normal=26, explored=6)
        del rep_nodeer["commonMetrics"]["roleBreakdown"]["solo"]["siteDistances"]["deer"]
        built = build_black_forest_1v1_model(base_bf1, rep_nodeer, sl_nodeer)
        self.assertEqual(built["distances"]["siteDeerFromTcTiles"]["status"], "unknown")
        self.assertIsNone(built["distances"]["siteDeerFromTcTiles"]["range"])

    def test_rejects_tampered_manifest_slice_entries_row_by_row(self) -> None:
        doc = json.loads((REPO_ROOT / "data/game/mapModels.json").read_text(encoding="utf-8"))
        base_bf1 = next(m for m in doc["maps"] if m["mapId"] == "black-forest" and m["matchSize"] == "1v1")
        cases = [
            ("all_visible_slice", "revealMap", "all_visible"),
            ("ranked_slice", "leaderboard", "rm_1v1"),
            ("wrong_build_slice", "build", 185872),
            ("guid_swap_slice", "guid", "ffffffff-ffff-4fff-8fff-ffffffffffff"),
            ("wrong_grid_slice", "actualGridDim", 200),
            ("wrong_map_size_slice", "mapSize", "2v2"),
        ]
        for label, key, bad_val in cases:
            with self.subTest(label=label):
                rep, sl = _make_report_and_slice(n=32, normal=26, explored=6)
                tampered_sl = copy.deepcopy(sl)
                tampered_sl["entries"][0][key] = bad_val
                with self.assertRaises(ValueError):
                    build_black_forest_1v1_model(base_bf1, rep, tampered_sl)

        # Swapping revealMap between normal and explored on slice only must fail paired check
        rep_flip, sl_flip = _make_report_and_slice(n=32, normal=26, explored=6)
        tampered_flip = copy.deepcopy(sl_flip)
        tampered_flip["entries"][0]["revealMap"] = "explored"
        with self.assertRaises(ValueError):
            build_black_forest_1v1_model(base_bf1, rep_flip, tampered_flip)


if __name__ == "__main__":
    unittest.main()
