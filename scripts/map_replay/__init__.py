"""Pure-stdlib AoE2 DE 188329 batch replay downloader and physical map analyzer."""

from .catalog import (
    BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES,
    EFFECTIVE_WOODLINE_MIN_TREES,
    MAP_SPECS,
    MULTI_SEED_MIN_MATCHES,
    SIZE_SPECS,
    TARGET_BUILD,
    expected_grid_dim,
)

__all__ = [
    "BF_NOISE_TREE_ISLAND_MIN_KEEP_TILES",
    "EFFECTIVE_WOODLINE_MIN_TREES",
    "MAP_SPECS",
    "MULTI_SEED_MIN_MATCHES",
    "SIZE_SPECS",
    "TARGET_BUILD",
    "expected_grid_dim",
]
