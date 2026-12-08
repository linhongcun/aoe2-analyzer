"""AoE2 Viewer search client and Microsoft official replay ZIP downloader (pure stdlib)."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import ssl
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

from .catalog import MAP_SPECS, SIZE_SPECS

SEARCH_URL = "https://aoe2viewer.com/api/replay-search"
REPLAY_URL_TMPL = "https://api.ageofempires.com/api/GameStats/AgeII/GetMatchReplay/?matchId={match_id}&profileId={profile_id}"
USER_AGENT = "aoe2-analyzer-map-replay/1.0"


@dataclass(frozen=True)
class ReplayCandidate:
    match_id: str
    profile_ids: tuple[str, ...]
    leaderboard: str
    rating_band: str
    played_at: str
    max_players: int


def make_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    if os.path.exists("/etc/ssl/cert.pem"):
        try:
            ctx.load_verify_locations("/etc/ssl/cert.pem")
        except ssl.SSLError:
            pass
    return ctx


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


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
        if map_id == "black-forest":
            return ["rm_1v1", "unranked"]
        return ["rm_1v1"]
    return ["rm_team"]


def search_replays(
    map_id: str,
    match_size: str,
    leaderboards: Sequence[str],
    rating_bands: Sequence[str],
    max_candidates: int = 400,
    timeout_sec: int = 20,
) -> list[ReplayCandidate]:
    """Query aoe2viewer.com/api/replay-search across leaderboards and explicit rating bands."""
    map_spec = MAP_SPECS[map_id]
    size_spec = SIZE_SPECS[match_size]
    ctx = make_ssl_context()
    seen_match_ids: set[str] = set()
    candidates: list[ReplayCandidate] = []

    for lb in leaderboards:
        bands = ("any",) if lb == "unranked" else rating_bands
        for band in bands:
            if len(candidates) >= max_candidates:
                return candidates
            payload: dict[str, Any] = {
                "map": map_spec.aoe2viewer_map,
                "leaderboard": lb,
                "ratingRange": band,
            }
            req = urllib.request.Request(
                SEARCH_URL,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
                method="POST",
            )
            data: dict[str, Any] | None = None
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(req, context=ctx, timeout=timeout_sec) as resp:
                        data = json.loads(resp.read().decode("utf-8"))
                    break
                except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
                    if attempt == 2:
                        data = None
                    else:
                        time.sleep(0.5 * (2**attempt))
            if not data or not isinstance(data.get("data"), dict):
                continue
            matches = data["data"].get("matches")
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
                    if not isinstance(mem, dict) or not mem.get("replayAvailable"):
                        continue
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


def download_replay_zip(
    candidate: ReplayCandidate,
    cache_dir: Path,
    timeout_sec: int = 30,
) -> tuple[Path, str, str] | None:
    """Download replay ZIP with member 404 fallback and local cache reuse.

    Returns (zip_path, used_profile_id, replay_sha256) or None on 404 / failure.
    """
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
        for attempt in range(3):
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            try:
                with urllib.request.urlopen(req, context=ctx, timeout=timeout_sec) as resp:
                    payload = resp.read()
                if len(payload) < 64 or not payload.startswith(b"PK"):
                    break
                tmp_path = cache_dir / f".{candidate.match_id}.zip.tmp"
                tmp_path.write_bytes(payload)
                tmp_path.replace(zip_path)
                digest = sha256_bytes(payload)
                meta_path.write_text(
                    json.dumps(
                        {
                            "matchId": candidate.match_id,
                            "profileId": pid,
                            "replaySha256": digest,
                            "leaderboard": candidate.leaderboard,
                            "ratingBand": candidate.rating_band,
                            "playedAt": candidate.played_at,
                        },
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )
                return zip_path, pid, digest
            except urllib.error.HTTPError as err:
                if err.code == 404:
                    break
                if attempt < 2:
                    time.sleep(0.5 * (2**attempt))
            except (urllib.error.URLError, TimeoutError, OSError):
                if attempt < 2:
                    time.sleep(0.5 * (2**attempt))
    return None
