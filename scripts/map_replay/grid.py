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
DIRS_DIAG: tuple[tuple[int, int], ...] = ((1, 1), (1, -1), (-1, 1), (-1, -1))
DIRS_8: tuple[tuple[int, int], ...] = (*DIRS_4, *DIRS_DIAG)
Box = tuple[float, float, float, float]


def tc_box(x: float, y: float) -> Box:
    return (x - 2.0, y - 2.0, x + 2.0, y + 2.0)


def dock_box(x: float, y: float) -> Box:
    return (x - 1.5, y - 1.5, x + 1.5, y + 1.5)


def tile_box(gx: int, gy: int) -> Box:
    return (float(gx), float(gy), float(gx + 1), float(gy + 1))


def obj_tile_box(x: float, y: float) -> Box:
    return tile_box(int(math.floor(x)), int(math.floor(y)))


def clamp_tile(x: float, y: float, w: int, h: int) -> tuple[int, int]:
    return min(w - 1, max(0, int(math.floor(x)))), min(h - 1, max(0, int(math.floor(y))))


def box_edge_distance(a: Box, b: Box) -> float:
    return math.hypot(max(0.0, a[0] - b[2], b[0] - a[2]), max(0.0, a[1] - b[3], b[1] - a[3]))


def point_to_box_distance(px: float, py: float, b: Box) -> float:
    return math.hypot(max(0.0, b[0] - px, px - b[2]), max(0.0, b[1] - py, py - b[3]))


def box_cells(b: Box, w: int, h: int) -> set[tuple[int, int]]:
    x0, y0 = max(0, int(math.floor(b[0] + 1e-9))), max(0, int(math.floor(b[1] + 1e-9)))
    x1, y1 = min(w, int(math.ceil(b[2] - 1e-9))), min(h, int(math.ceil(b[3] - 1e-9)))
    return {(x, y) for y in range(y0, y1) for x in range(x0, x1)}


def _neighbors(x: int, y: int, w: int, h: int, dirs: Sequence[tuple[int, int]] = DIRS_4):
    for dx, dy in dirs:
        nx, ny = x + dx, y + dy
        if 0 <= nx < w and 0 <= ny < h:
            yield nx, ny, ny * w + nx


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
            for _, _, nidx in _neighbors(cur % w, cur // w, w, h, dirs):
                if mask[nidx] and not visited[nidx]:
                    visited[nidx] = 1
                    q.append(nidx)
                    comp.append(nidx)
        comps.append(comp)
    return comps


def _mask_from_cells(cells: Iterable[int], n: int) -> bytearray:
    mask = bytearray(n)
    for c in cells:
        mask[c] = 1
    return mask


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
    terrains, elevs = replay.terrains, replay.elevations
    tree_mask, cliff_mask, wall_mask, gate_mask, raw_forest = (bytearray(n) for _ in range(5))

    for idx in range(n):
        if terrains[idx] in FOREST_TERRAINS:
            raw_forest[idx] = tree_mask[idx] = 1

    gate_posts: list[int] = []
    for obj in replay.objects:
        gx, gy = clamp_tile(obj.x, obj.y, w, h)
        idx, oid = gy * w + gx, obj.object_id
        if obj.player_id == 0:
            if oid in TREE_IDS:
                tree_mask[idx] = 1
            elif oid in CLIFF_IDS:
                cliff_mask[idx] = 1
        elif oid in STONE_WALL_IDS or oid in GATE_POST_IDS:
            wall_mask[idx] = 1
            if oid in GATE_POST_IDS:
                gate_posts.append(idx)
        elif oid in GATE_CENTER_IDS:
            gate_mask[idx] = 1
            for nx, ny, nidx in _neighbors(gx, gy, w, h, DIRS_8):
                if abs((nx + 0.5) - obj.x) <= 0.6 and abs((ny + 0.5) - obj.y) <= 0.6:
                    gate_mask[nidx] = 1

    for idx in gate_posts:
        gate_mask[idx] = 0
        wall_mask[idx] = 1

    effective_wood_mask = bytearray(n)
    wood_components: list[list[int]] = []
    for comp in _connected_components(tree_mask, w, h, DIRS_8):
        if len(comp) >= EFFECTIVE_WOODLINE_MIN_TREES or any(raw_forest[c] for c in comp):
            wood_components.append(comp)
            for c in comp:
                effective_wood_mask[c] = 1

    land_passable, water_passable, slope_mask, coastline_mask = (bytearray(n) for _ in range(4))
    for idx in range(n):
        t = terrains[idx]
        is_water, is_amphib, is_impass = t in WATER_ONLY_TERRAINS, t in AMPHIBIOUS_TERRAINS, t in IMPASSABLE_NON_WATER_TERRAINS
        if not is_water and not is_impass and not tree_mask[idx] and not cliff_mask[idx] and not wall_mask[idx]:
            land_passable[idx] = 1
        if arena_gates_passable and gate_mask[idx] and not wall_mask[idx]:
            land_passable[idx] = 1
        if (is_water or is_amphib) and not tree_mask[idx] and not cliff_mask[idx]:
            water_passable[idx] = 1

    for y in range(h):
        row_off = y * w
        for x in range(w):
            idx = row_off + x
            e0 = elevs[idx]
            if any(elevs[nidx] != e0 for _, _, nidx in _neighbors(x, y, w, h, DIRS_8)):
                slope_mask[idx] = 1
            if terrains[idx] not in WATER_ONLY_TERRAINS and terrains[idx] not in IMPASSABLE_NON_WATER_TERRAINS:
                if any(terrains[nidx] in WATER_ONLY_TERRAINS for _, _, nidx in _neighbors(x, y, w, h, DIRS_4)):
                    coastline_mask[idx] = 1

    return SpatialGrid(
        w=w, h=h, terrains=terrains, elevations=elevs, land_passable=land_passable, water_passable=water_passable,
        tree_mask=tree_mask, effective_wood_mask=effective_wood_mask, cliff_mask=cliff_mask, wall_mask=wall_mask,
        gate_mask=gate_mask, slope_mask=slope_mask, coastline_mask=coastline_mask, wood_components=wood_components,
    )


def _adjacent_border_seeds(box: Box, passable: bytearray, w: int, h: int) -> list[tuple[int, float]]:
    inside = box_cells(box, w, h)
    ortho: set[tuple[int, int]] = set()
    diag: set[tuple[int, int]] = set()
    for bx, by in inside:
        for nx, ny, nidx in _neighbors(bx, by, w, h, DIRS_4):
            if (nx, ny) not in inside and passable[nidx]:
                ortho.add((nx, ny))
        for dx, dy in DIRS_DIAG:
            nx, ny = bx + dx, by + dy
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in inside and passable[ny * w + nx]:
                c1_ok = (bx + dx, by) in inside or passable[by * w + (bx + dx)]
                c2_ok = (bx, by + dy) in inside or passable[(by + dy) * w + bx]
                o1 = (bx + dx, by) not in inside and passable[by * w + (bx + dx)]
                o2 = (bx, by + dy) not in inside and passable[(by + dy) * w + bx]
                if c1_ok and c2_ok and (o1 or o2):
                    diag.add((nx, ny))
    return [(cy * w + cx, point_to_box_distance(cx + 0.5, cy + 0.5, box)) for cx, cy in ortho | (diag - ortho)]


def dijkstra_8dir_no_squeeze(
    passable: bytearray, w: int, h: int, seeds: Sequence[tuple[int, float]], max_dist: float | None = None,
) -> list[float]:
    """Multi-source weighted 8-neighbor Dijkstra forbidding diagonal corner squeezing."""
    dist = [math.inf] * (w * h)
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
            if dx and dy:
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
    seeds = _adjacent_border_seeds(src_box, passable, w, h) or [(y * w + x, 0.0) for x, y in box_cells(src_box, w, h) if passable[y * w + x]]
    return dijkstra_8dir_no_squeeze(passable, w, h, seeds, max_dist=max_dist)


def walkable_distance_to_box(dist_map: Sequence[float], passable: bytearray, w: int, h: int, src_box: Box, dst_box: Box) -> float | None:
    straight = box_edge_distance(src_box, dst_box)
    if straight < 1e-9:
        return 0.0
    best = min((dist_map[idx] + offset for idx, offset in _adjacent_border_seeds(dst_box, passable, w, h) if dist_map[idx] < math.inf), default=math.inf)
    if best == math.inf:
        best = min((dist_map[y * w + x] for x, y in box_cells(dst_box, w, h)), default=math.inf)
    return None if best == math.inf else max(straight, best)


def walkable_distance_to_cells(
    dist_map: Sequence[float], passable: bytearray, w: int, h: int, src_box: Box, target_cells: Iterable[tuple[int, int]],
) -> tuple[float | None, float | None]:
    best_s, best_w = math.inf, math.inf
    for gx, gy in target_cells:
        tb = tile_box(gx, gy)
        best_s = min(best_s, box_edge_distance(src_box, tb))
        wd = walkable_distance_to_box(dist_map, passable, w, h, src_box, tb)
        if wd is not None and wd < best_w:
            best_w = wd
    s_out = None if best_s == math.inf else best_s
    w_out = None if best_w == math.inf else (max(s_out, best_w) if s_out is not None else best_w)
    return s_out, w_out


def assign_ring_roles(players: Sequence[tuple[int, int, float, float]], w: int, h: int, spawn_layout_kind: str) -> dict[int, dict[str, object]]:
    """Assign ring-team roles (solo/flank/pocket) and ordered arc positions per team."""
    cx, cy = w / 2.0, h / 2.0
    if spawn_layout_kind == "scattered_nomad" or len(players) == 2:
        return {
            pid: {"role": "solo", "team": team, "arc_idx": 0, "angle": math.atan2(y - cy, x - cx) % (2.0 * math.pi), "side": "center"}
            for pid, team, x, y in players
        }

    by_team: dict[int, list[tuple[int, float]]] = {0: [], 1: []}
    for pid, team, x, y in players:
        by_team[team].append((pid, math.atan2(y - cy, x - cx) % (2.0 * math.pi)))

    def order_arc(team_pts: list[tuple[int, float]]) -> list[tuple[int, float]]:
        pts = sorted(team_pts, key=lambda item: item[1])
        m = len(pts)
        if m <= 1:
            return pts
        gaps = [((pts[(i + 1) % m][1] + (2.0 * math.pi if i == m - 1 else 0.0)) - pts[i][1], (i + 1) % m) for i in range(m)]
        cut_idx = max(gaps, key=lambda item: item[0])[1]
        return pts[cut_idx:] + pts[:cut_idx]

    t0, t1 = order_arc(by_team[0]), order_arc(by_team[1])
    ang_dist = lambda a, b: min(abs(a - b) % (2.0 * math.pi), 2.0 * math.pi - (abs(a - b) % (2.0 * math.pi)))
    if len(t0) >= 2 and len(t1) >= 2 and ang_dist(t0[0][1], t1[-1][1]) < ang_dist(t0[0][1], t1[0][1]):
        t1.reverse()

    result: dict[int, dict[str, object]] = {}
    for team_id, ordered in ((0, t0), (1, t1)):
        m = len(ordered)
        for idx, (pid, ang) in enumerate(ordered):
            if idx in (0, m - 1):
                role, side = "flank", ("side_a" if idx == 0 else "side_b")
            else:
                role = "pocket"
                side = "center" if m == 3 else ("side_a" if idx < m / 2.0 else "side_b")
            result[pid] = {"role": role, "team": team_id, "arc_idx": idx, "angle": ang, "side": side}
    return result


class _Edge:
    __slots__ = ("to", "rev", "cap")

    def __init__(self, to: int, rev: int, cap: int) -> None:
        self.to, self.rev, self.cap = to, rev, cap


def _add_edge(adj: list[list[_Edge]], u: int, v: int, cap: int) -> None:
    adj[u].append(_Edge(v, len(adj[v]), cap))
    adj[v].append(_Edge(u, len(adj[u]) - 1, 0))


def _residual_reach(adj: list[list[_Edge]], start: int, reverse: bool = False) -> bytearray:
    reach = bytearray(len(adj))
    reach[start] = 1
    q = deque([start])
    while q:
        u = q.popleft()
        for e in adj[u]:
            cap = adj[e.to][e.rev].cap if reverse else e.cap
            if cap > 0 and not reach[e.to]:
                reach[e.to] = 1
                q.append(e.to)
    return reach


def dinic_unit_vertex_cut(
    passable_4: bytearray, w: int, h: int, source_cells: set[int], sink_cells: set[int], max_flow_cap: int = BF_MAX_FLOW_CAP,
) -> tuple[int, set[int], set[int]]:
    """Iterative-stack Dinic on unit-capacity split-vertex 4-grid (zero recursion)."""
    seen = _mask_from_cells(source_cells, w * h)
    q = deque(source_cells)
    active: list[int] = []
    sink_reached = False
    while q:
        u = q.popleft()
        active.append(u)
        sink_reached = sink_reached or (u in sink_cells)
        for _, _, v in _neighbors(u % w, u // w, w, h, DIRS_4):
            if passable_4[v] and not seen[v]:
                seen[v] = 1
                q.append(v)
    if not sink_reached:
        return 0, set(), set()

    cell_to_slot = {cell: i for i, cell in enumerate(active)}
    s_star = 2 * len(active)
    t_star = s_star + 1
    n_nodes = t_star + 1
    adj: list[list[_Edge]] = [[] for _ in range(n_nodes)]
    inf_cap = max_flow_cap + 10

    for i, cell in enumerate(active):
        v_in, v_out = 2 * i, 2 * i + 1
        if cell in source_cells:
            _add_edge(adj, s_star, v_out, inf_cap)
            _add_edge(adj, v_in, v_out, inf_cap)
        elif cell in sink_cells:
            _add_edge(adj, v_in, t_star, inf_cap)
            _add_edge(adj, v_in, v_out, inf_cap)
        else:
            _add_edge(adj, v_in, v_out, 1)
        for _, _, nb in _neighbors(cell % w, cell // w, w, h, DIRS_4):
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

    reach_s = _residual_reach(adj, s_star, reverse=False)
    reach_t = _residual_reach(adj, t_star, reverse=True)
    cut_s = {c for i, c in enumerate(active) if c not in source_cells and c not in sink_cells and reach_s[2 * i] and not reach_s[2 * i + 1]}
    cut_t = {c for i, c in enumerate(active) if c not in source_cells and c not in sink_cells and reach_t[2 * i + 1] and not reach_t[2 * i]}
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
        for _, _, v in _neighbors(u % w, u // w, w, h, DIRS_4):
            if passable_4[v] and dist[v] < 0:
                dist[v] = du
                q.append(v)
    return dist


def _base_disk_cells(passable_4: bytearray, w: int, h: int, tc_x: float, tc_y: float, radius: float) -> set[int]:
    seeds = [idx for idx, _ in _adjacent_border_seeds(tc_box(tc_x, tc_y), passable_4, w, h)]
    if not seeds:
        gx, gy = clamp_tile(tc_x, tc_y, w, h)
        for r in range(1, 5):
            seeds = [
                (gy + dy) * w + (gx + dx)
                for dy in range(-r, r + 1)
                for dx in range(-r, r + 1)
                if 0 <= gx + dx < w and 0 <= gy + dy < h and passable_4[(gy + dy) * w + (gx + dx)]
            ]
            if seeds:
                break
    disk: set[int] = set(seeds)
    q = deque(seeds)
    r2 = radius * radius
    while q:
        u = q.popleft()
        for nx, ny, v in _neighbors(u % w, u // w, w, h, DIRS_4):
            if passable_4[v] and v not in disk and (nx + 0.5 - tc_x) ** 2 + (ny + 0.5 - tc_y) ** 2 <= r2:
                disk.add(v)
                q.append(v)
    return disk


def _bresenham_all_forest(x0: int, y0: int, x1: int, y1: int, forest_mask: bytearray, w: int) -> bool:
    dx, dy = abs(x1 - x0), abs(y1 - y0)
    sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err, x, y, steps = dx - dy, x0, y0, 0
    while True:
        if (x, y) not in ((x0, y0), (x1, y1)):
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


def _invalid_bf() -> BlackForestTopologyResult:
    return BlackForestTopologyResult(False, "bf_no_forest_barrier", {}, [], None, [], (set(), set()), set(), set())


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

    denoised_forest = bytearray(n)
    for comp in _connected_components(grid.tree_mask, w, h, DIRS_8):
        if len(comp) >= noise_min_keep:
            for c in comp:
                denoised_forest[c] = 1

    passable_4 = bytearray(
        1 if (grid.terrains[i] not in WATER_ONLY_TERRAINS and grid.terrains[i] not in IMPASSABLE_NON_WATER_TERRAINS and not grid.cliff_mask[i] and not denoised_forest[i]) else 0
        for i in range(n)
    )
    team0 = [pid for pid, info in roles.items() if info["team"] == 0]
    team1 = [pid for pid, info in roles.items() if info["team"] == 1]

    source_cells: set[int] = set()
    sink_cells: set[int] = set()
    chosen_radius = 0.0
    for r_base in (8.0, 4.0, 2.0):
        s_try = set().union(*(_base_disk_cells(passable_4, w, h, *players_tc[pid], r_base) for pid in team0))
        t_try = set().union(*(_base_disk_cells(passable_4, w, h, *players_tc[pid], r_base) for pid in team1))
        if not s_try or not t_try or (s_try & t_try):
            continue
        if not any(v in t_try for c in s_try for _, _, v in _neighbors(c % w, c // w, w, h, DIRS_4)):
            source_cells, sink_cells, chosen_radius = s_try, t_try, r_base
            break
    if chosen_radius == 0.0:
        return _invalid_bf()

    work_pass = bytearray(passable_4)
    all_cut_cells: set[int] = set()
    raw_bands: list[tuple[list[int], list[int]]] = []
    centroid = lambda cells: (sum((c % w) + 0.5 for c in cells) / len(cells), sum((c // w) + 0.5 for c in cells) / len(cells))

    for _ in range(6):
        flow, cut_s, cut_t = dinic_unit_vertex_cut(work_pass, w, h, source_cells, sink_cells)
        if flow == 0 or not cut_s:
            break
        if flow >= BF_MAX_FLOW_CAP:
            return _invalid_bf()
        bands_s = _connected_components(_mask_from_cells(cut_s, n), w, h, DIRS_8)
        bands_t = _connected_components(_mask_from_cells(cut_t, n), w, h, DIRS_8) if cut_t else []
        for b in bands_s:
            if len(b) > 30 and any(all(math.hypot((c % w) + 0.5 - tx, (c // w) + 0.5 - ty) <= 9.0 for c in b) for tx, ty in players_tc.values()):
                return _invalid_bf()
        used_t: set[int] = set()
        for b in bands_s:
            bx, by = centroid(b)
            cand_t = [(math.hypot(bx - centroid(bt)[0], by - centroid(bt)[1]), ti) for ti, bt in enumerate(bands_t) if ti not in used_t and len(bt) == len(b)]
            if cand_t:
                best_ti = min(cand_t, key=lambda item: item[0])[1]
                used_t.add(best_ti)
                raw_bands.append((b, bands_t[best_ti]))
            else:
                raw_bands.append((b, b))
        for c in cut_s:
            work_pass[c] = 0
            all_cut_cells.add(c)
    if not raw_bands:
        return _invalid_bf()

    comp0 = {i for i, d in enumerate(_bfs_4_distances(work_pass, w, h, source_cells)) if d >= 0}
    comp1 = {i for i, d in enumerate(_bfs_4_distances(work_pass, w, h, sink_cells)) if d >= 0}

    player_dists: dict[int, list[int]] = {}
    pre_player_dists: dict[int, list[int]] = {}
    for pid, (tx, ty) in players_tc.items():
        disk = _base_disk_cells(work_pass, w, h, tx, ty, min(chosen_radius, 4.0))
        player_dists[pid] = _bfs_4_distances(work_pass, w, h, disk)
        pre_player_dists[pid] = _bfs_4_distances(passable_4, w, h, disk)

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
            for _, _, v in _neighbors(u % w, u // w, w, h, DIRS_4):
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

    def dist_to_band(pid: int, band: Sequence[int], pre: bool = False) -> float:
        dmap = pre_player_dists[pid] if pre else player_dists[pid]
        if pre:
            best = min((float(dmap[c]) for c in band if dmap[c] >= 0), default=math.inf)
        else:
            best = min((float(dmap[v] + 1) for c in band for _, _, v in _neighbors(c % w, c // w, w, h, DIRS_4) if dmap[v] >= 0), default=math.inf)
        if best == math.inf:
            tx, ty = players_tc[pid]
            best = min(math.hypot((c % w) + 0.5 - tx, (c // w) + 0.5 - ty) for c in band)
        return best

    is_1v1 = len(players_tc) == 2
    sector_bands: dict[str, list[dict[str, float | int | bool]]] = {}
    all_bands: list[dict[str, float | int | bool]] = []
    for b_s, b_t in raw_bands:
        p0 = min(team0, key=lambda p: dist_to_band(p, b_s))
        p1 = min(team1, key=lambda p: dist_to_band(p, b_t))
        d0_mid = 0.5 * (dist_to_band(p0, b_s, True) + dist_to_band(p0, b_t, True)) if b_t is not b_s else dist_to_band(p0, b_s, True)
        d1_mid = 0.5 * (dist_to_band(p1, b_s, True) + dist_to_band(p1, b_t, True)) if b_t is not b_s else dist_to_band(p1, b_s, True)
        bias = min(d0_mid, d1_mid) / (d0_mid + d1_mid) if (d0_mid + d1_mid) > 1e-9 else 0.5

        if is_1v1:
            sector = "solo"
        else:
            r0, s0 = str(roles[p0]["role"]), str(roles[p0]["side"])
            r1, s1 = str(roles[p1]["role"]), str(roles[p1]["side"])
            if r0 == "pocket" and r1 == "pocket":
                sector = "center"
            elif r0 == "flank" and r1 == "flank":
                sector = f"flank_{s0}" if (s0 == s1 or d0_mid <= d1_mid) else f"flank_{s1}"
            else:
                sector = f"flank_{s0 if r0 == 'flank' else s1}"

        cx_b, cy_b = centroid(b_s)
        entry: dict[str, float | int | bool] = {
            "width": len(b_s), "bias": min(0.5, max(0.0, bias)), "sector": sector,
            "cx": cx_b, "cy": cy_b, "is_main": False, "cells_set": set(b_s),
        }
        sector_bands.setdefault(sector, []).append(entry)
        all_bands.append(entry)

    front_pairs: dict[str, tuple[int, int]] = {"solo": (team0[0], team1[0])} if is_1v1 else {}
    if not is_1v1:
        for side_label in ("side_a", "side_b"):
            f0 = [p for p in team0 if roles[p]["role"] == "flank" and roles[p]["side"] == side_label]
            f1 = [p for p in team1 if roles[p]["role"] == "flank" and roles[p]["side"] == side_label]
            if f0 and f1:
                front_pairs[f"flank_{side_label}"] = (f0[0], f1[0])

    main_corridor_path_cells: set[int] = set()
    for sec, bands_list in sector_bands.items():
        if sec == "center":
            continue
        picked = False
        if (pair := front_pairs.get(sec)) is not None:
            sp = shortest_path_cells(*pair)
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
            max(bands_list, key=lambda x: int(x["width"]))["is_main"] = True
    for b_ent in all_bands:
        b_ent.pop("cells_set", None)

    ally_connected: list[bool] = []
    if not is_1v1:
        for team_list in (team0, team1):
            flanks = [p for p in team_list if roles[p]["role"] == "flank"]
            pockets = [p for p in team_list if roles[p]["role"] == "pocket"]
            if pockets:
                for fl in flanks:
                    pk = min(pockets, key=lambda q: math.hypot(players_tc[fl][0] - players_tc[q][0], players_tc[fl][1] - players_tc[q][1]))
                    ally_connected.append(any(player_dists[fl][c] >= 0 for c in _base_disk_cells(work_pass, w, h, *players_tc[pk], 3.0)))
            elif len(flanks) == 2:
                ally_connected.append(any(player_dists[flanks[0]][c] >= 0 for c in _base_disk_cells(work_pass, w, h, *players_tc[flanks[1]], 3.0)))

    cut_coords = [(c % w, c // w) for c in all_cut_cells]
    excl_r2 = cut_exclude_radius * cut_exclude_radius
    forest_boundary = lambda comp: [
        (c % w, c // w)
        for c in comp
        if any(denoised_forest[v] for _, _, v in _neighbors(c % w, c // w, w, h, DIRS_4))
        and not any((c % w - kx) ** 2 + (c // w - ky) ** 2 <= excl_r2 for kx, ky in cut_coords)
    ]
    b0, b1 = forest_boundary(comp0), forest_boundary(comp1)
    best_wall_d2 = math.inf
    for x0, y0 in b0:
        for x1, y1 in b1:
            d2 = (x0 - x1) ** 2 + (y0 - y1) ** 2
            if 2 <= d2 < best_wall_d2 and _bresenham_all_forest(x0, y0, x1, y1, denoised_forest, w):
                best_wall_d2 = d2

    return BlackForestTopologyResult(
        valid=True, skip_reason=None, sector_bands=sector_bands, all_bands=all_bands,
        thin_forest_wall_tiles=None if best_wall_d2 == math.inf else math.sqrt(best_wall_d2),
        ally_flank_pocket_connected=ally_connected, team_components=(comp0, comp1),
        blocked_cut_cells=all_cut_cells, main_corridor_path_cells=main_corridor_path_cells,
    )
