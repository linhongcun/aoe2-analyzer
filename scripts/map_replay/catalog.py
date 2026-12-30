"""Authoritative DE Update 188329 terrain, ecology, map, and algorithm constants.

All terrain and Gaia/building IDs are derived from the pinned DE 188329 empires2_x2_p1.dat.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

TARGET_BUILD = 188329
MULTI_SEED_MIN_MATCHES = 30
DISTANCE_ALGORITHM = "weighted_8dir_no_squeeze"
EFFECTIVE_WOODLINE_MIN_TREES = 8
BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES = 16
BF_MAX_FLOW_CAP = 256
ARABIA_RING_INNER_TILES = 10.0
ARABIA_RING_OUTER_TILES = 20.0
ARABIA_SECTOR_COUNT = 72
NOMAD_DEFAULT_WINDOW_SEC = 360
NOMAD_EARLY_DROPOUT_CUTOFF_SEC = 300
ARENA_WALL_THICKNESS_TILES = 1.0

DEFAULT_RATING_BANDS: tuple[str, ...] = (
    "any",
    "0-1000",
    "1000-1200",
    "1200-1400",
    "1400-1600",
    "1600-2000",
    "2000-3500",
)


@dataclass(frozen=True)
class MapSpec:
    map_id: str
    rms_map_id: int
    aoe2viewer_map: str
    spawn_layout_kind: str
    default_allow_explored: bool
    grid_scale_factor: float = 1.0


@dataclass(frozen=True)
class SizeSpec:
    match_size: str
    player_count: int
    players_per_team: int
    ranked_dim: int


MAP_SPECS: dict[str, MapSpec] = {
    "arabia": MapSpec("arabia", 9, "rm_arabia", "ring_team_positions", False),
    "black-forest": MapSpec("black-forest", 12, "rm_black-forest", "ring_team_positions", True),
    "arena": MapSpec("arena", 29, "rm_arena", "ring_team_positions", False),
    "nomad": MapSpec("nomad", 33, "rm_nomad", "scattered_nomad", False, grid_scale_factor=1.05),
}

SIZE_SPECS: dict[str, SizeSpec] = {
    "1v1": SizeSpec("1v1", 2, 1, 120),
    "2v2": SizeSpec("2v2", 4, 2, 168),
    "3v3": SizeSpec("3v3", 6, 3, 200),
    "4v4": SizeSpec("4v4", 8, 4, 220),
}


def expected_grid_dim(map_id: str, match_size: str) -> int:
    spec = MAP_SPECS[map_id]
    dim = SIZE_SPECS[match_size].ranked_dim
    return math.floor(dim * spec.grid_scale_factor) if spec.grid_scale_factor != 1.0 else dim


# Pure water terrains (land impassable, ships passable)
WATER_ONLY_TERRAINS: frozenset[int] = frozenset({1, 15, 22, 23, 57, 58, 95, 96, 97, 98, 99, 114, 116, 130})

# Shallows, beaches, and navigable ice (both land and ships passable)
AMPHIBIOUS_TERRAINS: frozenset[int] = frozenset(
    {2, 4, 26, 37, 51, 52, 53, 54, 55, 59, 90, 91, 93, 94, 107, 108, 109, 111, 115}
)

# Non-water impassable terrains (Black = 47)
IMPASSABLE_NON_WATER_TERRAINS: frozenset[int] = frozenset({47})

# Forest terrains (27 classes in DE 188329, including T128 Forest, Dry South American)
FOREST_TERRAINS: frozenset[int] = frozenset(
    {10, 13, 17, 18, 19, 20, 21, 48, 49, 50, 55, 56, 88, 89, 90, 91, 92, 104, 105, 106, 110, 112, 113, 128, 131, 132, 133}
)

# Standing tree object IDs (Class 15 excluding fallen trees 1539-1542; 50 classes)
TREE_IDS: frozenset[int] = frozenset(
    {
        284, 302, 348, 349, 350, 351,
        399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 413, 414,
        768, 1051, 1052, 1053, 1054, 1063, 1144, 1146,
        1248, 1249, 1250, 1347, 1348, 1349, 1350, 1717, 1984,
        2016, 2017, 2025, 2027, 2028, 2567, 2570, 2580, 2583, 2731, 2732, 2733,
    }
)

# Cliff object IDs (Class 34; 96 classes)
CLIFF_IDS: frozenset[int] = frozenset(
    set(range(264, 273))
    | set(range(1339, 1343))
    | {1344, 1346}
    | set(range(1849, 1867))
    | set(range(2069, 2078))
    | set(range(2178, 2187))
    | set(range(2190, 2226))
    | set(range(2651, 2660))
)

GOLD_IDS: frozenset[int] = frozenset({66, 841})
STONE_IDS: frozenset[int] = frozenset({102, 839})
RELIC_IDS: frozenset[int] = frozenset({285})

# Neutral forage bushes (excluding Gurjara Mill starter bush 1549)
BERRY_IDS: frozenset[int] = frozenset({59, 1059, 2599, 2650})

# Livestock split (Class 58): 100-food sheep family vs 150-food cow family
SHEEP8_IDS: frozenset[int] = frozenset({305, 594, 833, 1060, 1243, 1245, 1963, 2590})
COW7_IDS: frozenset[int] = frozenset({705, 1142, 1596, 1598, 1600})
LIVESTOCK_IDS: frozenset[int] = SHEEP8_IDS | COW7_IDS

# Pushable hunt (Class 9, 140 food) vs non-pushable chicken/small hunt (75-85 food)
DEER_IDS: frozenset[int] = frozenset({65, 1019, 1026, 1239, 1796, 1896, 2340, 2591, 2597, 2735})
CHICKEN_IDS: frozenset[int] = frozenset({2083, 2084, 2085, 2086, 2087, 2088, 2098, 2099, 2100, 2537, 2739})

# Large lureable hunt (300-400 food) vs predators/wolves (0 food)
BOAR_IDS: frozenset[int] = frozenset({48, 822, 936, 1139, 1301, 1924, 2589, 2737})
PREDATOR_IDS: frozenset[int] = frozenset(
    {89, 126, 202, 486, 812, 1029, 1031, 1135, 1137, 1241, 1965, 2089, 2090, 2091, 2592, 2594, 2595, 2736}
)

# Shore fish (incl. Box Turtles 1141) vs Deep fish (strictly ignoring 1547/1902 placeholders)
SHORE_FISH_IDS: frozenset[int] = frozenset({69, 1141})
DEEP_FISH_IDS: frozenset[int] = frozenset({53, 61, 450, 451, 452, 454, 455, 456, 457, 458, 459, 460, 461})

# Arena preset walls & 12-ID gate passable centers vs impassable gate posts
STONE_WALL_IDS: frozenset[int] = frozenset({117, 155})
GATE_CENTER_IDS: frozenset[int] = frozenset({64, 88, 659, 667, 78, 91, 487, 490, 661, 665, 669, 673})
GATE_POST_IDS: frozenset[int] = frozenset({81, 95, 663, 671, 1192})

# Player buildings & units
TC_OBJECT_ID = 109
TC_BUILD_IDS: frozenset[int] = frozenset({621, 109})
DOCK_BUILD_IDS: frozenset[int] = frozenset({45, 1189})
VILLAGER_IDS: frozenset[int] = frozenset({83, 293})
FEUDAL_TECH_ID = 101

# Known tracked object IDs for fast header scanning
TRACKED_GAIA_IDS: frozenset[int] = (
    TREE_IDS | CLIFF_IDS | GOLD_IDS | STONE_IDS | RELIC_IDS | BERRY_IDS
    | LIVESTOCK_IDS | DEER_IDS | CHICKEN_IDS | BOAR_IDS | PREDATOR_IDS
    | SHORE_FISH_IDS | DEEP_FISH_IDS
)
TRACKED_PLAYER_IDS: frozenset[int] = (
    frozenset({TC_OBJECT_ID}) | VILLAGER_IDS | STONE_WALL_IDS | GATE_CENTER_IDS | GATE_POST_IDS | LIVESTOCK_IDS
)
