#!/usr/bin/env python3
"""Deterministic assembler for DE 188329 Black Forest 1v1 into data/game/mapModels.json (issue 2629)."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

from .assemble_nomad import assert_public_text, project_quantiles, strip_none

MULTI_SEED_MIN_MATCHES = 30
TARGET_BUILD = 188329
DELIVERY_MIN_MATCHES = 32
EPS = 1e-9

CORE_DISTANCE_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("siteWoodFromTcTiles", "woodFirst", "己方城镇中心边缘", "最近有效林带（至少 8 棵连通树）边缘"),
    ("secondWoodFromTcTiles", "woodSecond", "己方城镇中心边缘", "次近有效林带边缘"),
    ("siteBerriesFromTcTiles", "berries", "己方城镇中心边缘", "主浆果丛边缘"),
    ("siteBoarFromTcTiles", "boar", "己方城镇中心边缘", "最近可引大型猎物"),
    ("siteGoldFromTcTiles", "mainGold", "己方城镇中心边缘", "主金矿簇边缘"),
    ("secondaryGoldFromTcTiles", "secondaryGold", "己方城镇中心边缘", "副金矿簇边缘"),
    ("mainGoldToSecondaryGoldTiles", "mainGoldToSecondaryGold", "主金矿簇边缘", "副金矿簇边缘"),
    ("siteStoneFromTcTiles", "mainStone", "己方城镇中心边缘", "主石矿簇边缘"),
)

OPTIONAL_DISTANCE_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("siteDeerFromTcTiles", "deer", "己方城镇中心边缘", "鹿群生态分支中心"),
)

ROUTE_SPECS: tuple[tuple[str, str, str, str, str, str], ...] = (
    ("solo_to_enemy_choke", "solo", "solo", "单人位至敌方城镇中心（林道隘口）", "己方城镇中心边缘", "敌方城镇中心边缘（经林道隘口）"),
    ("solo_to_relic_nearest", "solo", "relic", "单人位至最近圣物", "己方城镇中心边缘", "最近圣物位置"),
    ("solo_to_relic_farthest", "solo", "relic", "单人位至最远圣物", "己方城镇中心边缘", "最远圣物位置"),
)

UNKNOWN_WALL_DISTANCE_KEYS: tuple[str, ...] = (
    "mainGoldToWallTiles", "mainStoneToWallTiles", "tcToFrontWallTiles", "tcToOwnGateTiles",
    "ownGateToEnemyGateTiles", "ownGateToEnemyGateOnlyTiles", "ownTcToEnemyWallTiles",
    "forwardWorkshopToEnemyWallTiles", "ownGateToRelicNearestTiles", "ownGateToRelicMedianTiles",
    "ownGateToRelicFarthestTiles",
)


def _canonical_other_slices_sha256(doc: dict[str, Any]) -> str:
    payload = {k: v for k, v in doc.items() if k != "maps"}
    payload["maps"] = [m for m in doc.get("maps", []) if not (m.get("mapId") == "black-forest" and m.get("matchSize") == "1v1")]
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _prov(
    kind: str,
    source_ref: str,
    unit: str,
    conditions: str,
    summary: str,
    assumptions: list[str] | None = None,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "kind": kind,
        "version": f"DE Update {TARGET_BUILD}",
        "sourceRef": source_ref,
        "unit": unit,
        "conditions": assert_public_text(conditions, f"{source_ref}.conditions"),
        "summary": assert_public_text(summary, f"{source_ref}.summary"),
    }
    if assumptions:
        out["assumptions"] = [assert_public_text(a, f"{source_ref}.assumptions[{i}]") for i, a in enumerate(assumptions)]
    return out


def _validate_manifest_entries(report: dict[str, Any], manifest_slice: dict[str, Any]) -> tuple[int, int, int]:
    if report.get("mapId") != "black-forest":
        raise ValueError(f"Expected mapId=black-forest, got {report.get('mapId')}")
    if report.get("matchSize") != "1v1":
        raise ValueError(f"Expected matchSize=1v1, got {report.get('matchSize')}")
    if report.get("targetBuild") != TARGET_BUILD:
        raise ValueError(f"Expected targetBuild={TARGET_BUILD}, got {report.get('targetBuild')}")
    if not report.get("isMultiSeedCalibrated"):
        raise ValueError("Report isMultiSeedCalibrated must be True")

    entries = report.get("manifest")
    slice_entries = manifest_slice.get("entries")
    if not isinstance(entries, list) or not isinstance(slice_entries, list):
        raise ValueError("Manifest entries must be lists")
    sample_count = int(report.get("sampleMatchCount") or 0)
    if sample_count < DELIVERY_MIN_MATCHES:
        raise ValueError(f"Layer 1 delivery requires >= {DELIVERY_MIN_MATCHES} unique matches, got {sample_count}")
    if len(entries) != sample_count or len(slice_entries) != sample_count or int(manifest_slice.get("sampleMatchCount") or 0) != sample_count:
        raise ValueError(f"Manifest count mismatch: report={sample_count}, report.manifest={len(entries)}, slice={len(slice_entries)}")
    if not manifest_slice.get("isMultiSeedCalibrated"):
        raise ValueError("Manifest slice isMultiSeedCalibrated must be True")

    seen_mids: set[str] = set()
    seen_guids: set[str] = set()
    report_by_mid: dict[str, dict[str, Any]] = {}
    normal_cnt = 0
    explored_cnt = 0
    for idx, entry in enumerate(entries):
        mid = str(entry.get("matchId") or "")
        guid = str(entry.get("guid") or "")
        if not mid or mid in seen_mids:
            raise ValueError(f"Duplicate or empty matchId at index {idx}: {mid}")
        if not guid or guid in seen_guids:
            raise ValueError(f"Duplicate or empty guid at index {idx}: {guid}")
        seen_mids.add(mid)
        seen_guids.add(guid)
        report_by_mid[mid] = entry
        if entry.get("leaderboard") != "unranked":
            raise ValueError(f"Entry {mid} has unexpected leaderboard: {entry.get('leaderboard')}")
        if entry.get("build") != TARGET_BUILD:
            raise ValueError(f"Entry {mid} has wrong build: {entry.get('build')}")
        if entry.get("actualGridDim") != 120:
            raise ValueError(f"Entry {mid} has wrong actualGridDim: {entry.get('actualGridDim')}")
        if "mapSize" in entry and entry.get("mapSize") != "1v1":
            raise ValueError(f"Entry {mid} has wrong mapSize: {entry.get('mapSize')}")
        reveal = entry.get("revealMap")
        if reveal == "normal":
            normal_cnt += 1
        elif reveal == "explored":
            explored_cnt += 1
        else:
            raise ValueError(f"Entry {mid} has forbidden revealMap: {reveal}")

    slice_seen_mids: set[str] = set()
    slice_seen_guids: set[str] = set()
    slice_normal_cnt = 0
    slice_explored_cnt = 0
    for idx, s_entry in enumerate(slice_entries):
        mid = str(s_entry.get("matchId") or "")
        guid = str(s_entry.get("guid") or "")
        if not mid or mid in slice_seen_mids:
            raise ValueError(f"Manifest slice duplicate or empty matchId at index {idx}: {mid}")
        if not guid or guid in slice_seen_guids:
            raise ValueError(f"Manifest slice duplicate or empty guid at index {idx}: {guid}")
        r_entry = report_by_mid.get(mid)
        if r_entry is None:
            raise ValueError(f"Manifest slice entry {mid} missing from report manifest")
        slice_seen_mids.add(mid)
        slice_seen_guids.add(guid)
        if s_entry.get("leaderboard") != "unranked":
            raise ValueError(f"Manifest slice entry {mid} has unexpected leaderboard: {s_entry.get('leaderboard')}")
        if s_entry.get("build") != TARGET_BUILD:
            raise ValueError(f"Manifest slice entry {mid} has wrong build: {s_entry.get('build')}")
        if s_entry.get("actualGridDim") != 120:
            raise ValueError(f"Manifest slice entry {mid} has wrong actualGridDim: {s_entry.get('actualGridDim')}")
        if "mapSize" in s_entry and s_entry.get("mapSize") != "1v1":
            raise ValueError(f"Manifest slice entry {mid} has wrong mapSize: {s_entry.get('mapSize')}")
        s_reveal = s_entry.get("revealMap")
        if s_reveal == "normal":
            slice_normal_cnt += 1
        elif s_reveal == "explored":
            slice_explored_cnt += 1
        else:
            raise ValueError(f"Manifest slice entry {mid} has forbidden revealMap: {s_reveal}")
        for field in ("guid", "build", "leaderboard", "revealMap", "actualGridDim"):
            if s_entry.get(field) != r_entry.get(field):
                raise ValueError(f"Manifest slice entry {mid} field {field} mismatch: slice={s_entry.get(field)} vs report={r_entry.get(field)}")
        for opt_field in ("mapSize", "visibility"):
            if (opt_field in s_entry or opt_field in r_entry) and s_entry.get(opt_field) != r_entry.get(opt_field):
                raise ValueError(f"Manifest slice entry {mid} field {opt_field} mismatch: slice={s_entry.get(opt_field)} vs report={r_entry.get(opt_field)}")

    if slice_seen_mids != seen_mids or slice_seen_guids != seen_guids:
        raise ValueError("Report manifest and manifest slice entries differ")

    if slice_normal_cnt != normal_cnt or slice_explored_cnt != explored_cnt:
        raise ValueError(f"Manifest slice reveal count mismatch: slice=({slice_normal_cnt},{slice_explored_cnt}) vs report=({normal_cnt},{explored_cnt})")
    if slice_normal_cnt + slice_explored_cnt != sample_count:
        raise ValueError(f"Reveal map sum mismatch: {slice_normal_cnt} + {slice_explored_cnt} != {sample_count}")
    for label, obj in (("report", report), ("manifest_slice", manifest_slice)):
        rb = obj.get("revealMapBreakdown") or {}
        if rb.get("normalMatchCount") != slice_normal_cnt or rb.get("exploredMatchCount") != slice_explored_cnt:
            raise ValueError(f"{label} revealMapBreakdown mismatch: {rb} vs normal={slice_normal_cnt}, explored={slice_explored_cnt}")

    return sample_count, slice_normal_cnt, slice_explored_cnt


def _range_from_q(q: dict[str, float], is_calibrated: bool) -> dict[str, float]:
    return {"min": q["p10"], "typical": q["p50"], "max": q["p90"]} if is_calibrated else {"min": q["min"], "typical": q["p50"], "max": q["max"]}


def _build_distance_metric(
    dest_key: str,
    raw_dist: dict[str, Any] | None,
    from_zh: str,
    to_zh: str,
    manifest_summary: dict[str, Any],
    normal_cnt: int,
    explored_cnt: int,
    *,
    require_calibrated: bool,
) -> dict[str, Any]:
    if not raw_dist or int(raw_dist.get("sampleMatchCount") or 0) == 0:
        if require_calibrated:
            raise ValueError(f"Core distance {dest_key} is missing or has 0 matches")
        reason = f"黑森林 1v1 实测样本未观测到 {to_zh}，保持未知占位。"
        return {
            "status": "unknown",
            "range": None,
            "unit": "tiles",
            "reason": assert_public_text(reason, f"{dest_key}.reason"),
            "provenance": _prov("unknown", "unmeasured", "tiles", "黑森林 1v1 标准 2 人局实测。", reason),
        }

    n_matches = int(raw_dist["sampleMatchCount"])
    observed = int(raw_dist.get("observedCount") or 0)
    is_cal = n_matches >= MULTI_SEED_MIN_MATCHES
    if require_calibrated and not is_cal:
        raise ValueError(f"Core distance {dest_key} has only {n_matches} matches (< {MULTI_SEED_MIN_MATCHES})")

    straight_q = project_quantiles(raw_dist["straight"], f"{dest_key}.straight")
    walkable_q = project_quantiles(raw_dist["walkable"], f"{dest_key}.walkable")
    detour_q = project_quantiles(raw_dist["detourRatio"], f"{dest_key}.detourRatio")

    kind = "seed_measured" if is_cal else "modeled_estimate"
    source_ref = f"DE Update {TARGET_BUILD} unranked standard 2-player replays (black-forest 1v1, N={n_matches})"
    assumptions = None if is_cal else [
        f"同版 DE {TARGET_BUILD} 非排位标准 2 人局该分支实测共 {n_matches} 局（整批常规视野 {normal_cnt} 局、探索视野 {explored_cnt} 局），未满 {MULTI_SEED_MIN_MATCHES} 局多局校准门槛，区间以实测最小 / 中位 / 最大呈现。"
    ]

    summary_tail = "多局实测分位区间（P10 / P50 / P90）。" if is_cal else "实测区间（最小 / 中位 / 最大）。"
    walk_tail = "多局 8 邻域禁挤角可通行路径分位区间（P10 / P50 / P90）。" if is_cal else "8 邻域禁挤角可通行路径区间（最小 / 中位 / 最大）。"

    return {
        "status": "known",
        "range": _range_from_q(straight_q, is_cal),
        "unit": "tiles",
        "fromZh": assert_public_text(from_zh, f"{dest_key}.fromZh"),
        "toZh": assert_public_text(to_zh, f"{dest_key}.toZh"),
        "measurementBasis": "straight_line_lower_bound",
        "samples": {
            "version": f"DE Update {TARGET_BUILD}",
            "matchIds": [],
            "manifestMapId": "black-forest",
            "sampleMatchCount": n_matches,
            "observedCount": observed,
            "isMultiSeedCalibrated": is_cal,
            "directions": [],
            "quantiles": straight_q,
            "manifestSummary": manifest_summary,
        },
        "provenance": _prov(
            kind, source_ref, "tiles",
            f"黑森林 1v1 全出生位 DE {TARGET_BUILD} 非排位标准 2 人局实测。",
            f"黑森林 1v1 全出生位 {from_zh}至{to_zh} {n_matches} 局{summary_tail}",
            assumptions,
        ),
        "walkableCompanion": {
            "range": _range_from_q(walkable_q, is_cal),
            "quantiles": walkable_q,
            "algorithm": "weighted_8dir_no_squeeze",
            "provenance": _prov(
                kind, source_ref, "tiles",
                f"黑森林 1v1 全出生位 DE {TARGET_BUILD} 非排位标准 2 人局实测；计入森林、矿脉与池塘绕行。",
                f"黑森林 1v1 全出生位 {from_zh}至{to_zh} {n_matches} 局{walk_tail}",
                assumptions,
            ),
            "detourRatio": detour_q,
        },
    }


def _build_route(
    route_id: str,
    from_role: str,
    to_role: str,
    label_zh: str,
    from_zh: str,
    to_zh: str,
    raw_route: dict[str, Any],
    manifest_summary: dict[str, Any],
) -> dict[str, Any]:
    n_matches = int(raw_route["sampleMatchCount"])
    observed = int(raw_route["observedCount"])
    if n_matches < MULTI_SEED_MIN_MATCHES:
        raise ValueError(f"Route {route_id} has only {n_matches} matches (< {MULTI_SEED_MIN_MATCHES})")
    straight_q = project_quantiles(raw_route["straight"], f"{route_id}.straight")
    walkable_q = project_quantiles(raw_route["walkable"], f"{route_id}.walkable")
    detour_q = project_quantiles(raw_route["detourRatio"], f"{route_id}.detourRatio")
    source_ref = f"DE Update {TARGET_BUILD} unranked standard 2-player replays (black-forest 1v1, N={n_matches})"
    return {
        "routeId": route_id,
        "fromRole": from_role,
        "toRole": to_role,
        "relationKind": raw_route["relationKind"],
        "endpointKind": raw_route["endpointKind"],
        "labelZh": assert_public_text(label_zh, f"{route_id}.labelZh"),
        "metric": {
            "status": "known",
            "range": {"min": straight_q["p10"], "typical": straight_q["p50"], "max": straight_q["p90"]},
            "unit": "tiles",
            "fromZh": assert_public_text(from_zh, f"{route_id}.fromZh"),
            "toZh": assert_public_text(to_zh, f"{route_id}.toZh"),
            "measurementBasis": "straight_line_lower_bound",
            "samples": {
                "version": f"DE Update {TARGET_BUILD}",
                "matchIds": [],
                "manifestMapId": "black-forest",
                "sampleMatchCount": n_matches,
                "observedCount": observed,
                "isMultiSeedCalibrated": True,
                "directions": [],
                "quantiles": straight_q,
                "manifestSummary": manifest_summary,
            },
            "detourRatio": detour_q,
            "walkableCompanion": {
                "range": {"min": walkable_q["p10"], "typical": walkable_q["p50"], "max": walkable_q["p90"]},
                "quantiles": walkable_q,
                "detourRatio": detour_q,
                "algorithm": "weighted_8dir_no_squeeze",
                "provenance": _prov(
                    "seed_measured", source_ref, "tiles",
                    f"黑森林 1v1 DE {TARGET_BUILD} 非排位标准 2 人局实测；8 邻接加权（禁斜穿双障碍夹角）陆地可通行路径。",
                    f"{label_zh} {n_matches} 局可通行路径实测，中位 {walkable_q['p50']:.2f} 格（P10–P90：{walkable_q['p10']:.2f}–{walkable_q['p90']:.2f} 格）。",
                ),
            },
            "provenance": _prov(
                "seed_measured", source_ref, "tiles",
                f"黑森林 1v1 DE {TARGET_BUILD} 非排位标准 2 人局实测。",
                f"{label_zh} {n_matches} 局直线下界与可通行路径实测。",
            ),
        },
    }


def _unknown_wall_metric(reason: str) -> dict[str, Any]:
    return {
        "status": "unknown",
        "range": None,
        "unit": "tiles",
        "reason": reason,
        "provenance": _prov("unknown", "unmeasured", "tiles", "黑森林 1v1 标准随机地图", reason),
    }


def build_black_forest_1v1_model(
    base_model: dict[str, Any],
    report: dict[str, Any],
    manifest_slice: dict[str, Any],
) -> dict[str, Any]:
    sample_count, normal_cnt, explored_cnt = _validate_manifest_entries(report, manifest_slice)
    rating_bands = list(manifest_slice.get("ratingBands") or report.get("ratingBandsQueried") or ["any"])
    manifest_summary: dict[str, Any] = {
        "build": TARGET_BUILD,
        "leaderboardSources": ["unranked"],
        "ratingBands": rating_bands,
        "noteZh": assert_public_text(
            f"黑森林 1v1 同版非排位标准 2 人局实测聚合（共 {sample_count} 局，常规视野 {normal_cnt} 局、探索视野 {explored_cnt} 局）。",
            "manifestSummary.noteZh",
        ),
    }

    role_sd = report["commonMetrics"]["roleBreakdown"]["solo"]["siteDistances"]
    distances: dict[str, Any] = {}
    wall_reason = "黑森林无预建石墙与城门，林间路径与圣物步距见 spatialRoutes 及 chokepointProfile。"
    for k in UNKNOWN_WALL_DISTANCE_KEYS:
        distances[k] = dict(base_model["distances"][k]) if k in base_model.get("distances", {}) else _unknown_wall_metric(wall_reason)
    for dest_key, src_key, f_zh, t_zh in CORE_DISTANCE_SPECS:
        distances[dest_key] = _build_distance_metric(
            dest_key, role_sd.get(src_key), f_zh, t_zh, manifest_summary, normal_cnt, explored_cnt, require_calibrated=True,
        )
    for dest_key, src_key, f_zh, t_zh in OPTIONAL_DISTANCE_SPECS:
        distances[dest_key] = _build_distance_metric(
            dest_key, role_sd.get(src_key), f_zh, t_zh, manifest_summary, normal_cnt, explored_cnt, require_calibrated=False,
        )

    raw_routes = report["commonMetrics"]["spatialRoutes"]
    spatial_routes = [
        _build_route(rid, fr, tr, label, f_zh, t_zh, raw_routes[rid], manifest_summary)
        for rid, fr, tr, label, f_zh, t_zh in ROUTE_SPECS
    ]

    def _finalize_profile(raw_prof: dict[str, Any], name: str, unit: str, cond: str, summary: str) -> dict[str, Any]:
        prof = strip_none(raw_prof)
        n = int(prof.get("sampleMatchCount") or 0)
        if n < MULTI_SEED_MIN_MATCHES:
            raise ValueError(f"Profile {name} has only {n} matches (< {MULTI_SEED_MIN_MATCHES})")
        prof["isMultiSeedCalibrated"] = True
        prof["provenance"] = _prov(
            "seed_measured",
            f"DE Update {TARGET_BUILD} unranked standard 2-player replays (black-forest 1v1, N={n})",
            unit, cond, summary,
        )
        return prof

    raw_choke = report["mapSpecific"]["chokepointProfile"]
    choke_obs = int(raw_choke["observedCount"])
    choke_prof = _finalize_profile(
        raw_choke,
        "chokepointProfile",
        "tiles",
        f"黑森林 1v1 DE {TARGET_BUILD} 非排位标准 2 人局 4 邻接最小节点割林道隘口、薄林壁与特色生态实测。",
        f"黑森林 1v1 {sample_count} 局（{choke_obs} 条前线对）林道通道数、隘口格宽、薄林壁与池塘野猪狼群实测统计。",
    )
    choke_prof["revealMapBreakdown"] = {"normalMatchCount": normal_cnt, "exploredMatchCount": explored_cnt}

    gold_prof = _finalize_profile(
        report["commonMetrics"]["goldExposureStats"],
        "goldExposureStats",
        "ratio",
        f"黑森林 1v1 DE {TARGET_BUILD} 非排位标准 2 人局主金矿与主石矿朝向分布实测。",
        f"黑森林 1v1 {sample_count} 局主金矿朝向扇区、轴向投影与双金前露比例实测统计。",
    )
    elev_prof = _finalize_profile(
        report["commonMetrics"]["elevationProfile"],
        "elevationProfile",
        "tiles",
        f"黑森林 1v1 DE {TARGET_BUILD} 非排位标准 2 人局 TC 周边 15 格坡地与主金高差实测。",
        f"黑森林 1v1 {sample_count} 局坡地占比、主金高差与中场高程起伏实测统计。",
    )

    updated = json.loads(json.dumps(base_model, ensure_ascii=False))
    updated["checkedAt"] = str(report["generatedAt"])
    updated["distances"] = distances
    updated["spatialRoutes"] = spatial_routes
    updated["goldExposureStats"] = gold_prof
    updated["elevationProfile"] = elev_prof
    updated["chokepointProfile"] = choke_prof
    return updated


def assemble_black_forest_1v1(report_path: Path, manifest_path: Path, map_models_path: Path) -> dict[str, Any]:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("mapId") != "black-forest":
        raise ValueError(f"Unexpected manifest mapId: {manifest.get('mapId')}")
    manifest_slice = (manifest.get("sizes") or {}).get("1v1")
    if not manifest_slice:
        raise ValueError("Manifest missing 1v1 slice")

    doc = json.loads(map_models_path.read_text(encoding="utf-8"))
    before_hash = _canonical_other_slices_sha256(doc)
    new_maps: list[dict[str, Any]] = []
    found = False
    built: dict[str, Any] | None = None
    for model in doc["maps"]:
        if model.get("mapId") == "black-forest" and model.get("matchSize") == "1v1":
            built = build_black_forest_1v1_model(model, report, manifest_slice)
            new_maps.append(built)
            found = True
        else:
            new_maps.append(model)
    if not found or built is None:
        raise ValueError("black-forest:1v1 not found in mapModels.json")

    doc["maps"] = new_maps
    after_hash = _canonical_other_slices_sha256(doc)
    if before_hash != after_hash:
        raise RuntimeError("Refusing write: non-target mapModels slices drifted")

    map_models_path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return built


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble Black Forest 1v1 replay report into data/game/mapModels.json")
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--map-models", type=Path, required=True)
    args = parser.parse_args(argv)
    built = assemble_black_forest_1v1(args.report, args.manifest, args.map_models)
    cp = built["chokepointProfile"]
    rb = cp["revealMapBreakdown"]
    print(
        f"[assemble_black_forest] wrote black-forest:1v1 (n={cp['sampleMatchCount']}, "
        f"normal={rb['normalMatchCount']}, explored={rb['exploredMatchCount']}) -> {args.map_models}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
