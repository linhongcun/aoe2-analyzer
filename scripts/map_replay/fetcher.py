"""AoE2 Viewer search client and Microsoft official replay ZIP downloader (pure stdlib)."""

from __future__ import annotations

import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

_SCRIPTS_DIR = str(Path(__file__).resolve().parent.parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

from py_build_common import make_ssl_context, sha256_bytes, sha256_file  # noqa: E402
from .catalog import MAP_SPECS, SIZE_SPECS

SEARCH_URL = "https://aoe2viewer.com/api/replay-search"
REPLAY_URL_TMPL = "https://api.ageofempires.com/api/GameStats/AgeII/GetMatchReplay/?matchId={match_id}&profileId={profile_id}"
USER_AGENT = "aoe2-analyzer-map-replay/1.0"
SIZE_PRESET_BY_SIZE: dict[str, str] = {"1v1": "tiny", "2v2": "medium", "3v3": "normal", "4v4": "large"}


@dataclass(frozen=True)
class ReplayCandidate:
    match_id: str
    profile_ids: tuple[str, ...]
    leaderboard: str
    rating_band: str
    played_at: str
    max_players: int


def _format_played_at(start_time: Any) -> str:
    if isinstance(start_time, (int, float)) and start_time > 0:
        return dt.datetime.fromtimestamp(start_time, tz=dt.timezone.utc).strftime("%Y-%m-%d")
    if isinstance(start_time, str) and len(start_time) >= 10:
        return start_time[:10]
    return dt.datetime.now(tz=dt.timezone.utc).strftime("%Y-%m-%d")


def resolve_leaderboards(map_id: str, match_size: str, leaderboard_arg: str) -> list[str]:
    if leaderboard_arg != "auto":
        return [leaderboard_arg]
    if match_size == "1v1":
        return ["rm_1v1", "unranked"] if map_id == "black-forest" else ["rm_1v1"]
    return ["rm_team"]


def _urlopen_retry(req: urllib.request.Request, ctx: Any, timeout_sec: int, *, stop_on_404: bool = False) -> bytes | None:
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, context=ctx, timeout=timeout_sec) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            if stop_on_404 and err.code == 404:
                return None
            if attempt < 2:
                time.sleep(0.5 * (2**attempt))
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt < 2:
                time.sleep(0.5 * (2**attempt))
    return None


def search_replays(
    map_id: str,
    match_size: str,
    leaderboards: Sequence[str],
    rating_bands: Sequence[str],
    max_candidates: int = 400,
    timeout_sec: int = 20,
    *,
    allow_explored: bool = False,
) -> list[ReplayCandidate]:
    """Query aoe2viewer.com/api/replay-search across leaderboards, rating bands, and reveal modes."""
    map_spec = MAP_SPECS[map_id]
    size_spec = SIZE_SPECS[match_size]
    size_preset = SIZE_PRESET_BY_SIZE[match_size]
    ctx = make_ssl_context()
    seen_match_ids: set[str] = set()
    candidates: list[ReplayCandidate] = []
    effective_allow_explored = allow_explored or map_spec.default_allow_explored

    for lb in leaderboards:
        bands = rating_bands
        reveal_modes: tuple[str, ...] = ("normal", "explored") if effective_allow_explored else ("normal",)
        if lb != "unranked":
            reveal_modes = ("",)
        for band in bands:
            for reveal in reveal_modes:
                if len(candidates) >= max_candidates:
                    return candidates
                payload: dict[str, Any] = {"map": map_spec.aoe2viewer_map, "leaderboard": lb, "ratingRange": band}
                if lb == "unranked":
                    payload.update(
                        {
                            "mapSize": size_preset,
                            "gameMode": "random_map",
                            "population": 200,
                            "allowCheats": False,
                            "fullTechTree": False,
                            "aiPlayer": "false",
                            "resources": "standard",
                            "startingAge": "standard",
                            "endingAge": "standard",
                            "victory": "standard",
                            "revealMap": reveal,
                        }
                    )
                req = urllib.request.Request(
                    SEARCH_URL,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
                    method="POST",
                )
                raw = _urlopen_retry(req, ctx, timeout_sec)
                if not raw:
                    continue
                try:
                    data = json.loads(raw.decode("utf-8"))
                except json.JSONDecodeError:
                    continue
                matches = data.get("data", {}).get("matches") if isinstance(data, dict) and isinstance(data.get("data"), dict) else None
                if not isinstance(matches, list):
                    continue
                for m in matches:
                    if len(candidates) >= max_candidates:
                        return candidates
                    if not isinstance(m, dict):
                        continue
                    mid_raw = m.get("matchId") or m.get("id")
                    if mid_raw is None:
                        continue
                    mid = str(mid_raw)
                    if not mid.isdigit() or mid in seen_match_ids:
                        continue
                    members = m.get("members") or []
                    max_players = int(m.get("maxPlayers") or len(members) or 0)
                    if max_players != size_spec.player_count and len(members) != size_spec.player_count:
                        continue
                    pids: list[str] = []
                    sel_pid = m.get("selectedProfileId")
                    if sel_pid is not None and str(sel_pid).isdigit():
                        pids.append(str(sel_pid))
                    for mem in members:
                        if isinstance(mem, dict) and mem.get("replayAvailable"):
                            pid = mem.get("profileId")
                            if pid is not None and str(pid).isdigit() and str(pid) not in pids:
                                pids.append(str(pid))
                    if not pids:
                        continue
                    seen_match_ids.add(mid)
                    candidates.append(
                        ReplayCandidate(
                            match_id=mid,
                            profile_ids=tuple(pids),
                            leaderboard=lb,
                            rating_band=band,
                            played_at=_format_played_at(m.get("startTime")),
                            max_players=size_spec.player_count,
                        )
                    )
    return candidates


def download_replay_zip(candidate: ReplayCandidate, cache_dir: Path, timeout_sec: int = 30) -> tuple[Path, str, str] | None:
    """Download replay ZIP with member 404 fallback and local cache reuse."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    zip_path = cache_dir / f"{candidate.match_id}.zip"
    meta_path = cache_dir / f"{candidate.match_id}.meta.json"

    if zip_path.is_file() and zip_path.stat().st_size > 0:
        used_pid = candidate.profile_ids[0]
        if meta_path.is_file():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                if isinstance(meta.get("profileId"), str) and meta["profileId"].isdigit():
                    used_pid = meta["profileId"]
            except (OSError, json.JSONDecodeError):
                pass
        return zip_path, used_pid, sha256_file(zip_path)

    ctx = make_ssl_context()
    for pid in candidate.profile_ids:
        url = REPLAY_URL_TMPL.format(match_id=candidate.match_id, profile_id=pid)
        payload = _urlopen_retry(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), ctx, timeout_sec, stop_on_404=True)
        if not payload or len(payload) < 64 or not payload.startswith(b"PK"):
            continue
        tmp_path = cache_dir / f".{candidate.match_id}.zip.tmp"
        tmp_path.write_bytes(payload)
        tmp_path.replace(zip_path)
        digest = sha256_bytes(payload)
        meta_path.write_text(
            json.dumps(
                {
                    "matchId": candidate.match_id, "profileId": pid, "replaySha256": digest,
                    "leaderboard": candidate.leaderboard, "ratingBand": candidate.rating_band, "playedAt": candidate.played_at,
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        return zip_path, pid, digest
    return None
