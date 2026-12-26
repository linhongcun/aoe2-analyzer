"""Multi-match report and per-map replay manifest aggregation (frozen JSON contracts)."""

from __future__ import annotations

import datetime as dt
from typing import Any, Callable, Sequence

from .catalog import (
    ARABIA_RING_INNER_TILES,
    ARABIA_RING_OUTER_TILES,
    ARABIA_SECTOR_COUNT,
    BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
    DISTANCE_ALGORITHM,
    EFFECTIVE_WOODLINE_MIN_TREES,
    MAP_SPECS,
    MULTI_SEED_MIN_MATCHES,
    NOMAD_EARLY_DROPOUT_CUTOFF_SEC,
    SIZE_SPECS,
    TARGET_BUILD,
    expected_grid_dim,
)
from .stats import (
    compute_distance_bundle,
    compute_elevation_contrast,
    compute_quantiles,
    compute_ratio,
    compute_sector_breakdown,
    round_num,
)

SITE_KEYS: tuple[str, ...] = (
    "woodFirst", "woodSecond", "berries", "boar", "deer", "chicken",
    "mainGold", "secondaryGold", "thirdGold", "mainStone", "secondaryStone", "mainGoldToSecondaryGold",
)


def _compact(mapping: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in mapping.items() if v is not None}


def _ratio_true(flags: Sequence[bool]) -> Any:
    return compute_ratio(sum(1 for f in flags if f), len(flags))


def _q2(vals: Sequence[float]) -> Any:
    return compute_quantiles(vals, 2, False)


def _q3(vals: Sequence[float]) -> Any:
    return compute_quantiles(vals, 3, False)


def _reveal_breakdown(manifest_entries: Sequence[dict[str, Any]]) -> dict[str, int]:
    return {
        "normalMatchCount": sum(1 for e in manifest_entries if e["revealMap"] == "normal"),
        "exploredMatchCount": sum(1 for e in manifest_entries if e["revealMap"] == "explored"),
    }


def _collect_role_spawns(
    records: Sequence[tuple[str, dict[str, Any]]],
    section_key: str,
) -> tuple[set[str], list[dict[str, Any]], dict[str, tuple[set[str], list[dict[str, Any]]]], list[dict[str, Any]]]:
    mids: set[str] = set()
    all_spawns: list[dict[str, Any]] = []
    by_role: dict[str, tuple[set[str], list[dict[str, Any]]]] = {}
    sections: list[dict[str, Any]] = []
    for mid, feat in records:
        sec = feat["mapSpecific"].get(section_key)
        if not sec:
            continue
        sections.append(sec)
        for s in sec["spawns"]:
            mids.add(mid)
            all_spawns.append(s)
            rm, rl = by_role.setdefault(str(s["role"]), (set(), []))
            rm.add(mid)
            rl.append(s)
    return mids, all_spawns, by_role, sections


def _role_breakdown(
    by_role: dict[str, tuple[set[str], list[dict[str, Any]]]],
    summarizer: Callable[[Sequence[dict[str, Any]]], dict[str, Any]],
) -> dict[str, Any] | None:
    if len(by_role) <= 1 and "flank" not in by_role:
        return None
    return {r: {"sampleMatchCount": len(rm), "observedCount": len(rl), **summarizer(rl)} for r, (rm, rl) in by_role.items()}


def _aggregate_common_roles(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    buckets: dict[str, dict[str, Any]] = {}
    for match_id, feat in records:
        for pl in feat["players"]:
            b = buckets.setdefault(
                str(pl["role"]),
                {
                    "matches": set(), "observed": 0,
                    "sites": {k: {"st": [], "wk": [], "dt": [], "mids": set()} for k in SITE_KEYS},
                    "herd_sheep8": 0, "herd_cow7": 0, "herd_total": 0,
                    "hunt_deer": 0, "hunt_chicken": 0, "hunt_total": 0,
                },
            )
            b["matches"].add(match_id)
            b["observed"] += 1
            for k, (st, wk) in pl["siteDistances"].items():
                if k not in b["sites"]:
                    continue
                sd = b["sites"][k]
                if st is not None:
                    sd["st"].append(st)
                    sd["mids"].add(match_id)
                if wk is not None:
                    sd["wk"].append(wk)
                    sd["mids"].add(match_id)
                if st is not None and wk is not None and st >= 0.01:
                    sd["dt"].append(max(1.0, wk / st))
            if pl["herdKind"] in ("sheep8", "cow7"):
                b[f"herd_{pl['herdKind']}"] += 1
                b["herd_total"] += 1
            if pl["hasDeer"] or pl["hasChicken"]:
                b["hunt_total"] += 1
                b["hunt_deer"] += int(bool(pl["hasDeer"]))
                b["hunt_chicken"] += int(bool(pl["hasChicken"]))

    return {
        role: {
            "sampleMatchCount": len(b["matches"]),
            "observedCount": b["observed"],
            "siteDistances": _compact({k: compute_distance_bundle(b["sites"][k]["st"], b["sites"][k]["wk"], b["sites"][k]["dt"], b["sites"][k]["mids"]) for k in SITE_KEYS}),
            "herdBranch": {"sheep8": compute_ratio(b["herd_sheep8"], b["herd_total"]), "cow7": compute_ratio(b["herd_cow7"], b["herd_total"])},
            "huntBranch": {"deer": compute_ratio(b["hunt_deer"], b["hunt_total"]), "chicken": compute_ratio(b["hunt_chicken"], b["hunt_total"])},
        }
        for role, b in buckets.items()
    }


def _aggregate_spatial_routes(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    acc: dict[str, dict[str, Any]] = {}
    for match_id, feat in records:
        for rid, rdata in feat["spatialRoutes"].items():
            slot = acc.setdefault(
                rid,
                {
                    "fromRole": rdata["fromRole"], "toRole": rdata["toRole"],
                    "relationKind": rdata["relationKind"], "endpointKind": rdata["endpointKind"],
                    "matches": set(), "st": [], "wk": [], "dt": [],
                },
            )
            slot["matches"].add(match_id)
            slot["st"].extend(rdata["straight"])
            slot["wk"].extend(rdata["walkable"])
            slot["dt"].extend(rdata["detour"])

    return {
        rid: {
            "fromRole": s["fromRole"], "toRole": s["toRole"],
            "relationKind": s["relationKind"], "endpointKind": s["endpointKind"],
            "sampleMatchCount": len(s["matches"]), "observedCount": max(len(s["st"]), len(s["wk"])),
            "straight": compute_quantiles(s["st"], decimals=2, include_mean=True),
            "walkable": compute_quantiles(s["wk"], decimals=2, include_mean=True),
            "detourRatio": compute_quantiles(s["dt"], decimals=3, include_mean=True),
        }
        for rid, s in sorted(acc.items())
    }


def _aggregate_gold_exposure(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    mids: set[str] = set()
    labels: list[str] = []
    projs: list[float] = []
    leg_fwd = leg_back = 0
    dual_flags: list[bool] = []
    stone_labels: list[str] = []
    by_role: dict[str, dict[str, Any]] = {}

    for match_id, feat in records:
        for pl in feat["players"]:
            ge = pl.get("goldExposure")
            if not ge:
                continue
            mids.add(match_id)
            labels.append(ge["sector"])
            projs.append(ge["axialProj"])
            leg_fwd += int(bool(ge["legacyForward"]))
            leg_back += int(not ge["legacyForward"])
            if ge["dualForward"] is not None:
                dual_flags.append(bool(ge["dualForward"]))
            if ge["mainStoneSector"] is not None:
                stone_labels.append(str(ge["mainStoneSector"]))
            rb = by_role.setdefault(str(pl["role"]), {"mids": set(), "labels": [], "projs": [], "away": []})
            rb["mids"].add(match_id)
            rb["labels"].append(ge["sector"])
            rb["projs"].append(ge["axialProj"])
            if ge["awayFromCenterBack"] is not None:
                rb["away"].append(bool(ge["awayFromCenterBack"]))

    total = len(labels)
    if total == 0:
        return None
    role_bd = {
        role: {"sampleMatchCount": len(rb["mids"]), "observedCount": len(rb["labels"]), **rsec}
        for role, rb in by_role.items()
        if (rsec := compute_sector_breakdown(rb["labels"], rb["projs"], rb["away"] or None))
    }
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": total,
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "forwardCount": leg_fwd, "backCount": leg_back, "totalSpawns": total,
        "forwardRatio": round_num(leg_fwd / total, 3),
        **(compute_sector_breakdown(labels, projs) or {}),
    }
    if role_bd:
        out["roleBreakdown"] = role_bd
    if dual_flags:
        out["dualForwardGoldRatio"] = _ratio_true(dual_flags)
    if stone_labels:
        counts = {k: sum(1 for x in stone_labels if x == k) for k in ("forward", "side", "back")}
        out["mainStoneExposure"] = {"sectorCounts": counts, "totalSpawns": len(stone_labels), "forwardRatio": round_num(counts["forward"] / len(stone_labels), 3)}
    return out


def _aggregate_elevation(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    mids: set[str] = set()
    slopes: list[float] = []
    contrasts: list[str] = []
    deficits: list[float] = []
    midfields: list[float] = []
    by_role: dict[str, dict[str, Any]] = {}

    for match_id, feat in records:
        if "midfieldMaxElevationRange" in feat:
            midfields.append(float(feat["midfieldMaxElevationRange"]))
        for pl in feat["players"]:
            el = pl.get("elevation")
            if not el:
                continue
            mids.add(match_id)
            rb = by_role.setdefault(str(pl["role"]), {"mids": set(), "slopes": [], "contrasts": [], "deficits": []})
            rb["mids"].add(match_id)
            for target_s, target_d, target_c in ((slopes, deficits, contrasts), (rb["slopes"], rb["deficits"], rb["contrasts"])):
                target_s.append(float(el["base15SlopeRatio"]))
                target_d.append(float(el["tcLocalMaxDeficit"]))
                if el["mainGoldContrast"] is not None:
                    target_c.append(str(el["mainGoldContrast"]))

    main_contrast = compute_elevation_contrast(contrasts)
    if not slopes or main_contrast is None:
        return None
    role_bd = {
        role: {
            "sampleMatchCount": len(rb["mids"]), "observedCount": len(rb["slopes"]),
            "base15TileSlopeRatio": _q3(rb["slopes"]),
            "mainGoldElevationContrast": rc,
            "tcLocalMaxDeficitTiles": _q2(rb["deficits"]),
        }
        for role, rb in by_role.items()
        if (rc := compute_elevation_contrast(rb["contrasts"]))
    }
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": len(slopes),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "base15TileSlopeRatio": _q3(slopes), "mainGoldElevationContrast": main_contrast,
        "tcLocalMaxDeficitTiles": _q2(deficits), "midfieldMaxElevationRange": _q2(midfields),
    }
    if role_bd:
        out["roleBreakdown"] = role_bd
    return out


def _aggregate_arena(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    def summarize_spawns(spawns: Sequence[dict[str, Any]]) -> dict[str, Any]:
        fg_wall = [s["mgNearestWallExt"] for s in spawns if s["isFrontGold"] and s["mgNearestWallExt"] is not None]
        nfg_wall = [s["mgNearestWallExt"] for s in spawns if not s["isFrontGold"] and s["mgNearestWallExt"] is not None]
        fg_gate = [s["mgEnemyGateWallExt"] for s in spawns if s["isFrontGold"] and s["mgEnemyGateWallExt"] is not None]
        nfg_gate = [s["mgEnemyGateWallExt"] for s in spawns if not s["isFrontGold"] and s["mgEnemyGateWallExt"] is not None]
        return _compact({
            "frontMainGoldNearestWallExt": _q2(fg_wall),
            "nonFrontMainGoldNearestWallExt": _q2(nfg_wall),
            "frontMainGoldEnemyGateWallExt": _q2(fg_gate),
            "nonFrontMainGoldEnemyGateWallExt": _q2(nfg_gate),
            "mainStoneNearestWallExt": _q2([s["msNearestWallExt"] for s in spawns if s["msNearestWallExt"] is not None]),
            "frontGoldWithin8Ratio": compute_ratio(sum(1 for d in fg_wall if d <= 8.0), len(fg_wall)),
            "frontGoldWithin10Ratio": compute_ratio(sum(1 for d in fg_wall if d <= 10.0), len(fg_wall)),
            "mainGoldSpilloverRatio": _ratio_true([s["mainGoldSpillover"] for s in spawns if s["mainGoldSpillover"] is not None]),
            "secondaryGoldSpilloverRatio": _ratio_true([s["secGoldSpillover"] for s in spawns if s["secGoldSpillover"] is not None]),
            "mainStoneSpilloverRatio": _ratio_true([s["mainStoneSpillover"] for s in spawns if s["mainStoneSpillover"] is not None]),
            "insideWoodlineCount": _q2([s["insideWoodlineCount"] for s in spawns]),
            "insideTreeTiles": _q2([s["insideTreeTiles"] for s in spawns]),
        })

    mids, all_spawns, by_role, sections = _collect_role_spawns(records, "arena")
    if not all_spawns:
        return None
    wall_leaks = sum(int(sec.get("wallLeaks", 0)) for sec in sections)
    splits = [str(sec["relicSplit1v1"]) for sec in sections if sec.get("relicSplit1v1")]
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": len(all_spawns),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "wallLeakSkippedSpawns": wall_leaks,
        **summarize_spawns(all_spawns),
        **_compact({
            out_k: _q2([s[src_k] for s in all_spawns if s[src_k] is not None])
            for out_k, src_k in (
                ("outsideThirdGoldToWallExt", "outsideThirdGoldToWallExt"),
                ("outsideThirdGoldToOwnGate", "outsideThirdGoldToOwnGate"),
                ("outsideSecondaryStoneToWallExt", "outsideSecStoneToWallExt"),
                ("outsideSecondaryStoneToOwnGate", "outsideSecStoneToOwnGate"),
            )
        }),
    }
    if splits:
        n_sp = len(splits)
        out["relicSplit1v1"] = {
            "split32Ratio": compute_ratio(sum(1 for x in splits if x == "3:2"), n_sp),
            "split41Ratio": compute_ratio(sum(1 for x in splits if x == "4:1"), n_sp),
            "split50Ratio": compute_ratio(sum(1 for x in splits if x == "5:0"), n_sp),
        }
    rb = _role_breakdown(by_role, summarize_spawns)
    if rb:
        out["roleBreakdown"] = rb
    return out


def _aggregate_arabia(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    def summarize_spawns(spawns: Sequence[dict[str, Any]]) -> dict[str, Any]:
        return {
            "blockedSectorRatio": _q3([s["blockedSectorRatio"] for s in spawns]),
            "maxContiguousOpenArcDeg": _q2([s["maxContiguousOpenArcDeg"] for s in spawns]),
            "firstWoodlineTiles": _q2([s["firstWoodlineTiles"] for s in spawns if s["firstWoodlineTiles"] is not None]),
            "secondWoodlineTiles": _q2([s["secondWoodlineTiles"] for s in spawns if s["secondWoodlineTiles"] is not None]),
            "backWoodlinePresenceRatio": _ratio_true([bool(s["backWoodline"]) for s in spawns]),
            "baseCliffPresenceRatio": _ratio_true([bool(s["baseCliff"]) for s in spawns]),
        }

    mids, all_spawns, by_role, _ = _collect_role_spawns(records, "arabia")
    if not all_spawns:
        return None
    hunt_spawns = [s for s in all_spawns if s["hasDeer"] or s["hasChicken"]]
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": len(all_spawns),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "ringInnerTiles": ARABIA_RING_INNER_TILES, "ringOuterTiles": ARABIA_RING_OUTER_TILES, "sectorCount": ARABIA_SECTOR_COUNT,
        **summarize_spawns(all_spawns),
        "huntBranchSplit": _compact({
            "deerRatio": compute_ratio(sum(1 for s in hunt_spawns if s["hasDeer"]), len(hunt_spawns)),
            "chickenRatio": compute_ratio(sum(1 for s in hunt_spawns if s["hasChicken"]), len(hunt_spawns)),
            "deerDistanceTiles": _q2([s["deerDist"] for s in all_spawns if s["deerDist"] is not None]),
            "chickenDistanceTiles": _q2([s["chickenDist"] for s in all_spawns if s["chickenDist"] is not None]),
        }),
    }
    rb = _role_breakdown(by_role, summarize_spawns)
    if rb:
        out["roleBreakdown"] = rb
    return out


_BF_EXTEND_FIELDS = (
    "channelCounts", "extraChannelFlags", "mainChokeWidths", "sideChokeWidths", "allChokeWidths",
    "biases", "detourRatios", "homePondFlags", "shoreFishPerPond", "regularBoars", "extraBoars", "allyFlankPocketConnected",
)


def _aggregate_black_forest(records: Sequence[tuple[str, dict[str, Any]]], reveal_breakdown: dict[str, int]) -> dict[str, Any] | None:
    mids: set[str] = set()
    acc: dict[str, list[Any]] = {k: [] for k in (*_BF_EXTEND_FIELDS, "thinWalls", "wolves")}
    for mid, feat in records:
        bf = feat["mapSpecific"].get("blackForest")
        if not bf or not bf.get("valid"):
            continue
        mids.add(mid)
        for k in _BF_EXTEND_FIELDS:
            acc[k].extend(bf[k])
        if bf["thinForestWall"] is not None:
            acc["thinWalls"].append(float(bf["thinForestWall"]))
        acc["wolves"].append(float(bf["corridorWolves"]))
    if not mids:
        return None
    all_w = acc["allChokeWidths"]
    nw = len(all_w)
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": max(len(mids), len(acc["channelCounts"])),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "noiseTreeIslandMinKeepTiles": BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
        "channelCount": _q2(acc["channelCounts"]),
        "extraChannelOccurrenceRatio": _ratio_true(acc["extraChannelFlags"]),
        "mainChokeWidthTiles": _q2(acc["mainChokeWidths"]),
        "widthBucketRatios": {
            "narrowLe6": compute_ratio(sum(1 for wv in all_w if wv <= 6.0), nw),
            "medium7To12": compute_ratio(sum(1 for wv in all_w if 6.0 < wv <= 12.0), nw),
            "wideGt12": compute_ratio(sum(1 for wv in all_w if wv > 12.0), nw),
        },
        "chokePositionBias": _q3(acc["biases"]),
        "detourRatio": _q3(acc["detourRatios"]),
        "homePondPresenceRatio": _ratio_true(acc["homePondFlags"]),
        "regularBoarCount": _q2(acc["regularBoars"]),
        "extraBoarCount": _q2(acc["extraBoars"]),
        "corridorWolfCount": _q2(acc["wolves"]),
        "revealMapBreakdown": reveal_breakdown,
        **_compact({
            "sideChokeWidthTiles": _q2(acc["sideChokeWidths"]),
            "thinForestWallTiles": _q2(acc["thinWalls"]),
            "shoreFishPerPond": _q2(acc["shoreFishPerPond"]),
        }),
    }
    if acc["allyFlankPocketConnected"]:
        out["allyFlankPocketConnectedRatio"] = _ratio_true(acc["allyFlankPocketConnected"])
    return out


_NOMAD_SCALAR_FIELDS = (
    ("mainIsland", "mainIslandLandRatio"), ("seaRatio", "seaAreaRatio"), ("coastCnt", "coastlineTileCount"),
    ("dfPerP", "deepFishPerPlayer"), ("sfPerP", "shoreFishPerPlayer"), ("landPerP", "usableLandTilesPerPlayer"),
    ("goldPerP", "goldTilesPerPlayer"), ("stonePerP", "stoneTilesPerPlayer"), ("relics", "relicCount"),
    ("livePerP", "livestockPerPlayer"), ("boarPerP", "boarPerPlayer"), ("deerPerP", "deerPerPlayer"),
    ("berryPerP", "berriesPerPlayer"), ("chickPerP", "chickenPerPlayer"),
)
_NOMAD_LIST_FIELDS = (
    ("coastToDf", "coastlineToDeepFish"), ("minEdge", "vilMinEdges"), ("midEdge", "vilMidEdges"),
    ("maxEdge", "vilMaxEdges"), ("centroid", "vilCentroidD"), ("walkMean", "vilWalkMean"), ("walkMax", "vilWalkMax"),
    ("tcDrop", "tcDropSecs"), ("tcVilQ", "tcVilQueueSecs"), ("tcCoast", "tcCoastDists"), ("dockSec", "dockSecs"),
    ("df1", "dockDf1"), ("df2", "dockDf2"), ("df3", "dockDf3"), ("enemySt", "enemySt"), ("enemyWk", "enemyWk"),
    ("allySt", "allySt"), ("allyWk", "allyWk"), ("r15GoldD", "r15GoldD"), ("r15StoneD", "r15StoneD"),
    ("r15WoodD", "r15WoodD"), ("r15SfishD", "r15SfishD"),
)
_NOMAD_FLAG_FIELDS = (
    ("abandon", "abandonFlags"), ("dockBuild", "dockFlags"), ("pU18", "playerU18Flags"), ("pU25", "playerU25Flags"),
    ("r15G", "r15GoldFlags"), ("r15S", "r15StoneFlags"), ("r15W", "r15WoodFlags"), ("r15F", "r15SfishFlags"),
)


def _aggregate_nomad(records: Sequence[tuple[str, dict[str, Any]]], match_size: str, nomad_window_sec: int) -> dict[str, Any] | None:
    mids: set[str] = set()
    excl_drop = excl_non3 = off_vils = tot_vils = 0
    lists: dict[str, list[float]] = {k: [] for k, _ in (*_NOMAD_SCALAR_FIELDS, *_NOMAD_LIST_FIELDS)}
    flags: dict[str, list[bool]] = {k: [] for k, _ in _NOMAD_FLAG_FIELDS}
    flags["mU18"], flags["mU25"] = [], []

    for mid, feat in records:
        nm = feat["mapSpecific"].get("nomad")
        if not nm:
            continue
        mids.add(mid)
        excl_drop += int(nm["excludedEarlyDropoutSpawns"])
        excl_non3 += int(nm["excludedNonThreeVilSpawns"])
        off_vils += int(nm["offIslandVils"])
        tot_vils += int(nm["totalVils"])
        for k, src in _NOMAD_SCALAR_FIELDS:
            lists[k].append(nm[src])
        for k, src in _NOMAD_LIST_FIELDS:
            lists[k].extend(nm[src])
        for k, src in _NOMAD_FLAG_FIELDS:
            flags[k].extend(nm.get(src, []))
        if nm["playerU18Flags"]:
            flags["mU18"].append(bool(nm["matchU18"]))
        if nm["playerU25Flags"]:
            flags["mU25"].append(bool(nm["matchU25"]))

    if not mids:
        return None
    tc_c = lists["tcCoast"]
    n_tc = len(tc_c)
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids), "observedCount": max(len(mids), len(lists["tcDrop"])),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "actualGridDimensionTiles": expected_grid_dim("nomad", match_size),
        "actionWindowSec": nomad_window_sec, "earlyDropoutCutoffSec": NOMAD_EARLY_DROPOUT_CUTOFF_SEC,
        "excludedEarlyDropoutSpawns": excl_drop, "excludedNonThreeVilSpawns": excl_non3,
        "villagerSpreadTiles": {
            "minEdge": _q2(lists["minEdge"]), "midEdge": _q2(lists["midEdge"]), "maxEdge": _q2(lists["maxEdge"]),
            "centroidDistance": _q2(lists["centroid"]), "walkToTcMean": _q2(lists["walkMean"]), "walkToTcMax": _q2(lists["walkMax"]),
        },
        "mainIslandLandRatio": _q3(lists["mainIsland"]),
        "offIslandVillagerSpawnRatio": compute_ratio(off_vils, tot_vils),
        "tcDropFoundationSec": _q2(lists["tcDrop"]),
        "tcFirstVillagerQueueSec": _q2(lists["tcVilQ"]),
        "tcAbandonRebuildRatio": _ratio_true(flags["abandon"]),
        "tcToCoastlineTiles": _q2(tc_c),
        "coastlineBandRatios": {
            "coastalLe8": compute_ratio(sum(1 for d in tc_c if d <= 8.0), n_tc),
            "nearCoast8To15": compute_ratio(sum(1 for d in tc_c if 8.0 < d <= 15.0), n_tc),
            "inlandGt15": compute_ratio(sum(1 for d in tc_c if d > 15.0), n_tc),
        },
        "dockToDeepFishWaterTiles": _compact({"nearest1": _q2(lists["df1"]), "nearest2": _q2(lists["df2"]), "nearest3": _q2(lists["df3"])}),
        "nearestEnemyTcTiles": _q2(lists["enemySt"]),
        "nearestEnemyTcWalkableTiles": _q2(lists["enemyWk"]),
        "closeDropRates": {
            "under18PlayerRatio": _ratio_true(flags["pU18"]), "under18MatchRatio": _ratio_true(flags["mU18"]),
            "under25PlayerRatio": _ratio_true(flags["pU25"]), "under25MatchRatio": _ratio_true(flags["mU25"]),
        },
        "seaAreaRatio": _q3(lists["seaRatio"]),
        "coastlineTileCount": _q2(lists["coastCnt"]),
        "fisheryPerPlayer": _compact({
            "deepFishPerPlayer": _q2(lists["dfPerP"]), "shoreFishPerPlayer": _q2(lists["sfPerP"]),
            "usableLandTilesPerPlayer": _q2(lists["landPerP"]), "coastlineToDeepFishTiles": _q2(lists["coastToDf"]),
        }),
        "islandResourcesPerPlayer": _compact({
            "goldTilesPerPlayer": _q2(lists["goldPerP"]), "stoneTilesPerPlayer": _q2(lists["stonePerP"]),
            "relicCount": _q2(lists["relics"]), "livestockPerPlayer": _q2(lists["livePerP"]),
            "boarPerPlayer": _q2(lists["boarPerP"]), "deerPerPlayer": _q2(lists["deerPerP"]),
            "berriesPerPlayer": _q2(lists["berryPerP"]), "chickenPerPlayer": _q2(lists["chickPerP"]),
        }),
        "tc15TileReachable": _compact({
            "goldPresenceRatio": _ratio_true(flags["r15G"]), "stonePresenceRatio": _ratio_true(flags["r15S"]),
            "woodlinePresenceRatio": _ratio_true(flags["r15W"]), "shoreFishPresenceRatio": _ratio_true(flags["r15F"]),
            "nearestGoldTiles": _q2(lists["r15GoldD"]), "nearestStoneTiles": _q2(lists["r15StoneD"]),
            "nearestWoodlineTiles": _q2(lists["r15WoodD"]), "nearestShoreFishTiles": _q2(lists["r15SfishD"]),
        }),
        "civBonusCaveatZh": "排位自然样本包含各文明初始资源与建造速度差异（如西班牙造速、波斯/马里初始资源等），落城与首训时刻反映真实排位自然分布。",
        **_compact({
            "firstDockBuildRatio": _ratio_true(flags["dockBuild"]) if flags["dockBuild"] else None,
            "firstDockBuildSec": _q2(lists["dockSec"]),
            "nearestAllyTcTiles": _q2(lists["allySt"]),
            "nearestAllyTcWalkableTiles": _q2(lists["allyWk"]),
        }),
    }
    return out


def build_frozen_report(
    map_id: str,
    match_size: str,
    records: Sequence[tuple[str, dict[str, Any]]],
    manifest_entries: Sequence[dict[str, Any]],
    skip_counts: dict[str, int],
    total_candidates: int,
    leaderboards_used: Sequence[str],
    rating_bands_queried: Sequence[str],
    nomad_window_sec: int,
    generated_at: str | None = None,
) -> dict[str, Any]:
    """Assemble the frozen analysis report JSON contract."""
    today = generated_at or dt.datetime.now(tz=dt.timezone.utc).strftime("%Y-%m-%d")
    map_spec = MAP_SPECS[map_id]
    size_spec = SIZE_SPECS[match_size]
    reveal_bd = _reveal_breakdown(manifest_entries)
    sample_cnt = len(manifest_entries)

    return {
        "schemaVersion": 1, "generatedAt": today, "targetBuild": TARGET_BUILD,
        "mapId": map_id, "rmsMapId": map_spec.rms_map_id, "matchSize": match_size,
        "rankedMapDimension": size_spec.ranked_dim,
        "actualTileGridDimension": expected_grid_dim(map_id, match_size),
        "spawnLayoutKind": map_spec.spawn_layout_kind,
        "multiSeedMinMatches": MULTI_SEED_MIN_MATCHES,
        "sampleMatchCount": sample_cnt, "isMultiSeedCalibrated": sample_cnt >= MULTI_SEED_MIN_MATCHES,
        "revealMapBreakdown": reveal_bd,
        "leaderboardSources": sorted({e["leaderboard"] for e in manifest_entries} or set(leaderboards_used)),
        "ratingBandsQueried": list(rating_bands_queried),
        "skipSummary": {"totalCandidates": total_candidates, "accepted": sample_cnt, "skippedByReason": dict(skip_counts)},
        "manifest": list(manifest_entries),
        "distanceAlgorithm": DISTANCE_ALGORITHM,
        "effectiveWoodlineMinTrees": EFFECTIVE_WOODLINE_MIN_TREES,
        "commonMetrics": {
            "roleBreakdown": _aggregate_common_roles(records),
            "spatialRoutes": _aggregate_spatial_routes(records),
            "goldExposureStats": _aggregate_gold_exposure(records),
            "elevationProfile": _aggregate_elevation(records),
        },
        "mapSpecific": {
            "enclosureProfile": _aggregate_arena(records) if map_id == "arena" else None,
            "opennessProfile": _aggregate_arabia(records) if map_id == "arabia" else None,
            "chokepointProfile": _aggregate_black_forest(records, reveal_bd) if map_id == "black-forest" else None,
            "nomadProfile": _aggregate_nomad(records, match_size, nomad_window_sec) if map_id == "nomad" else None,
        },
    }


def build_manifest_size_slice(map_id: str, match_size: str, manifest_entries: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Build a single sizes[matchSize] slice conforming to data-map-replay-manifest.json."""
    sample_cnt = len(manifest_entries)
    leaderboards = sorted({str(e["leaderboard"]) for e in manifest_entries})
    if sample_cnt == 0:
        note = f"DE Update {TARGET_BUILD} {map_id} {match_size} 暂无符合标准设置的同版录像样本。"
    elif leaderboards == ["unranked"]:
        note = f"DE Update {TARGET_BUILD} {map_id} {match_size} 非排位标准 2 人局录像实测溯源清单（共 {sample_cnt} 局）。"
    else:
        note = f"DE Update {TARGET_BUILD} {map_id} {match_size} 官方录像实测溯源清单（共 {sample_cnt} 局）。"
    return {
        "sampleMatchCount": sample_cnt,
        "isMultiSeedCalibrated": sample_cnt >= MULTI_SEED_MIN_MATCHES,
        "leaderboardSources": leaderboards,
        "ratingBands": sorted({str(e["ratingBand"]) for e in manifest_entries}),
        "revealMapBreakdown": _reveal_breakdown(manifest_entries),
        "noteZh": note,
        "entries": list(manifest_entries),
    }
