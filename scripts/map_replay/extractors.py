"""Common and map-specific physical feature extractors for Arena, Arabia, Black Forest, and Nomad."""

from __future__ import annotations

import math
from collections import deque
from typing import Any, Sequence

from .catalog import (
    ARABIA_RING_INNER_TILES,
    ARABIA_RING_OUTER_TILES,
    ARABIA_SECTOR_COUNT,
    ARENA_WALL_THICKNESS_TILES,
    BERRY_IDS,
    BOAR_IDS,
    CHICKEN_IDS,
    COW7_IDS,
    DEEP_FISH_IDS,
    DEER_IDS,
    GATE_CENTER_IDS,
    GATE_POST_IDS,
    GOLD_IDS,
    LIVESTOCK_IDS,
    MAP_SPECS,
    PREDATOR_IDS,
    RELIC_IDS,
    SHEEP8_IDS,
    SHORE_FISH_IDS,
    STONE_IDS,
    STONE_WALL_IDS,
    TC_OBJECT_ID,
    VILLAGER_IDS,
    WATER_ONLY_TERRAINS,
)
from .grid import (
    DIRS_4,
    SpatialGrid,
    analyze_black_forest_topology,
    assign_ring_roles,
    box_edge_distance,
    build_spatial_grid,
    dijkstra_8dir_no_squeeze,
    dijkstra_from_box,
    dock_box,
    obj_tile_box,
    tc_box,
    tile_box,
    walkable_distance_to_box,
    walkable_distance_to_cells,
)
from .parser import ParsedReplay, ReplayObject, ReplaySkipError


def cluster_points(objs: Sequence[ReplayObject], radius: float = 2.5) -> list[list[ReplayObject]]:
    """Group objects of the same type within Euclidean radius into spatial clusters."""
    n = len(objs)
    visited = [False] * n
    clusters: list[list[ReplayObject]] = []
    r2 = radius * radius
    for i in range(n):
        if visited[i]:
            continue
        visited[i] = True
        q = deque([i])
        comp = [objs[i]]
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
    return [(min(w - 1, max(0, int(math.floor(o.x)))), min(h - 1, max(0, int(math.floor(o.y))))) for o in cluster]


def _cluster_centroid(cluster: Sequence[ReplayObject]) -> tuple[float, float]:
    n = len(cluster)
    return sum(o.x for o in cluster) / n, sum(o.y for o in cluster) / n


def _unit_vec(ax: float, ay: float, bx: float, by: float) -> tuple[float, float]:
    dx, dy = bx - ax, by - ay
    norm = math.hypot(dx, dy)
    if norm < 1e-9:
        return 1.0, 0.0
    return dx / norm, dy / norm


def _classify_exposure(tx: float, ty: float, gx: float, gy: float, ux: float, uy: float) -> tuple[str, float, float]:
    vx, vy = gx - tx, gy - ty
    vnorm = math.hypot(vx, vy)
    proj = vx * ux + vy * uy
    cos_t = proj / vnorm if vnorm > 1e-9 else 0.0
    if cos_t > 0.5:
        sector = "forward"
    elif cos_t < -0.5:
        sector = "back"
    else:
        sector = "side"
    return sector, proj, cos_t


def _reference_opponent(
    pid: int,
    roles: dict[int, dict[str, object]],
    tc_pos: dict[int, tuple[float, float]],
) -> int:
    my_team = roles[pid]["team"]
    my_role = roles[pid]["role"]
    my_side = roles[pid]["side"]
    enemies = [q for q, info in roles.items() if info["team"] != my_team]
    if len(enemies) == 1:
        return enemies[0]
    if my_role == "flank":
        same = [q for q in enemies if roles[q]["role"] == "flank" and roles[q]["side"] == my_side]
        if same:
            return same[0]
    elif my_role == "pocket":
        same_p = [q for q in enemies if roles[q]["role"] == "pocket" and roles[q]["side"] == my_side]
        if same_p:
            return same_p[0]
        all_p = [q for q in enemies if roles[q]["role"] == "pocket"]
        if all_p:
            return min(all_p, key=lambda q: math.hypot(tc_pos[pid][0] - tc_pos[q][0], tc_pos[pid][1] - tc_pos[q][1]))
    return min(enemies, key=lambda q: math.hypot(tc_pos[pid][0] - tc_pos[q][0], tc_pos[pid][1] - tc_pos[q][1]))


def _extract_elevation_for_player(
    grid: SpatialGrid,
    tx: float,
    ty: float,
    main_gold: Sequence[ReplayObject] | None,
    ux: float,
    uy: float,
) -> dict[str, Any]:
    w, h = grid.w, grid.h
    elevs = grid.elevations
    gx0, gy0 = min(w - 1, max(0, int(tx))), min(h - 1, max(0, int(ty)))
    tc_elev = elevs[gy0 * w + gx0]

    land_tiles = 0
    slope_tiles = 0
    max_local_elev = tc_elev
    x_lo, x_hi = max(0, gx0 - 15), min(w - 1, gx0 + 15)
    y_lo, y_hi = max(0, gy0 - 15), min(h - 1, gy0 + 15)
    for y in range(y_lo, y_hi + 1):
        dy2 = (y + 0.5 - ty) ** 2
        row = y * w
        for x in range(x_lo, x_hi + 1):
            if (x + 0.5 - tx) ** 2 + dy2 > 225.0:
                continue
            idx = row + x
            if grid.terrains[idx] in WATER_ONLY_TERRAINS:
                continue
            land_tiles += 1
            if grid.slope_mask[idx]:
                slope_tiles += 1
            if elevs[idx] > max_local_elev:
                max_local_elev = elevs[idx]

    contrast: str | None = None
    if main_gold:
        cx, cy = _cluster_centroid(main_gold)
        gold_e = sum(elevs[min(h - 1, max(0, int(o.y))) * w + min(w - 1, max(0, int(o.x)))] for o in main_gold) / len(main_gold)
        ring_sum = 0.0
        ring_cnt = 0
        enemy_max = -999
        gx_lo, gx_hi = max(0, int(cx) - 6), min(w - 1, int(cx) + 6)
        gy_lo, gy_hi = max(0, int(cy) - 6), min(h - 1, int(cy) + 6)
        for y in range(gy_lo, gy_hi + 1):
            for x in range(gx_lo, gx_hi + 1):
                dx, dy = (x + 0.5) - cx, (y + 0.5) - cy
                if dx * dx + dy * dy > 36.0:
                    continue
                idx = y * w + x
                if grid.terrains[idx] in WATER_ONLY_TERRAINS:
                    continue
                e_val = elevs[idx]
                ring_sum += e_val
                ring_cnt += 1
                if dx * ux + dy * uy > 0 and e_val > enemy_max:
                    enemy_max = e_val
        ring_mean = ring_sum / ring_cnt if ring_cnt > 0 else gold_e
        if enemy_max >= round(gold_e) + 1:
            contrast = "lower"
        elif gold_e > ring_mean + 0.25:
            contrast = "higher"
        else:
            contrast = "flat"

    return {
        "base15SlopeRatio": (slope_tiles / land_tiles) if land_tiles > 0 else 0.0,
        "mainGoldContrast": contrast,
        "tcLocalMaxDeficit": float(max(0, max_local_elev - tc_elev)),
    }


def _midfield_elevation_range(grid: SpatialGrid) -> float:
    w, h = grid.w, grid.h
    cx, cy = w / 2.0, h / 2.0
    r = 0.30 * w
    r2 = r * r
    mn = 999
    mx = -999
    for y in range(max(0, int(cy - r)), min(h, int(cy + r) + 1)):
        dy2 = (y + 0.5 - cy) ** 2
        row = y * w
        for x in range(max(0, int(cx - r)), min(w, int(cx + r) + 1)):
            if (x + 0.5 - cx) ** 2 + dy2 > r2:
                continue
            idx = row + x
            if grid.terrains[idx] in WATER_ONLY_TERRAINS:
                continue
            e = grid.elevations[idx]
            if e < mn:
                mn = e
            if e > mx:
                mx = e
    return float(max(0, mx - mn)) if mx >= mn else 0.0


def _build_team_route_pairs(
    roles: dict[int, dict[str, object]],
    match_size: str,
    suffix: str,
) -> list[tuple[str, str, str, str, int, int]]:
    """Return list of (route_id, from_role, to_role, relation_kind, src_pid, dst_pid) for ring maps."""
    pairs: list[tuple[str, str, str, str, int, int]] = []
    pids = sorted(roles.keys())
    if match_size == "1v1":
        p0, p1 = pids[0], pids[1]
        pairs.append((f"solo_to_enemy_{suffix}", "solo", "solo", "direct_enemy", p0, p1))
        pairs.append((f"solo_to_enemy_{suffix}", "solo", "solo", "direct_enemy", p1, p0))
        return pairs

    for p in pids:
        rp = str(roles[p]["role"])
        tp = int(roles[p]["team"])
        sp = str(roles[p]["side"])
        allies = [q for q in pids if q != p and roles[q]["team"] == tp]
        enemies = [q for q in pids if roles[q]["team"] != tp]
        if rp == "flank":
            for q in enemies:
                if roles[q]["role"] == "flank":
                    if roles[q]["side"] == sp:
                        pairs.append((f"flank_to_direct_enemy_{suffix}", "flank", "flank", "direct_enemy", p, q))
                    else:
                        pairs.append((f"flank_to_cross_enemy_{suffix}", "flank", "flank", "cross_enemy", p, q))
            for q in allies:
                if roles[q]["role"] == "flank":
                    pairs.append((f"flank_to_ally_flank_{suffix}", "flank", "flank", "ally_opposite_side", p, q))
                elif roles[q]["role"] == "pocket":
                    if match_size == "3v3" or roles[q]["side"] == sp:
                        pairs.append((f"flank_to_ally_pocket_{suffix}", "flank", "pocket", "ally_adjacent", p, q))
        elif rp == "pocket":
            for q in allies:
                if roles[q]["role"] == "flank":
                    if match_size == "3v3":
                        # 3v3 single pocket treats both ally flanks symmetrically; match side_a -> same, side_b -> opposite
                        if roles[q]["side"] == "side_a":
                            pairs.append((f"pocket_to_ally_same_flank_{suffix}", "pocket", "flank", "ally_same_side", p, q))
                        else:
                            pairs.append((f"pocket_to_ally_opposite_flank_{suffix}", "pocket", "flank", "ally_opposite_side", p, q))
                    else:
                        if roles[q]["side"] == sp:
                            pairs.append((f"pocket_to_ally_same_flank_{suffix}", "pocket", "flank", "ally_same_side", p, q))
                        else:
                            pairs.append((f"pocket_to_ally_opposite_flank_{suffix}", "pocket", "flank", "ally_opposite_side", p, q))
                elif roles[q]["role"] == "pocket" and match_size == "4v4":
                    pairs.append((f"pocket_to_ally_pocket_{suffix}", "pocket", "pocket", "ally_adjacent", p, q))
            for q in enemies:
                if roles[q]["role"] == "pocket":
                    if match_size == "3v3" or roles[q]["side"] == sp:
                        pairs.append((f"pocket_to_direct_enemy_pocket_{suffix}", "pocket", "pocket", "direct_enemy", p, q))
                elif roles[q]["role"] == "flank":
                    if match_size == "3v3":
                        if roles[q]["side"] == "side_a":
                            pairs.append((f"pocket_to_same_enemy_flank_{suffix}", "pocket", "flank", "direct_enemy", p, q))
                        else:
                            pairs.append((f"pocket_to_opposite_enemy_flank_{suffix}", "pocket", "flank", "cross_enemy", p, q))
                    else:
                        if roles[q]["side"] == sp:
                            pairs.append((f"pocket_to_same_enemy_flank_{suffix}", "pocket", "flank", "direct_enemy", p, q))
                        else:
                            pairs.append((f"pocket_to_opposite_enemy_flank_{suffix}", "pocket", "flank", "cross_enemy", p, q))
    return pairs


def _record_route(
    routes: dict[str, dict[str, Any]],
    route_id: str,
    from_role: str,
    to_role: str,
    relation_kind: str,
    endpoint_kind: str,
    straight: float | None,
    walkable: float | None,
) -> None:
    if straight is None and walkable is None:
        return
    slot = routes.setdefault(
        route_id,
        {
            "fromRole": from_role,
            "toRole": to_role,
            "relationKind": relation_kind,
            "endpointKind": endpoint_kind,
            "straight": [],
            "walkable": [],
            "detour": [],
        },
    )
    if straight is not None:
        slot["straight"].append(straight)
    if walkable is not None:
        slot["walkable"].append(walkable)
    if straight is not None and walkable is not None and straight >= 0.01:
        slot["detour"].append(max(1.0, walkable / straight))


def _arena_interior_flood(
    grid: SpatialGrid,
    tx: float,
    ty: float,
    other_tcs: Sequence[tuple[float, float]],
) -> set[int] | None:
    """4-connected interior flood-fill from TC stopping at wall/gate/effective woodline.

    Returns interior cell index set, or None if wall leak detected.
    """
    w, h = grid.w, grid.h
    blocked = bytearray(w * h)
    for i in range(w * h):
        if grid.wall_mask[i] or grid.gate_mask[i] or grid.effective_wood_mask[i] or grid.cliff_mask[i]:
            blocked[i] = 1
    sx, sy = min(w - 1, max(0, int(tx))), min(h - 1, max(0, int(ty)))
    start = sy * w + sx
    visited = bytearray(w * h)
    visited[start] = 1
    q = deque([start])
    interior: set[int] = {start}
    other_cells = {(min(w - 1, max(0, int(ox))), min(h - 1, max(0, int(oy)))) for ox, oy in other_tcs}
    max_area = int(0.45 * w * h)

    while q:
        u = q.popleft()
        ux, uy = u % w, u // w
        if (ux, uy) in other_cells:
            return None
        for dx, dy in DIRS_4:
            nx, ny = ux + dx, uy + dy
            if 0 <= nx < w and 0 <= ny < h:
                v = ny * w + nx
                if not visited[v] and not blocked[v]:
                    visited[v] = 1
                    interior.add(v)
                    if len(interior) > max_area:
                        return None
                    q.append(v)
    return interior


def extract_match_features(replay: ParsedReplay, map_id: str, match_size: str) -> dict[str, Any]:
    """Extract complete per-match physical measurements for a validated DE 188329 replay."""
    if map_id == "nomad":
        return _extract_nomad_match(replay, match_size)

    is_arena = map_id == "arena"
    grid = build_spatial_grid(replay, arena_gates_passable=is_arena)
    w, h = grid.w, grid.h

    # Locate starting TC for every human player
    tc_pos: dict[int, tuple[float, float]] = {}
    for obj in replay.objects:
        if obj.player_id > 0 and obj.object_id == TC_OBJECT_ID and obj.player_id not in tc_pos:
            tc_pos[obj.player_id] = (obj.x, obj.y)
    if len(tc_pos) != len(replay.players):
        raise ReplaySkipError("non_standard_settings", f"found {len(tc_pos)} TCs for {len(replay.players)} players")

    roles = assign_ring_roles(
        [(pl.player_id, pl.team_group, tc_pos[pl.player_id][0], tc_pos[pl.player_id][1]) for pl in replay.players],
        w,
        h,
        MAP_SPECS[map_id].spawn_layout_kind,
    )

    # Partition Gaia objects
    golds = [o for o in replay.objects if o.player_id == 0 and o.object_id in GOLD_IDS]
    stones = [o for o in replay.objects if o.player_id == 0 and o.object_id in STONE_IDS]
    berries = [o for o in replay.objects if o.player_id == 0 and o.object_id in BERRY_IDS]
    boars = [o for o in replay.objects if o.player_id == 0 and o.object_id in BOAR_IDS]
    deers = [o for o in replay.objects if o.player_id == 0 and o.object_id in DEER_IDS]
    chickens = [o for o in replay.objects if o.player_id == 0 and o.object_id in CHICKEN_IDS]
    relics = [o for o in replay.objects if o.player_id == 0 and o.object_id in RELIC_IDS]
    livestock_all = [o for o in replay.objects if o.object_id in LIVESTOCK_IDS]
    predators = [o for o in replay.objects if o.player_id == 0 and o.object_id in PREDATOR_IDS]
    shore_fish = [o for o in replay.objects if o.player_id == 0 and o.object_id in SHORE_FISH_IDS]

    gold_clusters = cluster_points(golds)
    stone_clusters = cluster_points(stones)
    berry_clusters = cluster_points(berries)

    # Precompute Dijkstra from each player's TC
    tc_dists: dict[int, list[float]] = {
        pid: dijkstra_from_box(grid.land_passable, w, h, tc_box(tx, ty))
        for pid, (tx, ty) in tc_pos.items()
    }

    # Assign mineral & berry clusters to nearest TC
    def nearest_pid(cx: float, cy: float) -> int:
        return min(tc_pos.keys(), key=lambda p: (tc_pos[p][0] - cx) ** 2 + (tc_pos[p][1] - cy) ** 2)

    gold_by_p: dict[int, list[list[ReplayObject]]] = {p: [] for p in tc_pos}
    for cl in gold_clusters:
        gold_by_p[nearest_pid(*_cluster_centroid(cl))].append(cl)
    stone_by_p: dict[int, list[list[ReplayObject]]] = {p: [] for p in tc_pos}
    for cl in stone_clusters:
        stone_by_p[nearest_pid(*_cluster_centroid(cl))].append(cl)
    berry_by_p: dict[int, list[list[ReplayObject]]] = {p: [] for p in tc_pos}
    for cl in berry_clusters:
        berry_by_p[nearest_pid(*_cluster_centroid(cl))].append(cl)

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
        tbox = tc_box(tx, ty)
        dmap = tc_dists[pid]
        opp_pid = _reference_opponent(pid, roles, tc_pos)
        ux, uy = _unit_vec(tx, ty, tc_pos[opp_pid][0], tc_pos[opp_pid][1])
        ref_axis_by_p[pid] = (ux, uy)

        site_dists: dict[str, tuple[float | None, float | None]] = {}

        # Woodlines sorted by straight edge distance
        w_ranked: list[tuple[float, float | None, list[tuple[int, int]]]] = []
        for cells in wood_cells_list:
            # Fast bounding filter
            s_min = min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in cells)
            if s_min <= 45.0:
                s_d, w_d = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, cells)
                if s_d is not None:
                    w_ranked.append((s_d, w_d, cells))
        w_ranked.sort(key=lambda item: item[0])
        if len(w_ranked) >= 1:
            site_dists["woodFirst"] = (w_ranked[0][0], w_ranked[0][1])
        if len(w_ranked) >= 2:
            site_dists["woodSecond"] = (w_ranked[1][0], w_ranked[1][1])

        # Berries
        if berry_by_p[pid]:
            b_sorted = sorted(berry_by_p[pid], key=lambda cl: box_edge_distance(tbox, obj_tile_box(*_cluster_centroid(cl))))
            site_dists["berries"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(b_sorted[0], w, h))

        # Boar (nearest within 28 tiles)
        p_boars = [o for o in boars if math.hypot(o.x - tx, o.y - ty) <= 28.0 and nearest_pid(o.x, o.y) == pid]
        if p_boars:
            site_dists["boar"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(p_boars, w, h))

        # Deer vs Chicken hunt branch (within 32 tiles)
        p_deers = [o for o in deers if math.hypot(o.x - tx, o.y - ty) <= 32.0 and nearest_pid(o.x, o.y) == pid]
        p_chickens = [o for o in chickens if math.hypot(o.x - tx, o.y - ty) <= 32.0 and nearest_pid(o.x, o.y) == pid]
        if p_deers:
            site_dists["deer"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(p_deers, w, h))
        if p_chickens:
            site_dists["chicken"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(p_chickens, w, h))

        # Livestock branch (8-sheep vs 7-cow within 25 tiles)
        p_herd = [o for o in livestock_all if math.hypot(o.x - tx, o.y - ty) <= 25.0 and (o.player_id == pid or nearest_pid(o.x, o.y) == pid)]
        cow_cnt = sum(1 for o in p_herd if o.object_id in COW7_IDS)
        sheep_cnt = sum(1 for o in p_herd if o.object_id in SHEEP8_IDS)
        herd_kind = "cow7" if cow_cnt > sheep_cnt else ("sheep8" if sheep_cnt > 0 else None)

        # Gold clusters: prefer >= 6-tile cluster within 28 tiles as main gold, else nearest
        g_list = sorted(gold_by_p[pid], key=lambda cl: min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in _cluster_cells(cl, w, h)))
        big_g = [cl for cl in g_list if len(cl) >= 6 and min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in _cluster_cells(cl, w, h)) <= 28.0]
        main_g = big_g[0] if big_g else (g_list[0] if g_list else None)
        rest_g = [cl for cl in g_list if cl is not main_g]
        sec_g = rest_g[0] if len(rest_g) >= 1 else None
        third_g = rest_g[1] if len(rest_g) >= 2 else None
        main_gold_by_p[pid], sec_gold_by_p[pid], third_gold_by_p[pid] = main_g, sec_g, third_g

        if main_g:
            site_dists["mainGold"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(main_g, w, h))
        if sec_g:
            site_dists["secondaryGold"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(sec_g, w, h))
        if third_g:
            site_dists["thirdGold"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(third_g, w, h))
        if main_g and sec_g:
            mg_cells = _cluster_cells(main_g, w, h)
            sg_cells = _cluster_cells(sec_g, w, h)
            s_ms = min(box_edge_distance(tile_box(*a), tile_box(*b)) for a in mg_cells for b in sg_cells)
            # Multi-source walkable from main gold exterior to secondary gold
            mg_seeds: list[tuple[int, float]] = []
            for gx, gy in mg_cells:
                tb = tile_box(gx, gy)
                for dx, dy in DIRS_4:
                    nx, ny = gx + dx, gy + dy
                    if 0 <= nx < w and 0 <= ny < h and grid.land_passable[ny * w + nx]:
                        mg_seeds.append((ny * w + nx, 0.5))
            w_ms: float | None = None
            if mg_seeds:
                mg_dmap = dijkstra_8dir_no_squeeze(grid.land_passable, w, h, mg_seeds)
                best_w = math.inf
                for gx, gy in sg_cells:
                    for dx, dy in DIRS_4:
                        nx, ny = gx + dx, gy + dy
                        if 0 <= nx < w and 0 <= ny < h and mg_dmap[ny * w + nx] < math.inf:
                            cand = mg_dmap[ny * w + nx] + 0.5
                            if cand < best_w:
                                best_w = cand
                if best_w < math.inf:
                    w_ms = max(s_ms, best_w)
            site_dists["mainGoldToSecondaryGold"] = (s_ms, w_ms)

        # Stone clusters
        s_list = sorted(stone_by_p[pid], key=lambda cl: min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in _cluster_cells(cl, w, h)))
        main_s = s_list[0] if len(s_list) >= 1 else None
        sec_s = s_list[1] if len(s_list) >= 2 else None
        main_stone_by_p[pid], sec_stone_by_p[pid] = main_s, sec_s
        if main_s:
            site_dists["mainStone"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(main_s, w, h))
        if sec_s:
            site_dists["secondaryStone"] = walkable_distance_to_cells(dmap, grid.land_passable, w, h, tbox, _cluster_cells(sec_s, w, h))

        # Gold exposure (3-sector + legacy 2-way + pocket center axis + dual forward + main stone)
        gold_exp: dict[str, Any] | None = None
        if main_g:
            mgx, mgy = _cluster_centroid(main_g)
            sec3, proj, _cos = _classify_exposure(tx, ty, mgx, mgy, ux, uy)
            away_back: bool | None = None
            if role == "pocket":
                ucx, ucy = _unit_vec(tx, ty, w / 2.0, h / 2.0)
                c_sec, _cp, _cc = _classify_exposure(tx, ty, mgx, mgy, ucx, ucy)
                away_back = c_sec == "back"
            dual_fwd: bool | None = None
            if sec_g:
                sgx, sgy = _cluster_centroid(sec_g)
                sec2, _p2, _c2 = _classify_exposure(tx, ty, sgx, sgy, ux, uy)
                dual_fwd = sec3 == "forward" and sec2 == "forward"
            stone_sec: str | None = None
            if main_s:
                msx, msy = _cluster_centroid(main_s)
                stone_sec, _ps, _cs = _classify_exposure(tx, ty, msx, msy, ux, uy)
            gold_exp = {
                "sector": sec3,
                "legacyForward": proj > 0.0,
                "axialProj": proj,
                "awayFromCenterBack": away_back,
                "dualForward": dual_fwd,
                "mainStoneSector": stone_sec,
            }

        elev_info = _extract_elevation_for_player(grid, tx, ty, main_g, ux, uy)
        per_player_common.append(
            {
                "playerId": pid,
                "role": role,
                "siteDistances": site_dists,
                "herdKind": herd_kind,
                "hasDeer": bool(p_deers),
                "hasChicken": bool(p_chickens),
                "goldExposure": gold_exp,
                "elevation": elev_info,
            }
        )

    # Map-specific extraction + spatial routes
    map_specific: dict[str, Any] = {}
    summary_metrics: dict[str, float | int] = {}

    if map_id == "arena":
        map_specific["arena"] = _extract_arena_details(
            replay, grid, tc_pos, roles, ref_axis_by_p,
            main_gold_by_p, sec_gold_by_p, third_gold_by_p, main_stone_by_p, sec_stone_by_p,
            relics, match_size, routes,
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
        "players": per_player_common,
        "midfieldMaxElevationRange": _midfield_elevation_range(grid),
        "spatialRoutes": routes,
        "mapSpecific": map_specific,
        "summaryMetrics": summary_metrics,
        "revealMap": "explored" if replay.reveal_map_id == 1 else "normal",
    }


def _fill_tc_and_relic_routes(
    grid: SpatialGrid,
    tc_pos: dict[int, tuple[float, float]],
    tc_dists: dict[int, list[float]],
    roles: dict[int, dict[str, object]],
    relics: Sequence[ReplayObject],
    match_size: str,
    suffix: str,
    endpoint_kind: str,
    routes: dict[str, dict[str, Any]],
) -> None:
    w, h = grid.w, grid.h
    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, suffix):
        s_box = tc_box(*tc_pos[p_src])
        d_box = tc_box(*tc_pos[p_dst])
        st = box_edge_distance(s_box, d_box)
        wk = walkable_distance_to_box(tc_dists[p_src], grid.land_passable, w, h, s_box, d_box)
        _record_route(routes, rid, f_role, t_role, rel_kind, endpoint_kind, st, wk)
    if relics:
        for pid, (tx, ty) in tc_pos.items():
            f_role = str(roles[pid]["role"])
            s_box = tc_box(tx, ty)
            dmap = tc_dists[pid]
            rdists: list[tuple[float, float | None]] = []
            for rel in relics:
                rb = obj_tile_box(rel.x, rel.y)
                st = box_edge_distance(s_box, rb)
                wk = walkable_distance_to_box(dmap, grid.land_passable, w, h, s_box, rb)
                rdists.append((st, wk))
            rdists.sort(key=lambda item: item[1] if item[1] is not None else item[0])
            _record_route(routes, f"{f_role}_to_relic_nearest", f_role, "relic", "relic", "relic", rdists[0][0], rdists[0][1])
            _record_route(routes, f"{f_role}_to_relic_farthest", f_role, "relic", "relic", "relic", rdists[-1][0], rdists[-1][1])


def _extract_arena_details(
    replay: ParsedReplay,
    grid: SpatialGrid,
    tc_pos: dict[int, tuple[float, float]],
    roles: dict[int, dict[str, object]],
    ref_axis_by_p: dict[int, tuple[float, float]],
    main_gold_by_p: dict[int, list[ReplayObject] | None],
    sec_gold_by_p: dict[int, list[ReplayObject] | None],
    third_gold_by_p: dict[int, list[ReplayObject] | None],
    main_stone_by_p: dict[int, list[ReplayObject] | None],
    sec_stone_by_p: dict[int, list[ReplayObject] | None],
    relics: Sequence[ReplayObject],
    match_size: str,
    routes: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    w, h = grid.w, grid.h
    walls_by_p: dict[int, list[tuple[int, int]]] = {p: [] for p in tc_pos}
    gates_by_p: dict[int, list[tuple[int, int]]] = {p: [] for p in tc_pos}

    for obj in replay.objects:
        if obj.player_id not in tc_pos:
            continue
        gx, gy = min(w - 1, max(0, int(math.floor(obj.x)))), min(h - 1, max(0, int(math.floor(obj.y))))
        if obj.object_id in STONE_WALL_IDS or obj.object_id in GATE_POST_IDS:
            walls_by_p[obj.player_id].append((gx, gy))
        elif obj.object_id in GATE_CENTER_IDS:
            walls_by_p[obj.player_id].append((gx, gy))
            gates_by_p[obj.player_id].append((gx, gy))

    interiors: dict[int, set[int] | None] = {}
    gate_ext_cells: dict[int, list[tuple[int, int]]] = {}
    gate_dmaps: dict[int, list[float]] = {}
    wall_leaks = 0
    spawn_records: list[dict[str, Any]] = []

    for pid, (tx, ty) in tc_pos.items():
        others = [pos for q, pos in tc_pos.items() if q != pid]
        interior = _arena_interior_flood(grid, tx, ty, others)
        interiors[pid] = interior

        # Exterior passable tiles adjacent to player's gates
        ext_cells: list[tuple[int, int]] = []
        for gx, gy in gates_by_p[pid]:
            for dx, dy in DIRS_4:
                nx, ny = gx + dx, gy + dy
                if 0 <= nx < w and 0 <= ny < h and grid.land_passable[ny * w + nx]:
                    if interior is None or (ny * w + nx) not in interior:
                        ext_cells.append((nx, ny))
        if not ext_cells:
            ext_cells = list(gates_by_p[pid])
        gate_ext_cells[pid] = ext_cells
        if ext_cells:
            gate_dmaps[pid] = dijkstra_8dir_no_squeeze(grid.land_passable, w, h, [(y * w + x, 0.5) for x, y in ext_cells])

        if interior is None:
            wall_leaks += 1
            continue

        role = str(roles[pid]["role"])
        ux, uy = ref_axis_by_p[pid]
        all_wall_tiles = walls_by_p[pid]
        # Enemy-facing gate wall segment: gate nearest to enemy direction + walls within 5 tiles
        opp_pid = _reference_opponent(pid, roles, tc_pos)
        ox, oy = tc_pos[opp_pid]
        if gates_by_p[pid]:
            front_gate = min(gates_by_p[pid], key=lambda g: (g[0] - ox) ** 2 + (g[1] - oy) ** 2)
            enemy_gate_walls = [wt for wt in all_wall_tiles if math.hypot(wt[0] - front_gate[0], wt[1] - front_gate[1]) <= 5.0]
        else:
            enemy_gate_walls = all_wall_tiles

        def min_wall_ext(cluster: Sequence[ReplayObject] | None, wall_set: Sequence[tuple[int, int]]) -> float | None:
            if not cluster or not wall_set:
                return None
            cells = _cluster_cells(cluster, w, h)
            inner = min(box_edge_distance(tile_box(*c), tile_box(*wt)) for c in cells for wt in wall_set)
            return inner + ARENA_WALL_THICKNESS_TILES

        def is_spillover(cluster: Sequence[ReplayObject] | None) -> bool | None:
            if not cluster:
                return None
            return any((gy * w + gx) not in interior for gx, gy in _cluster_cells(cluster, w, h))

        mg = main_gold_by_p[pid]
        sg = sec_gold_by_p[pid]
        tg = third_gold_by_p[pid]
        ms = main_stone_by_p[pid]
        ss = sec_stone_by_p[pid]

        is_front_gold = False
        if mg:
            sec3, _pr, _cs = _classify_exposure(tx, ty, *_cluster_centroid(mg), ux, uy)
            is_front_gold = sec3 == "forward"

        mg_wall_ext = min_wall_ext(mg, all_wall_tiles)
        mg_gate_ext = min_wall_ext(mg, enemy_gate_walls)
        ms_wall_ext = min_wall_ext(ms, all_wall_tiles)

        # Outside 3rd gold / 2nd stone distances
        def dist_to_tiles(cluster: Sequence[ReplayObject] | None, target_tiles: Sequence[tuple[int, int]]) -> float | None:
            if not cluster or not target_tiles:
                return None
            cells = _cluster_cells(cluster, w, h)
            return min(box_edge_distance(tile_box(*c), tile_box(*wt)) for c in cells for wt in target_tiles)

        # Inside effective woodlines touching interior
        inside_wood_comps = 0
        inside_tree_tiles = 0
        for comp in grid.wood_components:
            touch = False
            cnt = 0
            for idx in comp:
                cx, cy = idx % w, idx // w
                for dx, dy in DIRS_4:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and (ny * w + nx) in interior:
                        touch = True
                        cnt += 1
                        break
            if touch:
                inside_wood_comps += 1
                inside_tree_tiles += cnt

        spawn_records.append(
            {
                "role": role,
                "isFrontGold": is_front_gold,
                "mgNearestWallExt": mg_wall_ext,
                "mgEnemyGateWallExt": mg_gate_ext,
                "msNearestWallExt": ms_wall_ext,
                "mainGoldSpillover": is_spillover(mg),
                "secGoldSpillover": is_spillover(sg),
                "mainStoneSpillover": is_spillover(ms),
                "outsideThirdGoldToWallExt": dist_to_tiles(tg, all_wall_tiles) if is_spillover(tg) else None,
                "outsideThirdGoldToOwnGate": dist_to_tiles(tg, gates_by_p[pid]) if is_spillover(tg) else None,
                "outsideSecStoneToWallExt": dist_to_tiles(ss, all_wall_tiles) if is_spillover(ss) else None,
                "outsideSecStoneToOwnGate": dist_to_tiles(ss, gates_by_p[pid]) if is_spillover(ss) else None,
                "insideWoodlineCount": float(inside_wood_comps),
                "insideTreeTiles": float(inside_tree_tiles),
            }
        )

    # Arena spatial routes (28 routes: *_wall, *_gate, *_relic)
    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, "wall"):
        s_gates = gates_by_p[p_src]
        d_walls = walls_by_p[p_dst]
        if s_gates and d_walls:
            st = min(box_edge_distance(tile_box(*g), tile_box(*wt)) for g in s_gates for wt in d_walls)
            wk: float | None = None
            if p_src in gate_dmaps:
                best = math.inf
                dmap = gate_dmaps[p_src]
                for wx, wy in d_walls:
                    for dx, dy in DIRS_4:
                        nx, ny = wx + dx, wy + dy
                        if 0 <= nx < w and 0 <= ny < h and dmap[ny * w + nx] < math.inf:
                            cand = dmap[ny * w + nx] + 0.5
                            if cand < best:
                                best = cand
                if best < math.inf:
                    wk = max(st, best)
            _record_route(routes, rid, f_role, t_role, rel_kind, "wall_or_gate", st, wk)

    for rid, f_role, t_role, rel_kind, p_src, p_dst in _build_team_route_pairs(roles, match_size, "gate"):
        s_gates = gates_by_p[p_src]
        d_gates = gates_by_p[p_dst]
        if s_gates and d_gates:
            st = min(box_edge_distance(tile_box(*g1), tile_box(*g2)) for g1 in s_gates for g2 in d_gates)
            wk = None
            if p_src in gate_dmaps and gate_ext_cells.get(p_dst):
                dmap = gate_dmaps[p_src]
                vals = [dmap[y * w + x] + 0.5 for x, y in gate_ext_cells[p_dst] if dmap[y * w + x] < math.inf]
                if vals:
                    wk = max(st, min(vals))
            _record_route(routes, rid, f_role, t_role, rel_kind, "gate_only", st, wk)

    # Relics via own gate exterior + 1v1 deterministic 5-relic split (P2-4)
    relic_split_1v1: str | None = None
    if relics:
        for pid in tc_pos:
            f_role = str(roles[pid]["role"])
            s_gates = gates_by_p[pid]
            if not s_gates:
                continue
            dmap = gate_dmaps.get(pid)
            rdists: list[tuple[float, float | None]] = []
            for rel in relics:
                rb = obj_tile_box(rel.x, rel.y)
                nearest_g = min(s_gates, key=lambda g: box_edge_distance(tile_box(*g), rb))
                st = box_edge_distance(tile_box(*nearest_g), rb)
                wk = walkable_distance_to_box(dmap, grid.land_passable, w, h, tile_box(*nearest_g), rb) if dmap else None
                if wk is not None:
                    wk = max(st, wk)
                rdists.append((st, wk))
            rdists.sort(key=lambda item: item[1] if item[1] is not None else item[0])
            _record_route(routes, f"{f_role}_to_relic_nearest", f_role, "relic", "relic", "relic", rdists[0][0], rdists[0][1])
            _record_route(routes, f"{f_role}_to_relic_farthest", f_role, "relic", "relic", "relic", rdists[-1][0], rdists[-1][1])

        if match_size == "1v1" and len(relics) == 5:
            p1, p2 = sorted(tc_pos.keys())
            if p1 in gate_dmaps and p2 in gate_dmaps and gates_by_p[p1] and gates_by_p[p2]:
                c1 = 0
                c2 = 0
                for rel in relics:
                    rb = obj_tile_box(rel.x, rel.y)
                    g1 = min(gates_by_p[p1], key=lambda g: box_edge_distance(tile_box(*g), rb))
                    g2 = min(gates_by_p[p2], key=lambda g: box_edge_distance(tile_box(*g), rb))
                    s1 = box_edge_distance(tile_box(*g1), rb)
                    s2 = box_edge_distance(tile_box(*g2), rb)
                    wk1 = walkable_distance_to_box(gate_dmaps[p1], grid.land_passable, w, h, tile_box(*g1), rb)
                    wk2 = walkable_distance_to_box(gate_dmaps[p2], grid.land_passable, w, h, tile_box(*g2), rb)
                    w1 = max(s1, wk1) if wk1 is not None else s1
                    w2 = max(s2, wk2) if wk2 is not None else s2
                    if abs(w1 - w2) >= 1e-6:
                        winner = p1 if w1 < w2 else p2
                    elif abs(s1 - s2) >= 1e-6:
                        winner = p1 if s1 < s2 else p2
                    else:
                        winner = p1
                    if winner == p1:
                        c1 += 1
                    else:
                        c2 += 1
                hi = max(c1, c2)
                relic_split_1v1 = "5:0" if hi == 5 else ("4:1" if hi == 4 else "3:2")

    return {"wallLeaks": wall_leaks, "spawns": spawn_records, "relicSplit1v1": relic_split_1v1}


def _extract_arabia_details(
    grid: SpatialGrid,
    tc_pos: dict[int, tuple[float, float]],
    roles: dict[int, dict[str, object]],
    ref_axis_by_p: dict[int, tuple[float, float]],
    per_player_common: Sequence[dict[str, Any]],
) -> dict[str, Any]:
    w, h = grid.w, grid.h
    r_in2 = ARABIA_RING_INNER_TILES ** 2
    r_out2 = ARABIA_RING_OUTER_TILES ** 2
    sec_step = (2.0 * math.pi) / ARABIA_SECTOR_COUNT
    common_by_pid = {p["playerId"]: p for p in per_player_common}
    spawns: list[dict[str, Any]] = []

    for pid, (tx, ty) in tc_pos.items():
        blocked = [False] * ARABIA_SECTOR_COUNT
        x_lo, x_hi = max(0, int(tx - ARABIA_RING_OUTER_TILES) - 1), min(w - 1, int(tx + ARABIA_RING_OUTER_TILES) + 1)
        y_lo, y_hi = max(0, int(ty - ARABIA_RING_OUTER_TILES) - 1), min(h - 1, int(ty + ARABIA_RING_OUTER_TILES) + 1)
        for y in range(y_lo, y_hi + 1):
            dy = (y + 0.5) - ty
            row = y * w
            for x in range(x_lo, x_hi + 1):
                dx = (x + 0.5) - tx
                d2 = dx * dx + dy * dy
                if d2 < r_in2 or d2 > r_out2:
                    continue
                idx = row + x
                if grid.effective_wood_mask[idx] or grid.cliff_mask[idx]:
                    ang = math.atan2(dy, dx) % (2.0 * math.pi)
                    si = min(ARABIA_SECTOR_COUNT - 1, int(ang / sec_step))
                    blocked[si] = True

        blocked_ratio = sum(1 for b in blocked if b) / ARABIA_SECTOR_COUNT
        # Circular longest contiguous unblocked arc
        if all(blocked):
            max_open_sectors = 0
        elif not any(blocked):
            max_open_sectors = ARABIA_SECTOR_COUNT
        else:
            doubled = blocked + blocked
            cur = 0
            best = 0
            for flag in doubled:
                if not flag:
                    cur += 1
                    if cur > best:
                        best = cur
                else:
                    cur = 0
            max_open_sectors = min(ARABIA_SECTOR_COUNT, best)

        ux, uy = ref_axis_by_p[pid]
        has_back_wood = False
        has_base_cliff = False
        bx_lo, bx_hi = max(0, int(tx) - 25), min(w - 1, int(tx) + 25)
        by_lo, by_hi = max(0, int(ty) - 25), min(h - 1, int(ty) + 25)
        for y in range(by_lo, by_hi + 1):
            dy = (y + 0.5) - ty
            row = y * w
            for x in range(bx_lo, bx_hi + 1):
                dx = (x + 0.5) - tx
                d2 = dx * dx + dy * dy
                if d2 > 625.0:
                    continue
                idx = row + x
                if not has_base_cliff and grid.cliff_mask[idx]:
                    has_base_cliff = True
                if not has_back_wood and grid.effective_wood_mask[idx] and d2 > 4.0:
                    cos_t = (dx * ux + dy * uy) / math.sqrt(d2)
                    if cos_t < -0.5:
                        has_back_wood = True

        p_comm = common_by_pid[pid]
        sd = p_comm["siteDistances"]
        spawns.append(
            {
                "role": str(roles[pid]["role"]),
                "blockedSectorRatio": blocked_ratio,
                "maxContiguousOpenArcDeg": float(max_open_sectors * (360.0 / ARABIA_SECTOR_COUNT)),
                "firstWoodlineTiles": sd["woodFirst"][0] if "woodFirst" in sd else None,
                "secondWoodlineTiles": sd["woodSecond"][0] if "woodSecond" in sd else None,
                "backWoodline": has_back_wood,
                "baseCliff": has_base_cliff,
                "hasDeer": bool(p_comm["hasDeer"]),
                "hasChicken": bool(p_comm["hasChicken"]),
                "deerDist": sd["deer"][0] if "deer" in sd else None,
                "chickenDist": sd["chicken"][0] if "chicken" in sd else None,
            }
        )
    return {"spawns": spawns}


def _extract_black_forest_details(
    grid: SpatialGrid,
    tc_pos: dict[int, tuple[float, float]],
    roles: dict[int, dict[str, object]],
    boars: Sequence[ReplayObject],
    predators: Sequence[ReplayObject],
    shore_fish: Sequence[ReplayObject],
    routes: dict[str, dict[str, Any]],
    match_size: str,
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
                bw = float(b["width"])
                side_widths.append(bw)
                all_widths.append(bw)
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

    # Home pond presence & shore fish per pond: group shore fish by connected water pond component
    pond_id = [-1] * (w * h)
    next_pid = 0
    for idx in range(w * h):
        if pond_id[idx] >= 0 or grid.terrains[idx] not in WATER_ONLY_TERRAINS:
            continue
        pond_id[idx] = next_pid
        pq = deque([idx])
        while pq:
            u = pq.popleft()
            ux, uy = u % w, u // w
            for dx, dy in DIRS_4:
                nx, ny = ux + dx, uy + dy
                if 0 <= nx < w and 0 <= ny < h:
                    v = ny * w + nx
                    if pond_id[v] < 0 and grid.terrains[v] in WATER_ONLY_TERRAINS:
                        pond_id[v] = next_pid
                        pq.append(v)
        next_pid += 1

    fish_by_pond: dict[int, list[ReplayObject]] = {}
    orphan_fish: list[ReplayObject] = []
    for o in shore_fish:
        gx, gy = min(w - 1, max(0, int(o.x))), min(h - 1, max(0, int(o.y)))
        found_pond = pond_id[gy * w + gx]
        if found_pond < 0:
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    nx, ny = gx + dx, gy + dy
                    if 0 <= nx < w and 0 <= ny < h and pond_id[ny * w + nx] >= 0:
                        found_pond = pond_id[ny * w + nx]
                        break
                if found_pond >= 0:
                    break
        if found_pond >= 0:
            fish_by_pond.setdefault(found_pond, []).append(o)
        else:
            orphan_fish.append(o)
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
            adj_own = False
            for o in fcl:
                gx, gy = min(w - 1, max(0, int(o.x))), min(h - 1, max(0, int(o.y)))
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        nx, ny = gx + dx, gy + dy
                        if 0 <= nx < w and 0 <= ny < h and (ny * w + nx) in my_comp:
                            adj_own = True
                            break
                    if adj_own:
                        break
                if adj_own:
                    break
            if adj_own:
                has_pond = True
                shore_fish_per_pond.append(float(len(fcl)))
        home_pond_flags.append(has_pond)

        # Black Forest extra boars spawn 37-40 tiles from TC inside own team clearing (up to 45 tiles)
        p_boar_cnt = sum(
            1
            for o in boars
            if math.hypot(o.x - tx, o.y - ty) <= 45.0
            and (min(h - 1, max(0, int(o.y))) * w + min(w - 1, max(0, int(o.x)))) in my_comp
            and min(tc_pos.keys(), key=lambda q: (tc_pos[q][0] - o.x) ** 2 + (tc_pos[q][1] - o.y) ** 2) == pid
        )
        reg_boars.append(float(min(2, p_boar_cnt)))
        extra_boars.append(float(max(0, p_boar_cnt - 2)))

    # Corridor wolf count: predators within 6 tiles of main corridor path or cut cells
    corridor_cells = topo.main_corridor_path_cells | topo.blocked_cut_cells
    corridor_xy = [(c % w, c // w) for c in corridor_cells]
    wolf_cnt = 0
    for pred in predators:
        if any((pred.x - (kx + 0.5)) ** 2 + (pred.y - (ky + 0.5)) ** 2 <= 36.0 for kx, ky in corridor_xy):
            wolf_cnt += 1

    primary_key = "solo_to_enemy_choke" if match_size == "1v1" else "flank_to_direct_enemy_choke"
    detours = list(routes.get(primary_key, {}).get("detour", []))

    return {
        "valid": True,
        "channelCounts": channel_counts,
        "extraChannelFlags": extra_channel_flags,
        "mainChokeWidths": main_widths,
        "sideChokeWidths": side_widths,
        "allChokeWidths": all_widths,
        "biases": biases,
        "detourRatios": detours,
        "thinForestWall": topo.thin_forest_wall_tiles,
        "homePondFlags": home_pond_flags,
        "shoreFishPerPond": shore_fish_per_pond,
        "regularBoars": reg_boars,
        "extraBoars": extra_boars,
        "corridorWolves": float(wolf_cnt),
        "allyFlankPocketConnected": topo.ally_flank_pocket_connected,
    }


def _extract_nomad_match(replay: ParsedReplay, match_size: str) -> dict[str, Any]:
    grid = build_spatial_grid(replay, arena_gates_passable=False)
    w, h = grid.w, grid.h
    n = w * h

    # Verify zero initial TCs
    init_tcs = [o for o in replay.objects if o.player_id > 0 and o.object_id == TC_OBJECT_ID]
    if init_tcs:
        raise ReplaySkipError("non_standard_settings", f"nomad replay has {len(init_tcs)} initial TCs")

    # Main island (largest 4-connected component of land_passable)
    visited = bytearray(n)
    best_comp: set[int] = set()
    total_land = 0
    for idx in range(n):
        if grid.land_passable[idx]:
            total_land += 1
        if not grid.land_passable[idx] or visited[idx]:
            continue
        visited[idx] = 1
        q = deque([idx])
        comp: set[int] = {idx}
        while q:
            u = q.popleft()
            ux, uy = u % w, u // w
            for dx, dy in DIRS_4:
                nx, ny = ux + dx, uy + dy
                if 0 <= nx < w and 0 <= ny < h:
                    v = ny * w + nx
                    if grid.land_passable[v] and not visited[v]:
                        visited[v] = 1
                        comp.add(v)
                        q.append(v)
        if len(comp) > len(best_comp):
            best_comp = comp

    main_island_ratio = (len(best_comp) / total_land) if total_land > 0 else 0.0
    sea_tiles = sum(1 for t in grid.terrains if t in WATER_ONLY_TERRAINS)
    sea_area_ratio = sea_tiles / n
    coast_cells = [(idx % w, idx // w) for idx in range(n) if grid.coastline_mask[idx]]
    coast_count = float(len(coast_cells))

    # Multi-source Dijkstra from coastline on water for coastlineToDeepFishTiles
    deep_fish = [o for o in replay.objects if o.player_id == 0 and o.object_id in DEEP_FISH_IDS]
    shore_fish = [o for o in replay.objects if o.player_id == 0 and o.object_id in SHORE_FISH_IDS]
    coast_water_seeds: list[tuple[int, float]] = []
    seen_cw: set[int] = set()
    for cx, cy in coast_cells:
        for dx, dy in DIRS_4:
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h:
                v = ny * w + nx
                if grid.water_passable[v] and v not in seen_cw:
                    seen_cw.add(v)
                    coast_water_seeds.append((v, 0.5))
    coast_to_deep: list[float] = []
    if coast_water_seeds and deep_fish:
        cw_dmap = dijkstra_8dir_no_squeeze(grid.water_passable, w, h, coast_water_seeds)
        for df in deep_fish:
            gx, gy = min(w - 1, max(0, int(df.x))), min(h - 1, max(0, int(df.y)))
            d = cw_dmap[gy * w + gx]
            if d < math.inf:
                coast_to_deep.append(d + 0.5)

    # Island resources per player
    p_cnt = float(len(replay.players))
    gold_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in GOLD_IDS)
    stone_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in STONE_IDS)
    relic_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in RELIC_IDS)
    livestock_cnt = sum(1 for o in replay.objects if o.object_id in LIVESTOCK_IDS)
    boar_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in BOAR_IDS)
    deer_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in DEER_IDS)
    berry_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in BERRY_IDS)
    chicken_cnt = sum(1 for o in replay.objects if o.player_id == 0 and o.object_id in CHICKEN_IDS)

    # Villager spawns, action summaries, TC drop & dock metrics
    vils_by_p: dict[int, list[ReplayObject]] = {pl.player_id: [] for pl in replay.players}
    for obj in replay.objects:
        if obj.player_id in vils_by_p and obj.object_id in VILLAGER_IDS:
            vils_by_p[obj.player_id].append(obj)

    excluded_dropouts = 0
    excluded_non_three = 0
    off_island_vils = 0
    total_vils = 0
    valid_tc: dict[int, tuple[float, float]] = {}
    tc_dmaps: dict[int, list[float]] = {}
    player_team = {pl.player_id: pl.team_group for pl in replay.players}

    vil_min_edges: list[float] = []
    vil_mid_edges: list[float] = []
    vil_max_edges: list[float] = []
    vil_centroid_d: list[float] = []
    vil_walk_mean: list[float] = []
    vil_walk_max: list[float] = []
    tc_drop_secs: list[float] = []
    tc_vil_queue_secs: list[float] = []
    abandon_flags: list[bool] = []
    tc_coast_dists: list[float] = []
    dock_flags: list[bool] = []
    dock_secs: list[float] = []
    dock_df1: list[float] = []
    dock_df2: list[float] = []
    dock_df3: list[float] = []
    r15_gold_flags: list[bool] = []
    r15_stone_flags: list[bool] = []
    r15_wood_flags: list[bool] = []
    r15_sfish_flags: list[bool] = []
    r15_gold_d: list[float] = []
    r15_stone_d: list[float] = []
    r15_wood_d: list[float] = []
    r15_sfish_d: list[float] = []
    per_player_elev: list[dict[str, Any]] = []

    gold_objs = [o for o in replay.objects if o.player_id == 0 and o.object_id in GOLD_IDS]
    stone_objs = [o for o in replay.objects if o.player_id == 0 and o.object_id in STONE_IDS]
    wood_xy = [(idx % w, idx // w) for idx in range(n) if grid.effective_wood_mask[idx]]

    for pl in replay.players:
        pid = pl.player_id
        vils = vils_by_p[pid]
        for v in vils:
            total_vils += 1
            gx, gy = min(w - 1, max(0, int(v.x))), min(h - 1, max(0, int(v.y)))
            if (gy * w + gx) not in best_comp:
                off_island_vils += 1

        act = replay.nomad_actions.get(pid)
        if act is None or act.early_dropout or act.tc_drop_x is None or act.tc_drop_y is None:
            excluded_dropouts += 1
            continue

        tx, ty = act.tc_drop_x, act.tc_drop_y
        valid_tc[pid] = (tx, ty)
        tbox = tc_box(tx, ty)
        dmap = dijkstra_from_box(grid.land_passable, w, h, tbox)
        tc_dmaps[pid] = dmap
        tc_drop_secs.append(act.tc_drop_sec or 0.0)
        # P2-4: safely skip None for first_vil_queue_sec
        if act.first_vil_queue_sec is not None:
            tc_vil_queue_secs.append(act.first_vil_queue_sec)
        abandon_flags.append(act.abandoned_rebuild)

        if len(vils) != 3:
            excluded_non_three += 1
        else:
            edges = sorted(
                math.hypot(vils[i].x - vils[j].x, vils[i].y - vils[j].y)
                for i in range(3)
                for j in range(i + 1, 3)
            )
            vil_min_edges.append(edges[0])
            vil_mid_edges.append(edges[1])
            vil_max_edges.append(edges[2])
            cx_v = sum(v.x for v in vils) / 3.0
            cy_v = sum(v.y for v in vils) / 3.0
            for v in vils:
                vil_centroid_d.append(math.hypot(v.x - cx_v, v.y - cy_v))
            walks: list[float] = []
            for v in vils:
                wd = walkable_distance_to_box(dmap, grid.land_passable, w, h, tbox, obj_tile_box(v.x, v.y))
                if wd is not None:
                    walks.append(wd)
            if walks:
                vil_walk_mean.append(sum(walks) / len(walks))
                vil_walk_max.append(max(walks))

        if coast_cells:
            tc_coast_dists.append(min(box_edge_distance(tbox, tile_box(cx, cy)) for cx, cy in coast_cells))

        has_dock = act.first_dock_sec is not None and act.first_dock_x is not None and act.first_dock_y is not None
        dock_flags.append(has_dock)
        if has_dock:
            assert act.first_dock_sec is not None and act.first_dock_x is not None and act.first_dock_y is not None
            dock_secs.append(act.first_dock_sec)
            if deep_fish:
                db = dock_box(act.first_dock_x, act.first_dock_y)
                wdmap = dijkstra_from_box(grid.water_passable, w, h, db)
                df_dists: list[float] = []
                for df in deep_fish:
                    wd = walkable_distance_to_box(wdmap, grid.water_passable, w, h, db, obj_tile_box(df.x, df.y))
                    if wd is not None:
                        df_dists.append(wd)
                df_dists.sort()
                if len(df_dists) >= 1:
                    dock_df1.append(df_dists[0])
                if len(df_dists) >= 2:
                    dock_df2.append(df_dists[1])
                if len(df_dists) >= 3:
                    dock_df3.append(df_dists[2])

        # 15-tile reachable resources around actual TC drop
        g15 = [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in gold_objs if math.hypot(o.x - tx, o.y - ty) <= 15.0]
        s15 = [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in stone_objs if math.hypot(o.x - tx, o.y - ty) <= 15.0]
        w15 = [box_edge_distance(tbox, tile_box(wx, wy)) for wx, wy in wood_xy if math.hypot(wx + 0.5 - tx, wy + 0.5 - ty) <= 15.0]
        f15 = [box_edge_distance(tbox, obj_tile_box(o.x, o.y)) for o in shore_fish if math.hypot(o.x - tx, o.y - ty) <= 15.0]
        r15_gold_flags.append(bool(g15))
        r15_stone_flags.append(bool(s15))
        r15_wood_flags.append(bool(w15))
        r15_sfish_flags.append(bool(f15))
        if g15:
            r15_gold_d.append(min(g15))
        if s15:
            r15_stone_d.append(min(s15))
        if w15:
            r15_wood_d.append(min(w15))
        if f15:
            r15_sfish_d.append(min(f15))

    if not valid_tc:
        raise ReplaySkipError("nomad_early_dropout", "no valid TC drops within window")

    # Nearest enemy & ally TC distances + close-drop rates (<18 / <25) + spatialRoutes + Nomad elevation
    gold_clusters = cluster_points(gold_objs)
    gold_cluster_cells = [(cl, _cluster_cells(cl, w, h)) for cl in gold_clusters]
    routes: dict[str, dict[str, Any]] = {}
    enemy_st_list: list[float] = []
    enemy_wk_list: list[float] = []
    ally_st_list: list[float] = []
    ally_wk_list: list[float] = []
    match_u18 = False
    match_u25 = False
    player_u18_flags: list[bool] = []
    player_u25_flags: list[bool] = []

    for pid, (tx, ty) in valid_tc.items():
        tbox = tc_box(tx, ty)
        enemies = [q for q in valid_tc if player_team[q] != player_team[pid]]
        ux, uy = _unit_vec(tx, ty, w / 2.0, h / 2.0)
        if enemies:
            best_e = min(enemies, key=lambda q: box_edge_distance(tbox, tc_box(*valid_tc[q])))
            ux, uy = _unit_vec(tx, ty, *valid_tc[best_e])
            st = box_edge_distance(tbox, tc_box(*valid_tc[best_e]))
            wk = walkable_distance_to_box(tc_dmaps[pid], grid.land_passable, w, h, tbox, tc_box(*valid_tc[best_e]))
            enemy_st_list.append(st)
            if wk is not None:
                enemy_wk_list.append(wk)
            _record_route(routes, "solo_to_nearest_enemy_tc_drop", "solo", "solo", "direct_enemy", "tc_drop", st, wk)
            u18 = st < 18.0
            u25 = st < 25.0
            player_u18_flags.append(u18)
            player_u25_flags.append(u25)
            if u18:
                match_u18 = True
            if u25:
                match_u25 = True

        nearest_gold: list[ReplayObject] | None = None
        if gold_cluster_cells:
            nearest_gold = min(
                gold_cluster_cells,
                key=lambda item: min(box_edge_distance(tbox, tile_box(gx, gy)) for gx, gy in item[1]),
            )[0]
        per_player_elev.append(
            {
                "playerId": pid,
                "role": "solo",
                "siteDistances": {},
                "herdKind": None,
                "hasDeer": False,
                "hasChicken": False,
                "goldExposure": None,
                "elevation": _extract_elevation_for_player(grid, tx, ty, nearest_gold, ux, uy),
            }
        )
        if match_size != "1v1":
            allies = [q for q in valid_tc if q != pid and player_team[q] == player_team[pid]]
            if allies:
                best_a = min(allies, key=lambda q: box_edge_distance(tbox, tc_box(*valid_tc[q])))
                st_a = box_edge_distance(tbox, tc_box(*valid_tc[best_a]))
                wk_a = walkable_distance_to_box(tc_dmaps[pid], grid.land_passable, w, h, tbox, tc_box(*valid_tc[best_a]))
                ally_st_list.append(st_a)
                if wk_a is not None:
                    ally_wk_list.append(wk_a)
                _record_route(routes, "solo_to_nearest_ally_tc_drop", "solo", "solo", "ally_adjacent", "tc_drop", st_a, wk_a)

    summary_metrics: dict[str, float | int] = {}
    if tc_drop_secs:
        s_sorted = sorted(tc_drop_secs)
        summary_metrics["tcDropSecMedian"] = round(s_sorted[len(s_sorted) // 2], 2)
    if enemy_st_list:
        summary_metrics["nearestEnemyTcTiles"] = round(min(enemy_st_list), 2)
    if "solo_to_nearest_enemy_tc_drop" in routes:
        r_d = routes["solo_to_nearest_enemy_tc_drop"]
        if r_d["walkable"]:
            summary_metrics["primaryRouteWalkableTiles"] = round(sum(r_d["walkable"]) / len(r_d["walkable"]), 2)
        if r_d["straight"]:
            summary_metrics["primaryRouteStraightTiles"] = round(sum(r_d["straight"]) / len(r_d["straight"]), 2)

    return {
        "players": per_player_elev,
        "midfieldMaxElevationRange": _midfield_elevation_range(grid),
        "spatialRoutes": routes,
        "summaryMetrics": summary_metrics,
        "revealMap": "explored" if replay.reveal_map_id == 1 else "normal",
        "mapSpecific": {
            "nomad": {
                "excludedEarlyDropoutSpawns": excluded_dropouts,
                "excludedNonThreeVilSpawns": excluded_non_three,
                "offIslandVils": off_island_vils,
                "totalVils": total_vils,
                "mainIslandLandRatio": main_island_ratio,
                "seaAreaRatio": sea_area_ratio,
                "coastlineTileCount": coast_count,
                "deepFishPerPlayer": len(deep_fish) / p_cnt,
                "shoreFishPerPlayer": len(shore_fish) / p_cnt,
                "usableLandTilesPerPlayer": total_land / p_cnt,
                "coastlineToDeepFish": coast_to_deep,
                "goldTilesPerPlayer": gold_cnt / p_cnt,
                "stoneTilesPerPlayer": stone_cnt / p_cnt,
                "relicCount": float(relic_cnt),
                "livestockPerPlayer": livestock_cnt / p_cnt,
                "boarPerPlayer": boar_cnt / p_cnt,
                "deerPerPlayer": deer_cnt / p_cnt,
                "berriesPerPlayer": berry_cnt / p_cnt,
                "chickenPerPlayer": chicken_cnt / p_cnt,
                "vilMinEdges": vil_min_edges,
                "vilMidEdges": vil_mid_edges,
                "vilMaxEdges": vil_max_edges,
                "vilCentroidD": vil_centroid_d,
                "vilWalkMean": vil_walk_mean,
                "vilWalkMax": vil_walk_max,
                "tcDropSecs": tc_drop_secs,
                "tcVilQueueSecs": tc_vil_queue_secs,
                "abandonFlags": abandon_flags,
                "tcCoastDists": tc_coast_dists,
                "dockFlags": dock_flags,
                "dockSecs": dock_secs,
                "dockDf1": dock_df1,
                "dockDf2": dock_df2,
                "dockDf3": dock_df3,
                "enemySt": enemy_st_list,
                "enemyWk": enemy_wk_list,
                "allySt": ally_st_list,
                "allyWk": ally_wk_list,
                "playerU18Flags": player_u18_flags,
                "playerU25Flags": player_u25_flags,
                "matchU18": match_u18,
                "matchU25": match_u25,
                "r15GoldFlags": r15_gold_flags,
                "r15StoneFlags": r15_stone_flags,
                "r15WoodFlags": r15_wood_flags,
                "r15SfishFlags": r15_sfish_flags,
                "r15GoldD": r15_gold_d,
                "r15StoneD": r15_stone_d,
                "r15WoodD": r15_wood_d,
                "r15SfishD": r15_sfish_d,
            }
        },
    }
