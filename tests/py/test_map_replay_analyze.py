"""Deterministic offline unit tests for DE 188329 map replay analysis pipeline (Issue 1994).

100% Python stdlib unittest, zero external network calls.
"""

from __future__ import annotations

import io
import math
import struct
import subprocess
import sys
import tempfile
import unittest
import uuid
import zipfile
import zlib
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from map_replay.aggregator import build_frozen_report, build_manifest_size_slice  # noqa: E402
from map_replay.catalog import (  # noqa: E402
    GATE_CENTER_IDS,
    MAP_SPECS,
    SIZE_SPECS,
    TARGET_BUILD,
    expected_grid_dim,
)
from map_replay.extractors import extract_match_features  # noqa: E402
from map_replay.grid import (  # noqa: E402
    SpatialGrid,
    analyze_black_forest_topology,
    assign_ring_roles,
    box_edge_distance,
    build_spatial_grid,
    dijkstra_from_box,
    tc_box,
    tile_box,
    walkable_distance_to_box,
)
from map_replay.parser import (  # noqa: E402
    ParsedReplay,
    ReplayObject,
    ReplayPlayerHeader,
    ReplaySkipError,
    parse_and_validate_replay,
    read_aoe2record_from_zip_bytes,
    scan_nomad_action_stream,
)
from map_replay.stats import compute_quantiles, compute_ratio  # noqa: E402
from map_replay_analyze import (  # noqa: E402
    analyze_batch,
    merge_manifest_file,
    validate_safe_cache_dir,
    validate_safe_output_path,
)


def _de_str(text: str) -> bytes:
    raw = text.encode("utf-8")
    return b"\x60\x0a" + struct.pack("<H", len(raw)) + raw


def _pack_obj(otype: int, pid: int, oid: int, iid: int, x: float, y: float, z: float = 0.0, sleep: int = 0) -> bytes:
    return struct.pack("<BBHHi f B B B B I B fff", otype, pid, oid, 1, -1, 100.0, 2, sleep, 0, 0, iid, 0, x, y, z)


def _pack_action(aid: int, pid: int, body: bytes) -> bytes:
    payload = struct.pack("<BbH", aid, pid, len(body)) + body
    return struct.pack("<II", 1, len(payload)) + payload + struct.pack("<I", 0)


def _pack_sync(inc_ms: int) -> bytes:
    return struct.pack("<II", 2, inc_ms)


def build_synthetic_replay(
    *,
    map_id: str = "arabia",
    match_size: str = "1v1",
    build: int = TARGET_BUILD,
    rms_mod_marker: bool = False,
    mod_name: str = "",
    game_type_id: int = 0,
    reveal_map_id: int = 0,
    grid_dim_override: int | None = None,
    guid_bytes: bytes | None = None,
    terrains: bytes | None = None,
    elevations: list[int] | None = None,
    objects: list[tuple[int, int, int, int, float, float, int]] | None = None,
    body_stream: bytes = b"",
) -> bytes:
    """Build a minimal valid DE 188329 (save=68.90) .aoe2record byte buffer in memory."""
    mspec = MAP_SPECS[map_id]
    sspec = SIZE_SPECS[match_size]
    gdim = grid_dim_override if grid_dim_override is not None else expected_grid_dim(map_id, match_size)
    tile_num = gdim * gdim

    hdr = bytearray()
    hdr += struct.pack("<7sxf", b"VER 9.4", -1.0)
    hdr += struct.pack("<III", int(68.90 * 65536), build, 1796600000)
    hdr += struct.pack("<fIII", 1122.0, 1000, 1, 1)  # dlc_count = 1
    hdr += struct.pack("<I", 2)  # 1 DLC id
    hdr += struct.pack("<10I", 3, sspec.ranked_dim, mspec.rms_map_id, mspec.rms_map_id, reveal_map_id, 1, 0, 2, 5, game_type_id)
    hdr += struct.pack("<II", 155555, 155555)
    hdr += struct.pack("<f", 1.69)
    hdr += struct.pack("<5I", 0, 200, sspec.player_count, 8, 0)
    # 34-byte flags block
    flags = bytearray(34)
    flags[1:5] = struct.pack("<I", 155555)
    flags[5] = 1
    flags[30:34] = struct.pack("<I", 155555)
    hdr += flags

    per_team = sspec.players_per_team
    for slot in range(8):
        is_human = slot < sspec.player_count
        team = (2 if slot < per_team else 3) if is_human else 6
        hdr += struct.pack("<Iibbb", 15, slot if is_human else -1, -1, team, team if is_human else 0)
        hdr += b"\x00" * 9  # dat_crc + mp_ver
        hdr += struct.pack("<II", 1, 0)  # civ_id=1, cc_cnt=0
        hdr += _de_str("") + b"\x00" + _de_str("") + _de_str(f"P{slot + 1}" if is_human else "") + _de_str("")
        hdr += struct.pack("<Ii", 2 if is_human else 1, 1000 + slot if is_human else -1) + b"\x00" * 22
        hdr += _de_str("")

    if rms_mod_marker:
        hdr += b"SUBSCRIBEDMODS:RANDOM_MAPS"
    g_bytes = guid_bytes if guid_bytes is not None else uuid.uuid4().bytes
    hdr += b"\x00" * 12 + g_bytes
    # Final 6 de_strings before 0xdeaddead: [lobby_name, mod, s1, s2, s3, s4]
    hdr += _de_str("") + b"\x00" * 8 + _de_str(mod_name) + b"\x00" * 4 + _de_str("") + _de_str("") + _de_str("") + _de_str("")
    hdr += b"\x00" * 16

    # Map block at 0xdeaddead
    hdr += struct.pack("<II", 0xDEADDEAD, 0)
    hdr += struct.pack("<III", gdim, gdim, 0)  # zone_num = 0
    hdr += b"\x00\x01"  # all_visible, fog_of_war

    t_arr = terrains if terrains is not None else bytes([0] * tile_num)
    e_arr = elevations if elevations is not None else [0] * tile_num
    for idx in range(tile_num):
        hdr += struct.pack("<Bxxb6x", t_arr[idx], e_arr[idx])

    # Objects section
    hdr += b"\x00" * 16
    if objects:
        for otype, pid, oid, iid, ox, oy, slp in objects:
            hdr += _pack_obj(otype, pid, oid, iid, ox, oy, 0.0, slp) + b"\x00" * 8

    # <BLACK>\x00 + 42 lobby block
    hdr += b"<BLACK>\x00" + b"\x00" * 42
    hdr += struct.pack("<I4xIIbb", reveal_map_id, sspec.ranked_dim, 200, game_type_id, 1)
    hdr += b"\x00" * 16

    comp = zlib.compressobj(level=1, method=zlib.DEFLATED, wbits=-15)
    z_hdr = comp.compress(bytes(hdr)) + comp.flush()
    header_len = 8 + len(z_hdr)
    body = struct.pack("<I", 5) + struct.pack("<I", 500) + b"\x00" * 24 + body_stream
    return struct.pack("<II", header_len, 0) + z_hdr + body


def _wrap_zip(rec_bytes: bytes, member_name: str = "AgeIIDE_Replay_1001.aoe2record") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(member_name, rec_bytes)
    return buf.getvalue()


class TestParserAndValidation(unittest.TestCase):
    def test_valid_synthetic_zip_with_t128_unsigned_terrain(self) -> None:
        t_bytes = bytearray(120 * 120)
        t_bytes[5 * 120 + 7] = 128  # DE 188329 unsigned terrain >= 128
        objs = [
            (80, 1, 109, 10, 30.0, 30.0, 0),
            (80, 2, 109, 11, 90.0, 90.0, 0),
            (10, 0, 348, 12, 10.5, 10.5, 1),  # sleeping tree
        ]
        raw = read_aoe2record_from_zip_bytes(_wrap_zip(build_synthetic_replay(terrains=bytes(t_bytes), objects=objs)))
        parsed = parse_and_validate_replay(raw, "arabia", "1v1")
        self.assertEqual(parsed.build, TARGET_BUILD)
        self.assertEqual(parsed.terrains[5 * 120 + 7], 128)
        self.assertEqual(len(parsed.objects), 3)

    def test_eight_malformed_rejections(self) -> None:
        # 1. wrong_build
        with self.assertRaises(ReplaySkipError) as ctx:
            parse_and_validate_replay(build_synthetic_replay(build=188328), "arabia", "1v1")
        self.assertEqual(ctx.exception.reason, "wrong_build")

        # 2. SUBSCRIBEDMODS / mod_name
        for kw in ({"rms_mod_marker": True}, {"mod_name": "custom_rm"}):
            with self.assertRaises(ReplaySkipError) as ctx:
                parse_and_validate_replay(build_synthetic_replay(**kw), "arabia", "1v1")
            self.assertEqual(ctx.exception.reason, "rms_mod_detected")

        # 3. non-RM game_type
        with self.assertRaises(ReplaySkipError) as ctx:
            parse_and_validate_replay(build_synthetic_replay(game_type_id=1), "arabia", "1v1")
        self.assertEqual(ctx.exception.reason, "non_standard_settings")

        # 4. size mismatch
        with self.assertRaises(ReplaySkipError) as ctx:
            parse_and_validate_replay(build_synthetic_replay(match_size="2v2"), "arabia", "1v1")
        self.assertEqual(ctx.exception.reason, "wrong_map_or_size")

        # 5. Nomad wrong grid dim (120 instead of 126)
        with self.assertRaises(ReplaySkipError) as ctx:
            parse_and_validate_replay(build_synthetic_replay(map_id="nomad", match_size="1v1", grid_dim_override=120), "nomad", "1v1")
        self.assertEqual(ctx.exception.reason, "wrong_map_or_size")

        # 6. Explored rejected on arabia, accepted on black-forest
        with self.assertRaises(ReplaySkipError) as ctx:
            parse_and_validate_replay(build_synthetic_replay(map_id="arabia", reveal_map_id=1), "arabia", "1v1")
        self.assertEqual(ctx.exception.reason, "non_standard_settings")
        bf_ok = parse_and_validate_replay(build_synthetic_replay(map_id="black-forest", reveal_map_id=1), "black-forest", "1v1")
        self.assertEqual(bf_ok.reveal_map_id, 1)

        # 7. Zip Slip path traversal
        with self.assertRaises(ReplaySkipError) as ctx:
            read_aoe2record_from_zip_bytes(_wrap_zip(b"abc", member_name="../evil.aoe2record"))
        self.assertEqual(ctx.exception.reason, "parse_error")

        # 8. Duplicate GUID skipped in analyze_batch + Nomad early dropout skipped
        fixed_guid = uuid.UUID("11111111-2222-4333-8444-555555555555").bytes
        objs = [(80, 1, 109, 10, 30.0, 30.0, 0), (80, 2, 109, 11, 90.0, 90.0, 0)]
        rec1 = build_synthetic_replay(guid_bytes=fixed_guid, objects=objs)
        with tempfile.TemporaryDirectory() as td:
            tpath = Path(td)
            (tpath / "1001.zip").write_bytes(_wrap_zip(rec1))
            (tpath / "1002.zip").write_bytes(_wrap_zip(rec1))
            rep, _slice = analyze_batch("arabia", "1v1", target_matches=5, offline_dir=tpath, cache_dir=tpath / "cache")
            self.assertEqual(rep["sampleMatchCount"], 1)
            self.assertEqual(rep["skipSummary"]["skippedByReason"]["duplicate_guid"], 1)

            # Nomad early dropout (no BUILD 621)
            nomad_dir = tpath / "nomad_drop"
            nomad_dir.mkdir()
            n_objs = [(70, 1, 83, 1, 20.5, 20.5, 0), (70, 2, 83, 2, 80.5, 80.5, 0)]
            (nomad_dir / "2001.zip").write_bytes(_wrap_zip(build_synthetic_replay(map_id="nomad", match_size="1v1", objects=n_objs)))
            n_rep, _ = analyze_batch("nomad", "1v1", target_matches=5, offline_dir=nomad_dir, cache_dir=tpath / "cache2")
            self.assertEqual(n_rep["sampleMatchCount"], 0)
            self.assertEqual(n_rep["skipSummary"]["skippedByReason"]["nomad_early_dropout"], 1)


class TestDijkstraAndGeometry(unittest.TestCase):
    def test_edge_aligned_dijkstra_open_ground_and_no_squeeze(self) -> None:
        w = h = 40
        passable = bytearray([1] * (w * h))
        src = tc_box(12.0, 12.0)  # [10, 14] x [10, 14]
        dmap = dijkstra_from_box(passable, w, h, src)

        # Axial open ground -> detourRatio === 1.000
        dst_axial = tile_box(20, 11)
        st_ax = box_edge_distance(src, dst_axial)
        wk_ax = walkable_distance_to_box(dmap, passable, w, h, src, dst_axial)
        self.assertAlmostEqual(st_ax, 6.0, places=6)
        self.assertAlmostEqual(wk_ax or 0.0, 6.0, places=6)

        # 45-degree diagonal open ground -> detourRatio === 1.000
        dst_diag = tile_box(18, 18)
        st_dg = box_edge_distance(src, dst_diag)
        wk_dg = walkable_distance_to_box(dmap, passable, w, h, src, dst_diag)
        self.assertAlmostEqual(st_dg, 4.0 * math.sqrt(2.0), places=6)
        self.assertAlmostEqual(wk_dg or 0.0, st_dg, places=6)

        # Diagonal squeeze blocked by full diagonal barrier of obstacles
        blocked_diag = bytearray([1] * (w * h))
        for k in range(w):
            blocked_diag[k * w + (w - 1 - k)] = 0
        dmap_b = dijkstra_from_box(blocked_diag, w, h, tile_box(5, 5))
        self.assertIsNone(walkable_distance_to_box(dmap_b, blocked_diag, w, h, tile_box(5, 5), tile_box(35, 35)))

    def test_shallows_vs_deep_water_and_12_gate_ids(self) -> None:
        w = h = 30
        terr = bytearray([0] * (w * h))
        # Vertical deep water river at x=15, with shallows (terrain 4) bridge at y=10
        for y in range(h):
            terr[y * w + 15] = 1  # deep water
        terr[10 * w + 15] = 4  # shallows passable!
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000001", 9, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes(terr), tuple([0] * (w * h)), (),
        )
        grid = build_spatial_grid(parsed, arena_gates_passable=False)
        self.assertEqual(grid.land_passable[5 * w + 15], 0)
        self.assertEqual(grid.land_passable[10 * w + 15], 1)

        # Verify all 12 Arena gate center IDs open passability through a stone wall
        self.assertEqual(len(GATE_CENTER_IDS), 12)
        for gid in sorted(GATE_CENTER_IDS):
            objs = [ReplayObject(80, 1, 117, 100 + y, 15.5, y + 0.5, 0.0) for y in range(h) if y != 15]
            objs.append(ReplayObject(80, 1, gid, 500, 15.5, 15.5, 0.0))
            p_ar = ParsedReplay(
                TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000002", 29, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
                (), bytes([0] * (w * h)), tuple([0] * (w * h)), tuple(objs),
            )
            g_ar = build_spatial_grid(p_ar, arena_gates_passable=True)
            self.assertEqual(g_ar.land_passable[15 * w + 15], 1, f"gate {gid} should be passable")
            self.assertEqual(g_ar.land_passable[5 * w + 15], 0, "stone wall should block")

        # P2-2: horizontal (64 at (15.0, 15.5)) & vertical (88 at (15.5, 15.0)) gates must NOT bleed perpendicularly
        p_hgate = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000012", 29, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes([0] * (w * h)), tuple([0] * (w * h)),
            (ReplayObject(80, 1, 64, 501, 15.0, 15.5, 0.0),),
        )
        g_hg = build_spatial_grid(p_hgate, arena_gates_passable=True)
        self.assertEqual((g_hg.gate_mask[15 * w + 14], g_hg.gate_mask[15 * w + 15]), (1, 1))
        self.assertEqual((g_hg.gate_mask[14 * w + 15], g_hg.gate_mask[16 * w + 15]), (0, 0))
        self.assertEqual((g_hg.gate_mask[14 * w + 14], g_hg.gate_mask[16 * w + 14]), (0, 0))

        p_vgate = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000013", 29, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes([0] * (w * h)), tuple([0] * (w * h)),
            (ReplayObject(80, 1, 88, 502, 15.5, 15.0, 0.0),),
        )
        g_vg = build_spatial_grid(p_vgate, arena_gates_passable=True)
        self.assertEqual((g_vg.gate_mask[14 * w + 15], g_vg.gate_mask[15 * w + 15]), (1, 1))
        self.assertEqual((g_vg.gate_mask[15 * w + 14], g_vg.gate_mask[15 * w + 16]), (0, 0))
        self.assertEqual((g_vg.gate_mask[14 * w + 14], g_vg.gate_mask[14 * w + 16]), (0, 0))

    def test_woodline_denoising_arabia_openness_exposure_and_elevation(self) -> None:
        w = h = 120
        elev = [0] * (w * h)
        # Put a raised hill (elev=2) on enemy side of P1's main gold (50, 40) -> contrast = lower
        for y in range(38, 43):
            for x in range(53, 57):
                elev[y * w + x] = 2

        objs: list[ReplayObject] = [
            ReplayObject(80, 1, 109, 1, 40.0, 40.0, 0.0),
            ReplayObject(80, 2, 109, 2, 80.0, 40.0, 0.0),
            # 4 straggler trees right next to P1 TC (should be ignored!)
            ReplayObject(10, 0, 348, 10, 44.5, 40.5, 0.0),
            ReplayObject(10, 0, 348, 11, 45.5, 40.5, 0.0),
            ReplayObject(10, 0, 348, 12, 44.5, 41.5, 0.0),
            ReplayObject(10, 0, 348, 13, 45.5, 41.5, 0.0),
            # Valid 10-tree woodline at x=25 (distance ~12 tiles, back of P1!)
            *[ReplayObject(10, 0, 348, 20 + k, 25.5, 35.5 + k, 0.0) for k in range(10)],
            # Main gold cluster directly forward (50, 40) -> cos=1.0 -> forward
            *[ReplayObject(10, 0, 66, 50 + k, 50.5 + (k % 3), 39.5 + (k // 3), 0.0) for k in range(7)],
            # P2 main gold behind (92, 40) -> cos=-1.0 -> back
            *[ReplayObject(10, 0, 66, 70 + k, 92.5 + (k % 3), 39.5 + (k // 3), 0.0) for k in range(7)],
            # Chicken vs Deer
            ReplayObject(70, 0, 2083, 90, 40.5, 50.5, 0.0),
            ReplayObject(70, 0, 65, 91, 80.5, 50.5, 0.0),
        ]
        players = (
            ReplayPlayerHeader(0, 1, "P1", 1, 101, 2, 2, 0),
            ReplayPlayerHeader(1, 2, "P2", 1, 102, 3, 3, 1),
        )
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000003", 9, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            players, bytes([0] * (w * h)), tuple(elev), tuple(objs),
        )
        feat = extract_match_features(parsed, "arabia", "1v1")
        p1 = feat["players"][0]
        # Stragglers at distance 2 ignored; real woodline at x=25 has edge distance ~12
        self.assertGreater(p1["siteDistances"]["woodFirst"][0], 10.0)
        self.assertEqual(p1["goldExposure"]["sector"], "forward")
        self.assertEqual(feat["players"][1]["goldExposure"]["sector"], "back")
        self.assertEqual(p1["elevation"]["mainGoldContrast"], "lower")
        self.assertGreater(p1["elevation"]["base15SlopeRatio"], 0.0)
        self.assertEqual(feat["midfieldMaxElevationRange"], 2.0)

        ab_p1 = feat["mapSpecific"]["arabia"]["spawns"][0]
        self.assertTrue(ab_p1["backWoodline"])
        self.assertGreater(ab_p1["blockedSectorRatio"], 0.0)
        self.assertLess(ab_p1["maxContiguousOpenArcDeg"], 360.0)


class TestBlackForestDinicAndArena(unittest.TestCase):
    def _make_bf_4v4_grid(self, *, add_north_side_choke: bool = False, add_thin_wall_4: bool = False) -> tuple[SpatialGrid, dict[int, tuple[float, float]], dict[int, dict[str, object]]]:
        w = h = 220
        terr = bytearray([10] * (w * h))  # fill with forest terrain 10

        def carve(x0: int, y0: int, x1: int, y1: int) -> None:
            for y in range(max(1, y0), min(h - 1, y1)):
                for x in range(max(1, x0), min(w - 1, x1)):
                    terr[y * w + x] = 0

        # Team 0 (left side x=20..80) connected vertically: flank_a (y=35), pocket (y=85), pocket (y=135), flank_b (y=185)
        carve(20, 20, 80, 200)
        # Team 1 (right side x=140..200) connected vertically
        carve(140, 20, 200, 200)
        # North main choke: 6 tiles tall (y=32..38), spanning x=80..140
        carve(80, 32, 140, 38)
        # South main choke: 6 tiles tall (y=182..188), spanning x=80..140
        carve(80, 182, 140, 188)
        # 9-tile noise tree island inside north corridor (should be denoised!)
        for y in range(33, 36):
            for x in range(105, 108):
                terr[y * w + x] = 10

        if add_north_side_choke:
            # Extra 3-tile side choke on north flank (y=58..61)
            carve(80, 58, 140, 61)

        if add_thin_wall_4:
            # Carve mid pockets up to x=108 (left) and x=113 (right), leaving 4 forest tiles (x=109..112)
            carve(80, 105, 109, 115)
            carve(113, 105, 140, 115)

        tcs = {
            1: (45.0, 35.0),
            2: (45.0, 85.0),
            3: (45.0, 135.0),
            4: (45.0, 185.0),
            5: (175.0, 35.0),
            6: (175.0, 85.0),
            7: (175.0, 135.0),
            8: (175.0, 185.0),
        }
        roles = assign_ring_roles(
            [(p, 0 if p <= 4 else 1, tcs[p][0], tcs[p][1]) for p in range(1, 9)],
            w, h, "ring_team_positions",
        )
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000004", 12, 220, w, h, 1, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes(terr), tuple([0] * (w * h)), (),
        )
        return build_spatial_grid(parsed, arena_gates_passable=False), tcs, roles

    def test_p1_1_team_vs_team_4v4_loop_zero_false_side_channel(self) -> None:
        grid, tcs, roles = self._make_bf_4v4_grid(add_north_side_choke=False)
        res = analyze_black_forest_topology(grid, tcs, roles)
        self.assertTrue(res.valid)
        self.assertEqual(len(res.all_bands), 2)
        for sec, bands in res.sector_bands.items():
            self.assertNotEqual(sec, "center")
            self.assertEqual(len(bands), 1)
            self.assertEqual(bands[0]["width"], 6)
            self.assertTrue(bands[0]["is_main"])
            # Equal-width straight corridor midpoint bias ~0.5 (P2-3 / R1 P1-2)
            self.assertGreaterEqual(float(bands[0]["bias"]), 0.49)
        self.assertTrue(all(res.ally_flank_pocket_connected))

    def test_p1_2_bf_diagonal_and_u_shaped_corridor_symmetric_bias(self) -> None:
        # Case A: 100% mirror-symmetric 1v1 45-degree diagonal corridor (b_t != b_s)
        w = h = 120
        terr = bytearray([10] * (w * h))

        def carve(x0: int, y0: int, x1: int, y1: int) -> None:
            for y in range(max(1, y0), min(h - 1, y1)):
                for x in range(max(1, x0), min(w - 1, x1)):
                    terr[y * w + x] = 0

        carve(10, 10, 32, 32)
        carve(88, 88, 110, 110)
        for k in range(28, 92):
            for off in range(-2, 3):
                if 1 <= k + off < w - 1:
                    terr[k * w + (k + off)] = 0
        tcs = {1: (20.0, 20.0), 2: (100.0, 100.0)}
        roles = assign_ring_roles([(1, 0, 20.0, 20.0), (2, 1, 100.0, 100.0)], w, h, "ring_team_positions")
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000014", 12, 120, w, h, 1, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes(terr), tuple([0] * (w * h)), (),
        )
        res_diag = analyze_black_forest_topology(build_spatial_grid(parsed, arena_gates_passable=False), tcs, roles)
        self.assertTrue(res_diag.valid)
        self.assertEqual(len(res_diag.all_bands), 1)
        self.assertGreaterEqual(float(res_diag.all_bands[0]["bias"]), 0.49)

        # Case B: 100% mirror-symmetric 1v1 U-shaped corridor (b_t != b_s)
        terr_u = bytearray([10] * (w * h))

        def carve_u(x0: int, y0: int, x1: int, y1: int) -> None:
            for y in range(max(1, y0), min(h - 1, y1)):
                for x in range(max(1, x0), min(w - 1, x1)):
                    terr_u[y * w + x] = 0

        carve_u(10, 55, 32, 77)
        carve_u(88, 55, 110, 77)
        carve_u(22, 18, 27, 60)  # left vertical arm
        carve_u(22, 18, 98, 23)  # top horizontal bridge
        carve_u(93, 18, 98, 60)  # right vertical arm
        tcs_u = {1: (20.0, 66.0), 2: (100.0, 66.0)}
        roles_u = assign_ring_roles([(1, 0, 20.0, 66.0), (2, 1, 100.0, 66.0)], w, h, "ring_team_positions")
        parsed_u = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000015", 12, 120, w, h, 1, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            (), bytes(terr_u), tuple([0] * (w * h)), (),
        )
        res_u = analyze_black_forest_topology(build_spatial_grid(parsed_u, arena_gates_passable=False), tcs_u, roles_u)
        self.assertTrue(res_u.valid)
        self.assertEqual(len(res_u.all_bands), 1)
        self.assertGreaterEqual(float(res_u.all_bands[0]["bias"]), 0.49)

    def test_p1_1_extra_side_choke_and_thin_forest_wall(self) -> None:
        grid, tcs, roles = self._make_bf_4v4_grid(add_north_side_choke=True, add_thin_wall_4=True)
        res = analyze_black_forest_topology(grid, tcs, roles)
        self.assertTrue(res.valid)
        self.assertEqual(len(res.all_bands), 3)
        widths = sorted(int(b["width"]) for b in res.all_bands)
        self.assertEqual(widths, [3, 6, 6])
        self.assertIsNotNone(res.thin_forest_wall_tiles)
        # x=108 to x=113 is Euclidean distance 5.0 (4 forest cells x=109,110,111,112 strictly inside)
        self.assertAlmostEqual(res.thin_forest_wall_tiles or 0.0, 5.0, places=2)

    def test_arena_wall_leak_guard_and_relic_tiebreak(self) -> None:
        w = h = 120
        objs: list[ReplayObject] = [
            ReplayObject(80, 1, 109, 1, 30.0, 60.0, 0.0),
            ReplayObject(80, 2, 109, 2, 90.0, 60.0, 0.0),
            # P1 complete square wall box [20..40] x [50..70] with gate at (40, 60)
            *[ReplayObject(80, 1, 117, 100 + i, 20.5 + i, 50.5, 0.0) for i in range(21)],
            *[ReplayObject(80, 1, 117, 130 + i, 20.5 + i, 70.5, 0.0) for i in range(21)],
            *[ReplayObject(80, 1, 117, 160 + i, 20.5, 51.5 + i, 0.0) for i in range(19)],
            *[ReplayObject(80, 1, 117, 190 + i, 40.5, 51.5 + i, 0.0) for i in range(19) if 51 + i != 60],
            ReplayObject(80, 1, 64, 250, 40.5, 60.5, 0.0),
            # P2 has NO walls -> triggers wall leak guard!
            ReplayObject(80, 2, 64, 251, 80.5, 60.5, 0.0),
            # P1 inside main gold at (35, 60) -> inner dist to wall x=40 is 4.0 -> WallExt = 5.0
            ReplayObject(10, 0, 66, 300, 35.5, 60.5, 0.0),
            # 5 exact center relics at x=60 (exact tie between P1 gate at 40 and P2 gate at 80!)
            *[ReplayObject(70, 0, 285, 400 + k, 60.5, 56.5 + k * 2, 0.0) for k in range(5)],
        ]
        players = (
            ReplayPlayerHeader(0, 1, "P1", 1, 101, 2, 2, 0),
            ReplayPlayerHeader(1, 2, "P2", 1, 102, 3, 3, 1),
        )
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000005", 29, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            players, bytes([0] * (w * h)), tuple([0] * (w * h)), tuple(objs),
        )
        feat = extract_match_features(parsed, "arena", "1v1")
        ar = feat["mapSpecific"]["arena"]
        self.assertEqual(ar["wallLeaks"], 1)  # P2 leaked and was skipped!
        self.assertEqual(len(ar["spawns"]), 1)
        self.assertAlmostEqual(ar["spawns"][0]["mgNearestWallExt"], 5.0, places=2)
        self.assertEqual(ar["relicSplit1v1"], "5:0")  # deterministic tie-break to P1

    def test_p1_1_arena_multi_gate_nearest_gate_relic_walkable_and_split(self) -> None:
        w = h = 120
        objs: list[ReplayObject] = [
            ReplayObject(80, 1, 109, 1, 30.0, 60.0, 0.0),
            ReplayObject(80, 2, 109, 2, 85.0, 60.0, 0.0),
            # P1 square wall [20..40] x [50..70] with TWO gates:
            # North gate at (30, 50) placed FIRST in object list, East gate at (40, 60) SECOND
            *[ReplayObject(80, 1, 117, 100 + i, 20.5 + i, 50.5, 0.0) for i in range(21) if 20 + i != 30],
            *[ReplayObject(80, 1, 117, 130 + i, 20.5 + i, 70.5, 0.0) for i in range(21)],
            *[ReplayObject(80, 1, 117, 160 + i, 20.5, 51.5 + i, 0.0) for i in range(19)],
            *[ReplayObject(80, 1, 117, 190 + i, 40.5, 51.5 + i, 0.0) for i in range(19) if 51 + i != 60],
            ReplayObject(80, 1, 64, 250, 30.5, 50.5, 0.0),  # gates_by_p[1][0]: North side gate (far from relic!)
            ReplayObject(80, 1, 88, 251, 40.5, 60.5, 0.0),  # gates_by_p[1][1]: East front gate (9 tiles from relic!)
            # P2 square wall [66..95] x [50..70] with West front gate at (66, 60) (15 tiles from relic!)
            *[ReplayObject(80, 2, 117, 300 + i, 66.5 + i, 50.5, 0.0) for i in range(30)],
            *[ReplayObject(80, 2, 117, 340 + i, 66.5 + i, 70.5, 0.0) for i in range(30)],
            *[ReplayObject(80, 2, 117, 380 + i, 95.5, 51.5 + i, 0.0) for i in range(19)],
            *[ReplayObject(80, 2, 117, 410 + i, 66.5, 51.5 + i, 0.0) for i in range(19) if 51 + i != 60],
            ReplayObject(80, 2, 88, 450, 66.5, 60.5, 0.0),
            # 5 relics at x=50 around y=60: 9 tiles from P1 East gate (40,60), 15 tiles from P2 West gate (66,60), 21+ from P1 North gate
            *[ReplayObject(70, 0, 285, 500 + k, 50.5, 58.5 + k, 0.0) for k in range(5)],
        ]
        players = (
            ReplayPlayerHeader(0, 1, "P1", 1, 101, 2, 2, 0),
            ReplayPlayerHeader(1, 2, "P2", 1, 102, 3, 3, 1),
        )
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000016", 29, 120, w, h, 0, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            players, bytes([0] * (w * h)), tuple([0] * (w * h)), tuple(objs),
        )
        feat = extract_match_features(parsed, "arena", "1v1")
        ar = feat["mapSpecific"]["arena"]
        self.assertEqual(ar["wallLeaks"], 0)
        # All 5 relics are strictly closer to P1's East gate (9 tiles) than P2's West gate (15 tiles)
        self.assertEqual(ar["relicSplit1v1"], "5:0")
        rn = feat["spatialRoutes"]["solo_to_relic_nearest"]
        # P1 nearest relic is at (50, 60) -> straight=9.0, walkable=9.0, detour=1.000 (NOT clamped to 21.02!)
        self.assertAlmostEqual(min(rn["straight"]), 9.0, places=3)
        self.assertAlmostEqual(min(rn["walkable"]), 9.0, places=3)
        self.assertAlmostEqual(min(rn["detour"]), 1.0, places=3)

        # Regression: _aggregate_arena via build_frozen_report must succeed without Nomad-only keys
        rep_ar = build_frozen_report("arena", "1v1", [("7001", feat)], [], {}, 1, ["rm_1v1"], ["any"], 360)
        ar_prof = rep_ar["mapSpecific"]["enclosureProfile"]
        self.assertIsNotNone(ar_prof)
        self.assertEqual(ar_prof["sampleMatchCount"], 1)
        self.assertEqual(ar_prof["observedCount"], 2)
        self.assertEqual(ar_prof["relicSplit1v1"]["split50Ratio"], {"count": 1, "total": 1, "ratio": 1.0})
        self.assertNotIn("firstDockBuildRatio", ar_prof)

    def test_black_forest_build_frozen_report_regression(self) -> None:
        w = h = 120
        terr = bytearray([10] * (w * h))
        for y in range(45, 75):
            for x in range(15, 45):
                terr[y * w + x] = 0
            for x in range(75, 105):
                terr[y * w + x] = 0
        # 6-tile-wide main corridor connecting left & right clearings
        for y in range(57, 63):
            for x in range(45, 75):
                terr[y * w + x] = 0
        objs = (
            ReplayObject(80, 1, 109, 1, 30.0, 60.0, 0.0),
            ReplayObject(80, 2, 109, 2, 90.0, 60.0, 0.0),
        )
        players = (
            ReplayPlayerHeader(0, 1, "P1", 1, 101, 2, 2, 0),
            ReplayPlayerHeader(1, 2, "P2", 1, 102, 3, 3, 1),
        )
        parsed = ParsedReplay(
            TARGET_BUILD, 68.9, 0, "00000000-0000-4000-8000-000000000017", 12, 120, w, h, 1, 0, 200, 0, 2, 5, 0, 0, 0, "", False,
            players, bytes(terr), tuple([0] * (w * h)), objs,
        )
        feat_bf = extract_match_features(parsed, "black-forest", "1v1")
        self.assertTrue(feat_bf["mapSpecific"]["blackForest"]["valid"])
        rep_bf = build_frozen_report("black-forest", "1v1", [("7002", feat_bf)], [], {}, 1, ["rm_1v1"], ["any"], 360)
        bf_prof = rep_bf["mapSpecific"]["chokepointProfile"]
        self.assertIsNotNone(bf_prof)
        self.assertEqual(bf_prof["sampleMatchCount"], 1)
        self.assertAlmostEqual(bf_prof["mainChokeWidthTiles"]["p50"], 6.0, places=2)
        self.assertNotIn("firstDockBuildRatio", bf_prof)


class TestNomadActionsAndProfile(unittest.TestCase):
    def test_p1_6_and_p2_4_nomad_action_window_and_abandon_rules(self) -> None:
        # 5 players covering P1-6 (4 rules) + P2-4 (None first_vil_queue & feudal) + DE op=4 CHAT 0xffffffff prefix
        stream = bytearray()
        stream += _pack_sync(104)
        chat_msg = b'{"player":1,"message":"gl hf"}'
        stream += struct.pack("<IiI", 4, -1, len(chat_msg)) + chat_msg
        stream += _pack_sync(19_896)
        # P1: single BUILD 621 + 2 unrelated DELETE 106 (houses) -> abandoned=False
        stream += _pack_action(102, 1, struct.pack("<h2xffI", 1, 30.0, 30.0, 621))
        stream += _pack_action(106, 1, struct.pack("<I", 9001))
        stream += _pack_action(106, 1, struct.pack("<I", 9002))
        # P2: double-click same tile (dist 0.5, no DELETE) -> abandoned=False
        stream += _pack_action(102, 2, struct.pack("<h2xffI", 1, 50.0, 50.0, 621))
        stream += _pack_action(102, 2, struct.pack("<h2xffI", 1, 50.5, 50.0, 621))
        # P3: relocate BUILD 621 (dist 5.0) -> abandoned=True, final=(65, 60)
        stream += _pack_action(102, 3, struct.pack("<h2xffI", 1, 60.0, 60.0, 621))
        stream += _pack_sync(10_000)
        stream += _pack_action(102, 3, struct.pack("<h2xffI", 1, 65.0, 60.0, 621))
        # P4: normal TC at 30s -> DE_QUEUE vil at 120s -> Persian douche BUILD 621 at 180s (MUST BE IGNORED!)
        stream += _pack_action(102, 4, struct.pack("<h2xffI", 1, 80.0, 80.0, 621))
        # P5: slow drop at 40s with NO DE_QUEUE and NO RESEARCH (P2-4 None anchors!)
        stream += _pack_sync(10_000)
        stream += _pack_action(102, 5, struct.pack("<h2xffI", 1, 90.0, 90.0, 621))
        stream += _pack_sync(80_000)  # t=120s
        for p in (1, 2, 3, 4):
            stream += _pack_action(129, p, struct.pack("<h4xhhh4x", 1, 109, 83, 1))
        stream += _pack_sync(60_000)  # t=180s
        stream += _pack_action(102, 4, struct.pack("<h2xffI", 1, 20.0, 20.0, 621))

        body = struct.pack("<I", 5) + struct.pack("<I", 500) + b"\x00" * 24 + bytes(stream)
        res = scan_nomad_action_stream(body, 0, (1, 2, 3, 4, 5))
        self.assertFalse(res[1].abandoned_rebuild)
        self.assertFalse(res[2].abandoned_rebuild)
        self.assertTrue(res[3].abandoned_rebuild)
        self.assertAlmostEqual(res[3].tc_drop_x or 0.0, 65.0)
        self.assertFalse(res[4].abandoned_rebuild)
        self.assertAlmostEqual(res[4].tc_drop_x or 0.0, 80.0)
        # P2-4: P5 has None first_vil_queue_sec, still valid non-dropout
        self.assertFalse(res[5].early_dropout)
        self.assertIsNone(res[5].first_vil_queue_sec)
        self.assertAlmostEqual(res[5].tc_drop_sec or 0.0, 40.0)

    def test_nomad_off_island_chinese_6vil_dock_and_island_food(self) -> None:
        w = h = 126
        terr = bytearray([1] * (w * h))  # ocean
        # Main island [20..105] x [20..105]
        for y in range(20, 105):
            for x in range(20, 105):
                terr[y * w + x] = 0
        # Tiny detached island at [5..8] x [5..8]
        for y in range(5, 8):
            for x in range(5, 8):
                terr[y * w + x] = 0

        stream = bytearray()
        stream += _pack_sync(25_000)
        stream += _pack_action(102, 1, struct.pack("<h2xffI", 1, 30.0, 30.0, 621))
        stream += _pack_action(102, 2, struct.pack("<h2xffI", 1, 45.0, 30.0, 621))  # 11 tiles edge-to-edge (<18 close drop!)
        stream += _pack_sync(15_000)
        stream += _pack_action(102, 1, struct.pack("<h2xffI", 1, 19.5, 30.5, 45))  # dock on coast
        stream += _pack_sync(100_000)
        stream += _pack_action(129, 1, struct.pack("<h4xhhh4x", 1, 109, 83, 1))
        # P2 intentionally has no vil queue (P2-4)

        objs = [
            # P1: 3 villagers, 1 on detached off-island (must not crash BFS!)
            (70, 1, 83, 1, 25.5, 25.5, 0),
            (70, 1, 83, 2, 35.5, 35.5, 0),
            (70, 1, 83, 3, 6.5, 6.5, 0),
            # P2: 6 villagers (Chinese-like -> excludedNonThreeVilSpawns = 1, match kept!)
            *[(70, 2, 83, 10 + k, 46.5 + k, 32.5, 0) for k in range(6)],
            # Deep fish in ocean near dock
            (10, 0, 456, 20, 14.5, 30.5, 0),
            (10, 0, 456, 21, 12.5, 32.5, 0),
            (10, 0, 456, 22, 10.5, 28.5, 0),
            # Shore fish, gold, stone, sheep, boar, deer, berries, relic
            (10, 0, 69, 30, 20.5, 30.5, 0),
            (10, 0, 66, 31, 33.5, 30.5, 0),
            (10, 0, 102, 32, 34.5, 32.5, 0),
            (70, 0, 594, 33, 50.5, 50.5, 0),
            (70, 0, 48, 34, 52.5, 50.5, 0),
            (70, 0, 65, 35, 54.5, 50.5, 0),
            (10, 0, 59, 36, 56.5, 50.5, 0),
            (70, 0, 285, 37, 60.5, 60.5, 0),
        ]
        elev = [0] * (w * h)
        # Raised hill on enemy side of gold (33.5, 30.5) so Nomad elevation contrast is non-trivial (R1 P1-3)
        for y in range(29, 33):
            for x in range(36, 39):
                elev[y * w + x] = 2

        raw = build_synthetic_replay(
            map_id="nomad", match_size="1v1", terrains=bytes(terr), elevations=elev, objects=objs, body_stream=bytes(stream)
        )
        parsed = parse_and_validate_replay(raw, "nomad", "1v1")
        feat = extract_match_features(parsed, "nomad", "1v1")
        nm = feat["mapSpecific"]["nomad"]
        self.assertEqual(nm["excludedNonThreeVilSpawns"], 1)
        self.assertEqual(nm["offIslandVils"], 1)
        self.assertEqual(len(nm["tcVilQueueSecs"]), 1)  # P2 None skipped cleanly
        self.assertTrue(nm["matchU18"])
        self.assertTrue(nm["matchU25"])
        self.assertEqual(len(nm["dockDf1"]), 1)
        self.assertEqual(len(nm["dockDf3"]), 1)
        self.assertGreater(len(nm["coastlineToDeepFish"]), 0)
        self.assertGreater(nm["livestockPerPlayer"], 0.0)
        self.assertGreater(nm["boarPerPlayer"], 0.0)
        self.assertGreater(nm["deerPerPlayer"], 0.0)
        self.assertGreater(nm["berriesPerPlayer"], 0.0)

        rep = build_frozen_report("nomad", "1v1", [("9001", feat)], [], {}, 1, ["rm_1v1"], ["any"], 360)
        nprof = rep["mapSpecific"]["nomadProfile"]
        self.assertEqual(nprof["actualGridDimensionTiles"], 126)
        self.assertEqual(nprof["firstDockBuildRatio"], {"count": 1, "total": 2, "ratio": 0.5})
        self.assertIsNotNone(nprof["fisheryPerPlayer"]["coastlineToDeepFishTiles"])
        self.assertIsNotNone(nprof["islandResourcesPerPlayer"]["livestockPerPlayer"])

        # R1 P1-3: Nomad elevationProfile.mainGoldElevationContrast MUST be non-null & schema-valid
        eprof = rep["commonMetrics"]["elevationProfile"]
        self.assertIsNotNone(eprof)
        mc = eprof["mainGoldElevationContrast"]
        self.assertIsNotNone(mc)
        self.assertEqual(mc["totalSpawns"], 2)
        self.assertEqual(mc["higherCount"] + mc["flatCount"] + mc["lowerCount"], 2)
        self.assertGreaterEqual(mc["lowerCount"], 1)
        self.assertIn("solo", eprof["roleBreakdown"])
        self.assertEqual(eprof["roleBreakdown"]["solo"]["mainGoldElevationContrast"]["totalSpawns"], 2)

        # R1 P2-3: one-sided dropout match (no valid enemy TC pairs) must NOT dilute matchU18/matchU25 denominator
        dropout_feat = {
            **feat,
            "mapSpecific": {
                "nomad": {
                    **nm,
                    "playerU18Flags": [],
                    "playerU25Flags": [],
                    "matchU18": False,
                    "matchU25": False,
                }
            },
        }
        rep2 = build_frozen_report("nomad", "1v1", [("9001", feat), ("9002", dropout_feat)], [], {}, 2, ["rm_1v1"], ["any"], 360)
        cd2 = rep2["mapSpecific"]["nomadProfile"]["closeDropRates"]
        self.assertEqual(cd2["under18MatchRatio"], {"count": 1, "total": 1, "ratio": 1.0})
        self.assertEqual(cd2["under25MatchRatio"], {"count": 1, "total": 1, "ratio": 1.0})


class TestStatsGuardsAndRepoHygiene(unittest.TestCase):
    def test_r7_quantiles_and_calibration_threshold(self) -> None:
        self.assertIsNone(compute_quantiles([]))
        self.assertEqual(compute_quantiles([7.5]), {"p10": 7.5, "p50": 7.5, "p90": 7.5, "min": 7.5, "max": 7.5, "mean": 7.5})
        q = compute_quantiles([10, 20, 30, 40, 50], include_mean=False)
        assert q is not None
        self.assertEqual(q["min"], 10.0)
        self.assertEqual(q["p50"], 30.0)
        self.assertEqual(q["max"], 50.0)
        self.assertEqual(q["p10"], 14.0)
        self.assertEqual(q["p90"], 46.0)
        self.assertEqual(compute_ratio(3, 10), {"count": 3, "total": 10, "ratio": 0.3})

        # < 30 matches must remain isMultiSeedCalibrated == False
        s29 = build_manifest_size_slice(
            "black-forest", "1v1",
            [{"matchId": str(i), "profileId": "1", "leaderboard": "unranked", "ratingBand": "any", "revealMap": "explored",
              "playedAt": "2026-12-07", "build": TARGET_BUILD, "replaySha256": "a" * 64, "actualGridDim": 120} for i in range(29)],
        )
        self.assertFalse(s29["isMultiSeedCalibrated"])
        s0 = build_manifest_size_slice("black-forest", "1v1", [])
        self.assertEqual(s0["sampleMatchCount"], 0)
        self.assertFalse(s0["isMultiSeedCalibrated"])

    def test_overwrite_guards_manifest_merge_and_repo_hygiene(self) -> None:
        # Reject cache dir inside tracked repo outside scripts/.cache/
        with self.assertRaises(ValueError):
            validate_safe_cache_dir(REPO_ROOT / "data" / "replays")
        # Allow scripts/.cache/ and outside repo
        validate_safe_cache_dir(REPO_ROOT / "scripts" / ".cache" / "replays")
        with tempfile.TemporaryDirectory() as td:
            validate_safe_cache_dir(Path(td) / "replays")
            mpath = Path(td) / "arena.json"
            s1 = build_manifest_size_slice("arena", "1v1", [])
            s2 = build_manifest_size_slice("arena", "2v2", [])
            merge_manifest_file(mpath, "arena", "1v1", s1)
            merged = merge_manifest_file(mpath, "arena", "2v2", s2)
            self.assertEqual(sorted(merged["sizes"].keys()), ["1v1", "2v2"])

        # Reject overwriting top-level data/game/*.json
        with self.assertRaises(ValueError):
            validate_safe_output_path(REPO_ROOT / "data" / "game" / "mapModels.json")

        # Repo hygiene: .gitignore protects binaries and zero tracked replay/rms/zip files
        gitignore = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
        for pat in ("scripts/.cache/", "*.aoe2record", "*.rms", "*.rms2"):
            self.assertIn(pat, gitignore)
        tracked = subprocess.check_output(["git", "ls-files"], cwd=REPO_ROOT, text=True).splitlines()
        forbidden = [f for f in tracked if f.endswith((".aoe2record", ".rms", ".rms2", ".zip"))]
        self.assertEqual(forbidden, [], f"Forbidden tracked binary/rms files: {forbidden}")

    def test_assemble_nomad_projection_parity_and_guards(self) -> None:
        from map_replay.assemble_nomad import assert_public_text, build_nomad_model, project_quantiles

        projected = project_quantiles({"p10": 10.0, "p50": 20.0, "p90": 30.0, "min": 5.0, "max": 40.0, "mean": 21.5}, "test")
        self.assertNotIn("mean", projected)
        self.assertEqual(projected["p50"], 20.0)
        with self.assertRaises(ValueError):
            assert_public_text("见 data/game/mapModels.json", "bad")
        with self.assertRaises(ValueError):
            assert_public_text("详见 sha256 哈希", "bad")

        q_st = {"p10": 15.0, "p50": 30.0, "p90": 60.0, "min": 8.0, "max": 80.0, "mean": 33.0}
        q_wk = {"p10": 16.0, "p50": 32.0, "p90": 64.0, "min": 8.0, "max": 90.0, "mean": 35.0}
        q_dt = {"p10": 1.01, "p50": 1.07, "p90": 1.15, "min": 1.0, "max": 1.3, "mean": 1.08}
        q_any = {"p10": 10.0, "p50": 20.0, "p90": 30.0, "min": 5.0, "max": 40.0}
        q_unit = {"p10": 0.2, "p50": 0.35, "p90": 0.45, "min": 0.1, "max": 0.5}
        ratio_half = {"count": 30, "total": 60, "ratio": 0.5}
        fake_report = {
            "generatedAt": "2026-12-08",
            "sampleMatchCount": 30,
            "isMultiSeedCalibrated": True,
            "leaderboardSources": ["rm_1v1"],
            "ratingBandsQueried": ["any"],
            "revealMapBreakdown": {"normalMatchCount": 30, "exploredMatchCount": 0},
            "commonMetrics": {
                "spatialRoutes": {
                    "solo_to_nearest_enemy_tc_drop": {
                        "fromRole": "solo",
                        "toRole": "solo",
                        "relationKind": "direct_enemy",
                        "endpointKind": "tc_drop",
                        "sampleMatchCount": 30,
                        "observedCount": 60,
                        "straight": q_st,
                        "walkable": q_wk,
                        "detourRatio": q_dt,
                    }
                },
                "elevationProfile": {
                    "sampleMatchCount": 30,
                    "observedCount": 60,
                    "isMultiSeedCalibrated": True,
                    "base15TileSlopeRatio": q_unit,
                    "mainGoldElevationContrast": {"higherCount": 10, "flatCount": 40, "lowerCount": 10, "totalSpawns": 60, "higherRatio": 0.167, "flatRatio": 0.667, "lowerRatio": 0.167},
                    "tcLocalMaxDeficitTiles": q_any,
                    "midfieldMaxElevationRange": q_any,
                },
            },
            "mapSpecific": {
                "nomadProfile": {
                    "sampleMatchCount": 30,
                    "observedCount": 60,
                    "isMultiSeedCalibrated": True,
                    "actualGridDimensionTiles": 126,
                    "actionWindowSec": 360,
                    "earlyDropoutCutoffSec": 300,
                    "excludedEarlyDropoutSpawns": 0,
                    "excludedNonThreeVilSpawns": 0,
                    "villagerSpreadTiles": {"minEdge": q_any, "midEdge": q_any, "maxEdge": q_any, "centroidDistance": q_any, "walkToTcMean": q_any, "walkToTcMax": q_any},
                    "mainIslandLandRatio": q_unit,
                    "offIslandVillagerSpawnRatio": {"count": 0, "total": 180, "ratio": 0.0},
                    "tcDropFoundationSec": q_any,
                    "tcFirstVillagerQueueSec": q_any,
                    "tcAbandonRebuildRatio": ratio_half,
                    "tcToCoastlineTiles": q_any,
                    "coastlineBandRatios": {"coastalLe8": {"count": 20, "total": 60, "ratio": 0.333}, "nearCoast8To15": {"count": 20, "total": 60, "ratio": 0.333}, "inlandGt15": {"count": 20, "total": 60, "ratio": 0.333}},
                    "firstDockBuildSec": q_any,
                    "firstDockBuildRatio": ratio_half,
                    "dockToDeepFishWaterTiles": {"nearest1": q_any},
                    "nearestEnemyTcTiles": {k: q_st[k] for k in ("p10", "p50", "p90", "min", "max")},
                    "nearestEnemyTcWalkableTiles": {k: q_wk[k] for k in ("p10", "p50", "p90", "min", "max")},
                    "nearestAllyTcTiles": None,
                    "closeDropRates": {"under18PlayerRatio": ratio_half, "under18MatchRatio": ratio_half, "under25PlayerRatio": ratio_half, "under25MatchRatio": ratio_half},
                    "seaAreaRatio": q_unit,
                    "coastlineTileCount": q_any,
                    "fisheryPerPlayer": {"deepFishPerPlayer": q_any, "shoreFishPerPlayer": q_any, "usableLandTilesPerPlayer": q_any, "coastlineToDeepFishTiles": q_any},
                    "islandResourcesPerPlayer": {"goldTilesPerPlayer": q_any, "stoneTilesPerPlayer": q_any, "relicCount": q_any, "livestockPerPlayer": q_any, "boarPerPlayer": q_any, "deerPerPlayer": q_any, "berriesPerPlayer": q_any},
                    "tc15TileReachable": {"goldPresenceRatio": ratio_half, "stonePresenceRatio": ratio_half, "woodlinePresenceRatio": ratio_half, "shoreFishPresenceRatio": ratio_half},
                    "civBonusCaveatZh": "排位样本含文明差异。",
                }
            },
        }
        fake_manifest = {"sampleMatchCount": 30, "ratingBands": ["any"], "entries": [{}] * 30}
        built = build_nomad_model("1v1", fake_report, fake_manifest)
        self.assertEqual(built["zones"]["center"]["relicCount"], 5)
        self.assertNotIn("mean", built["spatialRoutes"][0]["metric"]["samples"]["quantiles"])
        self.assertNotIn("nearestAllyTcTiles", built["nomadProfile"])

        # Reject < 30 matches
        low_report = {**fake_report, "sampleMatchCount": 29, "isMultiSeedCalibrated": False}
        with self.assertRaises(ValueError):
            build_nomad_model("1v1", low_report, {"sampleMatchCount": 29, "entries": [{}] * 29})


if __name__ == "__main__":
    unittest.main()
