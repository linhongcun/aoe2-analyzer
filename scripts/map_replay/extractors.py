"""Common and map-specific physical feature extractors for Arena, Arabia, Black Forest, and Nomad."""

from __future__ import annotations

import math
from collections import deque
from typing import Any, Callable, Sequence

from .catalog import (
    ARABIA_RING_INNER_TILES, ARABIA_RING_OUTER_TILES, ARABIA_SECTOR_COUNT, ARENA_WALL_THICKNESS_TILES,
    BERRY_IDS, BOAR_IDS, CHICKEN_IDS, COW7_IDS, DEEP_FISH_IDS, DEER_IDS, GATE_CENTER_IDS, GATE_POST_IDS,
    GOLD_IDS, LIVESTOCK_IDS, MAP_SPECS, PREDATOR_IDS, RELIC_IDS, SHEEP8_IDS, SHORE_FISH_IDS, STONE_IDS,
    STONE_WALL_IDS, TC_OBJECT_ID, VILLAGER_IDS, WATER_ONLY_TERRAINS,
)
from .grid import (
    DIRS_4, SpatialGrid, _connected_components, _neighbors, analyze_black_forest_topology, assign_ring_roles,
    box_edge_distance, build_spatial_grid, clamp_tile, dijkstra_8dir_no_squeeze, dijkstra_from_box, dock_box,
    obj_tile_box, tc_box, tile_box, walkable_distance_to_box, walkable_distance_to_cells,
)
from .parser import ParsedReplay, ReplayObject, ReplaySkipError


def cluster_points(objs: Sequence[ReplayObject], radius: float = 2.5) -> list[list[ReplayObject]]:
    """Group objects of the same type within Euclidean radius into spatial clusters."""
    n, r2 = len(objs), radius * radius
    visited = [False] * n
    clusters: list[list[ReplayObject]] = []
    for i in range(n):
        if visited[i]:
            continue
        visited[i] = True
        q, comp = deque([i]), [objs[i]]
        while q:
            u = q.popleft()
            ux, uy = objs[u].x, objs[u].y
            for v in range(n):
                if not visited[v] and (objs[v].x - ux) ** 2 + (objs[v].y - uy) ** 2 <= r2:
                    visited[v] = True
                    q.append(v)
                    comp.append(objs[v])
        clusters.append(comp)
    return clusters


def _cluster_cells(cluster: Sequence[ReplayObject], w: int, h: int) -> list[tuple[int, int]]:
    return [clamp_tile(o.x, o.y, w, h) for o in cluster]


def _cluster_centroid(cluster: Sequence[ReplayObject]) -> tuple[float, float]:
    n = len(cluster)
    return sum(o.x for o in cluster) / n, sum(o.y for o in cluster) / n


def _unit_vec(ax: float, ay: float, bx: float, by: float) -> tuple[float, float]:
    dx, dy = bx - ax, by - ay
    norm = math.hypot(dx, dy)
    return (1.0, 0.0) if norm < 1e-9 else (dx / norm, dy / norm)


def _classify_exposure(tx: float, ty: float, gx: float, gy: float, ux: float, uy: float) -> tuple[str, float, float]:
    vx, vy = gx - tx, gy - ty
    vnorm = math.hypot(vx, vy)
    proj = vx * ux + vy * uy
    cos_t = proj / vnorm if vnorm > 1e-9 else 0.0
    sector = "forward" if cos_t > 0.5 else ("back" if cos_t < -0.5 else "side")
    return sector, proj, cos_t


def _min_edge_tiles(cells_a: Sequence[tuple[int, int]], cells_b: Sequence[tuple[int, int]]) -> float:
    return min(box_edge_distance(tile_box(*a), tile_box(*b)) for a in cells_a for b in cells_b)


def _min_dmap_adj(dmap: Sequence[float], tiles: Sequence[tuple[int, int]], w: int, h: int) -> float | None:
    best = min(
        (dmap[nidx] + 0.5 for gx, gy in tiles for _, _, nidx in _neighbors(gx, gy, w, h, DIRS_4) if dmap[nidx] < math.inf),
        default=math.inf,
    )
    return None if best == math.inf else best


def _reference_opponent(pid: int, roles: dict[int, dict[str, object]], tc_pos: dict[int, tuple[float, float]]) -> int:
    my_team, my_role, my_side = roles[pid]["team"], roles[pid]["role"], roles[pid]["side"]
    enemies = [q for q, info in roles.items() if info["team"] != my_team]
    if len(enemies) == 1:
        return enemies[0]
    same = [q for q in enemies if roles[q]["role"] == my_role and roles[q]["side"] == my_side]
    if same:
        return same[0]
    pool = [q for q in enemies if roles[q]["role"] == "pocket"] if my_role == "pocket" else []
    return min(pool or enemies, key=lambda q: math.hypot(tc_pos[pid][0] - tc_pos[q][0], tc_pos[pid][1] - tc_pos[q][1]))


def _extract_elevation_for_player(
    grid: SpatialGrid, tx: float, ty: float, main_gold: Sequence[ReplayObject] | None, ux: float, uy: float,
) -> dict[str, Any]:
    w, h, elevs = grid.w, grid.h, grid.elevations
    gx0, gy0 = clamp_tile(tx, ty, w, h)
    tc_elev = elevs[gy0 * w + gx0]
    land_tiles = slope_tiles = 0
    max_local_elev = tc_elev
    for y in range(max(0, gy0 - 15), min(h - 1, gy0 + 15) + 1):
        dy2, row = (y + 0.5 - ty) ** 2, y * w
        for x in range(max(0, gx0 - 15), min(w - 1, gx0 + 15) + 1):
            if (x + 0.5 - tx) ** 2 + dy2 > 225.0:
                continue
            idx = row + x
            if grid.terrains[idx] in WATER_ONLY_TERRAINS:
                continue
            land_tiles += 1
            slope_tiles += int(bool(grid.slope_mask[idx]))
            if elevs[idx] > max_local_elev:
                max_local_elev = elevs[idx]

    contrast: str | None = None
    if main_gold:
        cx, cy = _cluster_centroid(main_gold)
        gold_e = sum(elevs[clamp_tile(o.x, o.y, w, h)[1] * w + clamp_tile(o.x, o.y, w, h)[0]] for o in main_gold) / len(main_gold)
        ring_sum, ring_cnt, enemy_max = 0.0, 0, -999
        for y in range(max(0, int(cy) - 6), min(h - 1, int(cy) + 6) + 1):
            for x in range(max(0, int(cx) - 6), min(w - 1, int(cx) + 6) + 1):
                dx, dy = (x + 0.5) - cx, (y + 0.5) - cy
                if dx * dx + dy * dy > 36.0 or grid.terrains[y * w + x] in WATER_ONLY_TERRAINS:
                    continue
                e_val = elevs[y * w + x]
                ring_sum += e_val
                ring_cnt += 1
                if dx * ux + dy * uy > 0 and e_val > enemy_max:
                    enemy_max = e_val
        ring_mean = ring_sum / ring_cnt if ring_cnt > 0 else gold_e
        contrast = "lower" if enemy_max >= round(gold_e) + 1 else ("higher" if gold_e > ring_mean + 0.25 else "flat")

    return {
        "base15SlopeRatio": (slope_tiles / land_tiles) if land_tiles > 0 else 0.0,
        "mainGoldContrast": contrast,
        "tcLocalMaxDeficit": float(max(0, max_local_elev - tc_elev)),
    }


def _midfield_elevation_range(grid: SpatialGrid) -> float:
    w, h = grid.w, grid.h
    cx, cy, r = w / 2.0, h / 2.0, 0.30 * w
    r2 = r * r
    vals = [
        grid.elevations[y * w + x]
        for y in range(max(0, int(cy - r)), min(h, int(cy + r) + 1))
        for x in range(max(0, int(cx - r)), min(w, int(cx + r) + 1))
        if (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2 and grid.terrains[y * w + x] not in WATER_ONLY_TERRAINS
    ]
    return float(max(vals) - min(vals)) if vals else 0.0


def _build_team_route_pairs(roles: dict[int, dict[str, object]], match_size: str, suffix: str) -> list[tuple[str, str, str, str, int, int]]:
    pairs: list[tuple[str, str, str, str, int, int]] = []
    pids = sorted(roles.keys())
    if match_size == "1v1":
        return [
            (f"solo_to_enemy_{suffix}", "solo", "solo", "direct_enemy", pids[0], pids[1]),
            (f"solo_to_enemy_{suffix}", "solo", "solo", "direct_enemy", pids[1], pids[0]),
        ]
    for p in pids:
        rp, tp, sp = str(roles[p]["role"]), int(roles[p]["team"]), str(roles[p]["side"])
        allies = [q for q in pids if q != p and roles[q]["team"] == tp]
        enemies = [q for q in pids if roles[q]["team"] != tp]
        same_side = "side_a" if match_size == "3v3" else sp
        if rp == "flank":
            for q in enemies:
                if roles[q]["role"] == "flank":
                    is_direct = roles[q]["side"] == sp
                    pairs.append((f"flank_to_{'direct' if is_direct else 'cross'}_enemy_{suffix}", "flank", "flank", "direct_enemy" if is_direct else "cross_enemy", p, q))
            for q in allies:
                if roles[q]["role"] == "flank":
                    pairs.append((f"flank_to_ally_flank_{suffix}", "flank", "flank", "ally_opposite_side", p, q))
                elif roles[q]["role"] == "pocket" and (match_size == "3v3" or roles[q]["side"] == sp):
                    pairs.append((f"flank_to_ally_pocket_{suffix}", "flank", "pocket", "ally_adjacent", p, q))
        elif rp == "pocket":
            for q in allies:
                if roles[q]["role"] == "flank":
                    same = roles[q]["side"] == same_side
                    pairs.append((f"pocket_to_ally_{'same' if same else 'opposite'}_flank_{suffix}", "pocket", "flank", "ally_same_side" if same else "ally_opposite_side", p, q))
                elif roles[q]["role"] == "pocket" and match_size == "4v4":
                    pairs.append((f"pocket_to_ally_pocket_{suffix}", "pocket", "pocket", "ally_adjacent", p, q))
            for q in enemies:
                if roles[q]["role"] == "pocket" and (match_size == "3v3" or roles[q]["side"] == sp):
                    pairs.append((f"pocket_to_direct_enemy_pocket_{suffix}", "pocket", "pocket", "direct_enemy", p, q))
                elif roles[q]["role"] == "flank":
                    same = roles[q]["side"] == same_side
                    pairs.append((f"pocket_to_{'same' if same else 'opposite'}_enemy_flank_{suffix}", "pocket", "flank", "direct_enemy" if same else "cross_enemy", p, q))
    return pairs


def _record_route(
    routes: dict[str, dict[str, Any]], route_id: str, from_role: str, to_role: str,
    relation_kind: str, endpoint_kind: str, straight: float | None, walkable: float | None,
) -> None:
    if straight is None and walkable is None:
        return
    slot = routes.setdefault(
        route_id,
        {"fromRole": from_role, "toRole": to_role, "relationKind": relation_kind, "endpointKind": endpoint_kind, "straight": [], "walkable": [], "detour": []},
    )
    if straight is not None:
        slot["straight"].append(straight)
    if walkable is not None:
        slot["walkable"].append(walkable)
    if straight is not None and walkable is not None and straight >= 0.01:
        slot["detour"].append(max(1.0, walkable / straight))


def _record_relic_endpoints(
    routes: dict[str, dict[str, Any]], f_role: str, rdists: list[tuple[float, float | None]],
) -> None:
    rdists.sort(key=lambda item: item[1] if item[1] is not None else item[0])
    _record_route(routes, f"{f_role}_to_relic_nearest", f_role, "relic", "relic", "relic", rdists[0][0], rdists[0][1])
    _record_route(routes, f"{f_role}_to_relic_farthest", f_role, "relic", "relic", "relic", rdists[-1][0], rdists[-1][1])


def _arena_interior_flood(grid: SpatialGrid, tx: float, ty: float, other_tcs: Sequence[tuple[float, float]]) -> set[int] | None:
    w, h = grid.w, grid.h
    blocked = bytearray(1 if (grid.wall_mask[i] or grid.gate_mask[i] or grid.effective_wood_mask[i] or grid.cliff_mask[i]) else 0 for i in range(w * h))
    sx, sy = clamp_tile(tx, ty, w, h)
    start = sy * w + sx
    visited = bytearray(w * h)
    visited[start] = 1
    q, interior = deque([start]), {start}
    other_cells = {clamp_tile(ox, oy, w, h) for ox, oy in other_tcs}
    max_area = int(0.45 * w * h)
    while q:
        u = q.popleft()
        if (u % w, u // w) in other_cells:
            return None
        for _, _, v in _neighbors(u % w, u // w, w, h, DIRS_4):
            if not visited[v] and not blocked[v]:
                visited[v] = 1
                interior.add(v)
                if len(interior) > max_area:
                    return None
                q.append(v)
    return interior


def _gaia(objects: Sequence[ReplayObject], ids: frozenset[int] | set[int]) -> list[ReplayObject]:
    return [o for o in objects if o.player_id == 0 and o.object_id in ids]


def extract_match_features(replay: ParsedReplay, map_id: str, match_size: str) -> dict[str, Any]:
    """Extract complete per-match physical measurements for a validated DE 188329 replay."""
    if map_id == "nomad":
        return _extract_nomad_match(replay, match_size)

    grid = build_spatial_grid(replay, arena_gates_passable=(map_id == "arena"))
    w, h = grid.w, grid.h

    tc_pos: dict[int, tuple[float, float]] = {}
    for obj in replay.objects:
        if obj.player_id > 0 and obj.object_id == TC_OBJECT_ID and obj.player_id not in tc_pos:
            tc_pos[obj.player_id] = (obj.x, obj.y)
    if len(tc_pos) != len(replay.players):
        raise ReplaySkipError("non_standard_settings", f"found {len(tc_pos)} TCs for {len(replay.players)} players")

    roles = assign_ring_roles(
        [(pl.player_id, pl.team_group, *tc_pos[pl.player_id]) for pl in replay.players],
        w, h, MAP_SPECS[map_id].spawn_layout_kind,
    )

    golds, stones, berries = _gaia(replay.objects, GOLD_IDS), _gaia(replay.objects, STONE_IDS), _gaia(replay.objects, BERRY_IDS)
    boars, deers, chickens = _gaia(replay.objects, BOAR_IDS), _gaia(replay.objects, DEER_IDS), _gaia(replay.objects, CHICKEN_IDS)
    relics, predators, shore_fish = _gaia(replay.objects, RELIC_IDS), _gaia(replay.objects, PREDATOR_IDS), _gaia(replay.objects, SHORE_FISH_IDS)
    livestock_all = [o for o in replay.objects if o.object_id in LIVESTOCK_IDS]

    tc_dists = {pid: dijkstra_from_box(grid.land_passable, w, h, tc_box(tx, ty)) for pid, (tx, ty) in tc_pos.items()}
    nearest_pid = lambda cx, cy: min(tc_pos.keys(), key=lambda p: (tc_pos[p][0] - cx) ** 2 + (tc_pos[p][1] - cy) ** 2)

    def partition_clusters(objs: Sequence[ReplayObject]) -> dict[int, list[list[ReplayObject]]]:
        by_p: dict[int, list[list[ReplayObject]]] = {p: [] for p in tc_pos}
        for cl in cluster_points(objs):
            by_p[nearest_pid(*_cluster_centroid(cl))].append(cl)
        return by_p

    gold_by_p, stone_by_p, berry_by_p = partition_clusters(golds), partition_clusters(stones), partition_clusters(berries)
    per_player_common: list[dict[str, Any]] = []
    routes: dict[str, dict[str, Any]] = {}
    main_gold_by_p: dict[int, list[ReplayObject] | None] = {}
    sec_gold_by_p: dict[int, list[ReplayObject] | None] = {}
    third_gold_by_p: dict[int, list[ReplayObject] | None] = {}
    main_stone_by_p: dict[int, list[ReplayObject] | None] = {}
    sec_stone_by_p: dict[int, list[ReplayObject] | None] = {}
    ref_axis_by_p: dict[int, tuple[float, float]] = {}
    wood_cells_list = [[(idx % w, idx // w) for idx in comp] for comp in grid.wood_components]

    for pl in replay.players:
        pid = pl.player_id
        role = str(roles[pid]["role"])
        tx, ty = tc_pos[pid]
        tbox, dmap = tc_box(tx, ty), tc_dists[pid]
        ux, uy = _unit_vec(tx, ty, *tc_pos[_reference_opponent(pid, roles, tc_pos)])
        ref_axis_by_p[pid] = (ux, uy)
        site_dists: dict[str, tuple[float | None, float | None]] = {}

        w_ranked = []
        for cells in wood_cells_list:
            if min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in cells) <= 45.0:
                s_d, w_d = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, cells)
                if s_d is not None:
                    w_ranked.append((s_d, w_d))
        w_ranked.sort(key=lambda item: item[0])
        for idx_w, key_w in ((0, "woodFirst"), (1, "woodSecond")):
            if len(w_ranked) > idx_w:
                site_dists[key_w] = w_ranked[idx_w]

        if berry_by_p[pid]:
            b_near = min(berry_by_p[pid], key=lambda cl: box_edge_distance(tbox, obj_tile_box(*_cluster_centroid(cl))))
            site_dists["berries"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(b_near, w, h))

        for key_o, objs, rad in (("boar", boars, 28.0), ("deer", deers, 32.0), ("chicken", chickens, 32.0)):
            near = [o for o in objs if math.hypot(o.x - tx, o.y - ty) <= rad and nearest_pid(o.x, o.y) == pid]
            if near:
                site_dists[key_o] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(near, w, h))

        p_herd = [o for o in livestock_all if math.hypot(o.x - tx, o.y - ty) <= 25.0 and (o.player_id == pid or nearest_pid(o.x, o.y) == pid)]
        cow_cnt, sheep_cnt = sum(1 for o in p_herd if o.object_id in COW7_IDS), sum(1 for o in p_herd if o.object_id in SHEEP8_IDS)
        herd_kind = "cow7" if cow_cnt > sheep_cnt else ("sheep8" if sheep_cnt > 0 else None)

        cluster_min_dist = lambda cl: min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in _cluster_cells(cl, w, h))
        g_list = sorted(gold_by_p[pid], key=cluster_min_dist)
        big_g = [cl for cl in g_list if len(cl) >= 6 and cluster_min_dist(cl) <= 28.0]
        main_g = big_g[0] if big_g else (g_list[0] if g_list else None)
        rest_g = [cl for cl in g_list if cl is not main_g]
        sec_g, third_g = (rest_g[0] if len(rest_g) >= 1 else None), (rest_g[1] if len(rest_g) >= 2 else None)
        main_gold_by_p[pid], sec_gold_by_p[pid], third_gold_by_p[pid] = main_g, sec_g, third_g

        for key_g, cl in (("mainGold", main_g), ("secondaryGold", sec_g), ("thirdGold", third_g)):
            if cl:
                site_dists[key_g] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(cl, w, h))
        if main_g and sec_g:
            mg_cells, sg_cells = _cluster_cells(main_g, w, h), _cluster_cells(sec_g, w, h)
            s_ms = _min_edge_tiles(mg_cells, sg_cells)
            mg_seeds = [(nidx, 0.5) for gx, gy in mg_cells for _, _, nidx in _neighbors(gx, gy, w, h, DIRS_4) if grid.land_passable[nidx]]
            w_ms = None
            if mg_seeds:
                best_w = _min_dmap_adj(dijkstra_8dir_no_squeeze(grid.land_passable, w, h, mg_seeds), sg_cells, w, h)
                if best_w is not None:
                    w_ms = max(s_ms, best_w)
            site_dists["mainGoldToSecondaryGold"] = (s_ms, w_ms)

        s_list = sorted(stone_by_p[pid], key=cluster_min_dist)
        main_s, sec_s = (s_list[0] if len(s_list) >= 1 else None), (s_list[1] if len(s_list) >= 2 else None)
        main_stone_by_p[pid], sec_stone_by_p[pid] = main_s, sec_s
        for key_s, cl in (("mainStone", main_s), ("secondaryStone", sec_s)):
            if cl:
                site_dists[key_s] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(cl, w, h))

        gold_exp: dict[str, Any] | None = None
        if main_g:
            mgx, mgy = _cluster_centroid(main_g)
            sec3, proj, _ = _classify_exposure(tx, ty, mgx, mgy, ux, uy)
            away_back = (_classify_exposure(tx, ty, mgx, mgy, *_unit_vec(tx, ty, w / 2.0, h / 2.0))[0] == "back") if role == "pocket" else None
            dual_fwd = (sec3 == "forward" and _classify_exposure(tx, ty, *_cluster_centroid(sec_g), ux, uy)[0] == "forward") if sec_g else None
            stone_sec = _classify_exposure(tx, ty, *_cluster_centroid(main_s), ux, uy)[0] if main_s else None
            gold_exp = {"sector": sec3, "legacyForward": proj > 0.0, "axialProj": proj, "awayFromCenterBack": away_back, "dualForward": dual_fwd, "mainStoneSector": stone_sec}

        per_player_common.append({
            "playerId": pid, "role": role, "siteDistances": site_dists, "herdKind": herd_kind,
            "hasDeer": "deer" in site_dists, "hasChicken": "chicken" in site_dists,
            "goldExposure": gold_exp, "elevation": _extract_elevation_for_player(grid, tx, ty, main_g, ux, uy),
        })

    map_specific: dict[str, Any] = {}
    summary_metrics: dict[str, float | int] = {}
    if map_id == "arena":
        map_specific["arena"] = _extract_arena_details(
            replay, grid, tc_pos, roles, ref_axis_by_p,
            main_gold_by_p, sec_gold_by_p, third_gold_by_p, main_stone_by_p, sec_stone_by_p, relics, match_size, routes,
        )
        primary_key = "solo_to_enemy_gate" if match_size == "1v1" else "flank_to_direct_enemy_gate"
    elif map_id == "arabia":
        _fill_tc_and_relic_routes(grid, tc_pos, tc_dists, roles, relics, match_size, "tc", "tc_edge", routes)
        map_specific["arabia"] = _extract_arabia_details(grid, tc_pos, roles, ref_axis_by_p, per_player_common)
        primary_key = "solo_to_enemy_tc" if match_size == "1v1" else "flank_to_direct_enemy_tc"
    elif map_id == "black-forest":
        _fill_tc_and_relic_routes(grid, tc_pos, tc_dists, roles, relics, match_size, "choke", "choke_corridor", routes)
        bf_det = _extract_black_forest_details(grid, tc_pos, roles, boars, predators, shore_fish, routes, match_size)
        map_specific["blackForest"] = bf_det
        primary_key = "solo_to_enemy_choke" if match_size == "1v1" else "flank_to_direct_enemy_choke"
        if bf_det.get("valid"):
            if bf_det.get("channelCounts"):
                summary_metrics["chokeCount"] = int(round(sum(bf_det["channelCounts"]) / len(bf_det["channelCounts"])))
            if bf_det.get("mainChokeWidths"):
                summary_metrics["mainChokeWidthTiles"] = round(sum(bf_det["mainChokeWidths"]) / len(bf_det["mainChokeWidths"]), 2)
    else:
        primary_key = ""

    if primary_key and primary_key in routes:
        r_data = routes[primary_key]
        if r_data["walkable"]:
            summary_metrics["primaryRouteWalkableTiles"] = round(sum(r_data["walkable"]) / len(r_data["walkable"]), 2)
        if r_data["straight"]:
            summary_metrics["primaryRouteStraightTiles"] = round(sum(r_data["straight"]) / len(r_data["straight"]), 2)
        if r_data["detour"]:
            summary_metrics["detourRatio"] = round(max(1.0, sum(r_data["detour"]) / len(r_data["detour"])), 3)

    return {
        "players": per_player_common, "midfieldMaxElevationRange": _midfield_elevation_range(grid),
        "spatialRoutes": routes, "mapSpecific": map_specific, "summaryMetrics": summary_metrics,
        "revealMap": "explored" if replay.reveal_map_id == 1 else "normal",
    }


def _fill_tc_and_relic_routes(
    grid: SpatialGrid, tc_pos: dict[int, tuple[float, float]], tc_dists: dict[int, list[float]],
    roles: dict[int, dict[str, object]], relics: Sequence[ReplayObject], match_size: str,
    suffix: str, endpoint_kind: str, routes: dict[str, dict[str, Any]],
) -> None:
    w, h = grid.w, grid.h
    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, suffix):
        s_box, d_box = tc_box(*tc_pos[p_src]), tc_box(*tc_pos[p_dst])
        _record_route(routes, rid, f_role, t_role, rel_kind, endpoint_kind, box_edge_distance(s_box, d_box), walkable_distance_to_box(tc_dists[p_src], grid.land_passable, w, h, s_box, d_box))
    if relics:
        for pid, (tx, ty) in tc_pos.items():
            s_box, dmap = tc_box(tx, ty), tc_dists[pid]
            rdists = [(box_edge_distance(s_box, obj_tile_box(r.x, r.y)), walkable_distance_to_box(dmap, grid.land_passable, w, h, s_box, obj_tile_box(r.x, r.y))) for r in relics]
            _record_relic_endpoints(routes, str(roles[pid]["role"]), rdists)


def _extract_arena_details(
    replay: ParsedReplay, grid: SpatialGrid, tc_pos: dict[int, tuple[float, float]], roles: dict[int, dict[str, object]],
    ref_axis_by_p: dict[int, tuple[float, float]], main_gold_by_p: dict[int, list[ReplayObject] | None],
    sec_gold_by_p: dict[int, list[ReplayObject] | None], third_gold_by_p: dict[int, list[ReplayObject] | None],
    main_stone_by_p: dict[int, list[ReplayObject] | None], sec_stone_by_p: dict[int, list[ReplayObject] | None],
    relics: Sequence[ReplayObject], match_size: str, routes: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    w, h = grid.w, grid.h
    walls_by_p: dict[int, list[tuple[int, int]]] = {p: [] for p in tc_pos}
    gates_by_p: dict[int, list[tuple[int, int]]] = {p: [] for p in tc_pos}
    for obj in replay.objects:
        if obj.player_id not in tc_pos:
            continue
        tile = clamp_tile(obj.x, obj.y, w, h)
        if obj.object_id in STONE_WALL_IDS or obj.object_id in GATE_POST_IDS:
            walls_by_p[obj.player_id].append(tile)
        elif obj.object_id in GATE_CENTER_IDS:
            walls_by_p[obj.player_id].append(tile)
            gates_by_p[obj.player_id].append(tile)

    gate_ext_cells: dict[int, list[tuple[int, int]]] = {}
    gate_dmaps: dict[int, list[float]] = {}
    wall_leaks = 0
    spawn_records: list[dict[str, Any]] = []

    for pid, (tx, ty) in tc_pos.items():
        interior = _arena_interior_flood(grid, tx, ty, [pos for q, pos in tc_pos.items() if q != pid])
        ext_cells = [
            (nx, ny)
            for gx, gy in gates_by_p[pid]
            for nx, ny, nidx in _neighbors(gx, gy, w, h, DIRS_4)
            if grid.land_passable[nidx] and (interior is None or nidx not in interior)
        ] or list(gates_by_p[pid])
        gate_ext_cells[pid] = ext_cells
        if ext_cells:
            gate_dmaps[pid] = dijkstra_8dir_no_squeeze(grid.land_passable, w, h, [(y * w + x, 0.5) for x, y in ext_cells])
        if interior is None:
            wall_leaks += 1
            continue

        ux, uy = ref_axis_by_p[pid]
        all_walls = walls_by_p[pid]
        ox, oy = tc_pos[_reference_opponent(pid, roles, tc_pos)]
        if gates_by_p[pid]:
            fg = min(gates_by_p[pid], key=lambda g: (g[0] - ox) ** 2 + (g[1] - oy) ** 2)
            enemy_gate_walls = [wt for wt in all_walls if math.hypot(wt[0] - fg[0], wt[1] - fg[1]) <= 5.0]
        else:
            enemy_gate_walls = all_walls

        dist_to = lambda cl, tiles: (_min_edge_tiles(_cluster_cells(cl, w, h), tiles) if cl and tiles else None)
        min_wall_ext = lambda cl, tiles: (d + ARENA_WALL_THICKNESS_TILES if (d := dist_to(cl, tiles)) is not None else None)
        is_spill = lambda cl: (any((gy * w + gx) not in interior for gx, gy in _cluster_cells(cl, w, h)) if cl else None)

        mg, sg, tg, ms, ss = main_gold_by_p[pid], sec_gold_by_p[pid], third_gold_by_p[pid], main_stone_by_p[pid], sec_stone_by_p[pid]
        is_front_gold = bool(mg and _classify_exposure(tx, ty, *_cluster_centroid(mg), ux, uy)[0] == "forward")

        inside_wood_comps = inside_tree_tiles = 0
        for comp in grid.wood_components:
            cnt = sum(1 for idx in comp if any(nidx in interior for _, _, nidx in _neighbors(idx % w, idx // w, w, h, DIRS_4)))
            if cnt:
                inside_wood_comps += 1
                inside_tree_tiles += cnt

        spawn_records.append({
            "role": str(roles[pid]["role"]), "isFrontGold": is_front_gold,
            "mgNearestWallExt": min_wall_ext(mg, all_walls), "mgEnemyGateWallExt": min_wall_ext(mg, enemy_gate_walls),
            "msNearestWallExt": min_wall_ext(ms, all_walls),
            "mainGoldSpillover": is_spill(mg), "secGoldSpillover": is_spill(sg), "mainStoneSpillover": is_spill(ms),
            "outsideThirdGoldToWallExt": dist_to(tg, all_walls) if is_spill(tg) else None,
            "outsideThirdGoldToOwnGate": dist_to(tg, gates_by_p[pid]) if is_spill(tg) else None,
            "outsideSecStoneToWallExt": dist_to(ss, all_walls) if is_spill(ss) else None,
            "outsideSecStoneToOwnGate": dist_to(ss, gates_by_p[pid]) if is_spill(ss) else None,
            "insideWoodlineCount": float(inside_wood_comps), "insideTreeTiles": float(inside_tree_tiles),
        })

    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, "wall"):
        if gates_by_p[p_src] and walls_by_p[p_dst]:
            st = _min_edge_tiles(gates_by_p[p_src], walls_by_p[p_dst])
            best = _min_dmap_adj(gate_dmaps[p_src], walls_by_p[p_dst], w, h) if p_src in gate_dmaps else None
            _record_route(routes, rid, f_role, t_role, rel_kind, "wall_or_gate", st, max(st, best) if best is not None else None)

    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, "gate"):
        if gates_by_p[p_src] and gates_by_p[p_dst]:
            st = _min_edge_tiles(gates_by_p[p_src], gates_by_p[p_dst])
            vals = [gate_dmaps[p_src][y * w + x] + 0.5 for x, y in gate_ext_cells.get(p_dst, ()) if p_src in gate_dmaps and gate_dmaps[p_src][y * w + x] < math.inf]
            _record_route(routes, rid, f_role, t_role, rel_kind, "gate_only", st, max(st, min(vals)) if vals else None)

    relic_split_1v1: str | None = None
    if relics:
        def gate_relic_dist(pid: int, rel: ReplayObject) -> tuple[float, float | None]:
            rb = obj_tile_box(rel.x, rel.y)
            ng = tile_box(*min(gates_by_p[pid], key=lambda g: box_edge_distance(tile_box(*g), rb)))
            st = box_edge_distance(ng, rb)
            wk = walkable_distance_to_box(gate_dmaps[pid], grid.land_passable, w, h, ng, rb) if pid in gate_dmaps else None
            return st, (max(st, wk) if wk is not None else None)

        for pid in tc_pos:
            if gates_by_p[pid]:
                _record_relic_endpoints(routes, str(roles[pid]["role"]), [gate_relic_dist(pid, rel) for rel in relics])

        if match_size == "1v1" and len(relics) == 5:
            p1, p2 = sorted(tc_pos.keys())
            if p1 in gate_dmaps and p2 in gate_dmaps and gates_by_p[p1] and gates_by_p[p2]:
                c1 = 0
                for rel in relics:
                    s1, wk1 = gate_relic_dist(p1, rel)
                    s2, wk2 = gate_relic_dist(p2, rel)
                    w1, w2 = (wk1 if wk1 is not None else s1), (wk2 if wk2 is not None else s2)
                    if (w1 < w2 - 1e-6) or (abs(w1 - w2) < 1e-6 and s1 <= s2 + 1e-6):
                        c1 += 1
                hi = max(c1, 5 - c1)
                relic_split_1v1 = "5:0" if hi == 5 else ("4:1" if hi == 4 else "3:2")

    return {"wallLeaks": wall_leaks, "spawns": spawn_records, "relicSplit1v1": relic_split_1v1}


def _extract_arabia_details(
    grid: SpatialGrid, tc_pos: dict[int, tuple[float, float]], roles: dict[int, dict[str, object]],
    ref_axis_by_p: dict[int, tuple[float, float]], per_player_common: Sequence[dict[str, Any]],
) -> dict[str, Any]:
    w, h = grid.w, grid.h
    r_in2, r_out2, sec_step = ARABIA_RING_INNER_TILES ** 2, ARABIA_RING_OUTER_TILES ** 2, (2.0 * math.pi) / ARABIA_SECTOR_COUNT
    common_by_pid = {p["playerId"]: p for p in per_player_common}
    spawns: list[dict[str, Any]] = []

    for pid, (tx, ty) in tc_pos.items():
        blocked = [False] * ARABIA_SECTOR_COUNT
        for y in range(max(0, int(ty - ARABIA_RING_OUTER_TILES) - 1), min(h - 1, int(ty + ARABIA_RING_OUTER_TILES) + 1) + 1):
            dy, row = (y + 0.5) - ty, y * w
            for x in range(max(0, int(tx - ARABIA_RING_OUTER_TILES) - 1), min(w - 1, int(tx + ARABIA_RING_OUTER_TILES) + 1) + 1):
                dx = (x + 0.5) - tx
                if r_in2 <= dx * dx + dy * dy <= r_out2 and (grid.effective_wood_mask[row + x] or grid.cliff_mask[row + x]):
                    blocked[min(ARABIA_SECTOR_COUNT - 1, int((math.atan2(dy, dx) % (2.0 * math.pi)) / sec_step))] = True

        if all(blocked):
            max_open = 0
        elif not any(blocked):
            max_open = ARABIA_SECTOR_COUNT
        else:
            cur = best = 0
            for flag in blocked + blocked:
                cur = 0 if flag else cur + 1
                if cur > best:
                    best = cur
            max_open = min(ARABIA_SECTOR_COUNT, best)

        ux, uy = ref_axis_by_p[pid]
        has_back_wood = has_base_cliff = False
        for y in range(max(0, int(ty) - 25), min(h - 1, int(ty) + 25) + 1):
            dy, row = (y + 0.5) - ty, y * w
            for x in range(max(0, int(tx) - 25), min(w - 1, int(tx) + 25) + 1):
                dx = (x + 0.5) - tx
                d2 = dx * dx + dy * dy
                if d2 > 625.0:
                    continue
                idx = row + x
                if not has_base_cliff and grid.cliff_mask[idx]:
                    has_base_cliff = True
                if not has_back_wood and grid.effective_wood_mask[idx] and d2 > 4.0 and (dx * ux + dy * uy) / math.sqrt(d2) < -0.5:
                    has_back_wood = True

        p_comm = common_by_pid[pid]
        sd = p_comm["siteDistances"]
        spawns.append({
            "role": str(roles[pid]["role"]),
            "blockedSectorRatio": sum(1 for b in blocked if b) / ARABIA_SECTOR_COUNT,
            "maxContiguousOpenArcDeg": float(max_open * (360.0 / ARABIA_SECTOR_COUNT)),
            "firstWoodlineTiles": sd["woodFirst"][0] if "woodFirst" in sd else None,
            "secondWoodlineTiles": sd["woodSecond"][0] if "woodSecond" in sd else None,
            "backWoodline": has_back_wood, "baseCliff": has_base_cliff,
            "hasDeer": bool(p_comm["hasDeer"]), "hasChicken": bool(p_comm["hasChicken"]),
            "deerDist": sd["deer"][0] if "deer" in sd else None,
            "chickenDist": sd["chicken"][0] if "chicken" in sd else None,
        })
    return {"spawns": spawns}


def _extract_black_forest_details(
    grid: SpatialGrid, tc_pos: dict[int, tuple[float, float]], roles: dict[int, dict[str, object]],
    boars: Sequence[ReplayObject], predators: Sequence[ReplayObject], shore_fish: Sequence[ReplayObject],
    routes: dict[str, dict[str, Any]], match_size: str,
) -> dict[str, Any]:
    topo = analyze_black_forest_topology(grid, tc_pos, roles)
    if not topo.valid:
        return {"valid": False, "skipReason": topo.skip_reason}

    w, h = grid.w, grid.h
    comp0, comp1 = topo.team_components
    channel_counts: list[float] = []
    extra_channel_flags: list[bool] = []
    main_widths: list[float] = []
    side_widths: list[float] = []
    all_widths: list[float] = []
    biases: list[float] = []
    has_center_breach = bool(topo.sector_bands.get("center"))

    for sec, bands in topo.sector_bands.items():
        if sec == "center":
            for b in bands:
                side_widths.append(float(b["width"]))
                all_widths.append(float(b["width"]))
            continue
        channel_counts.append(float(len(bands)))
        extra_channel_flags.append(len(bands) >= 2 or has_center_breach)
        for b in bands:
            bw = float(b["width"])
            all_widths.append(bw)
            if b["is_main"]:
                main_widths.append(bw)
                biases.append(float(b["bias"]))
            else:
                side_widths.append(bw)

    water_mask = bytearray(1 if grid.terrains[i] in WATER_ONLY_TERRAINS else 0 for i in range(w * h))
    pond_id = [-1] * (w * h)
    for pid_idx, comp in enumerate(_connected_components(water_mask, w, h, DIRS_4)):
        for c in comp:
            pond_id[c] = pid_idx

    fish_by_pond: dict[int, list[ReplayObject]] = {}
    orphan_fish: list[ReplayObject] = []
    for o in shore_fish:
        gx, gy = clamp_tile(o.x, o.y, w, h)
        found = pond_id[gy * w + gx]
        if found < 0:
            found = next(
                (pond_id[(gy + dy) * w + (gx + dx)] for dy in range(-2, 3) for dx in range(-2, 3) if 0 <= gx + dx < w and 0 <= gy + dy < h and pond_id[(gy + dy) * w + (gx + dx)] >= 0),
                -1,
            )
        (fish_by_pond.setdefault(found, []) if found >= 0 else orphan_fish).append(o)
    fish_clusters = list(fish_by_pond.values()) + cluster_points(orphan_fish, radius=8.0)

    home_pond_flags: list[bool] = []
    shore_fish_per_pond: list[float] = []
    reg_boars: list[float] = []
    extra_boars: list[float] = []
    for pid, (tx, ty) in tc_pos.items():
        my_comp = comp0 if roles[pid]["team"] == 0 else comp1
        has_pond = False
        for fcl in fish_clusters:
            fx, fy = _cluster_centroid(fcl)
            if math.hypot(fx - tx, fy - ty) > 28.0:
                continue
            if any(
                (gy + dy) * w + (gx + dx) in my_comp
                for o in fcl for gx, gy in (clamp_tile(o.x, o.y, w, h),)
                for dy in range(-2, 3) for dx in range(-2, 3) if 0 <= gx + dx < w and 0 <= gy + dy < h
            ):
                has_pond = True
                shore_fish_per_pond.append(float(len(fcl)))
        home_pond_flags.append(has_pond)

        p_boar_cnt = sum(
            1 for o in boars
            if math.hypot(o.x - tx, o.y - ty) <= 45.0
            and (clamp_tile(o.x, o.y, w, h)[1] * w + clamp_tile(o.x, o.y, w, h)[0]) in my_comp
            and min(tc_pos.keys(), key=lambda q: (tc_pos[q][0] - o.x) ** 2 + (tc_pos[q][1] - o.y) ** 2) == pid
        )
        reg_boars.append(float(min(2, p_boar_cnt)))
        extra_boars.append(float(max(0, p_boar_cnt - 2)))

    corridor_xy = [(c % w, c // w) for c in (topo.main_corridor_path_cells | topo.blocked_cut_cells)]
    wolf_cnt = sum(1 for pred in predators if any((pred.x - (kx + 0.5)) ** 2 + (pred.y - (ky + 0.5)) ** 2 <= 36.0 for kx, ky in corridor_xy))
    primary_key = "solo_to_enemy_choke" if match_size == "1v1" else "flank_to_direct_enemy_choke"
    return {
        "valid": True, "channelCounts": channel_counts, "extraChannelFlags": extra_channel_flags,
        "mainChokeWidths": main_widths, "sideChokeWidths": side_widths, "allChokeWidths": all_widths,
        "biases": biases, "detourRatios": list(routes.get(primary_key, {}).get("detour", [])),
        "thinForestWall": topo.thin_forest_wall_tiles, "homePondFlags": home_pond_flags,
        "shoreFishPerPond": shore_fish_per_pond, "regularBoars": reg_boars, "extraBoars": extra_boars,
        "corridorWolves": float(wolf_cnt), "allyFlankPocketConnected": topo.ally_flank_pocket_connected,
    }


def _extract_nomad_match(replay: ParsedReplay, match_size: str) -> dict[str, Any]:
    grid = build_spatial_grid(replay, arena_gates_passable=False)
    w, h = grid.w, grid.h
    n = w * h
    init_tcs = [o for o in replay.objects if o.player_id > 0 and o.object_id == TC_OBJECT_ID]
    if init_tcs:
        raise ReplaySkipError("non_standard_settings", f"nomad replay has {len(init_tcs)} initial TCs")

    land_comps = _connected_components(grid.land_passable, w, h, DIRS_4)
    best_comp = set(max(land_comps, key=len)) if land_comps else set()
    total_land = sum(len(c) for c in land_comps)
    sea_area_ratio = sum(1 for t in grid.terrains if t in WATER_ONLY_TERRAINS) / n
    coast_cells = [(idx % w, idx // w) for idx in range(n) if grid.coastline_mask[idx]]

    deep_fish, shore_fish = _gaia(replay.objects, DEEP_FISH_IDS), _gaia(replay.objects, SHORE_FISH_IDS)
    coast_water_seeds = list({(nidx, 0.5) for cx, cy in coast_cells for _, _, nidx in _neighbors(cx, cy, w, h, DIRS_4) if grid.water_passable[nidx]})
    coast_to_deep: list[float] = []
    if coast_water_seeds and deep_fish:
        cw_dmap = dijkstra_8dir_no_squeeze(grid.water_passable, w, h, coast_water_seeds)
        for df in deep_fish:
            gx, gy = clamp_tile(df.x, df.y, w, h)
            if cw_dmap[gy * w + gx] < math.inf:
                coast_to_deep.append(cw_dmap[gy * w + gx] + 0.5)

    p_cnt = float(len(replay.players))
    gold_objs, stone_objs = _gaia(replay.objects, GOLD_IDS), _gaia(replay.objects, STONE_IDS)
    wood_xy = [(idx % w, idx // w) for idx in range(n) if grid.effective_wood_mask[idx]]

    vils_by_p: dict[int, list[ReplayObject]] = {pl.player_id: [] for pl in replay.players}
    for obj in replay.objects:
        if obj.player_id in vils_by_p and obj.object_id in VILLAGER_IDS:
            vils_by_p[obj.player_id].append(obj)

    excluded_dropouts = excluded_non_three = off_island_vils = total_vils = 0
    valid_tc: dict[int, tuple[float, float]] = {}
    tc_dmaps: dict[int, list[float]] = {}
    player_team = {pl.player_id: pl.team_group for pl in replay.players}
    acc: dict[str, list[Any]] = {
        k: [] for k in (
            "vilMinEdges", "vilMidEdges", "vilMaxEdges", "vilCentroidD", "vilWalkMean", "vilWalkMax",
            "tcDropSecs", "tcVilQueueSecs", "abandonFlags", "tcCoastDists", "dockFlags", "dockSecs",
            "dockDf1", "dockDf2", "dockDf3", "r15GoldFlags", "r15StoneFlags", "r15WoodFlags", "r15SfishFlags",
            "r15GoldD", "r15StoneD", "r15WoodD", "r15SfishD",
        )
    }

    for pl in replay.players:
        pid = pl.player_id
        vils = vils_by_p[pid]
        total_vils += len(vils)
        off_island_vils += sum(1 for v in vils if (clamp_tile(v.x, v.y, w, h)[1] * w + clamp_tile(v.x, v.y, w, h)[0]) not in best_comp)
        act = replay.nomad_actions.get(pid)
        if act is None or act.early_dropout or act.tc_drop_x is None or act.tc_drop_y is None:
            excluded_dropouts += 1
            continue

        tx, ty = act.tc_drop_x, act.tc_drop_y
        valid_tc[pid] = (tx, ty)
        tbox = tc_box(tx, ty)
        dmap = dijkstra_from_box(grid.land_passable, w, h, tbox)
        tc_dmaps[pid] = dmap
        acc["tcDropSecs"].append(act.tc_drop_sec or 0.0)
        if act.first_vil_queue_sec is not None:
            acc["tcVilQueueSecs"].append(act.first_vil_queue_sec)
        acc["abandonFlags"].append(act.abandoned_rebuild)

        if len(vils) != 3:
            excluded_non_three += 1
        else:
            edges = sorted(math.hypot(vils[i].x - vils[j].x, vils[i].y - vils[j].y) for i in range(3) for j in range(i + 1, 3))
            acc["vilMinEdges"].append(edges[0])
            acc["vilMidEdges"].append(edges[1])
            acc["vilMaxEdges"].append(edges[2])
            cx_v, cy_v = sum(v.x for v in vils) / 3.0, sum(v.y for v in vils) / 3.0
            acc["vilCentroidD"].extend(math.hypot(v.x - cx_v, v.y - cy_v) for v in vils)
            walks = [wd for v in vils if (wd := walkable_distance_to_box(dmap, grid.land_passable, w, h, tbox, obj_tile_box(v.x, v.y))) is not None]
            if walks:
                acc["vilWalkMean"].append(sum(walks) / len(walks))
                acc["vilWalkMax"].append(max(walks))

        if coast_cells:
            acc["tcCoastDists"].append(min(box_edge_distance(tbox, tile_box(cx, cy)) for cx, cy in coast_cells))

        has_dock = act.first_dock_sec is not None and act.first_dock_x is not None and act.first_dock_y is not None
        acc["dockFlags"].append(has_dock)
        if has_dock:
            assert act.first_dock_sec is not None and act.first_dock_x is not None and act.first_dock_y is not None
            acc["dockSecs"].append(act.first_dock_sec)
            if deep_fish:
                db = dock_box(act.first_dock_x, act.first_dock_y)
                wdmap = dijkstra_from_box(grid.water_passable, w, h, db)
                df_dists = sorted(wd for df in deep_fish if (wd := walkable_distance_to_box(wdmap, grid.water_passable, w, h, db, obj_tile_box(df.x, df.y))) is not None)
                for idx_df, key_df in ((0, "dockDf1"), (1, "dockDf2"), (2, "dockDf3")):
                    if len(df_dists) > idx_df:
                        acc[key_df].append(df_dists[idx_df])

        r15_specs: tuple[tuple[str, str, list[float]], ...] = (
            ("r15GoldFlags", "r15GoldD", [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in gold_objs if math.hypot(o.x - tx, o.y - ty) <= 15.0]),
            ("r15StoneFlags", "r15StoneD", [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in stone_objs if math.hypot(o.x - tx, o.y - ty) <= 15.0]),
            ("r15WoodFlags", "r15WoodD", [box_edge_distance(tbox, tile_box(wx, wy)) for wx, wy in wood_xy if math.hypot(wx + 0.5 - tx, wy + 0.5 - ty) <= 15.0]),
            ("r15SfishFlags", "r15SfishD", [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in shore_fish if math.hypot(o.x - tx, o.y - ty) <= 15.0]),
        )
        for f_key, d_key, vals in r15_specs:
            acc[f_key].append(bool(vals))
            if vals:
                acc[d_key].append(min(vals))

    if not valid_tc:
        raise ReplaySkipError("nomad_early_dropout", "no valid TC drops within window")

    gold_cluster_cells = [(cl, _cluster_cells(cl, w, h)) for cl in cluster_points(gold_objs)]
    routes: dict[str, dict[str, Any]] = {}
    enemy_st, enemy_wk, ally_st, ally_wk = [], [], [], []
    player_u18: list[bool] = []
    player_u25: list[bool] = []
    per_player_elev: list[dict[str, Any]] = []

    for pid, (tx, ty) in valid_tc.items():
        tbox = tc_box(tx, ty)
        enemies = [q for q in valid_tc if player_team[q] != player_team[pid]]
        ux, uy = _unit_vec(tx, ty, w / 2.0, h / 2.0)
        if enemies:
            best_e = min(enemies, key=lambda q: box_edge_distance(tbox, tc_box(*valid_tc[q])))
            ux, uy = _unit_vec(tx, ty, *valid_tc[best_e])
            st = box_edge_distance(tbox, tc_box(*valid_tc[best_e]))
            wk = walkable_distance_to_box(tc_dmaps[pid], grid.land_passable, w, h, tbox, tc_box(*valid_tc[best_e]))
            enemy_st.append(st)
            if wk is not None:
                enemy_wk.append(wk)
            _record_route(routes, "solo_to_nearest_enemy_tc_drop", "solo", "solo", "direct_enemy", "tc_drop", st, wk)
            player_u18.append(st < 18.0)
            player_u25.append(st < 25.0)

        nearest_gold = min(gold_cluster_cells, key=lambda item: min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in item[1]))[0] if gold_cluster_cells else None
        per_player_elev.append({
            "playerId": pid, "role": "solo", "siteDistances": {}, "herdKind": None,
            "hasDeer": False, "hasChicken": False, "goldExposure": None,
            "elevation": _extract_elevation_for_player(grid, tx, ty, nearest_gold, ux, uy),
        })
        if match_size != "1v1":
            allies = [q for q in valid_tc if q != pid and player_team[q] == player_team[pid]]
            if allies:
                best_a = min(allies, key=lambda q: box_edge_distance(tbox, tc_box(*valid_tc[q])))
                st_a = box_edge_distance(tbox, tc_box(*valid_tc[best_a]))
                wk_a = walkable_distance_to_box(tc_dmaps[pid], grid.land_passable, w, h, tbox, tc_box(*valid_tc[best_a]))
                ally_st.append(st_a)
                if wk_a is not None:
                    ally_wk.append(wk_a)
                _record_route(routes, "solo_to_nearest_ally_tc_drop", "solo", "solo", "ally_adjacent", "tc_drop", st_a, wk_a)

    summary_metrics: dict[str, float | int] = {}
    if acc["tcDropSecs"]:
        s_sorted = sorted(acc["tcDropSecs"])
        summary_metrics["tcDropSecMedian"] = round(s_sorted[len(s_sorted) // 2], 2)
    if enemy_st:
        summary_metrics["nearestEnemyTcTiles"] = round(min(enemy_st), 2)
    if "solo_to_nearest_enemy_tc_drop" in routes:
        r_d = routes["solo_to_nearest_enemy_tc_drop"]
        if r_d["walkable"]:
            summary_metrics["primaryRouteWalkableTiles"] = round(sum(r_d["walkable"]) / len(r_d["walkable"]), 2)
        if r_d["straight"]:
            summary_metrics["primaryRouteStraightTiles"] = round(sum(r_d["straight"]) / len(r_d["straight"]), 2)

    return {
        "players": per_player_elev, "midfieldMaxElevationRange": _midfield_elevation_range(grid),
        "spatialRoutes": routes, "summaryMetrics": summary_metrics,
        "revealMap": "explored" if replay.reveal_map_id == 1 else "normal",
        "mapSpecific": {
            "nomad": {
                "excludedEarlyDropoutSpawns": excluded_dropouts, "excludedNonThreeVilSpawns": excluded_non_three,
                "offIslandVils": off_island_vils, "totalVils": total_vils,
                "mainIslandLandRatio": (len(best_comp) / total_land) if total_land > 0 else 0.0,
                "seaAreaRatio": sea_area_ratio, "coastlineTileCount": float(len(coast_cells)),
                "deepFishPerPlayer": len(deep_fish) / p_cnt, "shoreFishPerPlayer": len(shore_fish) / p_cnt,
                "usableLandTilesPerPlayer": total_land / p_cnt, "coastlineToDeepFish": coast_to_deep,
                "goldTilesPerPlayer": len(gold_objs) / p_cnt, "stoneTilesPerPlayer": len(stone_objs) / p_cnt,
                "relicCount": float(len(_gaia(replay.objects, RELIC_IDS))),
                "livestockPerPlayer": sum(1 for o in replay.objects if o.object_id in LIVESTOCK_IDS) / p_cnt,
                "boarPerPlayer": len(_gaia(replay.objects, BOAR_IDS)) / p_cnt,
                "deerPerPlayer": len(_gaia(replay.objects, DEER_IDS)) / p_cnt,
                "berriesPerPlayer": len(_gaia(replay.objects, BERRY_IDS)) / p_cnt,
                "chickenPerPlayer": len(_gaia(replay.objects, CHICKEN_IDS)) / p_cnt,
                "enemySt": enemy_st, "enemyWk": enemy_wk, "allySt": ally_st, "allyWk": ally_wk,
                "playerU18Flags": player_u18, "playerU25Flags": player_u25,
                "matchU18": any(player_u18), "matchU25": any(player_u25),
                **acc,
            }
        },
    }
