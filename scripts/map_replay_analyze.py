#!/usr/bin/env python3
"""Offline DE Update 188329 official match replay batch downloader and physical analyzer CLI.

Pure Python 3.10+ standard library (zero third-party dependencies).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any

# Allow running both as `python3 scripts/map_replay_analyze.py` and as imported module
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from map_replay.aggregator import build_frozen_report, build_manifest_size_slice  # noqa: E402
from map_replay.catalog import (  # noqa: E402
    DEFAULT_RATING_BANDS,
    MAP_SPECS,
    NOMAD_DEFAULT_WINDOW_SEC,
    SIZE_SPECS,
    TARGET_BUILD,
    expected_grid_dim,
)
from map_replay.extractors import extract_match_features  # noqa: E402
from map_replay.fetcher import (  # noqa: E402
    download_replay_zip,
    resolve_leaderboards,
    search_replays,
    sha256_file,
)
from map_replay.parser import (  # noqa: E402
    ReplaySkipError,
    parse_and_validate_replay,
    read_aoe2record_from_path,
)

SKIP_REASON_KEYS: tuple[str, ...] = (
    "wrong_build",
    "rms_mod_detected",
    "non_standard_settings",
    "wrong_map_or_size",
    "duplicate_guid",
    "download_404",
    "nomad_early_dropout",
    "arena_wall_leak",
    "bf_no_forest_barrier",
    "parse_error",
)


def validate_safe_cache_dir(cache_dir: Path, repo_root: Path = REPO_ROOT) -> None:
    """Reject cache paths inside the tracked repository outside scripts/.cache/."""
    resolved = cache_dir.resolve()
    root_res = repo_root.resolve()
    allowed_cache = (root_res / "scripts" / ".cache").resolve()
    try:
        resolved.relative_to(root_res)
        in_repo = True
    except ValueError:
        in_repo = False
    if in_repo:
        try:
            resolved.relative_to(allowed_cache)
        except ValueError as exc:
            raise ValueError(
                f"Refusing --cache-dir inside tracked repo outside scripts/.cache/: {cache_dir}"
            ) from exc


def validate_safe_output_path(out_path: Path, repo_root: Path = REPO_ROOT) -> None:
    """Reject overwriting top-level data/game/*.json (especially mapModels.json)."""
    resolved = out_path.resolve()
    data_game_dir = (repo_root / "data" / "game").resolve()
    if resolved.parent == data_game_dir and resolved.suffix.lower() == ".json":
        raise ValueError(f"Refusing to overwrite top-level data/game/*.json directly: {out_path}")


def merge_manifest_file(manifest_path: Path, map_id: str, match_size: str, size_slice: dict[str, Any]) -> dict[str, Any]:
    """Idempotently merge sizes[match_size] into a per-map manifest JSON file."""
    today = dt.datetime.now(tz=dt.timezone.utc).strftime("%Y-%m-%d")
    if manifest_path.is_file():
        existing = json.loads(manifest_path.read_text(encoding="utf-8"))
        if existing.get("mapId") != map_id:
            raise ValueError(f"Manifest mapId mismatch: {existing.get('mapId')} != {map_id}")
        sizes = dict(existing.get("sizes") or {})
    else:
        sizes = {}
    sizes[match_size] = size_slice
    doc = {
        "schemaVersion": 1,
        "mapId": map_id,
        "generatedAt": today,
        "targetBuild": TARGET_BUILD,
        "sizes": {k: sizes[k] for k in ("1v1", "2v2", "3v3", "4v4") if k in sizes},
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return doc


def analyze_batch(
    map_id: str,
    match_size: str,
    *,
    target_matches: int = 30,
    rating_bands: tuple[str, ...] = DEFAULT_RATING_BANDS,
    leaderboard: str = "auto",
    allow_explored: bool = False,
    cache_dir: Path = REPO_ROOT / "scripts" / ".cache" / "replays",
    offline_dir: Path | None = None,
    nomad_window_sec: int = NOMAD_DEFAULT_WINDOW_SEC,
    max_candidates: int = 400,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Run online or offline batch analysis and return (report_json, manifest_size_slice)."""
    validate_safe_cache_dir(cache_dir)
    skip_counts: dict[str, int] = {k: 0 for k in SKIP_REASON_KEYS}
    seen_guids: set[str] = set()
    records: list[tuple[str, dict[str, Any]]] = []
    manifest_entries: list[dict[str, Any]] = []
    leaderboards_used = resolve_leaderboards(map_id, match_size, leaderboard)
    effective_allow_explored = allow_explored or MAP_SPECS[map_id].default_allow_explored
    total_candidates = 0

    def process_file(
        path: Path,
        match_id: str,
        profile_id: str,
        replay_sha256: str,
        lb_name: str,
        rating_band: str,
        played_at: str,
    ) -> None:
        try:
            raw_rec = read_aoe2record_from_path(path)
            parsed = parse_and_validate_replay(
                raw_rec,
                map_id,
                match_size,
                allow_explored=effective_allow_explored,
                nomad_window_sec=nomad_window_sec,
            )
            if parsed.guid in seen_guids:
                skip_counts["duplicate_guid"] += 1
                return
            features = extract_match_features(parsed, map_id, match_size)
            if map_id == "black-forest":
                bf = features["mapSpecific"].get("blackForest") or {}
                if not bf.get("valid"):
                    reason = str(bf.get("skipReason") or "bf_no_forest_barrier")
                    skip_counts[reason] = skip_counts.get(reason, 0) + 1
                    return
            if map_id == "arena":
                ar = features["mapSpecific"].get("arena") or {}
                if ar.get("wallLeaks", 0) > 0:
                    skip_counts["arena_wall_leak"] += int(ar["wallLeaks"])
                    if not ar.get("spawns"):
                        return

            seen_guids.add(parsed.guid)
            records.append((match_id, features))
            entry: dict[str, Any] = {
                "matchId": match_id,
                "profileId": profile_id,
                "guid": parsed.guid,
                "leaderboard": lb_name,
                "ratingBand": rating_band,
                "revealMap": features["revealMap"],
                "playedAt": played_at,
                "build": parsed.build,
                "replaySha256": replay_sha256,
                "actualGridDim": expected_grid_dim(map_id, match_size),
            }
            if features.get("summaryMetrics"):
                entry["summaryMetrics"] = features["summaryMetrics"]
            manifest_entries.append(entry)
        except ReplaySkipError as err:
            skip_counts[err.reason] = skip_counts.get(err.reason, 0) + 1
        except Exception:
            skip_counts["parse_error"] += 1

    if offline_dir is not None:
        files = sorted(p for p in offline_dir.iterdir() if p.is_file() and p.suffix.lower() in (".zip", ".aoe2record"))
        total_candidates = len(files)
        today = dt.datetime.now(tz=dt.timezone.utc).strftime("%Y-%m-%d")
        for idx, fpath in enumerate(files):
            if len(manifest_entries) >= target_matches:
                break
            digits = "".join(ch for ch in fpath.stem if ch.isdigit()) or str(idx + 1)
            meta_file = fpath.with_suffix(".meta.json")
            pid, lb_name, band, played_at = "1", leaderboards_used[0], "any", today
            if meta_file.is_file():
                try:
                    meta = json.loads(meta_file.read_text(encoding="utf-8"))
                    pid = str(meta.get("profileId") or pid)
                    lb_name = str(meta.get("leaderboard") or lb_name)
                    band = str(meta.get("ratingBand") or band)
                    played_at = str(meta.get("playedAt") or played_at)
                except (OSError, json.JSONDecodeError):
                    pass
            process_file(fpath, digits, pid, sha256_file(fpath), lb_name, band, played_at)
    else:
        candidates = search_replays(
            map_id,
            match_size,
            leaderboards_used,
            rating_bands,
            max_candidates=max_candidates,
            allow_explored=effective_allow_explored,
        )
        total_candidates = len(candidates)
        for cand in candidates:
            if len(manifest_entries) >= target_matches:
                break
            dl = download_replay_zip(cand, cache_dir)
            if dl is None:
                skip_counts["download_404"] += 1
                continue
            zpath, used_pid, digest = dl
            process_file(zpath, cand.match_id, used_pid, digest, cand.leaderboard, cand.rating_band, cand.played_at)

    report = build_frozen_report(
        map_id=map_id,
        match_size=match_size,
        records=records,
        manifest_entries=manifest_entries,
        skip_counts=skip_counts,
        total_candidates=total_candidates,
        leaderboards_used=leaderboards_used,
        rating_bands_queried=rating_bands,
        nomad_window_sec=nomad_window_sec,
    )
    size_slice = build_manifest_size_slice(map_id, match_size, manifest_entries)
    return report, size_slice


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="DE 188329 official replay batch physical analyzer")
    parser.add_argument("--map", dest="map_id", required=True, choices=sorted(MAP_SPECS.keys()))
    parser.add_argument("--size", dest="match_size", required=True, choices=list(SIZE_SPECS.keys()))
    parser.add_argument("--target-matches", type=int, default=30)
    parser.add_argument("--rating-bands", default=",".join(DEFAULT_RATING_BANDS))
    parser.add_argument("--leaderboard", default="auto", choices=["auto", "rm_1v1", "rm_team", "unranked"])
    parser.add_argument("--allow-explored", action="store_true")
    parser.add_argument("--cache-dir", type=Path, default=REPO_ROOT / "scripts" / ".cache" / "replays")
    parser.add_argument("--offline-dir", type=Path, default=None)
    parser.add_argument("--nomad-window-sec", type=int, default=NOMAD_DEFAULT_WINDOW_SEC)
    parser.add_argument("--max-candidates", type=int, default=400)
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--manifest-output", type=Path, default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    out_path: Path = args.output or (REPO_ROOT / "scripts" / ".cache" / "replays" / "reports" / f"{args.map_id}-{args.match_size}.json")
    validate_safe_cache_dir(args.cache_dir)
    validate_safe_output_path(out_path)
    if args.manifest_output is not None:
        validate_safe_output_path(args.manifest_output)

    rating_bands = tuple(b.strip() for b in args.rating_bands.split(",") if b.strip()) or DEFAULT_RATING_BANDS
    report, size_slice = analyze_batch(
        args.map_id,
        args.match_size,
        target_matches=args.target_matches,
        rating_bands=rating_bands,
        leaderboard=args.leaderboard,
        allow_explored=args.allow_explored,
        cache_dir=args.cache_dir,
        offline_dir=args.offline_dir,
        nomad_window_sec=args.nomad_window_sec,
        max_candidates=args.max_candidates,
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.manifest_output is not None:
        merge_manifest_file(args.manifest_output, args.map_id, args.match_size, size_slice)

    print(
        f"[{args.map_id} {args.match_size}] accepted={report['sampleMatchCount']}/{args.target_matches} "
        f"(candidates={report['skipSummary']['totalCandidates']}, calibrated={report['isMultiSeedCalibrated']}) -> {out_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
