"""Spatial grid builders, edge-aligned 8-dir Dijkstra, ring roles, elevation, and iterative Dinic min-cut."""

from __future__ import annotations

import heapq
import math
from collections import deque
from dataclasses import dataclass
from typing import Iterable, Sequence

from .catalog import (
    AMPHIBIOUS_TERRAINS,
    BF_MAX_FLOW_CAP,
    BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
    CLIFF_IDS,
    EFFECTIVE_WOODLINE_MIN_TREES,
    FOREST_TERRAINS,
    GATE_CENTER_IDS,
    GATE_POST_IDS,
    IMPASSABLE_NON_WATER_TERRAINS,
    STONE_WALL_IDS,
    TREE_IDS,
    WATER_ONLY_TERRAINS,
)
from .parser import ParsedReplay

SQRT2 = math.sqrt(2.0)
DIRS_4: tuple[tuple[int, int], ...] = ((1, 0), (-1, 0), (0, 1), (0, -1))
DIRS_8: tuple[tuple[int, int], ...] = (
    (1, 0), (-1, 0), (0, 1), (0, -1),
    (1, 1), (1, -1), (-1, 1), (-1, -1),
)
Box = tuple[float, float, float, float]  # (x0, y0, x1, y1)


def tc_box(x: float, y: float) -> Box:
    return (x - 2.0, y - 2.0, x + 2.0, y + 2.0)


def dock_box(x: float, y: float) -> Box:
    return (x - 1.5, y - 1.5, x + 1.5, y + 1.5)


def tile_box(gx: int, gy: int) -> Box:
    return (float(gx), float(gy), float(gx + 1), float(gy + 1))


def obj_tile_box(x: float, y: float) -> Box:
    return tile_box(int(math.floor(x)), int(math.floor(y)))


def box_edge_distance(a: Box, b: Box) -> float:
    dx = max(0.0, a[0] - b[2], b[0] - a[2])
    dy = max(0.0, a[1] - b[3], b[1] - a[3])
    return math.hypot(dx, dy)


def point_to_box_distance(px: float, py: float, b: Box) -> float:
    dx = max(0.0, b[0] - px, px - b[2])
    dy = max(0.0, b[1] - py, py - b[3])
    return math.hypot(dx, dy)


def box_cells(b: Box, w: int, h: int) -> set[tuple[int, int]]:
    x0 = max(0, int(math.floor(b[0] + 1e-9)))
    y0 = max(0, int(math.floor(b[1] + 1e-9)))
    x1 = min(w, int(math.ceil(b[2] - 1e-9)))
    y1 = min(h, int(math.ceil(b[3] - 1e-9)))
    return {(x, y) for y in range(y0, y1) for x in range(x0, x1)}


def _connected_components(mask: bytearray, w: int, h: int, dirs: Sequence[tuple[int, int]]) -> list[list[int]]:
    visited = bytearray(w * h)
    comps: list[list[int]] = []
    for idx in range(w * h):
        if not mask[idx] or visited[idx]:
            continue
        visited[idx] = 1
        q = deque([idx])
        comp = [idx]
        while q:
            cur = q.popleft()
            cx, cy = cur % w, cur // w
            for dx, dy in dirs:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and 0 <= ny < h:
                    nidx = ny * w + nx
                    if mask[nidx] and not visited[nidx]:
                        visited[nidx] = 1
                        q.append(nidx)
                        comp.append(nidx)
        comps.append(comp)
    return comps


@dataclass
class SpatialGrid:
    w: int
    h: int
    terrains: bytes
    elevations: tuple[int, ...]
    land_passable: bytearray
    water_passable: bytearray
    tree_mask: bytearray
    effective_wood_mask: bytearray
    cliff_mask: bytearray
    wall_mask: bytearray
    gate_mask: bytearray
    slope_mask: bytearray
    coastline_mask: bytearray
    wood_components: list[list[int]]


def build_spatial_grid(replay: ParsedReplay, arena_gates_passable: bool = False) -> SpatialGrid:
    w, h = replay.size_x, replay.size_y
    n = w * h
    terrains = replay.terrains
    elevs = replay.elevations

    tree_mask = bytearray(n)
    cliff_mask = bytearray(n)
    wall_mask = bytearray(n)
    gate_mask = bytearray(n)
    raw_forest = bytearray(n)

    for idx in range(n):
        if terrains[idx] in FOREST_TERRAINS:
            raw_forest[idx] = 1
            tree_mask[idx] = 1

    for obj in replay.objects:
        gx = min(w - 1, max(0, int(math.floor(obj.x))))
        gy = min(h - 1, max(0, int(math.floor(obj.y))))
        idx = gy * w + gx
        oid = obj.object_id
        if obj.player_id == 0:
            if oid in TREE_IDS:
                tree_mask[idx] = 1
            elif oid in CLIFF_IDS:
                cliff_mask[idx] = 1
        else:
            if oid in STONE_WALL_IDS or oid in GATE_POST_IDS:
                wall_mask[idx] = 1
            elif oid in GATE_CENTER_IDS:
                # 4-tile gate center spans only the 2 middle passable tiles (|dx|, |dy| <= 0.6), never perpendicular wall sides
                gate_mask[idx] = 1
                for dx, dy in DIRS_8:
                    nx, ny = gx + dx, gy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        if abs((nx + 0.5) - obj.x) <= 0.6 and abs((ny + 0.5) - obj.y) <= 0.6:
                            gate_mask[ny * w + nx] = 1

    # Remove gate_mask overlaps with gate posts
    for obj in replay.objects:
        if obj.player_id > 0 and obj.object_id in GATE_POST_IDS:
            gx = min(w - 1, max(0, int(math.floor(obj.x))))
            gy = min(h - 1, max(0, int(math.floor(obj.y))))
            gate_mask[gy * w + gx] = 0
            wall_mask[gy * w + gx] = 1

    # Effective woodlines: forest terrain OR 8-connected tree cluster >= EFFECTIVE_WOODLINE_MIN_TREES
    effective_wood_mask = bytearray(n)
    wood_components: list[list[int]] = []
    for comp in _connected_components(tree_mask, w, h, DIRS_8):
        if len(comp) >= EFFECTIVE_WOODLINE_MIN_TREES or any(raw_forest[c] for c in comp):
            wood_components.append(comp)
            for c in comp:
                effective_wood_mask[c] = 1

    land_passable = bytearray(n)
    water_passable = bytearray(n)
    for idx in range(n):
        t = terrains[idx]
        is_water_only = t in WATER_ONLY_TERRAINS
        is_amphib = t in AMPHIBIOUS_TERRAINS
        is_impass = t in IMPASSABLE_NON_WATER_TERRAINS
        if not is_water_only and not is_impass and not tree_mask[idx] and not cliff_mask[idx] and not wall_mask[idx]:
            land_passable[idx] = 1
        if arena_gates_passable and gate_mask[idx] and not wall_mask[idx]:
            land_passable[idx] = 1
        if (is_water_only or is_amphib) and not tree_mask[idx] and not cliff_mask[idx]:
            water_passable[idx] = 1

    # Unbuildable slope tiles: 8-neighbor has different elevation
    slope_mask = bytearray(n)
    coastline_mask = bytearray(n)
    for y in range(h):
        row_off = y * w
        for x in range(w):
            idx = row_off + x
            e0 = elevs[idx]
            for dx, dy in DIRS_8:
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and elevs[ny * w + nx] != e0:
                    slope_mask[idx] = 1
                    break
            if terrains[idx] not in WATER_ONLY_TERRAINS and terrains[idx] not in IMPASSABLE_NON_WATER_TERRAINS:
                for dx, dy in DIRS_4:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and terrains[ny * w + nx] in WATER_ONLY_TERRAINS:
                        coastline_mask[idx] = 1
                        break

    return SpatialGrid(
        w=w,
        h=h,
        terrains=terrains,
        elevations=elevs,
        land_passable=land_passable,
        water_passable=water_passable,
        tree_mask=tree_mask,
        effective_wood_mask=effective_wood_mask,
        cliff_mask=cliff_mask,
        wall_mask=wall_mask,
        gate_mask=gate_mask,
        slope_mask=slope_mask,
        coastline_mask=coastline_mask,
        wood_components=wood_components,
    )


def _adjacent_border_seeds(box: Box, passable: bytearray, w: int, h: int) -> list[tuple[int, float]]:
    """Return passable cells outside box directly adjacent to box with exact half-step offset."""
    inside = box_cells(box, w, h)
    ortho: set[tuple[int, int]] = set()
    diag: set[tuple[int, int]] = set()
    for bx, by in inside:
        for dx, dy in DIRS_4:
            nx, ny = bx + dx, by + dy
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in inside and passable[ny * w + nx]:
                ortho.add((nx, ny))
        for dx, dy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            nx, ny = bx + dx, by + dy
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in inside and passable[ny * w + nx]:
                # No corner squeezing: at least one shared orthogonal tile must be passable
                c1_ok = (bx + dx, by) in inside or passable[by * w + (bx + dx)]
                c2_ok = (bx, by + dy) in inside or passable[(by + dy) * w + bx]
                if c1_ok and c2_ok:
                    # Both adjacent to inside means corner of box; require at least one exterior ortho neighbor passable
                    o1 = (bx + dx, by) not in inside and passable[by * w + (bx + dx)]
                    o2 = (bx, by + dy) not in inside and passable[(by + dy) * w + bx]
                    if o1 or o2:
                        diag.add((nx, ny))
    seeds: list[tuple[int, float]] = []
    for cx, cy in ortho | (diag - ortho):
        seeds.append((cy * w + cx, point_to_box_distance(cx + 0.5, cy + 0.5, box)))
    return seeds


def dijkstra_8dir_no_squeeze(
    passable: bytearray,
    w: int,
    h: int,
    seeds: Sequence[tuple[int, float]],
    max_dist: float | None = None,
) -> list[float]:
    """Multi-source weighted 8-neighbor Dijkstra forbidding diagonal corner squeezing."""
    inf = math.inf
    dist = [inf] * (w * h)
    heap: list[tuple[float, int]] = []
    for idx, d0 in seeds:
        if d0 < dist[idx]:
            dist[idx] = d0
            heapq.heappush(heap, (d0, idx))

    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        if max_dist is not None and d > max_dist:
            break
        ux, uy = u % w, u // w
        for dx, dy in DIRS_8:
            nx, ny = ux + dx, uy + dy
            if not (0 <= nx < w and 0 <= ny < h):
                continue
            v = ny * w + nx
            if not passable[v]:
                continue
            if dx != 0 and dy != 0:
                # Forbid diagonal squeeze when BOTH orthogonal neighbors are impassable
                if not passable[uy * w + nx] and not passable[ny * w + ux]:
                    continue
                nd = d + SQRT2
            else:
                nd = d + 1.0
            if nd < dist[v]:
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    return dist


def dijkstra_from_box(passable: bytearray, w: int, h: int, src_box: Box, max_dist: float | None = None) -> list[float]:
    seeds = _adjacent_border_seeds(src_box, passable, w, h)
    if not seeds:
        # Fallback: include passable cells inside box
        seeds = [(y * w + x, 0.0) for x, y in box_cells(src_box, w, h) if passable[y * w + x]]
    return dijkstra_8dir_no_squeeze(passable, w, h, seeds, max_dist=max_dist)


def walkable_distance_to_box(
    dist_map: Sequence[float],
    passable: bytearray,
    w: int,
    h: int,
    src_box: Box,
    dst_box: Box,
) -> float | None:
    """Measure edge-aligned walkable distance from precomputed src_box dist_map to dst_box."""
    straight = box_edge_distance(src_box, dst_box)
    if straight < 1e-9:
        return 0.0
    dst_seeds = _adjacent_border_seeds(dst_box, passable, w, h)
    best = math.inf
    for idx, offset in dst_seeds:
        d = dist_map[idx]
        if d < math.inf:
            cand = d + offset
            if cand < best:
                best = cand
    if best == math.inf:
        for x, y in box_cells(dst_box, w, h):
            d = dist_map[y * w + x]
            if d < best:
                best = d
    if best == math.inf:
        return None
    return max(straight, best)


def walkable_distance_to_cells(
    dist_map: Sequence[float],
    passable: bytearray,
    w: int,
    h: int,
    src_box: Box,
    target_cells: Iterable[tuple[int, int]],
) -> tuple[float | None, float | None]:
    """Return (min_straight_edge, min_walkable_edge) from src_box to a set of 1x1 target tiles."""
    best_straight = math.inf
    best_walk = math.inf
    for gx, gy in target_cells:
        tb = tile_box(gx, gy)
        st = box_edge_distance(src_box, tb)
        if st < best_straight:
            best_straight = st
        wd = walkable_distance_to_box(dist_map, passable, w, h, src_box, tb)
        if wd is not None and wd < best_walk:
            best_walk = wd
    s_out = None if best_straight == math.inf else best_straight
    w_out = None if best_walk == math.inf else (max(s_out, best_walk) if s_out is not None else best_walk)
    return s_out, w_out


def assign_ring_roles(
    players: Sequence[tuple[int, int, float, float]],  # (player_id, team_group, tc_x, tc_y)
    w: int,
    h: int,
    spawn_layout_kind: str,
) -> dict[int, dict[str, object]]:
    """Assign ring-team roles (solo/flank/pocket) and ordered arc positions per team."""
    if spawn_layout_kind == "scattered_nomad" or len(players) == 2:
        out: dict[int, dict[str, object]] = {}
        for pid, team, x, y in players:
            angle = math.atan2(y - h / 2.0, x - w / 2.0) % (2.0 * math.pi)
            out[pid] = {"role": "solo", "team": team, "arc_idx": 0, "angle": angle, "side": "center"}
        return out

    cx, cy = w / 2.0, h / 2.0
    by_team: dict[int, list[tuple[int, float]]] = {0: [], 1: []}
    for pid, team, x, y in players:
        angle = math.atan2(y - cy, x - cx) % (2.0 * math.pi)
        by_team[team].append((pid, angle))

    def order_arc(team_pts: list[tuple[int, float]]) -> list[tuple[int, float]]:
        pts = sorted(team_pts, key=lambda item: item[1])
        m = len(pts)
        if m <= 1:
            return pts
        # Break circular ring at the largest angular gap
        max_gap = -1.0
        cut_idx = 0
        for i in range(m):
            a1 = pts[i][1]
            a2 = pts[(i + 1) % m][1] + (2.0 * math.pi if i == m - 1 else 0.0)
            gap = a2 - a1
            if gap > max_gap:
                max_gap = gap
                cut_idx = (i + 1) % m
        return pts[cut_idx:] + pts[:cut_idx]

    t0 = order_arc(by_team[0])
    t1 = order_arc(by_team[1])
    # Align t1 orientation so t1[0] is angularly closest to t0[0] (same flank side A)
    def ang_dist(a: float, b: float) -> float:
        diff = abs(a - b) % (2.0 * math.pi)
        return min(diff, 2.0 * math.pi - diff)

    if len(t0) >= 2 and len(t1) >= 2:
        if ang_dist(t0[0][1], t1[-1][1]) < ang_dist(t0[0][1], t1[0][1]):
            t1.reverse()

    result: dict[int, dict[str, object]] = {}
    for team_id, ordered in ((0, t0), (1, t1)):
        m = len(ordered)
        for idx, (pid, ang) in enumerate(ordered):
            if idx == 0 or idx == m - 1:
                role = "flank"
                side = "side_a" if idx == 0 else "side_b"
            else:
                role = "pocket"
                if m == 3:
                    side = "center"
                else:
                    side = "side_a" if idx < m / 2.0 else "side_b"
            result[pid] = {"role": role, "team": team_id, "arc_idx": idx, "angle": ang, "side": side}
    return result


# ---------------------------------------------------------------------------
# Black Forest Team-vs-Team iterative stack Dinic min vertex cut (P1-1 + P2-3)
# ---------------------------------------------------------------------------

class _Edge:
    __slots__ = ("to", "rev", "cap")

    def __init__(self, to: int, rev: int, cap: int) -> None:
        self.to = to
        self.rev = rev
        self.cap = cap


def _add_edge(adj: list[list[_Edge]], u: int, v: int, cap: int) -> None:
    fwd = _Edge(v, len(adj[v]), cap)
    bwd = _Edge(u, len(adj[u]), 0)
    adj[u].append(fwd)
    adj[v].append(bwd)


def dinic_unit_vertex_cut(
    passable_4: bytearray,
    w: int,
    h: int,
    source_cells: set[int],
    sink_cells: set[int],
    max_flow_cap: int = BF_MAX_FLOW_CAP,
) -> tuple[int, set[int], set[int]]:
    """Iterative-stack Dinic on unit-capacity split-vertex 4-grid.

    Returns (max_flow, s_side_cut_cells, t_side_cut_cells).
    Zero Python recursion, safe for 220x220 grids.
    """
    # Collect active vertices reachable from source_cells in 4-connected passable_4
    seen = bytearray(w * h)
    q = deque(source_cells)
    for s in source_cells:
        seen[s] = 1
    active: list[int] = []
    sink_reached = False
    while q:
        u = q.popleft()
        active.append(u)
        if u in sink_cells:
            sink_reached = True
        ux, uy = u % w, u // w
        for dx, dy in DIRS_4:
            nx, ny = ux + dx, uy + dy
            if 0 <= nx < w and 0 <= ny < h:
                v = ny * w + nx
                if passable_4[v] and not seen[v]:
                    seen[v] = 1
                    q.append(v)

    if not sink_reached:
        return 0, set(), set()

    cell_to_slot = {cell: i for i, cell in enumerate(active)}
    num_cells = len(active)
    s_star = 2 * num_cells
    t_star = s_star + 1
    n_nodes = t_star + 1
    adj: list[list[_Edge]] = [[] for _ in range(n_nodes)]
    inf_cap = max_flow_cap + 10

    for i, cell in enumerate(active):
        v_in = 2 * i
        v_out = v_in + 1
        in_src = cell in source_cells
        in_snk = cell in sink_cells
        if in_src:
            _add_edge(adj, s_star, v_out, inf_cap)
            _add_edge(adj, v_in, v_out, inf_cap)
        elif in_snk:
            _add_edge(adj, v_in, t_star, inf_cap)
            _add_edge(adj, v_in, v_out, inf_cap)
        else:
            _add_edge(adj, v_in, v_out, 1)

        ux, uy = cell % w, cell // w
        for dx, dy in DIRS_4:
            nx, ny = ux + dx, uy + dy
            if 0 <= nx < w and 0 <= ny < h:
                nb = ny * w + nx
                j = cell_to_slot.get(nb)
                if j is not None:
                    _add_edge(adj, v_out, 2 * j, inf_cap)

    total_flow = 0
    while total_flow < max_flow_cap:
        level = [-1] * n_nodes
        level[s_star] = 0
        bq = deque([s_star])
        while bq:
            u = bq.popleft()
            lu = level[u] + 1
            for e in adj[u]:
                if e.cap > 0 and level[e.to] < 0:
                    level[e.to] = lu
                    bq.append(e.to)
        if level[t_star] < 0:
            break

        it = [0] * n_nodes
        while total_flow < max_flow_cap:
            path_nodes = [s_star]
            path_edges: list[_Edge] = []
            found = False
            while path_nodes:
                u = path_nodes[-1]
                if u == t_star:
                    found = True
                    break
                edges = adj[u]
                advanced = False
                while it[u] < len(edges):
                    e = edges[it[u]]
                    if e.cap > 0 and level[e.to] == level[u] + 1:
                        path_nodes.append(e.to)
                        path_edges.append(e)
                        advanced = True
                        break
                    it[u] += 1
                if not advanced:
                    level[u] = -1
                    path_nodes.pop()
                    if path_edges:
                        path_edges.pop()
                        it[path_nodes[-1]] += 1
            if not found:
                break
            for e in path_edges:
                e.cap -= 1
                adj[e.to][e.rev].cap += 1
            total_flow += 1

    # S-side reachable set in residual graph
    reach_s = bytearray(n_nodes)
    reach_s[s_star] = 1
    rq = deque([s_star])
    while rq:
        u = rq.popleft()
        for e in adj[u]:
            if e.cap > 0 and not reach_s[e.to]:
                reach_s[e.to] = 1
                rq.append(e.to)

    # T-side reverse-reachable set in residual graph (for equal-width midpoint P2-3)
    reach_t = bytearray(n_nodes)
    reach_t[t_star] = 1
    tq = deque([t_star])
    while tq:
        u = tq.popleft()
        for e in adj[u]:
            rev_e = adj[e.to][e.rev]
            if rev_e.cap > 0 and not reach_t[e.to]:
                reach_t[e.to] = 1
                tq.append(e.to)

    cut_s: set[int] = set()
    cut_t: set[int] = set()
    for i, cell in enumerate(active):
        if cell in source_cells or cell in sink_cells:
            continue
        v_in, v_out = 2 * i, 2 * i + 1
        if reach_s[v_in] and not reach_s[v_out]:
            cut_s.add(cell)
        if reach_t[v_out] and not reach_t[v_in]:
            cut_t.add(cell)

    return total_flow, cut_s, cut_t


def _bfs_4_distances(passable_4: bytearray, w: int, h: int, start_cells: Iterable[int]) -> list[int]:
    dist = [-1] * (w * h)
    q: deque[int] = deque()
    for c in start_cells:
        if 0 <= c < w * h and passable_4[c] and dist[c] < 0:
            dist[c] = 0
            q.append(c)
    while q:
        u = q.popleft()
        du = dist[u] + 1
        ux, uy = u % w, u // w
        for dx, dy in DIRS_4:
            nx, ny = ux + dx, uy + dy
            if 0 <= nx < w and 0 <= ny < h:
                v = ny * w + nx
                if passable_4[v] and dist[v] < 0:
                    dist[v] = du
                    q.append(v)
    return dist


def _base_disk_cells(passable_4: bytearray, w: int, h: int, tc_x: float, tc_y: float, radius: float) -> set[int]:
    seeds = [idx for idx, _ in _adjacent_border_seeds(tc_box(tc_x, tc_y), passable_4, w, h)]
    if not seeds:
        gx, gy = min(w - 1, max(0, int(tc_x))), min(h - 1, max(0, int(tc_y)))
        for r in range(1, 5):
            for dy in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    nx, ny = gx + dx, gy + dy
                    if 0 <= nx < w and 0 <= ny < h and passable_4[ny * w + nx]:
                        seeds.append(ny * w + nx)
            if seeds:
                break
    disk: set[int] = set(seeds)
    q = deque(seeds)
    r2 = radius * radius
    while q:
        u = q.popleft()
        ux, uy = u % w, u // w
        for dx, dy in DIRS_4:
            nx, ny = ux + dx, uy + dy
            if 0 <= nx < w and 0 <= ny < h:
                v = ny * w + nx
                if passable_4[v] and v not in disk:
                    if (nx + 0.5 - tc_x) ** 2 + (ny + 0.5 - tc_y) ** 2 <= r2:
                        disk.add(v)
                        q.append(v)
    return disk


def _bresenham_all_forest(x0: int, y0: int, x1: int, y1: int, forest_mask: bytearray, w: int) -> bool:
    """Return True if all strictly intermediate Bresenham grid cells lie in forest_mask."""
    dx = abs(x1 - x0)
    dy = abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx - dy
    x, y = x0, y0
    steps = 0
    while True:
        if (x, y) != (x0, y0) and (x, y) != (x1, y1):
            if not forest_mask[y * w + x]:
                return False
            steps += 1
        if x == x1 and y == y1:
            break
        e2 = 2 * err
        if e2 > -dy:
            err -= dy
            x += sx
        if e2 < dx:
            err += dx
            y += sy
    return steps > 0


@dataclass
class BlackForestTopologyResult:
    valid: bool
    skip_reason: str | None
    sector_bands: dict[str, list[dict[str, float | int | bool]]]
    all_bands: list[dict[str, float | int | bool]]
    thin_forest_wall_tiles: float | None
    ally_flank_pocket_connected: list[bool]
    team_components: tuple[set[int], set[int]]
    blocked_cut_cells: set[int]
    main_corridor_path_cells: set[int]


def analyze_black_forest_topology(
    grid: SpatialGrid,
    players_tc: dict[int, tuple[float, float]],
    roles: dict[int, dict[str, object]],
    *,
    noise_min_keep: int = BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
    cut_exclude_radius: float = 12.0,
) -> BlackForestTopologyResult:
    """Run Team-vs-Team iterative stack Dinic min-cut, sector attribution, thin wall, and ally connectivity."""
    w, h = grid.w, grid.h
    n = w * h

    # 1. Denoise tree mask: remove 8-connected tree islands with area < noise_min_keep
    denoised_forest = bytearray(n)
    for comp in _connected_components(grid.tree_mask, w, h, DIRS_8):
        if len(comp) >= noise_min_keep:
            for c in comp:
                denoised_forest[c] = 1

    passable_4 = bytearray(n)
    for idx in range(n):
        t = grid.terrains[idx]
        if (
            t not in WATER_ONLY_TERRAINS
            and t not in IMPASSABLE_NON_WATER_TERRAINS
            and not grid.cliff_mask[idx]
            and not denoised_forest[idx]
        ):
            passable_4[idx] = 1

    team0 = [pid for pid, info in roles.items() if info["team"] == 0]
    team1 = [pid for pid, info in roles.items() if info["team"] == 1]

    # 2. Build disjoint BaseDisks with 8 -> 4 -> 2 step-down protection
    source_cells: set[int] = set()
    sink_cells: set[int] = set()
    chosen_radius = 0.0
    for r_base in (8.0, 4.0, 2.0):
        s_try: set[int] = set()
        t_try: set[int] = set()
        for pid in team0:
            s_try |= _base_disk_cells(passable_4, w, h, *players_tc[pid], r_base)
        for pid in team1:
            t_try |= _base_disk_cells(passable_4, w, h, *players_tc[pid], r_base)
        if not s_try or not t_try or (s_try & t_try):
            continue
        adjacent = False
        for c in s_try:
            cx, cy = c % w, c // w
            for dx, dy in DIRS_4:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and 0 <= ny < h and (ny * w + nx) in t_try:
                    adjacent = True
                    break
            if adjacent:
                break
        if not adjacent:
            source_cells, sink_cells, chosen_radius = s_try, t_try, r_base
            break

    if chosen_radius == 0.0:
        return BlackForestTopologyResult(False, "bf_no_forest_barrier", {}, [], None, [], (set(), set()), set(), set())

    # 3. Iterative Dinic min-cut (safety net up to 6 rounds)
    work_pass = bytearray(passable_4)
    all_cut_cells: set[int] = set()
    raw_bands: list[tuple[list[int], list[int]]] = []  # (s_band, t_band_or_s)

    for _round in range(6):
        flow, cut_s, cut_t = dinic_unit_vertex_cut(work_pass, w, h, source_cells, sink_cells)
        if flow == 0 or not cut_s:
            break
        if flow >= BF_MAX_FLOW_CAP:
            return BlackForestTopologyResult(False, "bf_no_forest_barrier", {}, [], None, [], (set(), set()), set(), set())

        # Decompose cut_s (and cut_t) into 8-connected bands
        mask_s = bytearray(n)
        for c in cut_s:
            mask_s[c] = 1
        bands_s = _connected_components(mask_s, w, h, DIRS_8)

        mask_t = bytearray(n)
        for c in cut_t:
            mask_t[c] = 1
        bands_t = _connected_components(mask_t, w, h, DIRS_8) if cut_t else []

        # Guard: reject TC-ring wrap cut (all cells <= 9 tiles from any TC and width > 30)
        for b in bands_s:
            if len(b) > 30:
                for tx, ty in players_tc.values():
                    if all(math.hypot((c % w) + 0.5 - tx, (c // w) + 0.5 - ty) <= 9.0 for c in b):
                        return BlackForestTopologyResult(False, "bf_no_forest_barrier", {}, [], None, [], (set(), set()), set(), set())

        # Match each s-band to closest equal-width t-band (P2-3 midpoint)
        used_t: set[int] = set()
        for b in bands_s:
            bx = sum((c % w) + 0.5 for c in b) / len(b)
            by = sum((c // w) + 0.5 for c in b) / len(b)
            matched_t = b
            best_d = math.inf
            best_ti = -1
            for ti, bt in enumerate(bands_t):
                if ti in used_t or len(bt) != len(b):
                    continue
                tx = sum((c % w) + 0.5 for c in bt) / len(bt)
                ty = sum((c // w) + 0.5 for c in bt) / len(bt)
                d = math.hypot(bx - tx, by - ty)
                if d < best_d:
                    best_d = d
                    best_ti = ti
            if best_ti >= 0:
                used_t.add(best_ti)
                matched_t = bands_t[best_ti]
            raw_bands.append((b, matched_t))

        for c in cut_s:
            work_pass[c] = 0
            all_cut_cells.add(c)

    if not raw_bands:
        return BlackForestTopologyResult(False, "bf_no_forest_barrier", {}, [], None, [], (set(), set()), set(), set())

    # 4. Post-cut components Comp(Team 1) and Comp(Team 2)
    d_team0_all = _bfs_4_distances(work_pass, w, h, source_cells)
    d_team1_all = _bfs_4_distances(work_pass, w, h, sink_cells)
    comp0 = {i for i, d in enumerate(d_team0_all) if d >= 0}
    comp1 = {i for i, d in enumerate(d_team1_all) if d >= 0}

    # Per-player BFS inside own team component (sector attribution) AND on unblocked passable_4 (symmetric chokePositionBias)
    player_dists: dict[int, list[int]] = {}
    pre_player_dists: dict[int, list[int]] = {}
    for pid, (tx, ty) in players_tc.items():
        disk = _base_disk_cells(work_pass, w, h, tx, ty, min(chosen_radius, 4.0))
        player_dists[pid] = _bfs_4_distances(work_pass, w, h, disk)
        pre_player_dists[pid] = _bfs_4_distances(passable_4, w, h, disk)

    # Also compute pre-cut unweighted shortest paths per front pair to distinguish main vs side choke
    def shortest_path_cells(p_a: int, p_b: int) -> set[int]:
        sa = _base_disk_cells(passable_4, w, h, *players_tc[p_a], 3.0)
        sb = _base_disk_cells(passable_4, w, h, *players_tc[p_b], 3.0)
        parent = [-1] * n
        q = deque(sa)
        for c in sa:
            parent[c] = c
        hit = -1
        while q:
            u = q.popleft()
            if u in sb:
                hit = u
                break
            ux, uy = u % w, u // w
            for dx, dy in DIRS_4:
                nx, ny = ux + dx, uy + dy
                if 0 <= nx < w and 0 <= ny < h:
                    v = ny * w + nx
                    if passable_4[v] and parent[v] < 0:
                        parent[v] = u
                        q.append(v)
        path: set[int] = set()
        if hit >= 0:
            cur = hit
            while cur >= 0 and parent[cur] != cur:
                path.add(cur)
                cur = parent[cur]
            path.add(cur)
        return path

    def dist_player_to_band(pid: int, band: Sequence[int]) -> float:
        dmap = player_dists[pid]
        best = math.inf
        for c in band:
            cx, cy = c % w, c // w
            for dx, dy in DIRS_4:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and 0 <= ny < h:
                    d = dmap[ny * w + nx]
                    if d >= 0 and d + 1 < best:
                        best = float(d + 1)
        if best == math.inf:
            tx, ty = players_tc[pid]
            best = min(math.hypot((c % w) + 0.5 - tx, (c // w) + 0.5 - ty) for c in band)
        return best

    def pre_dist_player_to_band(pid: int, band: Sequence[int]) -> float:
        dmap = pre_player_dists[pid]
        best = math.inf
        for c in band:
            d = dmap[c]
            if d >= 0 and d < best:
                best = float(d)
        if best == math.inf:
            tx, ty = players_tc[pid]
            best = min(math.hypot((c % w) + 0.5 - tx, (c // w) + 0.5 - ty) for c in band)
        return best

    is_1v1 = len(players_tc) == 2
    sector_bands: dict[str, list[dict[str, float | int | bool]]] = {}
    all_bands: list[dict[str, float | int | bool]] = []

    for b_s, b_t in raw_bands:
        d0_by_p = {p: dist_player_to_band(p, b_s) for p in team0}
        d1_by_p = {p: dist_player_to_band(p, b_t) for p in team1}
        p0 = min(d0_by_p, key=lambda p: d0_by_p[p])
        p1 = min(d1_by_p, key=lambda p: d1_by_p[p])

        # Equal-width midpoint distance on unblocked passable_4 for symmetric 4-BFS chokePositionBias
        if b_t is not b_s:
            d0_mid = 0.5 * (pre_dist_player_to_band(p0, b_s) + pre_dist_player_to_band(p0, b_t))
            d1_mid = 0.5 * (pre_dist_player_to_band(p1, b_s) + pre_dist_player_to_band(p1, b_t))
        else:
            d0_mid = pre_dist_player_to_band(p0, b_s)
            d1_mid = pre_dist_player_to_band(p1, b_s)
        denom = d0_mid + d1_mid
        bias = min(d0_mid, d1_mid) / denom if denom > 1e-9 else 0.5

        if is_1v1:
            sector = "solo"
        else:
            r0, s0 = str(roles[p0]["role"]), str(roles[p0]["side"])
            r1, s1 = str(roles[p1]["role"]), str(roles[p1]["side"])
            if r0 == "pocket" and r1 == "pocket":
                sector = "center"
            elif r0 == "flank" and r1 == "flank" and s0 == s1:
                sector = f"flank_{s0}"
            elif r0 == "flank" and r1 == "flank":
                # P2-3: cross-side flanks -> nearer flank end (symmetric midpoint distance)
                sector = f"flank_{s0}" if d0_mid <= d1_mid else f"flank_{s1}"
            elif r0 == "flank":
                # P2-3: flank + pocket -> flank end
                sector = f"flank_{s0}"
            else:
                sector = f"flank_{s1}"

        cx_b = sum((c % w) + 0.5 for c in b_s) / len(b_s)
        cy_b = sum((c // w) + 0.5 for c in b_s) / len(b_s)
        entry: dict[str, float | int | bool] = {
            "width": len(b_s),
            "bias": min(0.5, max(0.0, bias)),
            "sector": sector,
            "cx": cx_b,
            "cy": cy_b,
            "is_main": False,
            "cells_set": set(b_s),
        }
        sector_bands.setdefault(sector, []).append(entry)
        all_bands.append(entry)

    # Mark main choke per active front sector via pre-cut shortest path intersection (or nearest/widest fallback)
    front_pairs: dict[str, tuple[int, int]] = {}
    if is_1v1:
        front_pairs["solo"] = (team0[0], team1[0])
    else:
        for side_label in ("side_a", "side_b"):
            f0 = [p for p in team0 if roles[p]["role"] == "flank" and roles[p]["side"] == side_label]
            f1 = [p for p in team1 if roles[p]["role"] == "flank" and roles[p]["side"] == side_label]
            if f0 and f1:
                front_pairs[f"flank_{side_label}"] = (f0[0], f1[0])

    main_corridor_path_cells: set[int] = set()
    for sec, bands_list in sector_bands.items():
        if sec == "center":
            continue
        pair = front_pairs.get(sec)
        picked = False
        if pair is not None:
            sp = shortest_path_cells(pair[0], pair[1])
            p0_xy, p1_xy = players_tc[pair[0]], players_tc[pair[1]]
            for cell in sp:
                cx, cy = (cell % w) + 0.5, (cell // w) + 0.5
                if math.hypot(cx - p0_xy[0], cy - p0_xy[1]) > 15.0 and math.hypot(cx - p1_xy[0], cy - p1_xy[1]) > 15.0:
                    main_corridor_path_cells.add(cell)
            for b_ent in bands_list:
                if sp & b_ent["cells_set"]:  # type: ignore[operator]
                    b_ent["is_main"] = True
                    picked = True
                    break
        if not picked and bands_list:
            # Fallback: band with largest width (or first)
            best_b = max(bands_list, key=lambda x: int(x["width"]))
            best_b["is_main"] = True

    # Strip non-serializable cells_set before returning
    for b_ent in all_bands:
        b_ent.pop("cells_set", None)

    # 5. Ally flank <-> pocket (or 2v2 flank <-> flank) natural 4-connectivity inside G \ C_all
    ally_connected: list[bool] = []
    if not is_1v1:
        for team_list in (team0, team1):
            flanks = [p for p in team_list if roles[p]["role"] == "flank"]
            pockets = [p for p in team_list if roles[p]["role"] == "pocket"]
            if pockets:
                for fl in flanks:
                    # Pair with nearest pocket on same team
                    pk = min(pockets, key=lambda q: math.hypot(players_tc[fl][0] - players_tc[q][0], players_tc[fl][1] - players_tc[q][1]))
                    pk_disk = _base_disk_cells(work_pass, w, h, *players_tc[pk], 3.0)
                    d_fl = player_dists[fl]
                    ally_connected.append(any(d_fl[c] >= 0 for c in pk_disk))
            elif len(flanks) == 2:
                f_a, f_b = flanks[0], flanks[1]
                fb_disk = _base_disk_cells(work_pass, w, h, *players_tc[f_b], 3.0)
                ally_connected.append(any(player_dists[f_a][c] >= 0 for c in fb_disk))

    # 6. Thin forest wall via forest-adjacent boundary scan (~100x faster, P2-3 radius guard)
    cut_coords = [(c % w, c // w) for c in all_cut_cells]
    excl_r2 = cut_exclude_radius * cut_exclude_radius

    def forest_boundary(comp: set[int]) -> list[tuple[int, int]]:
        out: list[tuple[int, int]] = []
        for c in comp:
            cx, cy = c % w, c // w
            adj_forest = False
            for dx, dy in DIRS_4:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and 0 <= ny < h and denoised_forest[ny * w + nx]:
                    adj_forest = True
                    break
            if not adj_forest:
                continue
            if any((cx - kx) ** 2 + (cy - ky) ** 2 <= excl_r2 for kx, ky in cut_coords):
                continue
            out.append((cx, cy))
        return out

    b0 = forest_boundary(comp0)
    b1 = forest_boundary(comp1)
    best_wall_d2 = math.inf
    for x0, y0 in b0:
        for x1, y1 in b1:
            d2 = (x0 - x1) ** 2 + (y0 - y1) ** 2
            if d2 >= best_wall_d2 or d2 < 2:
                continue
            if _bresenham_all_forest(x0, y0, x1, y1, denoised_forest, w):
                best_wall_d2 = d2

    thin_wall = None if best_wall_d2 == math.inf else math.sqrt(best_wall_d2)
    return BlackForestTopologyResult(
        valid=True,
        skip_reason=None,
        sector_bands=sector_bands,
        all_bands=all_bands,
        thin_forest_wall_tiles=thin_wall,
        ally_flank_pocket_connected=ally_connected,
        team_components=(comp0, comp1),
        blocked_cut_cells=all_cut_cells,
        main_corridor_path_cells=main_corridor_path_cells,
    )
