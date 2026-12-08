"""Deterministic R-7 quantile statistics, ratio summaries, and frozen JSON builders."""

from __future__ import annotations

import math
from typing import Any, Iterable, Sequence


def round_num(val: float, decimals: int = 2) -> float:
    out = round(float(val), decimals)
    return 0.0 if out == 0.0 else out


def compute_quantiles(values: Sequence[float], decimals: int = 2, include_mean: bool = True) -> dict[str, float] | None:
    """Compute R-7 linear-interpolated quantiles (p10/p50/p90/min/max[/mean])."""
    clean = sorted(float(v) for v in values if v is not None and math.isfinite(v))
    n = len(clean)
    if n == 0:
        return None

    def q(prob: float) -> float:
        if n == 1:
            return clean[0]
        h = prob * (n - 1)
        lo = math.floor(h)
        hi = math.ceil(h)
        return clean[lo] + (h - lo) * (clean[hi] - clean[lo])

    v_min = round_num(clean[0], decimals)
    v_p10 = round_num(q(0.10), decimals)
    v_p50 = round_num(q(0.50), decimals)
    v_p90 = round_num(q(0.90), decimals)
    v_max = round_num(clean[-1], decimals)

    # Guarantee monotonicity after deterministic rounding
    v_p10 = max(v_min, v_p10)
    v_p50 = max(v_p10, v_p50)
    v_p90 = max(v_p50, v_p90)
    v_max = max(v_p90, v_max)

    out: dict[str, float] = {
        "p10": v_p10,
        "p50": v_p50,
        "p90": v_p90,
        "min": v_min,
        "max": v_max,
    }
    if include_mean:
        out["mean"] = round_num(sum(clean) / n, decimals)
    return out


def compute_ratio(count: int, total: int, decimals: int = 3) -> dict[str, Any] | None:
    if total <= 0:
        return None
    c = max(0, min(int(count), int(total)))
    return {
        "count": c,
        "total": int(total),
        "ratio": round_num(c / total, decimals),
    }


def compute_distance_bundle(
    straight_vals: Sequence[float],
    walkable_vals: Sequence[float],
    detour_vals: Sequence[float],
    match_ids: Iterable[str] | None = None,
) -> dict[str, Any] | None:
    sq = compute_quantiles(straight_vals, decimals=2, include_mean=True)
    wq = compute_quantiles(walkable_vals, decimals=2, include_mean=True)
    dq = compute_quantiles(detour_vals, decimals=3, include_mean=True)
    if sq is None and wq is None:
        return None
    bundle: dict[str, Any] = {
        "straight": sq,
        "walkable": wq,
        "detourRatio": dq,
    }
    if match_ids is not None:
        mset = set(match_ids)
        bundle["sampleMatchCount"] = len(mset)
        bundle["observedCount"] = max(len(straight_vals), len(walkable_vals))
    return bundle


def compute_sector_breakdown(
    labels: Sequence[str],
    projections: Sequence[float],
    away_flags: Sequence[bool] | None = None,
) -> dict[str, Any] | None:
    total = len(labels)
    if total == 0:
        return None
    fwd = sum(1 for x in labels if x == "forward")
    side = sum(1 for x in labels if x == "side")
    back = sum(1 for x in labels if x == "back")
    out: dict[str, Any] = {
        "sectorCounts": {"forward": fwd, "side": side, "back": back},
        "sectorRatios": {
            "forward": round_num(fwd / total, 3),
            "side": round_num(side / total, 3),
            "back": round_num(back / total, 3),
        },
        "axialProjectionQuantiles": compute_quantiles(projections, decimals=2, include_mean=False),
    }
    if away_flags:
        out["awayFromCenterBackRatio"] = compute_ratio(sum(1 for f in away_flags if f), len(away_flags))
    return out


def compute_elevation_contrast(labels: Sequence[str]) -> dict[str, Any] | None:
    total = len(labels)
    if total == 0:
        return None
    hi = sum(1 for x in labels if x == "higher")
    fl = sum(1 for x in labels if x == "flat")
    lo = sum(1 for x in labels if x == "lower")
    return {
        "higherCount": hi,
        "flatCount": fl,
        "lowerCount": lo,
        "totalSpawns": total,
        "higherRatio": round_num(hi / total, 3),
        "flatRatio": round_num(fl / total, 3),
        "lowerRatio": round_num(lo / total, 3),
    }
