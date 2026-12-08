"""Multi-match report and per-map replay manifest aggregation (frozen JSON contracts)."""

from __future__ import annotations

import datetime as dt
from typing import Any, Sequence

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
    "woodFirst",
    "woodSecond",
    "berries",
    "boar",
    "deer",
    "chicken",
    "mainGold",
    "secondaryGold",
    "thirdGold",
    "mainStone",
    "secondaryStone",
    "mainGoldToSecondaryGold",
)


def _aggregate_common_roles(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    buckets: dict[str, dict[str, Any]] = {}
    for match_id, feat in records:
        for pl in feat["players"]:
            role = str(pl["role"])
            b = buckets.setdefault(
                role,
                {
                    "matches": set(),
                    "observed": 0,
                    "sites": {k: {"st": [], "wk": [], "dt": [], "mids": set()} for k in SITE_KEYS},
                    "herd_sheep8": 0,
                    "herd_cow7": 0,
                    "herd_total": 0,
                    "hunt_deer": 0,
                    "hunt_chicken": 0,
                    "hunt_total": 0,
                },
            )
            b["matches"].add(match_id)
            b["observed"] += 1
            for k, pair in pl["siteDistances"].items():
                if k not in b["sites"]:
                    continue
                st, wk = pair
                if st is not None:
                    b["sites"][k]["st"].append(st)
                    b["sites"][k]["mids"].add(match_id)
                if wk is not None:
                    b["sites"][k]["wk"].append(wk)
                    b["sites"][k]["mids"].add(match_id)
                if st is not None and wk is not None and st >= 0.01:
                    b["sites"][k]["dt"].append(max(1.0, wk / st))
            if pl["herdKind"] == "sheep8":
                b["herd_sheep8"] += 1
                b["herd_total"] += 1
            elif pl["herdKind"] == "cow7":
                b["herd_cow7"] += 1
                b["herd_total"] += 1
            if pl["hasDeer"] or pl["hasChicken"]:
                b["hunt_total"] += 1
                if pl["hasDeer"]:
                    b["hunt_deer"] += 1
                if pl["hasChicken"]:
                    b["hunt_chicken"] += 1

    out: dict[str, Any] = {}
    for role, b in buckets.items():
        site_out: dict[str, Any] = {}
        for k in SITE_KEYS:
            sd = b["sites"][k]
            bundle = compute_distance_bundle(sd["st"], sd["wk"], sd["dt"], sd["mids"])
            if bundle is not None:
                site_out[k] = bundle
        out[role] = {
            "sampleMatchCount": len(b["matches"]),
            "observedCount": b["observed"],
            "siteDistances": site_out,
            "herdBranch": {
                "sheep8": compute_ratio(b["herd_sheep8"], b["herd_total"]),
                "cow7": compute_ratio(b["herd_cow7"], b["herd_total"]),
            },
            "huntBranch": {
                "deer": compute_ratio(b["hunt_deer"], b["hunt_total"]),
                "chicken": compute_ratio(b["hunt_chicken"], b["hunt_total"]),
            },
        }
    return out


def _aggregate_spatial_routes(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    acc: dict[str, dict[str, Any]] = {}
    for match_id, feat in records:
        for rid, rdata in feat["spatialRoutes"].items():
            slot = acc.setdefault(
                rid,
                {
                    "fromRole": rdata["fromRole"],
                    "toRole": rdata["toRole"],
                    "relationKind": rdata["relationKind"],
                    "endpointKind": rdata["endpointKind"],
                    "matches": set(),
                    "st": [],
                    "wk": [],
                    "dt": [],
                },
            )
            slot["matches"].add(match_id)
            slot["st"].extend(rdata["straight"])
            slot["wk"].extend(rdata["walkable"])
            slot["dt"].extend(rdata["detour"])

    out: dict[str, Any] = {}
    for rid, slot in sorted(acc.items()):
        out[rid] = {
            "fromRole": slot["fromRole"],
            "toRole": slot["toRole"],
            "relationKind": slot["relationKind"],
            "endpointKind": slot["endpointKind"],
            "sampleMatchCount": len(slot["matches"]),
            "observedCount": max(len(slot["st"]), len(slot["wk"])),
            "straight": compute_quantiles(slot["st"], decimals=2, include_mean=True),
            "walkable": compute_quantiles(slot["wk"], decimals=2, include_mean=True),
            "detourRatio": compute_quantiles(slot["dt"], decimals=3, include_mean=True),
        }
    return out


def _aggregate_gold_exposure(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    mids: set[str] = set()
    labels: list[str] = []
    projs: list[float] = []
    leg_fwd = 0
    leg_back = 0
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
            if ge["legacyForward"]:
                leg_fwd += 1
            else:
                leg_back += 1
            if ge["dualForward"] is not None:
                dual_flags.append(bool(ge["dualForward"]))
            if ge["mainStoneSector"] is not None:
                stone_labels.append(str(ge["mainStoneSector"]))
            role = str(pl["role"])
            rb = by_role.setdefault(role, {"mids": set(), "labels": [], "projs": [], "away": []})
            rb["mids"].add(match_id)
            rb["labels"].append(ge["sector"])
            rb["projs"].append(ge["axialProj"])
            if ge["awayFromCenterBack"] is not None:
                rb["away"].append(bool(ge["awayFromCenterBack"]))

    total = len(labels)
    if total == 0:
        return None
    sec = compute_sector_breakdown(labels, projs)
    role_bd: dict[str, Any] = {}
    for role, rb in by_role.items():
        rsec = compute_sector_breakdown(rb["labels"], rb["projs"], rb["away"] or None)
        if rsec:
            role_bd[role] = {
                "sampleMatchCount": len(rb["mids"]),
                "observedCount": len(rb["labels"]),
                **rsec,
            }

    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": total,
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "forwardCount": leg_fwd,
        "backCount": leg_back,
        "totalSpawns": total,
        "forwardRatio": round_num(leg_fwd / total, 3),
        **(sec or {}),
    }
    if role_bd:
        out["roleBreakdown"] = role_bd
    if dual_flags:
        out["dualForwardGoldRatio"] = compute_ratio(sum(1 for f in dual_flags if f), len(dual_flags))
    if stone_labels:
        sf = sum(1 for x in stone_labels if x == "forward")
        ss = sum(1 for x in stone_labels if x == "side")
        sb = sum(1 for x in stone_labels if x == "back")
        out["mainStoneExposure"] = {
            "sectorCounts": {"forward": sf, "side": ss, "back": sb},
            "totalSpawns": len(stone_labels),
            "forwardRatio": round_num(sf / len(stone_labels), 3),
        }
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
            slopes.append(float(el["base15SlopeRatio"]))
            deficits.append(float(el["tcLocalMaxDeficit"]))
            if el["mainGoldContrast"] is not None:
                contrasts.append(str(el["mainGoldContrast"]))
            role = str(pl["role"])
            rb = by_role.setdefault(role, {"mids": set(), "slopes": [], "contrasts": [], "deficits": []})
            rb["mids"].add(match_id)
            rb["slopes"].append(float(el["base15SlopeRatio"]))
            rb["deficits"].append(float(el["tcLocalMaxDeficit"]))
            if el["mainGoldContrast"] is not None:
                rb["contrasts"].append(str(el["mainGoldContrast"]))

    main_contrast = compute_elevation_contrast(contrasts)
    if not slopes or main_contrast is None:
        return None
    role_bd: dict[str, Any] = {}
    for role, rb in by_role.items():
        rc = compute_elevation_contrast(rb["contrasts"])
        if rc:
            role_bd[role] = {
                "sampleMatchCount": len(rb["mids"]),
                "observedCount": len(rb["slopes"]),
                "base15TileSlopeRatio": compute_quantiles(rb["slopes"], decimals=3, include_mean=False),
                "mainGoldElevationContrast": rc,
                "tcLocalMaxDeficitTiles": compute_quantiles(rb["deficits"], decimals=2, include_mean=False),
            }
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": len(slopes),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "base15TileSlopeRatio": compute_quantiles(slopes, decimals=3, include_mean=False),
        "mainGoldElevationContrast": main_contrast,
        "tcLocalMaxDeficitTiles": compute_quantiles(deficits, decimals=2, include_mean=False),
        "midfieldMaxElevationRange": compute_quantiles(midfields, decimals=2, include_mean=False),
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
        ms_wall = [s["msNearestWallExt"] for s in spawns if s["msNearestWallExt"] is not None]
        mg_sp = [s["mainGoldSpillover"] for s in spawns if s["mainGoldSpillover"] is not None]
        sg_sp = [s["secGoldSpillover"] for s in spawns if s["secGoldSpillover"] is not None]
        ms_sp = [s["mainStoneSpillover"] for s in spawns if s["mainStoneSpillover"] is not None]
        return {
            "frontMainGoldNearestWallExt": compute_quantiles(fg_wall, 2, False),
            "nonFrontMainGoldNearestWallExt": compute_quantiles(nfg_wall, 2, False),
            "frontMainGoldEnemyGateWallExt": compute_quantiles(fg_gate, 2, False),
            "nonFrontMainGoldEnemyGateWallExt": compute_quantiles(nfg_gate, 2, False),
            "mainStoneNearestWallExt": compute_quantiles(ms_wall, 2, False),
            "frontGoldWithin8Ratio": compute_ratio(sum(1 for d in fg_wall if d <= 8.0), len(fg_wall)),
            "frontGoldWithin10Ratio": compute_ratio(sum(1 for d in fg_wall if d <= 10.0), len(fg_wall)),
            "mainGoldSpilloverRatio": compute_ratio(sum(1 for x in mg_sp if x), len(mg_sp)),
            "secondaryGoldSpilloverRatio": compute_ratio(sum(1 for x in sg_sp if x), len(sg_sp)),
            "mainStoneSpilloverRatio": compute_ratio(sum(1 for x in ms_sp if x), len(ms_sp)),
            "insideWoodlineCount": compute_quantiles([s["insideWoodlineCount"] for s in spawns], 2, False),
            "insideTreeTiles": compute_quantiles([s["insideTreeTiles"] for s in spawns], 2, False),
        }

    all_spawns: list[dict[str, Any]] = []
    mids: set[str] = set()
    by_role: dict[str, tuple[set[str], list[dict[str, Any]]]] = {}
    splits: list[str] = []
    wall_leaks = 0
    for mid, feat in records:
        ar = feat["mapSpecific"].get("arena")
        if not ar:
            continue
        wall_leaks += int(ar.get("wallLeaks", 0))
        if ar.get("relicSplit1v1"):
            splits.append(str(ar["relicSplit1v1"]))
        for s in ar["spawns"]:
            mids.add(mid)
            all_spawns.append(s)
            r = str(s["role"])
            rm, rl = by_role.setdefault(r, (set(), []))
            rm.add(mid)
            rl.append(s)
    if not all_spawns:
        return None
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": len(all_spawns),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "wallLeakSkippedSpawns": wall_leaks,
        **{k: v for k, v in summarize_spawns(all_spawns).items() if v is not None},
    }
    if flags["dockBuild"]:
        out["firstDockBuildRatio"] = compute_ratio(sum(1 for f in flags["dockBuild"] if f), len(flags["dockBuild"]))
    for k, vals in (
        ("outsideThirdGoldToWallExt", [s["outsideThirdGoldToWallExt"] for s in all_spawns if s["outsideThirdGoldToWallExt"] is not None]),
        ("outsideThirdGoldToOwnGate", [s["outsideThirdGoldToOwnGate"] for s in all_spawns if s["outsideThirdGoldToOwnGate"] is not None]),
        ("outsideSecondaryStoneToWallExt", [s["outsideSecStoneToWallExt"] for s in all_spawns if s["outsideSecStoneToWallExt"] is not None]),
        ("outsideSecondaryStoneToOwnGate", [s["outsideSecStoneToOwnGate"] for s in all_spawns if s["outsideSecStoneToOwnGate"] is not None]),
    ):
        q = compute_quantiles(vals, 2, False)
        if q is not None:
            out[k] = q
    if splits:
        n_sp = len(splits)
        out["relicSplit1v1"] = {
            "split32Ratio": compute_ratio(sum(1 for x in splits if x == "3:2"), n_sp),
            "split41Ratio": compute_ratio(sum(1 for x in splits if x == "4:1"), n_sp),
            "split50Ratio": compute_ratio(sum(1 for x in splits if x == "5:0"), n_sp),
        }
    if len(by_role) > 1 or "flank" in by_role:
        out["roleBreakdown"] = {
            r: {"sampleMatchCount": len(rm), "observedCount": len(rl), **{k: v for k, v in summarize_spawns(rl).items() if v is not None}}
            for r, (rm, rl) in by_role.items()
        }
    return out


def _aggregate_arabia(records: Sequence[tuple[str, dict[str, Any]]]) -> dict[str, Any] | None:
    def summarize_spawns(spawns: Sequence[dict[str, Any]]) -> dict[str, Any]:
        return {
            "blockedSectorRatio": compute_quantiles([s["blockedSectorRatio"] for s in spawns], 3, False),
            "maxContiguousOpenArcDeg": compute_quantiles([s["maxContiguousOpenArcDeg"] for s in spawns], 2, False),
            "firstWoodlineTiles": compute_quantiles([s["firstWoodlineTiles"] for s in spawns if s["firstWoodlineTiles"] is not None], 2, False),
            "secondWoodlineTiles": compute_quantiles([s["secondWoodlineTiles"] for s in spawns if s["secondWoodlineTiles"] is not None], 2, False),
            "backWoodlinePresenceRatio": compute_ratio(sum(1 for s in spawns if s["backWoodline"]), len(spawns)),
            "baseCliffPresenceRatio": compute_ratio(sum(1 for s in spawns if s["baseCliff"]), len(spawns)),
        }

    all_spawns: list[dict[str, Any]] = []
    mids: set[str] = set()
    by_role: dict[str, tuple[set[str], list[dict[str, Any]]]] = {}
    for mid, feat in records:
        ab = feat["mapSpecific"].get("arabia")
        if not ab:
            continue
        for s in ab["spawns"]:
            mids.add(mid)
            all_spawns.append(s)
            r = str(s["role"])
            rm, rl = by_role.setdefault(r, (set(), []))
            rm.add(mid)
            rl.append(s)
    if not all_spawns:
        return None
    hunt_spawns = [s for s in all_spawns if s["hasDeer"] or s["hasChicken"]]
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": len(all_spawns),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "ringInnerTiles": ARABIA_RING_INNER_TILES,
        "ringOuterTiles": ARABIA_RING_OUTER_TILES,
        "sectorCount": ARABIA_SECTOR_COUNT,
        **summarize_spawns(all_spawns),
        "huntBranchSplit": {
            k: v
            for k, v in {
                "deerRatio": compute_ratio(sum(1 for s in hunt_spawns if s["hasDeer"]), len(hunt_spawns)),
                "chickenRatio": compute_ratio(sum(1 for s in hunt_spawns if s["hasChicken"]), len(hunt_spawns)),
                "deerDistanceTiles": compute_quantiles([s["deerDist"] for s in all_spawns if s["deerDist"] is not None], 2, False),
                "chickenDistanceTiles": compute_quantiles([s["chickenDist"] for s in all_spawns if s["chickenDist"] is not None], 2, False),
            }.items()
            if v is not None
        },
    }
    if len(by_role) > 1 or "flank" in by_role:
        out["roleBreakdown"] = {
            r: {"sampleMatchCount": len(rm), "observedCount": len(rl), **summarize_spawns(rl)}
            for r, (rm, rl) in by_role.items()
        }
    return out


def _aggregate_black_forest(records: Sequence[tuple[str, dict[str, Any]]], reveal_breakdown: dict[str, int]) -> dict[str, Any] | None:
    mids: set[str] = set()
    ch_cnts: list[float] = []
    extra_flags: list[bool] = []
    main_w: list[float] = []
    side_w: list[float] = []
    all_w: list[float] = []
    biases: list[float] = []
    detours: list[float] = []
    thin_walls: list[float] = []
    ponds: list[bool] = []
    pond_fish: list[float] = []
    reg_b: list[float] = []
    ext_b: list[float] = []
    wolves: list[float] = []
    ally_conn: list[bool] = []

    for mid, feat in records:
        bf = feat["mapSpecific"].get("blackForest")
        if not bf or not bf.get("valid"):
            continue
        mids.add(mid)
        ch_cnts.extend(bf["channelCounts"])
        extra_flags.extend(bf["extraChannelFlags"])
        main_w.extend(bf["mainChokeWidths"])
        side_w.extend(bf["sideChokeWidths"])
        all_w.extend(bf["allChokeWidths"])
        biases.extend(bf["biases"])
        detours.extend(bf["detourRatios"])
        if bf["thinForestWall"] is not None:
            thin_walls.append(float(bf["thinForestWall"]))
        ponds.extend(bf["homePondFlags"])
        pond_fish.extend(bf["shoreFishPerPond"])
        reg_b.extend(bf["regularBoars"])
        ext_b.extend(bf["extraBoars"])
        wolves.append(float(bf["corridorWolves"]))
        ally_conn.extend(bf["allyFlankPocketConnected"])

    if not mids:
        return None
    nw = len(all_w)
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": max(len(mids), len(ch_cnts)),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "noiseTreeIslandMinKeepTiles": BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
        "channelCount": compute_quantiles(ch_cnts, 2, False),
        "extraChannelOccurrenceRatio": compute_ratio(sum(1 for f in extra_flags if f), len(extra_flags)),
        "mainChokeWidthTiles": compute_quantiles(main_w, 2, False),
        "widthBucketRatios": {
            "narrowLe6": compute_ratio(sum(1 for wv in all_w if wv <= 6.0), nw),
            "medium7To12": compute_ratio(sum(1 for wv in all_w if 6.0 < wv <= 12.0), nw),
            "wideGt12": compute_ratio(sum(1 for wv in all_w if wv > 12.0), nw),
        },
        "chokePositionBias": compute_quantiles(biases, 3, False),
        "detourRatio": compute_quantiles(detours, 3, False),
        "homePondPresenceRatio": compute_ratio(sum(1 for f in ponds if f), len(ponds)),
        "regularBoarCount": compute_quantiles(reg_b, 2, False),
        "extraBoarCount": compute_quantiles(ext_b, 2, False),
        "corridorWolfCount": compute_quantiles(wolves, 2, False),
        "revealMapBreakdown": reveal_breakdown,
    }
    if flags["dockBuild"]:
        out["firstDockBuildRatio"] = compute_ratio(sum(1 for f in flags["dockBuild"] if f), len(flags["dockBuild"]))
    for k, vals in (
        ("sideChokeWidthTiles", side_w),
        ("thinForestWallTiles", thin_walls),
        ("shoreFishPerPond", pond_fish),
    ):
        q = compute_quantiles(vals, 2, False)
        if q is not None:
            out[k] = q
    if ally_conn:
        out["allyFlankPocketConnectedRatio"] = compute_ratio(sum(1 for f in ally_conn if f), len(ally_conn))
    return out


def _aggregate_nomad(records: Sequence[tuple[str, dict[str, Any]]], match_size: str, nomad_window_sec: int) -> dict[str, Any] | None:
    mids: set[str] = set()
    excl_drop = 0
    excl_non3 = 0
    off_vils = 0
    tot_vils = 0
    lists: dict[str, list[float]] = {
        k: []
        for k in (
            "minEdge", "midEdge", "maxEdge", "centroid", "walkMean", "walkMax",
            "mainIsland", "tcDrop", "tcVilQ", "tcCoast", "dockSec", "df1", "df2", "df3",
            "enemySt", "enemyWk", "allySt", "allyWk", "seaRatio", "coastCnt",
            "dfPerP", "sfPerP", "landPerP", "coastToDf",
            "goldPerP", "stonePerP", "relics", "livePerP", "boarPerP", "deerPerP", "berryPerP", "chickPerP",
            "r15GoldD", "r15StoneD", "r15WoodD", "r15SfishD",
        )
    }
    flags: dict[str, list[bool]] = {
        k: []
        for k in ("abandon", "dockBuild", "pU18", "pU25", "mU18", "mU25", "r15G", "r15S", "r15W", "r15F")
    }

    for mid, feat in records:
        nm = feat["mapSpecific"].get("nomad")
        if not nm:
            continue
        mids.add(mid)
        excl_drop += int(nm["excludedEarlyDropoutSpawns"])
        excl_non3 += int(nm["excludedNonThreeVilSpawns"])
        off_vils += int(nm["offIslandVils"])
        tot_vils += int(nm["totalVils"])
        lists["mainIsland"].append(nm["mainIslandLandRatio"])
        lists["seaRatio"].append(nm["seaAreaRatio"])
        lists["coastCnt"].append(nm["coastlineTileCount"])
        lists["dfPerP"].append(nm["deepFishPerPlayer"])
        lists["sfPerP"].append(nm["shoreFishPerPlayer"])
        lists["landPerP"].append(nm["usableLandTilesPerPlayer"])
        lists["coastToDf"].extend(nm["coastlineToDeepFish"])
        lists["goldPerP"].append(nm["goldTilesPerPlayer"])
        lists["stonePerP"].append(nm["stoneTilesPerPlayer"])
        lists["relics"].append(nm["relicCount"])
        lists["livePerP"].append(nm["livestockPerPlayer"])
        lists["boarPerP"].append(nm["boarPerPlayer"])
        lists["deerPerP"].append(nm["deerPerPlayer"])
        lists["berryPerP"].append(nm["berriesPerPlayer"])
        lists["chickPerP"].append(nm["chickenPerPlayer"])
        lists["minEdge"].extend(nm["vilMinEdges"])
        lists["midEdge"].extend(nm["vilMidEdges"])
        lists["maxEdge"].extend(nm["vilMaxEdges"])
        lists["centroid"].extend(nm["vilCentroidD"])
        lists["walkMean"].extend(nm["vilWalkMean"])
        lists["walkMax"].extend(nm["vilWalkMax"])
        lists["tcDrop"].extend(nm["tcDropSecs"])
        lists["tcVilQ"].extend(nm["tcVilQueueSecs"])
        lists["tcCoast"].extend(nm["tcCoastDists"])
        lists["dockSec"].extend(nm["dockSecs"])
        lists["df1"].extend(nm["dockDf1"])
        lists["df2"].extend(nm["dockDf2"])
        lists["df3"].extend(nm["dockDf3"])
        lists["enemySt"].extend(nm["enemySt"])
        lists["enemyWk"].extend(nm["enemyWk"])
        lists["allySt"].extend(nm["allySt"])
        lists["allyWk"].extend(nm["allyWk"])
        lists["r15GoldD"].extend(nm["r15GoldD"])
        lists["r15StoneD"].extend(nm["r15StoneD"])
        lists["r15WoodD"].extend(nm["r15WoodD"])
        lists["r15SfishD"].extend(nm["r15SfishD"])
        flags["abandon"].extend(nm["abandonFlags"])
        flags["dockBuild"].extend(nm.get("dockFlags", []))
        flags["pU18"].extend(nm["playerU18Flags"])
        flags["pU25"].extend(nm["playerU25Flags"])
        if nm["playerU18Flags"]:
            flags["mU18"].append(bool(nm["matchU18"]))
        if nm["playerU25Flags"]:
            flags["mU25"].append(bool(nm["matchU25"]))
        flags["r15G"].extend(nm["r15GoldFlags"])
        flags["r15S"].extend(nm["r15StoneFlags"])
        flags["r15W"].extend(nm["r15WoodFlags"])
        flags["r15F"].extend(nm["r15SfishFlags"])

    if not mids:
        return None
    n_tc = len(lists["tcCoast"])
    out: dict[str, Any] = {
        "sampleMatchCount": len(mids),
        "observedCount": max(len(mids), len(lists["tcDrop"])),
        "isMultiSeedCalibrated": len(mids) >= MULTI_SEED_MIN_MATCHES,
        "actualGridDimensionTiles": expected_grid_dim("nomad", match_size),
        "actionWindowSec": nomad_window_sec,
        "earlyDropoutCutoffSec": NOMAD_EARLY_DROPOUT_CUTOFF_SEC,
        "excludedEarlyDropoutSpawns": excl_drop,
        "excludedNonThreeVilSpawns": excl_non3,
        "villagerSpreadTiles": {
            "minEdge": compute_quantiles(lists["minEdge"], 2, False),
            "midEdge": compute_quantiles(lists["midEdge"], 2, False),
            "maxEdge": compute_quantiles(lists["maxEdge"], 2, False),
            "centroidDistance": compute_quantiles(lists["centroid"], 2, False),
            "walkToTcMean": compute_quantiles(lists["walkMean"], 2, False),
            "walkToTcMax": compute_quantiles(lists["walkMax"], 2, False),
        },
        "mainIslandLandRatio": compute_quantiles(lists["mainIsland"], 3, False),
        "offIslandVillagerSpawnRatio": compute_ratio(off_vils, tot_vils),
        "tcDropFoundationSec": compute_quantiles(lists["tcDrop"], 2, False),
        "tcFirstVillagerQueueSec": compute_quantiles(lists["tcVilQ"], 2, False),
        "tcAbandonRebuildRatio": compute_ratio(sum(1 for f in flags["abandon"] if f), len(flags["abandon"])),
        "tcToCoastlineTiles": compute_quantiles(lists["tcCoast"], 2, False),
        "coastlineBandRatios": {
            "coastalLe8": compute_ratio(sum(1 for d in lists["tcCoast"] if d <= 8.0), n_tc),
            "nearCoast8To15": compute_ratio(sum(1 for d in lists["tcCoast"] if 8.0 < d <= 15.0), n_tc),
            "inlandGt15": compute_ratio(sum(1 for d in lists["tcCoast"] if d > 15.0), n_tc),
        },
        "dockToDeepFishWaterTiles": {
            k: v
            for k, v in {
                "nearest1": compute_quantiles(lists["df1"], 2, False),
                "nearest2": compute_quantiles(lists["df2"], 2, False),
                "nearest3": compute_quantiles(lists["df3"], 2, False),
            }.items()
            if v is not None
        },
        "nearestEnemyTcTiles": compute_quantiles(lists["enemySt"], 2, False),
        "nearestEnemyTcWalkableTiles": compute_quantiles(lists["enemyWk"], 2, False),
        "closeDropRates": {
            "under18PlayerRatio": compute_ratio(sum(1 for f in flags["pU18"] if f), len(flags["pU18"])),
            "under18MatchRatio": compute_ratio(sum(1 for f in flags["mU18"] if f), len(flags["mU18"])),
            "under25PlayerRatio": compute_ratio(sum(1 for f in flags["pU25"] if f), len(flags["pU25"])),
            "under25MatchRatio": compute_ratio(sum(1 for f in flags["mU25"] if f), len(flags["mU25"])),
        },
        "seaAreaRatio": compute_quantiles(lists["seaRatio"], 3, False),
        "coastlineTileCount": compute_quantiles(lists["coastCnt"], 2, False),
        "fisheryPerPlayer": {
            k: v
            for k, v in {
                "deepFishPerPlayer": compute_quantiles(lists["dfPerP"], 2, False),
                "shoreFishPerPlayer": compute_quantiles(lists["sfPerP"], 2, False),
                "usableLandTilesPerPlayer": compute_quantiles(lists["landPerP"], 2, False),
                "coastlineToDeepFishTiles": compute_quantiles(lists["coastToDf"], 2, False),
            }.items()
            if v is not None
        },
        "islandResourcesPerPlayer": {
            k: v
            for k, v in {
                "goldTilesPerPlayer": compute_quantiles(lists["goldPerP"], 2, False),
                "stoneTilesPerPlayer": compute_quantiles(lists["stonePerP"], 2, False),
                "relicCount": compute_quantiles(lists["relics"], 2, False),
                "livestockPerPlayer": compute_quantiles(lists["livePerP"], 2, False),
                "boarPerPlayer": compute_quantiles(lists["boarPerP"], 2, False),
                "deerPerPlayer": compute_quantiles(lists["deerPerP"], 2, False),
                "berriesPerPlayer": compute_quantiles(lists["berryPerP"], 2, False),
                "chickenPerPlayer": compute_quantiles(lists["chickPerP"], 2, False),
            }.items()
            if v is not None
        },
        "tc15TileReachable": {
            k: v
            for k, v in {
                "goldPresenceRatio": compute_ratio(sum(1 for f in flags["r15G"] if f), len(flags["r15G"])),
                "stonePresenceRatio": compute_ratio(sum(1 for f in flags["r15S"] if f), len(flags["r15S"])),
                "woodlinePresenceRatio": compute_ratio(sum(1 for f in flags["r15W"] if f), len(flags["r15W"])),
                "shoreFishPresenceRatio": compute_ratio(sum(1 for f in flags["r15F"] if f), len(flags["r15F"])),
                "nearestGoldTiles": compute_quantiles(lists["r15GoldD"], 2, False),
                "nearestStoneTiles": compute_quantiles(lists["r15StoneD"], 2, False),
                "nearestWoodlineTiles": compute_quantiles(lists["r15WoodD"], 2, False),
                "nearestShoreFishTiles": compute_quantiles(lists["r15SfishD"], 2, False),
            }.items()
            if v is not None
        },
        "civBonusCaveatZh": "排位自然样本包含各文明初始资源与建造速度差异（如西班牙造速、波斯/马里初始资源等），落城与首训时刻反映真实排位自然分布。",
    }
    if flags["dockBuild"]:
        out["firstDockBuildRatio"] = compute_ratio(sum(1 for f in flags["dockBuild"] if f), len(flags["dockBuild"]))
    for k, vals in (
        ("firstDockBuildSec", lists["dockSec"]),
        ("nearestAllyTcTiles", lists["allySt"]),
        ("nearestAllyTcWalkableTiles", lists["allyWk"]),
    ):
        q = compute_quantiles(vals, 2, False)
        if q is not None:
            out[k] = q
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
    """Assemble the frozen analysis report JSON contract (TRD v1 §3.3 + v2 P2-3 unified replaySha256)."""
    today = generated_at or dt.datetime.now(tz=dt.timezone.utc).strftime("%Y-%m-%d")
    map_spec = MAP_SPECS[map_id]
    size_spec = SIZE_SPECS[match_size]
    normal_cnt = sum(1 for e in manifest_entries if e["revealMap"] == "normal")
    explored_cnt = sum(1 for e in manifest_entries if e["revealMap"] == "explored")
    reveal_bd = {"normalMatchCount": normal_cnt, "exploredMatchCount": explored_cnt}
    sample_cnt = len(manifest_entries)

    return {
        "schemaVersion": 1,
        "generatedAt": today,
        "targetBuild": TARGET_BUILD,
        "mapId": map_id,
        "rmsMapId": map_spec.rms_map_id,
        "matchSize": match_size,
        "rankedMapDimension": size_spec.ranked_dim,
        "actualTileGridDimension": expected_grid_dim(map_id, match_size),
        "spawnLayoutKind": map_spec.spawn_layout_kind,
        "multiSeedMinMatches": MULTI_SEED_MIN_MATCHES,
        "sampleMatchCount": sample_cnt,
        "isMultiSeedCalibrated": sample_cnt >= MULTI_SEED_MIN_MATCHES,
        "revealMapBreakdown": reveal_bd,
        "leaderboardSources": sorted(set(e["leaderboard"] for e in manifest_entries) or set(leaderboards_used)),
        "ratingBandsQueried": list(rating_bands_queried),
        "skipSummary": {
            "totalCandidates": total_candidates,
            "accepted": sample_cnt,
            "skippedByReason": dict(skip_counts),
        },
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


def build_manifest_size_slice(
    map_id: str,
    match_size: str,
    manifest_entries: Sequence[dict[str, Any]],
) -> dict[str, Any]:
    """Build a single sizes[matchSize] slice conforming to data-map-replay-manifest.json."""
    normal_cnt = sum(1 for e in manifest_entries if e["revealMap"] == "normal")
    explored_cnt = sum(1 for e in manifest_entries if e["revealMap"] == "explored")
    sample_cnt = len(manifest_entries)
    lbs = sorted({str(e["leaderboard"]) for e in manifest_entries})
    bands = sorted({str(e["ratingBand"]) for e in manifest_entries})
    note = (
        f"DE Update {TARGET_BUILD} {map_id} {match_size} 官方录像实测溯源清单（共 {sample_cnt} 局）。"
        if sample_cnt > 0
        else f"DE Update {TARGET_BUILD} {map_id} {match_size} 暂无符合标准设置的同版官方录像样本。"
    )
    return {
        "sampleMatchCount": sample_cnt,
        "isMultiSeedCalibrated": sample_cnt >= MULTI_SEED_MIN_MATCHES,
        "leaderboardSources": lbs,
        "ratingBands": bands,
        "revealMapBreakdown": {
            "normalMatchCount": normal_cnt,
            "exploredMatchCount": explored_cnt,
        },
        "noteZh": note,
        "entries": list(manifest_entries),
    }
