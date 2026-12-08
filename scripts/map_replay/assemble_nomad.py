#!/usr/bin/env python3
"""Deterministic assembler for DE 188329 Nomad 1v1-4v4 models into data/game/mapModels.json.

Strips extra quantile fields (such as mean), enforces >=30-match calibration and route/profile
parity (<= 1e-9), validates public source-text hygiene, and preserves all preceding map entries.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path
from typing import Any

MULTI_SEED_MIN_MATCHES = 30
TARGET_BUILD = 188329
EPS = 1e-9

NOMAD_SIZE_SPECS: dict[str, dict[str, Any]] = {
    "1v1": {"playerCount": 2, "playersPerTeam": 1, "sizePreset": "tiny", "widthTiles": 120, "scaleFactor": 1.2, "relicCount": 5, "presetZh": "Tiny"},
    "2v2": {"playerCount": 4, "playersPerTeam": 2, "sizePreset": "medium", "widthTiles": 168, "scaleFactor": 1.68, "relicCount": 7, "presetZh": "Medium"},
    "3v3": {"playerCount": 6, "playersPerTeam": 3, "sizePreset": "normal", "widthTiles": 200, "scaleFactor": 2, "relicCount": 8, "presetZh": "Normal"},
    "4v4": {"playerCount": 8, "playersPerTeam": 4, "sizePreset": "large", "widthTiles": 220, "scaleFactor": 2.2, "relicCount": 9, "presetZh": "Large"},
}

NOMAD_RMS_INCLUDES: list[str] = [
    "includes/scaling.inc",
    "includes/themes.inc",
    "includes/constants.inc",
    "includes/water_preset.inc",
    "includes/mainland.inc",
    "includes/cliffs.inc",
    "includes/town_centres.inc",
    "includes/villagers.inc",
    "includes/scouts.inc",
    "includes/starting_resources.inc",
    "includes/herdable.inc",
    "includes/huntable.inc",
    "includes/lureable.inc",
    "includes/neritic.inc",
    "includes/aquatic_freshwater.inc",
    "includes/aquatic_saltwater.inc",
    "includes/relics.inc",
]

UNKNOWN_DISTANCE_KEYS: tuple[str, ...] = (
    "mainGoldToWallTiles",
    "mainStoneToWallTiles",
    "tcToFrontWallTiles",
    "tcToOwnGateTiles",
    "ownGateToEnemyGateTiles",
    "ownGateToEnemyGateOnlyTiles",
    "ownTcToEnemyWallTiles",
    "forwardWorkshopToEnemyWallTiles",
    "ownGateToRelicNearestTiles",
    "ownGateToRelicMedianTiles",
    "ownGateToRelicFarthestTiles",
    "siteGoldFromTcTiles",
    "siteStoneFromTcTiles",
    "siteWoodFromTcTiles",
    "siteBerriesFromTcTiles",
    "siteBoarFromTcTiles",
)

INTERNAL_SOURCE_RE = re.compile(
    r"\b(?:sha(?:-?(?:1|256|512))?|csv|commit)\b|提交号|提交(?:哈希)?\s*[:：]?\s*[0-9a-f]{7,40}\b"
    r"|\b[0-9a-f]{40}(?:[0-9a-f]{24})?\b|(?:^|[\s「（(])(?:data|src|scripts|tests)/[^\s]+",
    re.IGNORECASE,
)


def assert_public_text(text: str, field_name: str) -> str:
    if not isinstance(text, str) or not text.strip():
        raise ValueError(f"Empty publicText for {field_name}")
    if INTERNAL_SOURCE_RE.search(text):
        raise ValueError(f"Forbidden internal token in publicText {field_name}: {text}")
    return text


def project_quantiles(raw: dict[str, Any], path: str) -> dict[str, float]:
    keys = ("p10", "p50", "p90", "min", "max")
    out: dict[str, float] = {}
    for k in keys:
        if k not in raw or raw[k] is None:
            raise ValueError(f"Missing quantile key {k} in {path}")
        out[k] = float(raw[k])
    if not (out["min"] <= out["p10"] + EPS and out["p10"] <= out["p50"] + EPS and out["p50"] <= out["p90"] + EPS and out["p90"] <= out["max"] + EPS):
        raise ValueError(f"Non-monotonic quantiles in {path}: {out}")
    return out


def strip_none(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: strip_none(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, list):
        return [strip_none(v) for v in obj if v is not None]
    return obj


def _prov(kind: str, version: str, source_ref: str, unit: str, conditions: str, summary: str) -> dict[str, Any]:
    return {
        "kind": kind,
        "version": version,
        "sourceRef": source_ref,
        "unit": unit,
        "conditions": assert_public_text(conditions, f"{source_ref}.conditions"),
        "summary": assert_public_text(summary, f"{source_ref}.summary"),
    }


def _unknown_metric(match_size: str, preset_zh: str, reason: str) -> dict[str, Any]:
    return {
        "status": "unknown",
        "range": None,
        "unit": "tiles",
        "reason": assert_public_text(reason, "unknown.reason"),
        "provenance": _prov(
            "unknown",
            f"DE Update {TARGET_BUILD}",
            "unmeasured",
            "tiles",
            f"标准游牧 {match_size} {preset_zh} 0-TC 散民开局",
            reason,
        ),
    }


def _unknown_scalar(unit: str, match_size: str, preset_zh: str, reason: str) -> dict[str, Any]:
    return {
        "status": "unknown",
        "value": None,
        "unit": unit,
        "reason": assert_public_text(reason, "unknownScalar.reason"),
        "provenance": _prov(
            "unknown",
            f"DE Update {TARGET_BUILD}",
            "unmeasured",
            unit,
            f"标准游牧 {match_size} {preset_zh} 0-TC 散民开局",
            reason,
        ),
    }


def _assert_quantiles_match(a: dict[str, float], b: dict[str, float], label: str) -> None:
    for k in ("min", "p10", "p50", "p90", "max"):
        if abs(a[k] - b[k]) > EPS:
            raise ValueError(f"Quantile mismatch for {label}.{k}: {a[k]} vs {b[k]}")


def _build_route(
    route_id: str,
    raw_route: dict[str, Any],
    match_size: str,
    preset_zh: str,
    manifest_summary: dict[str, Any],
    label_zh: str,
    from_zh: str,
    to_zh: str,
) -> dict[str, Any]:
    straight_q = project_quantiles(raw_route["straight"], f"{route_id}.straight")
    walkable_q = project_quantiles(raw_route["walkable"], f"{route_id}.walkable")
    detour_q = project_quantiles(raw_route["detourRatio"], f"{route_id}.detourRatio")
    sample_matches = int(raw_route["sampleMatchCount"])
    observed = int(raw_route["observedCount"])
    if sample_matches < MULTI_SEED_MIN_MATCHES:
        raise ValueError(f"{match_size} {route_id} has only {sample_matches} matches (< {MULTI_SEED_MIN_MATCHES})")

    return {
        "routeId": route_id,
        "fromRole": "solo",
        "toRole": "solo",
        "relationKind": raw_route["relationKind"],
        "endpointKind": "tc_drop",
        "labelZh": assert_public_text(label_zh, f"{route_id}.labelZh"),
        "metric": {
            "status": "known",
            "range": {"min": straight_q["p10"], "typical": straight_q["p50"], "max": straight_q["p90"]},
            "unit": "tiles",
            "fromZh": assert_public_text(from_zh, f"{route_id}.fromZh"),
            "toZh": assert_public_text(to_zh, f"{route_id}.toZh"),
            "measurementBasis": "straight_line_lower_bound",
            "samples": {
                "version": f"DE Update {TARGET_BUILD} 官方排位录像实测（{sample_matches} 局）",
                "matchIds": [],
                "manifestMapId": "nomad",
                "sampleMatchCount": sample_matches,
                "observedCount": observed,
                "isMultiSeedCalibrated": True,
                "measurementNoteZh": f"{match_size} 标准游牧 {sample_matches} 局（{observed} 个有效落城样本）4×4 TC 边缘直线下界与 8 邻接加权可通行路径实测。",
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
                    "seed_measured",
                    f"DE Update {TARGET_BUILD}",
                    f"nomad:{match_size}:{route_id}:walkable",
                    "tiles",
                    f"标准游牧 {match_size} {preset_zh} {sample_matches} 局官方排位录像实测",
                    f"8 邻接加权（禁斜穿双障碍夹角）陆地可通行路径实测，中位 {walkable_q['p50']:.2f} 格（P10–P90：{walkable_q['p10']:.2f}–{walkable_q['p90']:.2f} 格）。",
                ),
            },
            "provenance": _prov(
                "seed_measured",
                f"DE Update {TARGET_BUILD}",
                f"nomad:{match_size}:{route_id}",
                "tiles",
                f"标准游牧 {match_size} {preset_zh} {sample_matches} 局官方排位录像实测",
                f"基于 {sample_matches} 局 DE {TARGET_BUILD} 官方排位录像实测落城 TC 边缘直线下界与可通行路径。",
            ),
        },
    }


def build_nomad_model(match_size: str, report: dict[str, Any], manifest_slice: dict[str, Any]) -> dict[str, Any]:
    spec = NOMAD_SIZE_SPECS[match_size]
    width = int(spec["widthTiles"])
    expected_grid = math.floor(width * 1.05)
    preset_zh = spec["presetZh"]
    sample_count = int(report["sampleMatchCount"])
    if sample_count < MULTI_SEED_MIN_MATCHES or not report.get("isMultiSeedCalibrated"):
        raise ValueError(f"nomad {match_size} not calibrated: sampleMatchCount={sample_count}")
    if int(manifest_slice["sampleMatchCount"]) != sample_count or len(manifest_slice.get("entries") or []) != sample_count:
        raise ValueError(f"nomad {match_size} manifest count mismatch: report={sample_count} manifest={manifest_slice['sampleMatchCount']}")

    checked_at = str(report["generatedAt"])
    rms_ver = f"DE Update {TARGET_BUILD} / Nomad.rms v2.1"
    reveal_modes = []
    rmb = report.get("revealMapBreakdown") or {}
    if int(rmb.get("normalMatchCount") or 0) > 0:
        reveal_modes.append("normal")
    if int(rmb.get("exploredMatchCount") or 0) > 0:
        reveal_modes.append("explored")
    if not reveal_modes:
        reveal_modes = ["normal"]

    manifest_summary: dict[str, Any] = {
        "build": TARGET_BUILD,
        "leaderboardSources": list(report["leaderboardSources"]),
        "ratingBands": list(manifest_slice.get("ratingBands") or report.get("ratingBandsQueried") or ["any"]),
        "analyzedAt": checked_at,
        "revealMapModes": reveal_modes,
        "noteZh": f"标准游牧 {match_size} {sample_count} 局 DE {TARGET_BUILD} 官方排位录像实测（实测网格 {expected_grid}×{expected_grid} 格）。",
    }

    raw_nomad = strip_none(report["mapSpecific"]["nomadProfile"])
    if int(raw_nomad["actualGridDimensionTiles"]) != expected_grid:
        raise ValueError(f"nomad {match_size} actualGridDimensionTiles={raw_nomad['actualGridDimensionTiles']} != {expected_grid}")
    if match_size == "1v1":
        raw_nomad.pop("nearestAllyTcTiles", None)
        raw_nomad.pop("nearestAllyTcWalkableTiles", None)
    else:
        if "nearestAllyTcTiles" not in raw_nomad or "nearestAllyTcWalkableTiles" not in raw_nomad:
            raise ValueError(f"nomad {match_size} missing nearestAllyTc metrics")

    raw_nomad["provenance"] = _prov(
        "seed_measured",
        f"DE Update {TARGET_BUILD}",
        f"nomad:{match_size}:nomadProfile",
        "mixed",
        f"标准游牧 {match_size} {preset_zh}（实测网格 {expected_grid}×{expected_grid} 格）{sample_count} 局官方排位录像",
        f"基于 {sample_count} 局 DE {TARGET_BUILD} 官方排位录像实测 3 散民几何、双锚点 TC 落城、外环海域渔场、15 格可及资源与全岛离散资源密度。",
    )

    raw_routes = report["commonMetrics"]["spatialRoutes"]
    spatial_routes: list[dict[str, Any]] = []
    enemy_raw = raw_routes["solo_to_nearest_enemy_tc_drop"]
    enemy_route = _build_route(
        "solo_to_nearest_enemy_tc_drop",
        enemy_raw,
        match_size,
        preset_zh,
        manifest_summary,
        "落城 TC 至最近敌方 TC",
        "己方最终落城 TC 边缘",
        "最近敌方最终落城 TC 边缘",
    )
    _assert_quantiles_match(enemy_route["metric"]["samples"]["quantiles"], raw_nomad["nearestEnemyTcTiles"], f"{match_size}.enemy.straight")
    _assert_quantiles_match(enemy_route["metric"]["walkableCompanion"]["quantiles"], raw_nomad["nearestEnemyTcWalkableTiles"], f"{match_size}.enemy.walkable")
    spatial_routes.append(enemy_route)

    if match_size != "1v1":
        ally_raw = raw_routes["solo_to_nearest_ally_tc_drop"]
        ally_route = _build_route(
            "solo_to_nearest_ally_tc_drop",
            ally_raw,
            match_size,
            preset_zh,
            manifest_summary,
            "落城 TC 至最近己方队友 TC",
            "己方最终落城 TC 边缘",
            "最近己方队友最终落城 TC 边缘",
        )
        _assert_quantiles_match(ally_route["metric"]["samples"]["quantiles"], raw_nomad["nearestAllyTcTiles"], f"{match_size}.ally.straight")
        _assert_quantiles_match(ally_route["metric"]["walkableCompanion"]["quantiles"], raw_nomad["nearestAllyTcWalkableTiles"], f"{match_size}.ally.walkable")
        spatial_routes.append(ally_route)

    raw_elev = strip_none(report["commonMetrics"]["elevationProfile"])
    raw_elev["provenance"] = _prov(
        "seed_measured",
        f"DE Update {TARGET_BUILD}",
        f"nomad:{match_size}:elevationProfile",
        "tiles",
        f"标准游牧 {match_size} {preset_zh} {sample_count} 局官方排位录像实测",
        f"基于 {sample_count} 局官方排位录像统计落城 TC 周边 15 格不可建坡地占比、最近金矿高差与全岛地形高程起伏。",
    )

    zero_food_count = {"min": 0, "typical": 0, "max": 0}
    zero_food_prov = _prov(
        "rms_script_bound",
        rms_ver,
        "Nomad.rms; includes/herdable.inc; includes/huntable.inc; includes/lureable.inc",
        "animals",
        f"标准游牧 {match_size} {preset_zh} 无固定单家基地位",
        "游牧开局无固定城镇中心与单家配发资源，全部陆地自然食物按全岛离散分布生成并由多局实测统计人均密度。",
    )
    gold_per_tile_prov = _prov("dat_fixed", f"DE Update {TARGET_BUILD}", "empires2_x2_p1.dat:unit:66", "gold", "标准金矿单格毛储量", "标准金矿单格毛储量 800 金。")
    stone_per_tile_prov = _prov("dat_fixed", f"DE Update {TARGET_BUILD}", "empires2_x2_p1.dat:unit:102", "stone", "标准石矿单格毛储量", "标准石矿单格毛储量 350 石。")
    nomad_mine_note = "标准游牧无固定单家主副矿位，矿簇按全岛离散分布生成；人均金矿与石矿格数见多局实测统计。"

    distances = {
        k: _unknown_metric(match_size, preset_zh, "标准游牧为 0-TC 散民开局，无预置石墙、城门与固定单家基地位；落城后敌我 TC 与 15 格可及资源见游牧实测分布。")
        for k in UNKNOWN_DISTANCE_KEYS
    }

    return {
        "mapId": "nomad",
        "matchSize": match_size,
        "name": "游牧",
        "en": "Nomad",
        "playerCount": spec["playerCount"],
        "sizePreset": spec["sizePreset"],
        "checkedAt": checked_at,
        "teamLayout": {
            "teamCount": 2,
            "playersPerTeam": spec["playersPerTeam"],
            "flanksPerTeam": 0,
            "pocketsPerTeam": 0,
            "availableRoles": ["solo"],
            "defaultRole": "solo",
            "spawnLayoutKind": "scattered_nomad",
            "mapScaleSideFactor": spec["scaleFactor"],
            "provenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms; includes/scaling.inc",
                "players",
                f"标准游牧 {match_size} {preset_zh} 排位标准随机地图",
                f"{match_size} {preset_zh} 标准游牧每队 {spec['playersPerTeam']} 人，开局 3 名散民随机散布主岛，无固定边家/内家站位；脚本边长倍率 1.05 对应实测网格 {expected_grid}×{expected_grid} 格。",
            ),
        },
        "rmsAnchor": {
            "scriptFile": "gamedata_x2/Nomad.rms",
            "scriptVersion": "v2.1",
            "sha256": "e4e976d8b91b281507773b5c33c7ec2e5be9128c172813ab9aa73bde88a9e067",
            "steamAppId": 813780,
            "steamBuildId": 26272505,
            "mapDepotId": 1039814,
            "mapManifestId": "4831502727676048978",
            "dataDepotId": 1022227,
            "dataManifestId": "1780188553367886446",
            "includes": list(NOMAD_RMS_INCLUDES),
            "publicNotes": f"Steam 正式版标准游牧脚本 v2.1（环海陆岛，{match_size} {preset_zh} 实测网格 {expected_grid}×{expected_grid} 格）；仅记录公开生成约束与官方排位录像实测统计，不含版权源码。",
        },
        "topology": {
            "widthTiles": width,
            "heightTiles": width,
            "dimensionsProvenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms:12; includes/scaling.inc",
                "tiles",
                f"标准游牧 {match_size} {preset_zh} 排位尺寸与 1.05 倍率",
                f"排位名义尺寸 {width}×{width} 格，Nomad.rms 设 MAPSCALE_MODIFIER 1.05，对局实际网格为 {expected_grid}×{expected_grid} 格。",
            ),
            "hasWater": True,
            "waterProvenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms; includes/water_preset.inc; includes/neritic.inc",
                "boolean",
                f"标准游牧 {match_size} {preset_zh} 环海陆岛",
                "标准游牧为环海陆岛形态，主岛四周环绕可建船坞的外环海域并生成深海鱼与岸鱼（含箱龟）。",
            ),
            "enclosedKind": "water_separated",
            "wallThicknessTiles": 0,
            "wallThicknessProvenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms",
                "tiles",
                f"标准游牧 {match_size} {preset_zh} 无预置石墙",
                "标准游牧开局不生成预置石墙或城门，墙厚为 0 格。",
            ),
            "scriptWallRadiusTiles": {
                "value": 0,
                "isWalkableDistance": False,
                "provenance": _prov(
                    "rms_script_bound",
                    rms_ver,
                    "Nomad.rms",
                    "tiles",
                    f"标准游牧 {match_size} {preset_zh} 无预置围墙",
                    "标准游牧无预置围墙，脚本墙半径参数为 0 格。",
                ),
            },
            "backForestCuttable": False,
            "backForestCuttableProvenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms",
                "boolean",
                f"标准游牧 {match_size} {preset_zh} 环海陆岛",
                "标准游牧主岛外缘为环海海岸线，不存在竞技场/黑森林式封闭背林。",
            ),
            "wallForestClosureRatio": _unknown_scalar("ratio", match_size, preset_zh, "标准游牧无预置石墙或封闭背林，闭合比例不适用。"),
            "gatePlacement": _unknown_scalar("enum", match_size, preset_zh, "标准游牧无预置城门，门向不适用。"),
            "backForestCutDepthTiles": _unknown_metric(match_size, preset_zh, "标准游牧无封闭背林通道，背林切树深度不适用。"),
        },
        "startingAssets": {
            "townCenterBuildingId": 109,
            "townCenterCount": 0,
            "villagerUnitId": 83,
            "baseVillagerCount": 3,
            "scoutCount": 0,
            "initialPresetWall": False,
            "presetWallBuildingId": None,
            "initialPresetGate": False,
            "presetGateBuildingId": None,
            "freeEarlyEnclosure": False,
            "provenance": _prov(
                "rms_script_bound",
                rms_ver,
                "Nomad.rms; includes/villagers.inc",
                "entities",
                f"标准游牧 {match_size} {preset_zh} 0-TC 散民开局",
                "标准游牧单家开局为 0 座城镇中心、3 名随机分散村民、0 名斥候，无预置石墙与城门（不含单文明特例）。",
            ),
        },
        "buildingFootprints": {
            "109": {
                "widthTiles": 4,
                "heightTiles": 4,
                "rangeMeasuredFrom": "edge",
                "provenance": _prov("dat_fixed", f"DE Update {TARGET_BUILD}", "empires2_x2_p1.dat:building:109", "tiles", "城镇中心（109）标准占地", "城镇中心占地 4×4 格，落城间距自建筑边缘起算。"),
            },
            "45": {
                "widthTiles": 3,
                "heightTiles": 3,
                "rangeMeasuredFrom": "edge",
                "provenance": _prov("dat_fixed", f"DE Update {TARGET_BUILD}", "empires2_x2_p1.dat:building:45", "tiles", "船坞（45）标准占地", "船坞占地 3×3 格，水上捕鱼距自船坞边缘起算。"),
            },
        },
        "zones": {
            "inside": {
                "naturalFood": {
                    "sheep": {"entityId": 594, "count": dict(zero_food_count), "amountRef": "eco.animals.sheep.food", "themeSubstitutable": True, "provenance": dict(zero_food_prov)},
                    "boar": {"entityId": 48, "count": dict(zero_food_count), "amountRef": "eco.animals.boar.food", "themeSubstitutable": True, "provenance": dict(zero_food_prov)},
                    "berries": {"entityId": 59, "count": dict(zero_food_count), "amountRef": "FORAGE_BUSH_FOOD", "themeSubstitutable": False, "provenance": dict(zero_food_prov)},
                    "deer": {"entityId": 65, "count": dict(zero_food_count), "amountRef": "eco.animals.deer.food", "themeSubstitutable": True, "provenance": dict(zero_food_prov)},
                },
                "gold": {"gaiaEntityId": 66, "perTileAmount": 800, "perTileProvenance": dict(gold_per_tile_prov), "clusters": [], "boundaryNote": nomad_mine_note},
                "stone": {"gaiaEntityId": 102, "perTileAmount": 350, "perTileProvenance": dict(stone_per_tile_prov), "clusters": [], "boundaryNote": nomad_mine_note},
                "wood": {
                    "hasStragglerTrees": True,
                    "hasBackForest": False,
                    "woodTotal": _unknown_scalar("wood", match_size, preset_zh, "主岛森林与散树随随机种子变化，不硬编码固定全岛木量。"),
                },
            },
            "outsideNear": {
                "gold": {"gaiaEntityId": 66, "perTileAmount": 800, "perTileProvenance": dict(gold_per_tile_prov), "clusters": [], "boundaryNote": nomad_mine_note},
                "stone": {"gaiaEntityId": 102, "perTileAmount": 350, "perTileProvenance": dict(stone_per_tile_prov), "clusters": [], "boundaryNote": nomad_mine_note},
                "hasOuterForest": False,
            },
            "center": {
                "relicCount": spec["relicCount"],
                "relicMinDistanceFromPlayerTiles": 0,
                "relicTempMinSpacingTiles": round(24 * spec["scaleFactor"], 2),
                "relicMinEdgeDistanceTiles": round(6 * spec["scaleFactor"], 2),
                "relicProvenance": _prov(
                    "rms_script_bound",
                    rms_ver,
                    "Nomad.rms:1941-1944; includes/relics.inc:13-62",
                    "relics",
                    f"标准游牧 {match_size} {preset_zh} 无约束圣物生成规则",
                    f"Nomad.rms 启用 RELIC_TYPE_UNRESTRICTED 与 RELIC_DISTANCE 0，{preset_zh} 脚本目标为全岛 {spec['relicCount']} 件圣物，多局实刷分位见游牧全岛实测账本。",
                ),
                "relicPlacementNote": f"全岛按脚本目标生成 {spec['relicCount']} 件圣物，无固定距出生点下限，同批临时间距随地图倍率缩放。",
                "hasNeutralExpansionMines": True,
                "neutralMinesNote": "全岛金矿与石矿按陆岛离散分布生成，人均金石格数随规模变化并由多局官方录像实测统计。",
            },
        },
        "distances": distances,
        "spatialRoutes": spatial_routes,
        "elevationProfile": raw_elev,
        "nomadProfile": raw_nomad,
    }


def assemble_nomad_models(reports_dir: Path, manifest_path: Path, map_models_path: Path) -> list[dict[str, Any]]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("mapId") != "nomad":
        raise ValueError(f"Unexpected manifest mapId: {manifest.get('mapId')}")
    sizes_manifest = manifest.get("sizes") or {}

    nomad_entries: list[dict[str, Any]] = []
    for sz in ("1v1", "2v2", "3v3", "4v4"):
        rep_path = reports_dir / f"nomad-{sz}.json"
        if not rep_path.is_file():
            raise FileNotFoundError(f"Missing report: {rep_path}")
        report = json.loads(rep_path.read_text(encoding="utf-8"))
        if sz not in sizes_manifest:
            raise ValueError(f"Manifest missing size slice: {sz}")
        nomad_entries.append(build_nomad_model(sz, report, sizes_manifest[sz]))

    doc = json.loads(map_models_path.read_text(encoding="utf-8"))
    preserved = [m for m in doc["maps"] if m.get("mapId") != "nomad"]
    doc["maps"] = preserved + nomad_entries
    map_models_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return nomad_entries


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble Nomad 1v1-4v4 replay reports into data/game/mapModels.json")
    parser.add_argument("--reports-dir", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--map-models", type=Path, required=True)
    args = parser.parse_args(argv)
    entries = assemble_nomad_models(args.reports_dir, args.manifest, args.map_models)
    summary = ", ".join(f"{e['matchSize']}={e['nomadProfile']['sampleMatchCount']}" for e in entries)
    print(f"[assemble_nomad] wrote 4 Nomad models ({summary}) -> {args.map_models}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
