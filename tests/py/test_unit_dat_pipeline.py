"""单位目录与固定 .dat 派生字段回归校验（归并 combat_ability1366 / dat_tasks354 / population_space1499 / train_batch1384 / unit_charge1223 / unit_collision1263 / unit_conversion_1229 / unit_forms1456 / unit_projectiles_forms1296 / unit_types460 / unit_unmodeled1367 / units_zero_attacks1323）。"""
import importlib
import inspect
import json
import math
import os
import re
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import dat_source  # noqa: E402
import effects_build  # noqa: E402
import secondary_projectile  # noqa: E402
import stats_crosscheck  # noqa: E402
import units_build  # noqa: E402
from unit_conversion import add_conversion_data  # noqa: E402
from unit_types import unit_type  # noqa: E402

SUBFORM_IDS = {1252, 1253, 1738, 1740, 1980}
EXPECTED_FORM_PAIRS = [(1225, 1252), (1227, 1253), (1254, 1252), (1255, 1253), (1759, 1738), (1761, 1740), (1962, 1980)]
EXPECTED_CHARGE_TARGETS = {
    529: 64, 532: 64, 831: -1, 832: -1, 1103: 64, 1302: 64, 1901: 127, 1903: 127,
    1948: 127, 1952: 127, 1968: 191, 1970: 191, 2569: 63, 2571: 63, 2703: 127,
    2704: 127, 2705: 127, 2706: 127, 2711: 320, 2712: 320,
}


class UnitDatPipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.eco = json.loads((ROOT / 'data/game/eco.json').read_text(encoding='utf-8'))
        cls.garrison = json.loads((ROOT / 'data/game/garrison_general.json').read_text(encoding='utf-8'))
        cls.ar = json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8'))
        cls.by_id = {u['id']: u for u in cls.units}
        cls.dat = dat_source.load()

    def test_units_build_offline_import_attack_pairs_conversion_and_unit_types(self):
        # 离线无副作用导入并实测 combat_stats / resolve_building_train_time
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.dict(sys.modules, {'PIL': None, 'PIL.Image': None}):
            sys.modules.pop('units_build', None)
            mod = importlib.import_module('units_build')

        # attack_pairs 保留显式 0、类 14 映射、同类别去重及双非零 fail-closed
        self.assertEqual(mod.attack_pairs([{'Class': 21, 'Amount': 0}, {'Class': 14, 'Amount': 0}, {'Class': 999, 'Amount': 0}]), [['标准建筑', 0], ['掠食动物', 0], ['类别999', 0]])
        self.assertEqual(mod.attack_pairs([{'Class': 15, 'Amount': 0}, {'Class': 4, 'Amount': 10}, {'Class': 15, 'Amount': 6}]), [['弓手', 6], ['近战', 10]])
        self.assertEqual(mod.attack_pairs([{'Class': 20, 'Amount': 0}, {'Class': 20, 'Amount': 0}]), [['攻城武器', 0]])
        for bad in ([{'Class': 20, 'Amount': 5}, {'Class': 20, 'Amount': 8}], [{'Class': 20, 'Amount': -3}, {'Class': 20, 'Amount': 5}]):
            with self.assertRaises(ValueError):
                mod.attack_pairs(bad)

        # combat_stats 在合成数据上实算 atks/arms/armc/cls 及基础面板
        stats = mod.combat_stats({
            'HP': 40, 'Attack': 11, 'MeleeArmor': 0, 'PierceArmor': 7, 'Range': 7, 'MinRange': 2,
            'Speed': 0.65, 'LineOfSight': 9, 'ReloadTime': 3.6, 'AccuracyPercent': 100, 'BlastWidth': 0,
            'Attacks': [{'Class': 4, 'Amount': 0}, {'Class': 3, 'Amount': 11}, {'Class': 17, 'Amount': 1}],
            'Armours': [{'Class': 4, 'Amount': 0}, {'Class': 3, 'Amount': 7}, {'Class': 20, 'Amount': 0}],
        })
        self.assertEqual((stats['atks'], stats['arms'], stats['armc'], stats['cls']),
                         ([['近战', 0], ['穿刺', 11], ['冲车', 1]], [['近战', 0], ['穿刺', 7]], [['攻城武器', 0]], [3, 4, 20]))
        self.assertEqual((stats['hp'], stats['atk'], stats['ma'], stats['pa'], stats['rng'], stats['minr'], stats['spd'], stats['los'], stats['rof'], stats['acc']),
                         (40, 11, 0, 7, 7, 2, 0.65, 9, 3.6, 100))

        # resolve_building_train_time 优先级（TrainAt 匹配 > .dat TrainTime > fallback_tt）并与 stats_crosscheck 对齐
        slot_u = {'TrainAt': [[82, 13], [12, 16]], 'TrainTime': 13}
        self.assertEqual((mod.resolve_building_train_time(slot_u, 12, 99), stats_crosscheck.dat_train_time(slot_u, 12)), (16, 16))
        u_1811 = {'TrainAt': [[104, 30]], 'TrainTime': 30}
        self.assertEqual((mod.resolve_building_train_time(u_1811, 1806, 99), stats_crosscheck.dat_train_time(u_1811, 1806)), (30, 30))
        empty_at = {'TrainAt': [], 'TrainTime': 21}
        self.assertEqual((mod.resolve_building_train_time(empty_at, 12, 99), stats_crosscheck.dat_train_time(empty_at, 12)), (21, 21))
        self.assertEqual(mod.resolve_building_train_time({'TrainAt': []}, 12, 21), 21)
        self.assertEqual(mod.resolve_building_train_time({'TrainAt': [], 'TrainTime': 0}, 12, 21), 21)

        # unit_conversion & unit_types
        u_rows = {uid: {'civs': []} for uid in range(3)}
        add_conversion_data(u_rows, {'Techs': [None] * 846 + [{'Civ': 2, 'EffectID': 865}], 'Effects': [None] * 865 + [{'EffectCommands': []}], 'Civs': [{}, {'Units': [None, {'ConversionResistance': {'minTimeMod': 0}}]}, {'Name': 'Bengalis'}], 'CasterTasks': {}})
        self.assertEqual(('conversionResistance' in u_rows[0], u_rows[1].get('conversionResistance'), 'conversionResistance' in u_rows[2]), (False, {'minTimeMod': 0}, False))
        self.assertEqual((unit_type(1707, 'UniqueUnit'), unit_type(691, 'UniqueUnit'), unit_type(4, 'Unit')), ('RegionalUnit', 'UnitUpgrade', 'Unit'))

    def test_derive_unit_dat_fields_semantics_and_fail_closed(self):
        # derive_inherent_regen
        self.assertEqual((units_build.derive_inherent_regen({'RegenRate': 40.0}), units_build.derive_inherent_regen({'RegenRate': 1e-9}), units_build.derive_inherent_regen({'RegenRate': 1e-6})), (40, None, 1e-6))
        with self.assertRaises(KeyError):
            units_build.derive_inherent_regen({})
        for bad in (True, -1, '40', math.nan, math.inf):
            with self.assertRaises(ValueError):
                units_build.derive_inherent_regen({'RegenRate': bad})

        # derive_charge_target
        self.assertEqual((units_build.derive_charge_target({'ChargeTarget': 0}), units_build.derive_charge_target({'ChargeTarget': 127})), (None, 127))
        with self.assertRaises(KeyError):
            units_build.derive_charge_target({})
        for bad in (True, 64.0, '64', None):
            with self.assertRaises(ValueError):
                units_build.derive_charge_target({'ChargeTarget': bad})

        # derive_train_count
        self.assertEqual((dat_source.derive_train_count({'SpawnTasks': []}, 4), dat_source.derive_train_count({'SpawnTasks': [{'cls': -1, 'unit': -1, 'v1': 2579.0, 'v2': 1.0}]}, 2579)), (1, 2))
        for bad in ({}, {'SpawnTasks': None}, {'SpawnTasks': [{'cls': 0, 'unit': -1, 'v1': 2579.0, 'v2': 1.0}]}, {'SpawnTasks': [{'cls': -1, 'unit': -1, 'v1': 2579.0, 'v2': 1.5}]}):
            with self.assertRaises(ValueError):
                dat_source.derive_train_count(bad, 2579)

        # derive_population_space / derive_train_limit
        self.assertIsNone(units_build.derive_population_space({'PopSpace': -1.0}, 83))
        self.assertEqual(units_build.derive_population_space({'PopSpace': -0.5}, 1123), 0.5)
        with self.assertRaises(ValueError):
            units_build.derive_population_space({}, 83)
        for bad in (True, 0, 1, math.nan, math.inf, [-0.5], '-0.5'):
            with self.assertRaises(ValueError):
                units_build.derive_population_space({'PopSpace': bad}, 1123)

        empty_effects = [{'EffectCommands': []}]
        empty_techs = [{'EffectID': 0}]
        c126_effects = [
            {'EffectCommands': [{'Type': 0, 'A': 1954, 'C': 126, 'D': 1}]},
            {'EffectCommands': [{'Type': 0, 'A': 1744, 'C': 126, 'D': 1}]},
        ]
        c126_techs = [{'EffectID': 0}, {'EffectID': 1}, {'EffectID': -1}]
        self.assertEqual(units_build.derive_train_limit(1954, {'HeroMode': 1}, c126_effects, c126_techs), 1)
        self.assertIsNone(units_build.derive_train_limit(1744, {'HeroMode': 8}, empty_effects, empty_techs))
        with self.assertRaises(ValueError):
            units_build.derive_train_limit(1744, {'HeroMode': 8}, c126_effects, c126_techs)
        with self.assertRaises(ValueError):
            units_build.derive_train_limit(1744, {'HeroMode': 1}, empty_effects, empty_techs)
        conflict_effects = [{'EffectCommands': [{'Type': 0, 'A': 1954, 'C': 126, 'D': 1}]}, {'EffectCommands': [{'Type': 0, 'A': 1954, 'C': 126, 'D': 2}]}]
        with self.assertRaises(ValueError):
            units_build.derive_train_limit(1954, {'HeroMode': 1}, conflict_effects, [{'EffectID': 0}, {'EffectID': 1}])
        for bad in (True, -1, 1.5, '1', None):
            with self.assertRaises(ValueError):
                units_build.derive_train_limit(1954, {'HeroMode': bad}, empty_effects, empty_techs)

        # derive_unmodeled_dat_fields + enrich_form_dat_fields
        pt_table = [
            None,
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0, 'Speed': 7.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0, 'Speed': 6.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 3, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.15000000596046448, 'Speed': 8.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.5, 'Speed': 5.0},
            {'ProjectileHitMode': 0, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 3, 'FriendlyFireDamage': 0.0, 'Speed': 4.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': -1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0, 'Speed': 3.5},
        ]
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [1, -1], 'CombatTasks': []}, pt_table), {'projectilePassThrough': True})
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [2, -1], 'CombatTasks': []}, pt_table), {'projectilePassThrough': True, 'projectilePassThroughRatio': 1})
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [3, -1], 'CombatTasks': []}, pt_table), {'projectilePassThrough': True, 'projectilePassThroughRatio': 0.15})
        for idx in (4, 5, 6):
            self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [idx, -1], 'CombatTasks': []}, pt_table), {})
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 157, 'attr': 109.0, 'v1': -180.0, 'v2': 3.0}]}, []), {'onHitEffect': 'dot'})
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 160, 'attr': 9.0, 'v1': 0.33, 'v2': 0.5}]}, []), {'damagedTargetBonus': True})
        self.assertEqual(units_build.derive_unmodeled_dat_fields({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 158, 'attr': 0.0, 'v1': 0.33, 'v2': -1.0}]}, []), {'lowHpTransform': True})
        self.assertEqual(
            units_build.enrich_form_dat_fields({'Projectiles': [3, -1], 'CombatTasks': [], 'OutlineSizeX': 0.5, 'OutlineSizeY': 0.800000011920929}, pt_table),
            {'outlineRadiusX': 0.5, 'outlineRadiusY': 0.8, 'projectileSpeed': 8, 'projectilePassThrough': True, 'projectilePassThroughRatio': 0.15},
        )
        # derive_outline_radii 正反例与 float32 规范化（issue 2015）
        self.assertEqual(units_build.derive_outline_radii({'OutlineSizeX': 0.4000000059604645, 'OutlineSizeY': 1.0}), (0.4, 1))
        self.assertIsNone(units_build.derive_outline_radii({'OutlineSizeX': 0.0, 'OutlineSizeY': 0.2}))
        with self.assertRaises(KeyError):
            units_build.derive_outline_radii({'OutlineSizeX': 0.2})
        for bad in (True, -0.1, '0.2', math.nan, math.inf):
            with self.assertRaises(ValueError):
                units_build.derive_outline_radii({'OutlineSizeX': bad, 'OutlineSizeY': 0.2})
        # derive_projectile_speed 正反例、Transform 缺键回退 -1 与单步追溯（issue 2015）
        tr_table = [None, {'Speed': 3.50000001}, {'Projectiles': [1, -1]}, {'Speed': 0.0}]
        self.assertEqual(units_build.derive_projectile_speed({'Projectiles': [1, -1]}, tr_table), 3.5)
        self.assertIsNone(units_build.derive_projectile_speed({'Projectiles': [-1, -1]}, tr_table))
        self.assertEqual(units_build.derive_projectile_speed({'Projectiles': [-1, -1], 'Transform': 2}, tr_table), 3.5)
        self.assertIsNone(units_build.derive_projectile_speed({'Projectiles': [3, -1]}, tr_table))
        with self.assertRaises(KeyError):
            units_build.derive_projectile_speed({}, tr_table)
        for bad_unit in (
            {'Projectiles': 'bad'},
            {'Projectiles': [True, -1]},
            {'Projectiles': [99, -1]},
            {'Projectiles': [-1, -1], 'Transform': True},
            {'Projectiles': [-1, -1], 'Transform': 99},
            {'Projectiles': [1, -1]},
        ):
            table = [None, {'Speed': -1.0}] if bad_unit == {'Projectiles': [1, -1]} else tr_table
            with self.assertRaises(ValueError):
                units_build.derive_projectile_speed(bad_unit, table)
        with self.assertRaises(KeyError):
            units_build.derive_unmodeled_dat_fields({'Projectiles': [-1, -1]}, [])
        with self.assertRaises(ValueError):
            units_build.derive_unmodeled_dat_fields({'Projectiles': [1, -1], 'CombatTasks': []}, [None, {'ProjectileHitMode': True, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 0}])

        # issue 2017 / issue 2628：secondaryProjectile 派生（Effect 808 升级推导、穿透 vm 精确判定、精度散布、fail-closed）
        sp_dat_units = [
            None,
            {'Speed': 7.5, 'Attacks': [[11, 3], [3, 3], [17, 3]], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0.2, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 0.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 3]], 'BlastWidth': 0, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'AccuracyDispersion': 0.4, 'Accuracy': 33},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 3, 'AccuracyDispersion': 0, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': -0.1, 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': float('nan'), 'Accuracy': 100},
            {'Speed': 7.0, 'Attacks': [[3, 1]], 'BlastWidth': 0, 'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'AccuracyDispersion': True, 'Accuracy': 100},
        ]
        sp_effects = [
            {'EffectCommands': [{'Type': 3, 'A': 1704, 'B': 1706, 'C': -1, 'D': 0}, {'Type': 4, 'A': 1, 'B': -1, 'C': 9, 'D': 770}]},
            {'EffectCommands': [{'Type': 4, 'A': 7, 'B': -1, 'C': 107, 'D': 1}]},
        ]
        self.assertEqual(secondary_projectile.collect_extra_proj_unit_ids(sp_effects, sp_dat_units, {7, 1704}), {7})
        self.assertEqual(
            secondary_projectile.derive_secondary_projectile(1706, {'Projectiles': [0, 1]}, sp_dat_units, sp_effects, set(), has_secondary_projectile=True),
            {'speed': 7.5, 'atks': [['所有建筑', 3], ['穿刺', 5], ['冲车', 3]]},
        )
        self.assertIsNone(secondary_projectile.derive_secondary_projectile(1942, {'Projectiles': [0, 2]}, sp_dat_units, [], {1942}))
        self.assertEqual(
            secondary_projectile.derive_secondary_projectile(279, {'Projectiles': [0, 3]}, sp_dat_units, [], {279}),
            {'speed': 7, 'atks': [['穿刺', 1]], 'passThrough': True},
        )
        self.assertEqual(
            secondary_projectile.derive_secondary_projectile(4, {'Projectiles': [0, 6]}, sp_dat_units, [], {4}),
            {'speed': 7, 'atks': [['穿刺', 3]], 'acc': 33, 'disp': 0.4},
        )
        for bad_unit, bad_effs, has_sec in (
            ({'Projectiles': [0, -1]}, [], True),
            ({'Projectiles': [0, 99]}, [], True),
            ({'Projectiles': [0, 4]}, [], True),
            ({'Projectiles': [0, 5]}, [], True),
            ({'Projectiles': [0, 7]}, [], True),
            ({'Projectiles': [0, 8]}, [], True),
            ({'Projectiles': [0, 9]}, [], True),
            ({'Projectiles': [0, 10]}, [], True),
            ({'Projectiles': [0, 1]}, [{'EffectCommands': [{'Type': 3, 'B': 1706}, {'Type': 4, 'A': 1, 'C': 9, 'D': -1}]}], True),
        ):
            with self.assertRaises(ValueError):
                secondary_projectile.derive_secondary_projectile(1706, bad_unit, sp_dat_units, bad_effs, set(), has_secondary_projectile=has_sec)

        # issue 2045：derive_dat_class 与 derive_aura_tasks 正反例、fail-closed 及排除休眠 Task 155 / clf 分组
        self.assertEqual(units_build.derive_dat_class({'Class': 12}, 1962), 12)
        for bad in ({}, {'Class': -1}, {'Class': True}, {'Class': 12.0}, {'Class': '12'}):
            with self.assertRaises(ValueError):
                units_build.derive_dat_class(bad, 1962)

        self.assertIsNone(units_build.derive_aura_tasks({'CombatAbility': 0, 'AuraTasks': [{'cls': 0, 'unit': -1, 'attr': 10.0, 'v1': 0.1, 'v2': 1.0, 'range': 10.0, 'dip': 1}]}, 73))
        self.assertIsNone(units_build.derive_aura_tasks({'CombatAbility': 2, 'AuraTasks': [{'cls': 12, 'unit': -1, 'attr': 5.0, 'v1': 1.1, 'v2': 1.0, 'range': 8.0, 'dip': 4}]}, 1962))
        self.assertIsNone(units_build.derive_aura_tasks({'CombatAbility': 32, 'AuraTasks': [{'cls': 12, 'unit': -1, 'attr': 5.0, 'v1': 1.1, 'v2': 1.0, 'range': 8.0, 'dip': 4}]}, 1954))
        self.assertEqual(
            units_build.derive_aura_tasks({
                'CombatAbility': 32,
                'AuraTasks': [
                    {'cls': 0, 'unit': -1, 'attr': 10.0, 'v1': 0.08695650100708008, 'v2': 1.0, 'range': 10.0, 'dip': 1},
                    {'cls': 6, 'unit': -1, 'attr': 10.0, 'v1': 0.08695650100708008, 'v2': 1.0, 'range': 10.0, 'dip': 1},
                ],
            }, 1954),
            [{'mode': 'aura', 'attr': 10, 'v1': 0.0869565, 'v2': 1, 'range': 10, 'targetClasses': [0, 6]}],
        )
        self.assertEqual(
            units_build.derive_aura_tasks({
                'CombatAbility': 96,
                'AuraTasks': [
                    {'cls': -1, 'unit': 1805, 'attr': 9.0, 'v1': 4.0, 'v2': 28.0, 'range': 15.0, 'dip': 1},
                    {'cls': -1, 'unit': 38, 'attr': 9.0, 'v1': 4.0, 'v2': 28.0, 'range': 15.0, 'dip': 1},
                ],
            }, 1805),
            [{'mode': 'formation', 'attr': 9, 'v1': 4, 'v2': 28, 'range': 15, 'targetUnits': [38, 1805]}],
        )
        for bad_aura in (
            {'CombatAbility': 32},
            {'CombatAbility': True, 'AuraTasks': []},
            {'CombatAbility': 32, 'AuraTasks': 'bad'},
            {'CombatAbility': 32, 'AuraTasks': [{'cls': -1, 'unit': -1, 'attr': 5.0, 'v1': 1.1, 'v2': 1.0, 'range': 10.0, 'dip': 1}]},
            {'CombatAbility': 32, 'AuraTasks': [{'cls': 6, 'unit': -1, 'attr': 5.5, 'v1': 1.1, 'v2': 1.0, 'range': 10.0, 'dip': 1}]},
            {'CombatAbility': 32, 'AuraTasks': [{'cls': 6, 'unit': -1, 'attr': 5.0, 'v1': 1.1, 'v2': 1.0, 'range': 0.0, 'dip': 1}]},
        ):
            with self.assertRaises(ValueError):
                units_build.derive_aura_tasks(bad_aura, 1954)

        # validate_pop_space_baselines fail-closed
        du_pop = [None] * 1200
        du_pop[83], du_pop[1123] = {'PopSpace': -1.0}, {'PopSpace': -0.5}
        effects_build.validate_pop_space_baselines([{'a': 110, 'op': 'set', 'v': -0.9, 't': [83]}], du_pop, {83: {'id': 83}, 1123: {'id': 1123}}, owner='ok')
        for bad_eco, bad_du in (
            ([{'a': 110, 'op': 'set', 'v': -0.9, 't': [1123]}], du_pop),
            ([{'a': 110, 'op': 'set', 'v': -0.9, 't': [83]}], [None] * 83 + [{'PopSpace': math.nan}]),
            ([{'a': 110, 'op': 'set', 'v': -0.9, 't': [83]}], []),
        ):
            with self.assertRaises(ValueError):
                effects_build.validate_pop_space_baselines(bad_eco, bad_du, {83: {'id': 83}, 1123: {'id': 1123}}, owner='bad')

    def test_committed_units_forms_and_dat_cross_checks(self):
        self.assertEqual(len(self.units), 248)
        self.assertEqual(sorted((u['id'], u['form']['id']) for u in self.units if 'form' in u), EXPECTED_FORM_PAIRS)
        self.assertTrue(SUBFORM_IDS.isdisjoint(self.by_id))

        # 精确集合断言（regenRate / trainCount / chargeTarget / passThrough / onHitEffect / damagedTargetBonus / lowHpTransform / projectiles / zero attacks）
        self.assertEqual({u['id']: u['regenRate'] for u in self.units if 'regenRate' in u}, {692: 40, 694: 40, 1966: 15})
        self.assertEqual(sorted(u['id'] for u in self.units if 'trainCount' in u), [2579, 2581])
        self.assertEqual(sorted(int(k) for k, v in self.eco['units'].items() if 'trainCount' in v), [2579, 2581])
        self.assertEqual({u['id']: u['populationSpace'] for u in self.units if 'populationSpace' in u}, {1123: 0.5, 1125: 0.5, 2579: 0.5, 2581: 0.5})
        self.assertEqual({u['id']: u['trainLimit'] for u in self.units if 'trainLimit' in u}, {1954: 1, 1966: 1, 1978: 1})
        for uid in (1744, 1746):
            self.assertNotIn('trainLimit', self.by_id[uid])
        self.assertEqual({u['id']: u['chargeTarget'] for u in self.units if 'chargeTarget' in u}, EXPECTED_CHARGE_TARGETS)
        self.assertEqual([self.by_id[i]['rechargeRate'] for i in (1968, 1970)], [3199999949781598208, 3199999949781598208])
        self.assertEqual(sorted(u['id'] for u in self.units if u.get('projectilePassThrough') is True), [279, 542, 1004, 1006, 1120, 1122, 1741, 1743, 1962])
        self.assertEqual({u['id']: u['projectilePassThroughRatio'] for u in self.units if 'projectilePassThroughRatio' in u}, {1741: 1, 1743: 1})
        self.assertEqual({u['id']: u['onHitEffect'] for u in self.units if 'onHitEffect' in u}, {1920: 'dot', 1922: 'dot', 1959: 'slow', 1961: 'slow', 2586: 'attack-speed', 2587: 'attack-speed'})
        self.assertEqual(sorted(u['id'] for u in self.units if u.get('damagedTargetBonus')), [2566, 2568])
        self.assertEqual(sorted(u['id'] for u in self.units if u.get('lowHpTransform')), [1974])
        self.assertEqual({u['id']: u['totalProjectiles'] for u in self.units if 'totalProjectiles' in u}, {
            73: 3, 559: 5, 1231: 3, 1233: 4, 1260: 4, 1704: 6, 1706: 6, 1750: 5, 1001: 5, 1003: 6,
            1962: 5, 250: 4, 533: 4, 1795: 5, 1904: 8, 1907: 10, 831: 3, 832: 3, 2626: 3, 2627: 3, 2628: 3,
        })
        self.assertEqual({u['id'] for u in self.units if u.get('chargeMultiProjectiles')}, {1968, 1970, 1901, 1903, 1948, 1952})
        self.assertEqual({u['id'] for u in self.units if u.get('hasSecondaryProjectile')}, {73, 559, 1231, 1233, 1260, 1704, 1706, 1750})
        # issue 2017 / issue 2628：units.json 精确导出 23 条 secondaryProjectile（原 16 条零漂移 + 高棉 279/542/1120/1122 穿透副弹 + 蜀弓手 4/24/492 副弹 1930；排除 1904/1907/1001/1003/1942/1948/831/1795）
        sec_map = {u['id']: u['secondaryProjectile'] for u in self.units if 'secondaryProjectile' in u}
        self.assertEqual(len(sec_map), 23)
        self.assertEqual(set(sec_map), {4, 6, 7, 21, 24, 73, 279, 442, 492, 539, 542, 559, 1010, 1012, 1120, 1122, 1155, 1231, 1233, 1260, 1704, 1706, 1750})
        self.assertEqual(sec_map[1706], {'speed': 7.5, 'atks': [['所有建筑', 3], ['穿刺', 5], ['冲车', 3]]})
        self.assertEqual(sec_map[73], {'speed': 7, 'atks': [['近战', 0], ['穿刺', 3]]})
        self.assertEqual(sec_map[539], {'speed': 6, 'atks': [['船只', 1], ['骆驼', 1]]})
        self.assertEqual(sec_map[279], {'speed': 6, 'atks': [['所有建筑', 1], ['战象', 4], ['穿刺', 5], ['步兵', 1]], 'passThrough': True})
        self.assertEqual(sec_map[542], {'speed': 6, 'atks': [['所有建筑', 4], ['战象', 6], ['穿刺', 10], ['冲车', 1], ['步兵', 2]], 'passThrough': True})
        self.assertEqual(sec_map[1120], {'speed': 6, 'atks': [['所有建筑', 1], ['战象', 3], ['穿刺', 6]], 'passThrough': True})
        self.assertEqual(sec_map[1122], {'speed': 6, 'atks': [['所有建筑', 1], ['战象', 3], ['穿刺', 6]], 'passThrough': True})
        for uid in (4, 24, 492):
            self.assertEqual(sec_map[uid], {'speed': 7, 'atks': [['近战', 0], ['穿刺', 3]], 'acc': 33, 'disp': 0.4})
        for excluded in (1904, 1907, 1001, 1003, 1942, 1948, 831, 1795, 1911, 1962):
            self.assertNotIn(excluded, sec_map)
        self.assertEqual(len([u for u in self.units if any(a == 0 for _, a in u['atks'])]), 215)
        self.assertEqual(sorted(u['id'] for u in self.units if {'近战', '穿刺'}.issubset({n for n, _ in u['atks']})), [73, 279, 542, 559])
        for item in self.units + [u['form'] for u in self.units if 'form' in u]:
            names = [n for n, _ in item['atks']]
            self.assertEqual(len(names), len(set(names)))
            self.assertFalse(any(re.fullmatch(r'类别\d+', n) for n in names))

        # 5 子形态 effects 隔离 & costDiscounts 零子形态泄漏
        def rule_hits(tech_en, uid):
            return [r for r in self.effects['techs'][tech_en]['rules'] if not r.get('b') and uid in r.get('t', ())]
        for fid in (1738, 1740):
            self.assertTrue(rule_hits('Forging', fid) and not rule_hits('Chemistry', fid))
        for oid in (1759, 1761):
            self.assertFalse(rule_hits('Forging', oid))
        for fid in (1252, 1253):
            self.assertTrue(rule_hits('Squires', fid) and not rule_hits('Bloodlines', fid))
        for oid in (1225, 1227, 1254, 1255):
            self.assertFalse(rule_hits('Squires', oid))
        self.assertIn(1980, self.effects['ballistics']['units'])
        for entries in self.effects['costDiscounts'].values():
            for entry in entries:
                for g in entry['groups']:
                    self.assertFalse(set(g['units']) & SUBFORM_IDS)

        # PopSpace a=110 不变量（Mahayana & Aznauri Cavalry）
        self.assertEqual(sorted(en for en, rec in self.effects['techs'].items() if any(e.get('a') == 110 for e in rec.get('eco', []))), ['Aznauri Cavalry', 'Mahayana'])
        self.assertEqual(sorted(k for k, n in self.ar['nodes'].items() if 'populationUnits' in n), ['834', '924'])
        self.assertEqual((self.ar['nodes']['834']['populationUnits'], self.ar['nodes']['834'].get('combatUnits', [])), ([83, 125, 775], []))

        # 固定 .dat 全量交叉校验（combatAbility / collisionRadius / regenRate / chargeTarget / trainCount / unmodeled / dat_tasks / PopSpace）
        du = self.dat['Civs'][1]['Units']
        ca_base = self.effects['combatAbilityBase']
        self.assertEqual(len(ca_base), 248)
        for u in self.units:
            uid = u['id']
            self.assertEqual(u['combatAbility'], du[uid]['CombatAbility'])
            self.assertEqual(ca_base[str(uid)], du[uid]['CombatAbility'])
            self.assertEqual(self.garrison['units'][str(uid)].get('combatAbility', 0), du[uid]['CombatAbility'])
            self.assertEqual(u.get('regenRate'), units_build.derive_inherent_regen(du[uid]))
            self.assertEqual(u.get('chargeTarget'), units_build.derive_charge_target(du[uid]))
            self.assertEqual(u.get('trainCount', 1), dat_source.derive_train_count(du[uid], uid))
            self.assertEqual({k: u[k] for k in ('projectilePassThrough', 'projectilePassThroughRatio', 'onHitEffect', 'damagedTargetBonus', 'lowHpTransform') if k in u},
                             units_build.derive_unmodeled_dat_fields(du[uid], du))
            rx, ry = du[uid].get('CollisionSizeX'), du[uid].get('CollisionSizeY')
            if all(type(r) in (float, int) and math.isfinite(r) and r > 0 for r in (rx, ry)):
                self.assertEqual((u['collisionRadiusX'], u['collisionRadiusY']), (rx, ry))
            self.assertEqual((u['outlineRadiusX'], u['outlineRadiusY']), units_build.derive_outline_radii(du[uid]))
            self.assertEqual(u.get('projectileSpeed'), units_build.derive_projectile_speed(du[uid], du))
            self.assertEqual(u['datClass'], units_build.derive_dat_class(du[uid], uid))
            self.assertEqual(u.get('auraTasks'), units_build.derive_aura_tasks(du[uid], uid))
            if 'form' in u:
                fid = u['form']['id']
                self.assertEqual(u['form']['combatAbility'], du[fid]['CombatAbility'])
                self.assertEqual(u['form']['datClass'], units_build.derive_dat_class(du[fid], fid))
                self.assertEqual((u['form']['outlineRadiusX'], u['form']['outlineRadiusY']), units_build.derive_outline_radii(du[fid]))
                self.assertEqual(u['form'].get('projectileSpeed'), units_build.derive_projectile_speed(du[fid], du))
                self.assertIsNone(units_build.derive_inherent_regen(du[fid]))
                self.assertIsNone(units_build.derive_charge_target(du[fid]))
                self.assertIsNone(units_build.derive_aura_tasks(du[fid], fid))
        # issue 2045：255 实体 datClass 与 7 光环单位 auraTasks 精准核验（排除 73/559 诸葛弩与 1962/1980 战车休眠 Task 155）
        inf_by_dat = {u['id'] for u in self.units if u['datClass'] == 6}
        inf_by_arm = {u['id'] for u in self.units if 1 in u['cls']}
        self.assertEqual(len(inf_by_dat), 76)
        self.assertEqual(inf_by_dat, inf_by_arm)
        self.assertEqual((self.by_id[1962]['datClass'], self.by_id[1962]['form']['datClass']), (12, 12))
        self.assertEqual((self.by_id[1225]['datClass'], self.by_id[1225]['form']['datClass']), (12, 6))
        self.assertEqual((self.by_id[1227]['datClass'], self.by_id[1227]['form']['datClass']), (12, 6))
        aura_map = {u['id']: u['auraTasks'] for u in self.units if 'auraTasks' in u}
        self.assertEqual(set(aura_map), {1790, 1792, 1803, 1805, 1954, 1966, 1978})
        for dormant in (73, 559, 1962):
            self.assertNotIn('auraTasks', self.by_id[dormant])
        self.assertEqual(aura_map[1790], [
            {'mode': 'aura', 'attr': 5, 'v1': 1.1, 'v2': 1, 'range': 10, 'targetUnits': [74, 75, 77, 473, 567, 1793]},
            {'mode': 'aura', 'attr': 10, 'v1': 0.1666667, 'v2': 1, 'range': 10, 'targetUnits': [74, 75, 77, 473, 567, 1793]},
        ])
        self.assertEqual(aura_map[1792], [
            {'mode': 'aura', 'attr': 5, 'v1': 1.15, 'v2': 1, 'range': 12, 'targetUnits': [74, 75, 77, 473, 567, 1793]},
            {'mode': 'aura', 'attr': 10, 'v1': 0.1666667, 'v2': 1, 'range': 12, 'targetUnits': [74, 75, 77, 473, 567, 1793]},
        ])
        for mid in (1803, 1805):
            self.assertEqual(aura_map[mid], [
                {'mode': 'formation', 'attr': 9, 'v1': 4, 'v2': 28, 'range': 15, 'targetUnits': [38, 283, 569, 1803, 1805, 1813]},
            ])
        self.assertEqual(aura_map[1954], [
            {'mode': 'aura', 'attr': 10, 'v1': 0.0869565, 'v2': 1, 'range': 10, 'targetClasses': [0, 6, 12, 23, 35, 36, 44, 47]},
        ])
        self.assertEqual(aura_map[1966], [
            {'mode': 'aura', 'attr': 109, 'v1': 45, 'v2': 1, 'range': 10, 'targetClasses': [0, 4, 6, 12, 18, 19, 23, 35, 36, 43, 44, 47, 59]},
        ])
        self.assertEqual(aura_map[1978], [
            {'mode': 'aura', 'attr': 5, 'v1': 1.15, 'v2': 1, 'range': 10, 'targetClasses': [0, 6, 12, 23, 35, 36, 44, 47]},
        ])
        # issue 2015：255 实体（248 主单位 + 7 子形态）轮廓与弹速全量覆盖与代表值核验
        all_entities = self.units + [u['form'] for u in self.units if 'form' in u]
        self.assertEqual(len(all_entities), 255)
        self.assertEqual(sum('outlineRadiusX' in x and 'outlineRadiusY' in x for x in all_entities), 255)
        self.assertEqual(sum('projectileSpeed' in x for x in all_entities), 107)
        self.assertEqual(self.by_id[331]['projectileSpeed'], 3.5)
        self.assertEqual((self.by_id[1225]['outlineRadiusX'], self.by_id[1225]['form']['outlineRadiusX']), (0.4, 0.2))
        self.assertEqual((self.by_id[1962]['projectileSpeed'], self.by_id[1962]['form']['projectileSpeed']), (8, 8))
        for uid in set(self.ar['nodes']['834']['populationUnits']) | set(self.ar['nodes']['924']['populationUnits']):
            self.assertEqual(du[uid]['PopSpace'], -1.0)
        self.assertEqual({uid: du[uid]['PopSpace'] for uid in (1123, 1125, 2579, 2581)}, {1123: -0.5, 1125: -0.5, 2579: -0.5, 2581: -0.5})
        self.assertEqual((du[1870]['Name'], du[1870]['HeroMode']), ('CHIEFSYURT', 0))
        self.assertEqual({uid: du[uid]['HeroMode'] for uid in (1744, 1746, 1954, 1966, 1978)}, {1744: 8, 1746: 8, 1954: 1, 1966: 1, 1978: 1})
        for ent in all_entities:
            dat_ent = du[ent['id']]
            expected_pop = units_build.derive_population_space(dat_ent, ent['id'])
            self.assertEqual(ent.get('populationSpace'), expected_pop)
        for u in self.units:
            expected_limit = units_build.derive_train_limit(u['id'], du[u['id']], self.dat['Effects'], self.dat['Techs'])
            self.assertEqual(u.get('trainLimit'), expected_limit)
        for form in (u['form'] for u in self.units if 'form' in u):
            self.assertNotIn('populationSpace', form)
            self.assertNotIn('trainLimit', form)
        # dat_tasks354：action 151 ResMul & 渔船渔网/深海鱼
        for uid, mul in {1228: 213, 1230: 213, 2562: 287, 2564: 287, 2703: 297, 2704: 297, 82: 521, 2418: 521}.items():
            rows = [t for t in self.dat['Tasks'][str(uid)] if t['Action'] == 151]
            self.assertTrue(rows and all(t['ResMul'] == mul for t in rows))
        fish = self.dat['Tasks']['13']
        self.assertEqual(next(t for t in fish if t['Action'] == 5 and t['Class'] == 5)['Value'], 1.75)
        self.assertAlmostEqual(next(t for t in fish if t['Action'] == 5 and t['Unit'] == 199)['Value'], 1.45, places=5)
        self.assertIn('dat.v37.%s.json', inspect.getsource(dat_source.parse))
        self.assertEqual(len(self.dat['Civs']), 63)
        self.assertTrue(all(type(c.get('IconSet')) is int for c in self.dat['Civs']))
        self.assertEqual((du[4]['FrameDelay'], du[4]['AttackDelaySeconds']), (15, 0.35))
        self.assertEqual((du[79]['FrameDelay'], du[79]['AttackDelaySeconds']), (0, 0))

        # issue 2046：全目录 255 实体生物/机械攻城零差异、低血/阵亡/命中参数与 6 组陆战充能弹丸校验
        mech_by_dat = {x['id'] for x in all_entities if x['datClass'] in (13, 51, 54, 55)}
        mech_by_arm = {x['id'] for x in all_entities if 20 in x['cls'] and 8 not in x['cls'] and 30 not in x['cls']}
        self.assertEqual(mech_by_dat, mech_by_arm)
        self.assertEqual(len(mech_by_dat), 19)
        for bio_siege in (1120, 1122, 1744, 1746, 1923, 1962, 1980):
            ent = self.by_id.get(bio_siege) or next(u['form'] for u in self.units if u.get('form', {}).get('id') == bio_siege)
            self.assertEqual(ent['datClass'], 12)
        ship_by_dat = {x['id'] for x in all_entities if x['datClass'] in (2, 20, 21, 22)}
        ship_by_arm = {x['id'] for x in all_entities if 16 in x['cls']}
        self.assertEqual(ship_by_dat, ship_by_arm)
        self.assertEqual(
            {u['id']: u['onHitParams'] for u in self.units if 'onHitParams' in u},
            {
                1920: {'kind': 'dot', 'dps': 3, 'duration': 3},
                1922: {'kind': 'dot', 'dps': 3, 'duration': 3},
                1959: {'kind': 'slow', 'speedMult': 0.85, 'duration': 10},
                1961: {'kind': 'slow', 'speedMult': 0.85, 'duration': 10},
                2586: {'kind': 'attack-speed', 'rofDelta': -0.2, 'duration': 5},
                2587: {'kind': 'attack-speed', 'rofDelta': -0.2, 'duration': 5},
            },
        )
        self.assertEqual(
            {u['id']: u['damagedTargetParams'] for u in self.units if 'damagedTargetParams' in u},
            {2566: {'attackStep': 1, 'missingHpStep': 0.15}, 2568: {'attackStep': 1, 'missingHpStep': 0.15}},
        )
        self.assertEqual(
            {u['id']: u['lowHpTransformDetail'] for u in self.units if 'lowHpTransformDetail' in u},
            {
                1974: {
                    'targetUid': 1976,
                    'threshold': 45,
                    'meleeAttackDelta': 3,
                    'pierceArmorDelta': -3,
                    'meleeArmorDelta': 0,
                    'speedDelta': 0.1,
                    'rofDelta': 0,
                }
            },
        )
        self.assertEqual(
            {u['id']: u['deathHealDetail'] for u in self.units if 'deathHealDetail' in u},
            {
                2562: {'range': 6, 'duration': 3, 'healPerSec': 1.666667, 'nonStacking': True, 'targetUnits': [2562, 2564]},
                2564: {'range': 6, 'duration': 3, 'healPerSec': 1.666667, 'nonStacking': True, 'targetUnits': [2562, 2564]},
            },
        )
        rc_map = {u['id']: u['rangedChargeProjectile'] for u in self.units if 'rangedChargeProjectile' in u}
        self.assertEqual(set(rc_map), {1901, 1903, 1952, 1968, 1970, 2569, 2571, 2703, 2704, 2705, 2706})
        for excluded in (831, 832, 1948, 2711, 2712):
            self.assertNotIn(excluded, rc_map)
        self.assertEqual(dict(rc_map[1901]['attacks'])['穿刺'], 3)
        self.assertEqual(dict(rc_map[1903]['attacks'])['穿刺'], 4)
        self.assertEqual(dict(rc_map[1968]['attacks'])['穿刺'], 5)
        self.assertEqual(dict(rc_map[1970]['attacks'])['穿刺'], 6)
        self.assertEqual(dict(rc_map[1970]['attacks'])['船只'], 4)
        self.assertEqual(rc_map[1952]['count'], 6)
        self.assertEqual(rc_map[1952]['secondary']['count'], 5)
        self.assertEqual(rc_map[2569]['onHitSlow'], {'speedMult': 0.85, 'duration': 10})
        self.assertTrue(rc_map[2703]['inheritsUnitAttack'])
        self.assertEqual(rc_map[2703]['grantedByTechId'], 1474)
        self.assertEqual(rc_map[2703]['smartMode'], 9)
        for u in self.units:
            if 'form' in u:
                for forbidden in ('onHitParams', 'damagedTargetParams', 'lowHpTransformDetail', 'deathHealDetail', 'rangedChargeProjectile'):
                    self.assertNotIn(forbidden, u['form'])

    def test_unit_building_names_have_no_whitespace(self):
        # issue 2618: units_build.main must strip <br> plus trailing whitespace like techs_build/buildings_build.
        src = inspect.getsource(units_build.main)
        self.assertIn("re.sub(r'<br>\\s*', '', z.get(str(b['name_string_id']), b['name']))", src)
        self.assertNotIn("z.get(str(b['name_string_id']), b['name']).replace('<br>', '')", src)
        dirty = [(u['id'], u['bz']) for u in self.units if re.search(r'\s', u.get('bz', ''))]
        self.assertEqual(dirty, [])
        self.assertEqual(self.by_id[280]['bz'], '攻城武器厂')
        self.assertEqual(self.by_id[1811]['bz'], '强化教堂')
        self.assertEqual(self.by_id[83]['bz'], '城镇中心')
        self.assertEqual(self.by_id[4]['bz'], '靶场')


if __name__ == '__main__':
    unittest.main()
