"""Pure-stdlib DE Update 188329 (save=68.90) binary replay parser, validator, and action scanner."""

from __future__ import annotations

import io
import math
import re
import struct
import uuid
import zipfile
import zlib
from dataclasses import dataclass, field
from pathlib import Path

from .catalog import (
    DOCK_BUILD_IDS,
    FEUDAL_TECH_ID,
    MAP_SPECS,
    NOMAD_DEFAULT_WINDOW_SEC,
    NOMAD_EARLY_DROPOUT_CUTOFF_SEC,
    SIZE_SPECS,
    TARGET_BUILD,
    TC_BUILD_IDS,
    TRACKED_GAIA_IDS,
    TRACKED_PLAYER_IDS,
    VILLAGER_IDS,
    expected_grid_dim,
)

# Matches existing (\x02\x00\x00\x00) and sleeping (\x02\x01\x00\x00) objects with garrisoned_in == -1.
_OBJ_SCAN_RE = re.compile(
    rb"[\x0a\x14\x1e\x28\x46\x50]([\x00-\x08]).{4}\xff\xff\xff\xff.{4}\x02[\x00\x01]\x00\x00",
    re.DOTALL,
)


class ReplaySkipError(Exception):
    """Raised when a replay fails strict DE 188329 validation."""

    def __init__(self, reason: str, detail: str = "") -> None:
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason
        self.detail = detail


@dataclass(frozen=True)
class ReplayPlayerHeader:
    slot_index: int
    player_id: int  # 1-based in-game player ID
    name: str
    civ_id: int
    profile_id: int
    resolved_team_id: int
    selected_team_id: int
    team_group: int  # normalized 0 or 1


@dataclass(frozen=True)
class ReplayObject:
    object_type: int
    player_id: int
    object_id: int
    instance_id: int
    x: float
    y: float
    z: float


@dataclass(frozen=True)
class NomadPlayerActionSummary:
    player_id: int
    tc_drop_sec: float | None
    tc_drop_x: float | None
    tc_drop_y: float | None
    first_vil_queue_sec: float | None
    abandoned_rebuild: bool
    early_dropout: bool
    first_dock_sec: float | None
    first_dock_x: float | None
    first_dock_y: float | None


@dataclass(frozen=True)
class ParsedReplay:
    build: int
    save_version: float
    timestamp: int
    guid: str
    rms_map_id: int
    map_dimension: int
    size_x: int
    size_y: int
    reveal_map_id: int  # 0=normal, 1=explored
    game_type_id: int
    population_limit: int
    starting_resources_id: int
    starting_age_id: int
    ending_age_id: int
    all_technologies: int
    cheats: int
    turbo_enabled: int
    mod_name: str
    has_rms_mod: bool
    players: tuple[ReplayPlayerHeader, ...]
    terrains: bytes  # length size_x * size_y, uint8 row-major [y * size_x + x]
    elevations: tuple[int, ...]  # length size_x * size_y, int8 row-major
    objects: tuple[ReplayObject, ...]
    nomad_actions: dict[int, NomadPlayerActionSummary] = field(default_factory=dict)


def _read_de_str(buf: bytes, pos: int) -> tuple[str, int]:
    if pos + 4 > len(buf) or buf[pos : pos + 2] != b"\x60\x0a":
        raise ReplaySkipError("parse_error", f"missing de_str marker at {pos}")
    length = struct.unpack_from("<H", buf, pos + 2)[0]
    end = pos + 4 + length
    if end > len(buf):
        raise ReplaySkipError("parse_error", f"truncated de_str at {pos}")
    return buf[pos + 4 : end].decode("utf-8", errors="replace"), end


def read_aoe2record_from_zip_bytes(zip_bytes: bytes) -> bytes:
    """Safely extract single .aoe2record file from ZIP bytes with Zip Slip protection."""
    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            members = zf.namelist()
            rec_members = [m for m in members if m.endswith(".aoe2record")]
            if len(rec_members) != 1:
                raise ReplaySkipError("parse_error", f"expected 1 .aoe2record, got {len(rec_members)}")
            name = rec_members[0]
            if name.startswith("/") or name.startswith("\\") or ".." in Path(name).parts:
                raise ReplaySkipError("parse_error", f"unsafe zip member path: {name}")
            return zf.read(name)
    except zipfile.BadZipFile as exc:
        raise ReplaySkipError("parse_error", f"bad zip: {exc}") from exc


def read_aoe2record_from_path(path: Path) -> bytes:
    raw = path.read_bytes()
    if path.suffix.lower() == ".zip" or raw.startswith(b"PK"):
        return read_aoe2record_from_zip_bytes(raw)
    return raw


def _assign_two_teams(raw_players: list[dict[str, int | str]], expected_players: int) -> list[ReplayPlayerHeader]:
    if len(raw_players) != expected_players:
        raise ReplaySkipError("wrong_map_or_size", f"expected {expected_players} humans, got {len(raw_players)}")
    per_team = expected_players // 2
    if expected_players == 2:
        groups = [0, 1]
    else:
        buckets: dict[int, list[int]] = {}
        for idx, pl in enumerate(raw_players):
            tid = int(pl["resolved_team_id"])
            if tid <= 0:
                tid = int(pl["selected_team_id"])
            buckets.setdefault(tid, []).append(idx)
        if len(buckets) != 2 or sorted(len(v) for v in buckets.values()) != [per_team, per_team]:
            raise ReplaySkipError("non_standard_settings", f"unbalanced teams: { {k: len(v) for k, v in buckets.items()} }")
        ordered_tids = sorted(buckets.keys())
        groups = [0] * expected_players
        for g_idx, tid in enumerate(ordered_tids):
            for p_idx in buckets[tid]:
                groups[p_idx] = g_idx
    out: list[ReplayPlayerHeader] = []
    for idx, pl in enumerate(raw_players):
        out.append(
            ReplayPlayerHeader(
                slot_index=int(pl["slot_index"]),
                player_id=idx + 1,
                name=str(pl["name"]),
                civ_id=int(pl["civ_id"]),
                profile_id=int(pl["profile_id"]),
                resolved_team_id=int(pl["resolved_team_id"]),
                selected_team_id=int(pl["selected_team_id"]),
                team_group=groups[idx],
            )
        )
    return out


def scan_nomad_action_stream(
    raw: bytes,
    body_start: int,
    player_ids: tuple[int, ...],
    nomad_window_sec: int = NOMAD_DEFAULT_WINDOW_SEC,
    early_dropout_cutoff_sec: int = NOMAD_EARLY_DROPOUT_CUTOFF_SEC,
) -> dict[int, NomadPlayerActionSummary]:
    """Scan DE >= 71094 body stream for Nomad TC drop, first villager queue, abandon/rebuild, and dock."""
    nomad_window_ms = int(nomad_window_sec * 1000)
    cutoff_ms = int(early_dropout_cutoff_sec * 1000)
    pid_set = set(player_ids)

    tc_builds_all: dict[int, list[tuple[int, float, float]]] = {p: [] for p in player_ids}
    dock_builds_all: dict[int, list[tuple[int, float, float]]] = {p: [] for p in player_ids}
    deletes_all: dict[int, list[int]] = {p: [] for p in player_ids}
    first_vil_queue_ms: dict[int, int | None] = {p: None for p in player_ids}
    feudal_research_ms: dict[int, int | None] = {p: None for p in player_ids}
    resign_ms: dict[int, int | None] = {p: None for p in player_ids}

    pos = body_start + 4  # skip log_version (<I)
    n_raw = len(raw)
    t_ms = 0

    while pos + 4 <= n_raw and t_ms <= nomad_window_ms:
        op = struct.unpack_from("<I", raw, pos)[0]
        pos += 4
        if op == 500:  # START
            pos += 24
        elif op == 1:  # ACTION
            if pos + 4 > n_raw:
                break
            alen = struct.unpack_from("<I", raw, pos)[0]
            pos += 4
            if pos + alen + 4 > n_raw:
                break
            payload = raw[pos : pos + alen]
            pos += alen + 4
            if len(payload) < 2:
                continue
            aid = payload[0]
            pid = struct.unpack_from("<b", payload, 1)[0]
            if pid not in pid_set:
                continue
            if aid == 102 and len(payload) >= 20:  # BUILD
                x, y, bid = struct.unpack_from("<ffI", payload, 8)
                if math.isfinite(x) and math.isfinite(y):
                    if bid in TC_BUILD_IDS:
                        tc_builds_all[pid].append((t_ms, float(x), float(y)))
                    elif bid in DOCK_BUILD_IDS:
                        dock_builds_all[pid].append((t_ms, float(x), float(y)))
            elif aid == 129 and len(payload) >= 16:  # DE_QUEUE
                _sel, btype, uid, _amt = struct.unpack_from("<h4xhhh", payload, 4)
                if btype == 109 and uid in VILLAGER_IDS and first_vil_queue_ms[pid] is None:
                    first_vil_queue_ms[pid] = t_ms
            elif aid == 101 and len(payload) >= 12:  # RESEARCH
                _bid_obj, _sel, tid = struct.unpack_from("<Ihh", payload, 4)
                if tid == FEUDAL_TECH_ID and feudal_research_ms[pid] is None:
                    feudal_research_ms[pid] = t_ms
            elif aid == 106:  # DELETE (auxiliary only, never triggers alone)
                deletes_all[pid].append(t_ms)
            elif aid == 11 and resign_ms[pid] is None:  # RESIGN
                resign_ms[pid] = t_ms
        elif op == 2:  # SYNC
            if pos + 4 > n_raw:
                break
            inc = struct.unpack_from("<I", raw, pos)[0]
            pos += 4
            t_ms += inc
            if pos + 4 <= n_raw and struct.unpack_from("<I", raw, pos)[0] == 0:
                pos += 4 * 8 * 11 + 8
        elif op == 3:  # VIEWLOCK
            pos += 12
        elif op == 4:  # CHAT (DE prefixes -1 / 0xffffffff before u32 length)
            if pos + 4 > n_raw:
                break
            first_i = struct.unpack_from("<i", raw, pos)[0]
            if first_i == -1:
                pos += 4
                if pos + 4 > n_raw:
                    break
                clen = struct.unpack_from("<I", raw, pos)[0]
            else:
                clen = struct.unpack_from("<I", raw, pos)[0]
            pos += 4 + clen
        elif op == 6:  # POSTGAME
            break
        else:
            break

    summaries: dict[int, NomadPlayerActionSummary] = {}
    for pid in player_ids:
        # P2-4: only take min over non-None anchors
        anchors = [nomad_window_ms]
        if first_vil_queue_ms[pid] is not None:
            anchors.append(int(first_vil_queue_ms[pid]))
        if feudal_research_ms[pid] is not None:
            anchors.append(int(feudal_research_ms[pid]))
        w_end = min(anchors)

        tc_builds = [b for b in tc_builds_all[pid] if 0 <= b[0] <= w_end]
        resigned_early = resign_ms[pid] is not None and int(resign_ms[pid]) < cutoff_ms
        early_dropout = resigned_early or len(tc_builds) == 0 or tc_builds[-1][0] > cutoff_ms

        abandoned = False
        if not early_dropout and len(tc_builds) >= 2:
            moved = any(
                math.hypot(tc_builds[i][1] - tc_builds[j][1], tc_builds[i][2] - tc_builds[j][2]) > 1.0
                for i in range(len(tc_builds))
                for j in range(i + 1, len(tc_builds))
            )
            t_first, t_last = tc_builds[0][0], tc_builds[-1][0]
            deleted_between = any(t_first <= td <= t_last for td in deletes_all[pid])
            abandoned = moved or deleted_between

        dock = dock_builds_all[pid][0] if dock_builds_all[pid] else None
        fvq = first_vil_queue_ms[pid]
        summaries[pid] = NomadPlayerActionSummary(
            player_id=pid,
            tc_drop_sec=None if early_dropout else tc_builds[-1][0] / 1000.0,
            tc_drop_x=None if early_dropout else tc_builds[-1][1],
            tc_drop_y=None if early_dropout else tc_builds[-1][2],
            first_vil_queue_sec=None if (early_dropout or fvq is None) else fvq / 1000.0,
            abandoned_rebuild=abandoned,
            early_dropout=early_dropout,
            first_dock_sec=None if dock is None else dock[0] / 1000.0,
            first_dock_x=None if dock is None else dock[1],
            first_dock_y=None if dock is None else dock[2],
        )
    return summaries


def parse_and_validate_replay(
    raw: bytes,
    map_id: str,
    match_size: str,
    *,
    allow_explored: bool = False,
    nomad_window_sec: int = NOMAD_DEFAULT_WINDOW_SEC,
) -> ParsedReplay:
    """Parse DE 188329 (save=68.90) .aoe2record bytes and enforce strict compliance."""
    map_spec = MAP_SPECS[map_id]
    size_spec = SIZE_SPECS[match_size]
    if len(raw) < 16:
        raise ReplaySkipError("parse_error", "file too small")
    header_len, _next_pos = struct.unpack_from("<II", raw, 0)
    if header_len <= 8 or header_len > len(raw):
        raise ReplaySkipError("parse_error", f"invalid header_len {header_len}")
    try:
        hdr = zlib.decompress(raw[8:header_len], -15)
    except zlib.error as exc:
        raise ReplaySkipError("parse_error", f"zlib error: {exc}") from exc

    if len(hdr) < 260:
        raise ReplaySkipError("parse_error", "decompressed header too small")
    game_ver, save_f = struct.unpack_from("<7sxf", hdr, 0)
    if not game_ver.startswith(b"VER 9."):
        raise ReplaySkipError("parse_error", f"unexpected game header {game_ver!r}")
    if save_f >= 0:
        raise ReplaySkipError("wrong_build", f"legacy save version {save_f}")
    raw_save, build, timestamp = struct.unpack_from("<III", hdr, 12)
    save_ver = round(raw_save / 65536.0, 2)
    if build != TARGET_BUILD:
        raise ReplaySkipError("wrong_build", f"build {build} != {TARGET_BUILD}")

    p = 24 + 12  # version(f), interval(I), game_options_ver(I)
    dlc_cnt = struct.unpack_from("<I", hdr, p)[0]
    p += 4 + dlc_cnt * 4
    if p + 106 > len(hdr):
        raise ReplaySkipError("parse_error", "truncated DE settings block")

    (
        _diff,
        map_dimension,
        rms_map_id,
        _rms_map_id2,
        _reveal_de,
        _victory_type_id,
        starting_resources_id,
        starting_age_id,
        ending_age_id,
        _game_type_de,
    ) = struct.unpack_from("<10I", hdr, p)
    p += 48  # 10*4 + two 4B separators
    _speed = struct.unpack_from("<f", hdr, p)[0]
    p += 4
    _treaty, population_limit, num_players_de, _unused_col, _vic_amt = struct.unpack_from("<5I", hdr, p)
    p += 20
    # 180..214 relative block (34 bytes)
    flags_base = p + 5  # skip 1B + 4B sep
    all_technologies = hdr[flags_base + 3]
    cheats = hdr[flags_base + 8]
    turbo_enabled = hdr[flags_base + 12]
    p += 34

    raw_players: list[dict[str, int | str]] = []
    for slot in range(8):
        if p + 28 > len(hdr):
            raise ReplaySkipError("parse_error", f"truncated player slot {slot}")
        _dlc_id, _color_id, _sel_col, sel_team, res_team = struct.unpack_from("<Iibbb", hdr, p)
        p += 20  # 11 + dat_crc(8) + mp_ver(1)
        civ_id, cc_cnt = struct.unpack_from("<II", hdr, p)
        p += 8 + cc_cnt * 4
        _s1, p = _read_de_str(hdr, p)
        p += 1
        _s2, p = _read_de_str(hdr, p)
        name, p = _read_de_str(hdr, p)
        _s4, p = _read_de_str(hdr, p)
        if p + 30 > len(hdr):
            raise ReplaySkipError("parse_error", f"truncated player tail {slot}")
        ptype, prof_id = struct.unpack_from("<Ii", hdr, p)
        p += 30
        _s5, p = _read_de_str(hdr, p)
        if ptype == 2:
            raw_players.append(
                {
                    "slot_index": slot,
                    "name": name,
                    "civ_id": civ_id,
                    "profile_id": prof_id,
                    "selected_team_id": sel_team,
                    "resolved_team_id": res_team,
                }
            )

    # Locate 0xdeaddead map magic and scan string blocks/GUID/mod between player loop and 0xdeaddead
    dead_pos = hdr.find(struct.pack("<I", 0xDEADDEAD), p)
    if dead_pos < 0 or dead_pos + 20 > len(hdr):
        raise ReplaySkipError("parse_error", "missing 0xdeaddead map marker")

    pre_map = hdr[p:dead_pos]
    has_rms_mod = b"SUBSCRIBEDMODS:RANDOM_MAPS" in pre_map

    # Walk string blocks up to GUID + lobby_name + mod
    # Find last 5 de_strings before dead_pos: [lobby_name, mod, extra1, extra2, extra3, extra4]
    str_positions: list[tuple[int, str, int]] = []
    scan_p = p
    while scan_p < dead_pos - 4:
        idx = hdr.find(b"\x60\x0a", scan_p, dead_pos)
        if idx < 0:
            break
        slen = struct.unpack_from("<H", hdr, idx + 2)[0]
        if idx + 4 + slen <= dead_pos and slen < 512:
            val = hdr[idx + 4 : idx + 4 + slen].decode("utf-8", errors="replace")
            str_positions.append((idx, val, idx + 4 + slen))
            scan_p = idx + 4 + slen
        else:
            scan_p = idx + 2

    if len(str_positions) < 6:
        raise ReplaySkipError("parse_error", "insufficient DE header strings before map")
    # The final 6 strings before 0xdeaddead are: [lobby_name, mod, unk_s1, unk_s2, unk_s3, unk_s4]
    lobby_str_pos = str_positions[-6][0]
    mod_name = str_positions[-5][1].strip()
    if lobby_str_pos < p + 16:
        raise ReplaySkipError("parse_error", "missing GUID bytes")
    guid_str = str(uuid.UUID(bytes=hdr[lobby_str_pos - 16 : lobby_str_pos]))

    if has_rms_mod or mod_name != "":
        raise ReplaySkipError("rms_mod_detected", f"mod={mod_name!r}, has_rms_mod={has_rms_mod}")

    # Lobby block via <BLACK>\x00 + 8 + 42 anchor
    blk_pos = hdr.rfind(b"<BLACK>\x00")
    if blk_pos < 0 or blk_pos + 8 + 42 + 18 > len(hdr):
        raise ReplaySkipError("parse_error", "missing <BLACK> lobby anchor")
    reveal_map_id, lobby_map_size, lobby_pop, game_type_id, _lock_teams = struct.unpack_from(
        "<I4xIIbb", hdr, blk_pos + 8 + 42
    )

    # Strict standard settings validation
    if game_type_id != 0:
        raise ReplaySkipError("non_standard_settings", f"game_type={game_type_id}")
    if starting_resources_id != 0 or starting_age_id not in (0, 2) or ending_age_id not in (0, 5):
        raise ReplaySkipError(
            "non_standard_settings",
            f"res={starting_resources_id}, start_age={starting_age_id}, end_age={ending_age_id}",
        )
    if population_limit != 200 or lobby_pop != 200 or all_technologies != 0 or cheats != 0 or turbo_enabled != 0:
        raise ReplaySkipError(
            "non_standard_settings",
            f"pop={population_limit}/{lobby_pop}, all_tech={all_technologies}, cheats={cheats}, turbo={turbo_enabled}",
        )
    allowed_reveals = (0, 1) if (allow_explored or map_spec.default_allow_explored) else (0,)
    if reveal_map_id not in allowed_reveals:
        raise ReplaySkipError("non_standard_settings", f"reveal_map_id={reveal_map_id} not in {allowed_reveals}")

    # Map ID, player count, ranked dimension & actual grid dimension check
    if rms_map_id != map_spec.rms_map_id:
        raise ReplaySkipError("wrong_map_or_size", f"rms_map_id={rms_map_id} != {map_spec.rms_map_id}")
    if map_dimension != size_spec.ranked_dim or lobby_map_size != size_spec.ranked_dim:
        raise ReplaySkipError(
            "wrong_map_or_size",
            f"dim={map_dimension}/{lobby_map_size} != {size_spec.ranked_dim}",
        )
    if num_players_de != size_spec.player_count:
        raise ReplaySkipError("wrong_map_or_size", f"num_players_de={num_players_de} != {size_spec.player_count}")

    players = _assign_two_teams(raw_players, size_spec.player_count)

    # Parse map grid
    mp = dead_pos + 8
    size_x, size_y, zone_num = struct.unpack_from("<III", hdr, mp)
    mp += 12
    exp_grid = expected_grid_dim(map_id, match_size)
    if size_x != exp_grid or size_y != exp_grid:
        raise ReplaySkipError("wrong_map_or_size", f"grid={size_x}x{size_y} != {exp_grid}x{exp_grid}")

    tile_num = size_x * size_y
    for _ in range(zone_num):
        mp += 2048 + tile_num * 2
        if mp + 4 > len(hdr):
            raise ReplaySkipError("parse_error", "truncated map zone")
        num_floats = struct.unpack_from("<I", hdr, mp)[0]
        mp += 4 + num_floats * 4 + 4
    mp += 2  # all_visible, fog_of_war
    tiles_end = mp + tile_num * 10
    if tiles_end > blk_pos:
        raise ReplaySkipError("parse_error", "truncated map tiles")

    terrains = bytearray(tile_num)
    elevations: list[int] = [0] * tile_num
    for idx in range(tile_num):
        t_id, elev = struct.unpack_from("<Bxxb6x", hdr, mp + idx * 10)
        terrains[idx] = t_id
        elevations[idx] = elev

    # Scan initial objects (existing + sleeping) across GAIA + human players
    max_pid = size_spec.player_count
    objects: list[ReplayObject] = []
    seen_iids: set[int] = set()
    for m in _OBJ_SCAN_RE.finditer(hdr, tiles_end, blk_pos):
        pos_o = m.start()
        if pos_o + 35 > blk_pos:
            continue
        otype, pid, oid = struct.unpack_from("<BBH", hdr, pos_o)
        if pid > max_pid:
            continue
        if pid == 0 and oid not in TRACKED_GAIA_IDS:
            continue
        if pid > 0 and oid not in TRACKED_PLAYER_IDS:
            continue
        hp = struct.unpack_from("<f", hdr, pos_o + 10)[0]
        iid, _facet, ox, oy, oz = struct.unpack_from("<IBfff", hdr, pos_o + 18)
        if (
            iid in seen_iids
            or iid < 1
            or iid > 500_000
            or not (math.isfinite(hp) and 0.0 <= hp <= 50_000.0)
            or not (math.isfinite(ox) and 0.0 <= ox <= size_x)
            or not (math.isfinite(oy) and 0.0 <= oy <= size_y)
            or not (math.isfinite(oz) and -1.0 <= oz <= 30.0)
        ):
            continue
        seen_iids.add(iid)
        objects.append(ReplayObject(otype, pid, oid, iid, float(ox), float(oy), float(oz)))

    nomad_actions: dict[int, NomadPlayerActionSummary] = {}
    if map_id == "nomad":
        nomad_actions = scan_nomad_action_stream(
            raw,
            header_len,
            tuple(pl.player_id for pl in players),
            nomad_window_sec=nomad_window_sec,
        )

    return ParsedReplay(
        build=build,
        save_version=save_ver,
        timestamp=timestamp,
        guid=guid_str,
        rms_map_id=rms_map_id,
        map_dimension=map_dimension,
        size_x=size_x,
        size_y=size_y,
        reveal_map_id=reveal_map_id,
        game_type_id=game_type_id,
        population_limit=population_limit,
        starting_resources_id=starting_resources_id,
        starting_age_id=starting_age_id,
        ending_age_id=ending_age_id,
        all_technologies=all_technologies,
        cheats=cheats,
        turbo_enabled=turbo_enabled,
        mod_name=mod_name,
        has_rms_mod=has_rms_mod,
        players=tuple(players),
        terrains=bytes(terrains),
        elevations=tuple(elevations),
        objects=tuple(objects),
        nomad_actions=nomad_actions,
    )
