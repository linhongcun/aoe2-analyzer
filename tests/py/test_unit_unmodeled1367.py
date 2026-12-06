"""#1367 / #1919：投射物穿透（含 VanishMode/SmartMode 校准与穿透倍率）与战斗任务（action_type 157/158/160）导出与 units.json 一致性校验。

覆盖：
1. scripts/dat_source.py 导出 ProjectileHitMode / ProjectileVanishMode / ProjectileSmartMode / CombatTasks，保留原 7 字段 task_sig，
   新增 combat_tasks_sig / proj_hit_mode_sig / proj_vanish_mode_sig / proj_smart_mode_sig / friendly_fire_dmg_sig 跨文明一致断言，缓存升级至 dat.v30；
2. scripts/units_build.py derive_unmodeled_dat_fields 的 fail-closed 契约与类型/边界防护；
3. data/game/units.json 全量 248 目录单位及 7 组 form 副形态精确清单，
   并在本地缓存固定 DE 188329 .dat 时逐单位交叉核验。
"""
import inspect
import json
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import dat_source  # noqa: E402
import units_build  # noqa: E402


class UnitUnmodeled1367Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.unit_by_id = {u['id']: u for u in cls.units}

    def test_dat_source_exports_new_fields_preserves_task_sig_and_bumps_cache_to_v30(self):
        dump = dat_source._DUMP
        self.assertIn("'ProjectileHitMode': u.projectile.hit_mode if u.projectile else 0", dump)
        self.assertIn("'ProjectileVanishMode': u.projectile.vanish_mode if u.projectile else 0", dump)
        self.assertIn("'ProjectileSmartMode': u.projectile.smart_mode if u.projectile else 0", dump)
        self.assertIn("'CombatTasks': [", dump)
        self.assertIn('x.action_type in (157, 158, 160)', dump)
        # 保留原 7 字段 task_sig，不全局扩展到 Chronicles 文明（如 Achaemenids #125）
        self.assertIn('def task_sig(u):', dump)
        self.assertIn(
            't.action_type, t.class_id, t.unit_id, t.resource_in, t.resource_out, t.resource_multiplier, t.work_value_1',
            dump,
        )
        # 独立跨文明一致校验
        self.assertIn('def combat_tasks_sig(u):', dump)
        self.assertIn('def proj_hit_mode_sig(u):', dump)
        self.assertIn('def proj_vanish_mode_sig(u):', dump)
        self.assertIn('def proj_smart_mode_sig(u):', dump)
        self.assertIn('def friendly_fire_dmg_sig(u):', dump)
        self.assertIn('!= combat_tasks_sig(cu)', dump)
        self.assertIn('!= proj_hit_mode_sig(cu)', dump)
        self.assertIn('!= proj_vanish_mode_sig(cu)', dump)
        self.assertIn('!= proj_smart_mode_sig(cu)', dump)
        self.assertIn('!= friendly_fire_dmg_sig(cu)', dump)
        parse_src = inspect.getsource(dat_source.parse)
        self.assertIn('dat.v30.%s.json', parse_src)
        self.assertNotIn('dat.v29.%s.json', parse_src)
        self.assertNotIn('dat.v22.%s.json', parse_src)

    def test_derive_unmodeled_dat_fields_fail_closed_and_semantics(self):
        fn = units_build.derive_unmodeled_dat_fields

        # 缺失 CombatTasks 或主弹任一模式键（含 H=1,V&1,S&2 缺 FriendlyFireDamage）必须直接 KeyError，不得静默降级
        with self.assertRaises(KeyError):
            fn({'Projectiles': [-1, -1]}, [])
        with self.assertRaises(KeyError):
            fn({'Projectiles': [1, -1], 'CombatTasks': []}, [None, {}])
        with self.assertRaises(KeyError):
            fn({'Projectiles': [1, -1], 'CombatTasks': []}, [None, {'ProjectileHitMode': 0}])
        with self.assertRaises(KeyError):
            fn(
                {'Projectiles': [1, -1], 'CombatTasks': []},
                [None, {'ProjectileHitMode': 0, 'ProjectileVanishMode': 0}],
            )
        with self.assertRaises(KeyError):
            fn(
                {'Projectiles': [1, -1], 'CombatTasks': []},
                [None, {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2}],
            )

        # 非 int / bool 的三种模式键与非 list 的 CombatTasks 必须 ValueError
        for bad_val in (True, False, 1.0, '1', None):
            with self.assertRaises(ValueError, msg=f'bad hit_mode={bad_val!r}'):
                fn(
                    {'Projectiles': [1, -1], 'CombatTasks': []},
                    [None, {'ProjectileHitMode': bad_val, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 0}],
                )
            with self.assertRaises(ValueError, msg=f'bad vanish_mode={bad_val!r}'):
                fn(
                    {'Projectiles': [1, -1], 'CombatTasks': []},
                    [None, {'ProjectileHitMode': 0, 'ProjectileVanishMode': bad_val, 'ProjectileSmartMode': 0}],
                )
            with self.assertRaises(ValueError, msg=f'bad smart_mode={bad_val!r}'):
                fn(
                    {'Projectiles': [1, -1], 'CombatTasks': []},
                    [None, {'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': bad_val}],
                )
        for bad_ff in (0, 0.0, -0.5, 1e-9, True, False, '1', None, math.nan, math.inf, -math.inf):
            with self.assertRaises(ValueError, msg=f'bad friendly_fire_dmg={bad_ff!r}'):
                fn(
                    {'Projectiles': [1, -1], 'CombatTasks': []},
                    [
                        None,
                        {
                            'ProjectileHitMode': 1,
                            'ProjectileVanishMode': 1,
                            'ProjectileSmartMode': 2,
                            'FriendlyFireDamage': bad_ff,
                        },
                    ],
                )
        for bad_tasks in (None, {}, '[]', 123):
            with self.assertRaises(ValueError, msg=f'bad tasks={bad_tasks!r}'):
                fn({'Projectiles': [-1, -1], 'CombatTasks': bad_tasks}, [])

        # H/V/S 全矩阵：
        # 1) H=1, V=1, S=0（默认 50% 引擎行为）：导出 projectilePassThrough=True，严格省略 projectilePassThroughRatio
        # 2) H=1, V=1, S=2（飞轮刃 1.0 -> int 1）
        # 3) H=1, V=3, S=2（float32 尾噪 0.15000000596046448 -> 0.15）
        # 4) H=1, V=3, S=3（bit 0 + bit 1 共存，0.30000001192092896 -> 0.3）
        # 5) H=1, V=0, S=2（1938/1957 假阳性排除）与 H=1, V=2, S=2（落地生成位排除）
        # 6) H=0, V=1, S=3, FriendlyFireDamage=0.0（模拟 2636 趸船主弹：安全排除且不抛 ValueError）
        # 7) 负整数补码防护：H=1, V=-1, S=2 不穿透；H=1, V=1, S=-2 仅穿透不导出倍率
        # 8) 副投射物绝不触发
        proj_table = [
            None,
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 3, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.15000000596046448},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 3, 'ProjectileSmartMode': 3, 'FriendlyFireDamage': 0.30000001192092896},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.5},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 2, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.5},
            {'ProjectileHitMode': 0, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 3, 'FriendlyFireDamage': 0.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': -1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': -2, 'FriendlyFireDamage': 1.0},
            {'ProjectileHitMode': 0, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 0.0},
        ]
        self.assertEqual(
            fn({'Projectiles': [1, 10], 'CombatTasks': []}, proj_table),
            {'projectilePassThrough': True},
        )
        res_chakram = fn({'Projectiles': [2, 10], 'CombatTasks': []}, proj_table)
        self.assertEqual(res_chakram, {'projectilePassThrough': True, 'projectilePassThroughRatio': 1})
        self.assertIs(type(res_chakram['projectilePassThroughRatio']), int)
        self.assertEqual(
            fn({'Projectiles': [3, 10], 'CombatTasks': []}, proj_table),
            {'projectilePassThrough': True, 'projectilePassThroughRatio': 0.15},
        )
        self.assertEqual(
            fn({'Projectiles': [4, 10], 'CombatTasks': []}, proj_table),
            {'projectilePassThrough': True, 'projectilePassThroughRatio': 0.3},
        )
        self.assertEqual(fn({'Projectiles': [5, -1], 'CombatTasks': []}, proj_table), {})
        self.assertEqual(fn({'Projectiles': [6, -1], 'CombatTasks': []}, proj_table), {})
        self.assertEqual(fn({'Projectiles': [7, -1], 'CombatTasks': []}, proj_table), {})
        self.assertEqual(fn({'Projectiles': [8, -1], 'CombatTasks': []}, proj_table), {})
        self.assertEqual(
            fn({'Projectiles': [9, -1], 'CombatTasks': []}, proj_table),
            {'projectilePassThrough': True},
        )
        self.assertEqual(fn({'Projectiles': [10, 2], 'CombatTasks': []}, proj_table), {})

        # action 157 命中特效三分型 + 未知/冲突任务省略 onHitEffect
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 157, 'attr': 109.0, 'v1': -180.0, 'v2': 3.0}]}, []),
            {'onHitEffect': 'dot'},
        )
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 157, 'attr': 5.0, 'v1': -0.15, 'v2': 10.0}]}, []),
            {'onHitEffect': 'slow'},
        )
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 157, 'attr': 10.0, 'v1': -0.2, 'v2': 5.0}]}, []),
            {'onHitEffect': 'attack-speed'},
        )
        # 未知 attr 或多个不同 157 子类冲突时不臆造，省略 onHitEffect
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 157, 'attr': 99.0, 'v1': -1.0, 'v2': 3.0}]}, []),
            {},
        )
        self.assertEqual(
            fn(
                {
                    'Projectiles': [-1, -1],
                    'CombatTasks': [
                        {'action': 157, 'attr': 109.0, 'v1': -180.0, 'v2': 3.0},
                        {'action': 157, 'attr': 5.0, 'v1': -0.15, 'v2': 10.0},
                    ],
                },
                [],
            ),
            {},
        )

        # action 160 严格限定 attr == 9 && v1 > 0 && v2 > 0
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 160, 'attr': 9.0, 'v1': 0.33, 'v2': 0.5}]}, []),
            {'damagedTargetBonus': True},
        )
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 160, 'attr': 8.0, 'v1': 0.33, 'v2': 0.5}]}, []),
            {},
        )

        # action 158 严格限定 v1 > 0 && v2 < 0
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 158, 'attr': 0.0, 'v1': 0.33, 'v2': -1.0}]}, []),
            {'lowHpTransform': True},
        )
        self.assertEqual(
            fn({'Projectiles': [-1, -1], 'CombatTasks': [{'action': 158, 'attr': 0.0, 'v1': 0.33, 'v2': 1.0}]}, []),
            {},
        )

    def test_units_json_exact_catalog_sets_and_form_isolation(self):
        self.assertEqual(len(self.units), 248)

        pass_through = sorted(u['id'] for u in self.units if u.get('projectilePassThrough') is True)
        self.assertEqual(pass_through, [279, 542, 1004, 1006, 1120, 1122, 1741, 1743, 1962])
        # #1919：仅 SmartMode & 2 != 0 的飞轮刃 1741/1743 导出整数 1；其余 7 个 SmartMode=0 真例严格省略
        pt_ratios = {u['id']: u['projectilePassThroughRatio'] for u in self.units if 'projectilePassThroughRatio' in u}
        self.assertEqual(pt_ratios, {1741: 1, 1743: 1})
        for uid, val in pt_ratios.items():
            self.assertIs(type(val), int, f'unit {uid} projectilePassThroughRatio expected int')
        for uid in (279, 542, 1004, 1006, 1120, 1122, 1962):
            self.assertNotIn('projectilePassThroughRatio', self.unit_by_id[uid])
        # 反例：副弹丸(4/24/492)、楼船(1948, V=0)、趸船(2626/2627/2628, H=0/V=1/S=3) 及其他非穿透远程单位均绝不得导出
        for uid in (4, 24, 492, 1948, 2626, 2627, 2628, 1001, 1003, 1126, 1128, 1968, 1970, 2633, 1942):
            self.assertNotIn('projectilePassThrough', self.unit_by_id[uid])
            self.assertNotIn('projectilePassThroughRatio', self.unit_by_id[uid])

        on_hit = {u['id']: u['onHitEffect'] for u in self.units if 'onHitEffect' in u}
        self.assertEqual(
            on_hit,
            {
                1920: 'dot',
                1922: 'dot',
                1959: 'slow',
                1961: 'slow',
                2586: 'attack-speed',
                2587: 'attack-speed',
            },
        )
        # bit 128 与 onHitEffect 在 DE 188329 目录内 1:1 对齐
        bit128 = sorted(u['id'] for u in self.units if u['combatAbility'] & 128)
        self.assertEqual(bit128, sorted(on_hit.keys()))

        damaged_bonus = sorted(u['id'] for u in self.units if u.get('damagedTargetBonus') is True)
        self.assertEqual(damaged_bonus, [2566, 2568])

        low_hp = sorted(u['id'] for u in self.units if u.get('lowHpTransform') is True)
        self.assertEqual(low_hp, [1974])

        # Issue 1456 / #1919：7 个副形态（含 1980 蜀战车掩护，主弹 1957 H/V/S=1/0/2）均不含穿透/倍率及战斗任务派生字段
        forms = [u['form'] for u in self.units if 'form' in u]
        self.assertEqual(len(forms), 7)
        for form in forms:
            for key in (
                'projectilePassThrough',
                'projectilePassThroughRatio',
                'onHitEffect',
                'damagedTargetBonus',
                'lowHpTransform',
            ):
                self.assertNotIn(key, form, f'form {form["id"]} unexpectedly carries {key}')

    def test_matches_pinned_dat_when_cached(self):
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if not dat_path.exists():
            self.skipTest('pinned .dat not cached locally')
        parsed = dat_source.parse(dat_path)
        du = parsed['Civs'][1]['Units']
        new_keys = (
            'projectilePassThrough',
            'projectilePassThroughRatio',
            'onHitEffect',
            'damagedTargetBonus',
            'lowHpTransform',
        )
        for u in self.units:
            uid = u['id']
            expected = units_build.derive_unmodeled_dat_fields(du[uid], du)
            actual = {k: u[k] for k in new_keys if k in u}
            self.assertEqual(actual, expected, f'unit {uid} derived fields mismatch vs pinned .dat')


if __name__ == '__main__':
    unittest.main()
