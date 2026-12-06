"""#1446 / #1919：单位固有生命回复（RegenRate）与科技赋予投射物直线穿透（C=67/68/19/119 四属性与倍率）导出校验。

覆盖：
1. scripts/dat_source.py 导出 RegenRate、新增跨文明一致校验 regen_rate_sig 且缓存升级至 dat.v30；
2. scripts/units_build.py derive_inherent_regen 的 fail-closed 守卫与 r6 规范化后再判正边界；
3. scripts/projectile_scope.py normalize_positive_ratio 与 pass_through_projectile_scope 的四属性状态机、
   fail-closed（非 dict、非法 Type、非整数模式值、NaN/±Inf/bool、按类 A<0、同科技多弹丸异倍率）与同弹丸命令顺序结算语义；
4. 已提交 data/game/units.json、data/game/effects.json 与 data/game/techs.json 的全量不变量与 7 副形态隔离；
5. 本地缓存固定 DE 188329 .dat 时逐项交叉核验（含 902/1379 正例、997 V=2 反例、93 弹道学 / 573 火绳枪反例、1009 目录外 Type=5 A=-1 反例）。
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
from projectile_scope import normalize_positive_ratio, pass_through_projectile_scope  # noqa: E402


class DuelUnmodeled1446Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.techs = json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))
        cls.unit_by_id = {u['id']: u for u in cls.units}
        cls.tech_by_id = {t['id']: t for t in cls.techs}

    def test_dat_source_exports_regen_rate_and_bumps_cache_to_v25(self):
        dump = dat_source._DUMP
        self.assertIn("'RegenRate': u.creatable.rear_attack_modifier if u.creatable else 0", dump)
        self.assertIn('def regen_rate_sig(u):', dump)
        self.assertIn('!= regen_rate_sig(cu)', dump)
        parse_src = inspect.getsource(dat_source.parse)
        self.assertIn('dat.v30.%s.json', parse_src)
        self.assertNotIn('dat.v24.%s.json', parse_src)

    def test_derive_inherent_regen_semantics_r6_boundary_and_fail_closed(self):
        fn = units_build.derive_inherent_regen

        self.assertEqual(fn({'RegenRate': 40.0}), 40)
        self.assertIs(type(fn({'RegenRate': 40.0})), int)
        self.assertEqual(fn({'RegenRate': 15.0}), 15)
        self.assertEqual(fn({'RegenRate': 12.5}), 12.5)
        self.assertIsNone(fn({'RegenRate': 0}))
        self.assertIsNone(fn({'RegenRate': 0.0}))

        # 数值边界：微小正值经 6 位小数规范化归零后不得写入 0（避免违反 schema exclusiveMinimum: 0）
        self.assertIsNone(fn({'RegenRate': 1e-9}))
        self.assertIsNone(fn({'RegenRate': 4e-7}))
        self.assertEqual(fn({'RegenRate': 1e-6}), 1e-6)

        # 陈旧缓存缺键必须 KeyError
        with self.assertRaises(KeyError):
            fn({})

        # bool、负数、非有限数、非数值必须 ValueError
        for bad in (True, False, -1, -0.001, '40', None, math.nan, math.inf, -math.inf):
            with self.assertRaises(ValueError, msg=f'Expected reject for {bad!r}'):
                fn({'RegenRate': bad})

    def test_normalize_positive_ratio_and_pass_through_projectile_scope_semantics(self):
        # 共享倍率规范化器：去除 float32 尾噪，整数值存 int，非正/非有限/bool 抛 ValueError
        self.assertEqual(normalize_positive_ratio(1.0), 1)
        self.assertIs(type(normalize_positive_ratio(1.0)), int)
        self.assertEqual(normalize_positive_ratio(0.15000000596046448), 0.15)
        self.assertEqual(normalize_positive_ratio(0.30000001192092896), 0.3)
        for bad_ratio in (0, 0.0, -0.5, 1e-9, True, False, None, '1', math.nan, math.inf, -math.inf):
            with self.assertRaises(ValueError, msg=f'ratio={bad_ratio!r}'):
                normalize_positive_ratio(bad_ratio)

        def pt4(pid, *, v=1, sm_type=4, sm=2, ratio=0.15):
            return [
                {'Type': 0, 'A': pid, 'B': -1, 'C': 67, 'D': 1.0},
                {'Type': 0, 'A': pid, 'B': -1, 'C': 68, 'D': float(v)},
                {'Type': sm_type, 'A': pid, 'B': -1, 'C': 19, 'D': float(sm)},
                {'Type': 0, 'A': pid, 'B': -1, 'C': 119, 'D': float(ratio)},
            ]

        # 合法正例（模拟 902 烟火之术 V=3 + float32 尾噪）与无关命令共存
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': -1, 'B': 44, 'C': 11, 'D': 90.0},
                {'Type': 1, 'A': 33, 'B': 0, 'C': -1, 'D': 25.0},
                *pt4(380, v=3, sm_type=4, sm=2, ratio=0.15000000596046448),
            ]),
            ({380}, 0.15),
        )
        # 模拟 1379 突袭多弹丸同值合并（V=1 + float32 尾噪）
        self.assertEqual(
            pass_through_projectile_scope(
                pt4(187, v=1, ratio=0.30000001192092896) + pt4(365, v=1, ratio=0.30000001192092896)
            ),
            ({187, 365}, 0.3),
        )
        # 整数倍率保持 int
        pids_int, ratio_int = pass_through_projectile_scope(pt4(380, v=1, ratio=1.0))
        self.assertEqual((pids_int, ratio_int), ({380}, 1))
        self.assertIs(type(ratio_int), int)

        # 反例：997 霹雳炸弹 V=2（仅落地生成位）；93 弹道学 / 573 火绳枪（含 D=1 与 D=3）仅 C=19 Type=0 缺其余属性；缺四属性任一均不命中
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': 1938, 'B': -1, 'C': 67, 'D': 1.0},
                {'Type': 0, 'A': 1938, 'B': -1, 'C': 68, 'D': 2.0},
            ]),
            (set(), None),
        )
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': 1119, 'B': -1, 'C': 19, 'D': 1.0},
                {'Type': 0, 'A': 1789, 'B': -1, 'C': 19, 'D': 3.0},
            ]),
            (set(), None),
        )
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': 380, 'B': -1, 'C': 67, 'D': 1.0},
                {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 2.0},
                {'Type': 4, 'A': 380, 'B': -1, 'C': 19, 'D': 2.0},
                {'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': 0.15},
            ]),
            (set(), None),
        )
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': 380, 'B': -1, 'C': 67, 'D': 1.0},
                {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 1.0},
                {'Type': 0, 'A': 380, 'B': -1, 'C': 19, 'D': 1.0},
                {'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': 0.15},
            ]),
            (set(), None),
        )

        # 同弹丸命令顺序结算：先设后清（任一属性归零/清位）均清除前序穿透态；先清后设可开启
        for clear_cmd in (
            {'Type': 0, 'A': 380, 'B': -1, 'C': 67, 'D': 0.0},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 0.0},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 2.0},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 19, 'D': 0.0},
            {'Type': 4, 'A': 380, 'B': -1, 'C': 19, 'D': -2.0},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': 0.0},
        ):
            self.assertEqual(
                pass_through_projectile_scope(pt4(380, ratio=0.3) + [clear_cmd]),
                (set(), None),
                f'clear_cmd={clear_cmd!r}',
            )
        self.assertEqual(
            pass_through_projectile_scope(
                [
                    {'Type': 0, 'A': 380, 'B': -1, 'C': 67, 'D': 0.0},
                    {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 0.0},
                    {'Type': 0, 'A': 380, 'B': -1, 'C': 19, 'D': 0.0},
                    {'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': 0.0},
                ]
                + pt4(380, ratio=0.3)
            ),
            ({380}, 0.3),
        )

        # C=19 Type=0 D=1 与 Type=4 D=+2 累加（结果 3，bit 0 追踪与 bit 1 穿透正交共存）
        self.assertEqual(
            pass_through_projectile_scope([
                {'Type': 0, 'A': 380, 'B': -1, 'C': 19, 'D': 1.0},
                *pt4(380, sm_type=4, sm=2, ratio=0.25),
            ]),
            ({380}, 0.25),
        )

        # 负整数补码防护（C=68 D=-1 或 C=19 Type=0 D=-2 绝不误命中）
        self.assertEqual(pass_through_projectile_scope(pt4(380, v=-1, ratio=0.3)), (set(), None))
        self.assertEqual(pass_through_projectile_scope(pt4(380, sm_type=0, sm=-2, ratio=0.3)), (set(), None))

        # 同弹丸 C=119 顺序覆写取最终生效值
        self.assertEqual(
            pass_through_projectile_scope(pt4(380, ratio=0.15) + [{'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': 0.3}]),
            ({380}, 0.3),
        )

        # 同科技多弹丸异倍率必须 fail-closed 抛 ValueError；但未命中四重条件的另一弹丸不同 C=119 不干扰
        with self.assertRaises(ValueError):
            pass_through_projectile_scope(pt4(100, ratio=0.15) + pt4(200, ratio=0.3))
        self.assertEqual(
            pass_through_projectile_scope(
                pt4(100, ratio=0.15)
                + [
                    {'Type': 0, 'A': 200, 'B': -1, 'C': 67, 'D': 1.0},
                    {'Type': 0, 'A': 200, 'B': -1, 'C': 68, 'D': 0.0},
                    {'Type': 4, 'A': 200, 'B': -1, 'C': 19, 'D': 2.0},
                    {'Type': 0, 'A': 200, 'B': -1, 'C': 119, 'D': 0.3},
                ]
            ),
            ({100}, 0.15),
        )

        # 拒绝非 dict（如 a_cmds 五元组）
        with self.assertRaises(TypeError):
            pass_through_projectile_scope([(0, 380, -1, 67, 1.0)])

        # C=67/68/119 拒绝 Type=4/5/10/14/15 与非严格 int；C=19 拒绝 Type=5/10/14/15 与非严格 int
        for attr in (67, 68, 119):
            for bad_type in (4, 5, 10, 14, 15, False, True, 0.0, 4.0, '0', '4', math.nan, math.inf, -math.inf, None):
                with self.assertRaises(ValueError, msg=f'attr={attr} type={bad_type!r}'):
                    pass_through_projectile_scope([{'Type': bad_type, 'A': 380, 'B': -1, 'C': attr, 'D': 1.0}])
        for bad_type in (5, 10, 14, 15, False, True, 0.0, 4.0, '0', '4', math.nan, math.inf, -math.inf, None):
            with self.assertRaises(ValueError, msg=f'attr=19 type={bad_type!r}'):
                pass_through_projectile_scope([{'Type': bad_type, 'A': 380, 'B': -1, 'C': 19, 'D': 2.0}])

        for attr in (19, 67, 68, 119):
            # 畸形 Type 紧随合法穿透命令后也不得静默跳过并保留前序穿透结果
            for bad_type in (0.0, '4', math.nan, math.inf, -math.inf, None):
                with self.assertRaises(ValueError, msg=f'trailing attr={attr} type={bad_type!r}'):
                    pass_through_projectile_scope(
                        pt4(380, ratio=0.15) + [{'Type': bad_type, 'A': 380, 'B': -1, 'C': attr, 'D': 0.0}]
                    )

            # 合法具体弹丸 A=380 上独立拒绝 NaN / ±Inf / bool / str 的 D
            for bad_d in (math.nan, math.inf, -math.inf, True, False, '0.15', None):
                with self.assertRaises(ValueError, msg=f'attr={attr} D={bad_d!r}'):
                    pass_through_projectile_scope([{'Type': 0, 'A': 380, 'B': -1, 'C': attr, 'D': bad_d}])

            # 按类（A < 0）或非 int A（含 bool）必须 ValueError
            for bad_a in (-1, -5, True, False, '380', 380.0):
                with self.assertRaises(ValueError, msg=f'attr={attr} A={bad_a!r}'):
                    pass_through_projectile_scope([{'Type': 0, 'A': bad_a, 'B': 15, 'C': attr, 'D': 1.0}])

        # C=19/67/68 模式值必须为整数，拒绝小数
        for attr in (19, 67, 68):
            with self.assertRaises(ValueError, msg=f'non-int mode attr={attr}'):
                pass_through_projectile_scope([{'Type': 0, 'A': 380, 'B': -1, 'C': attr, 'D': 1.5}])

        # 非严格 int 的 C 也必须 fail-closed
        for bad_c in (19.0, 67.0, 68.0, 119.0, '67', False, True, math.nan, None):
            with self.assertRaises(ValueError, msg=f'C={bad_c!r}'):
                pass_through_projectile_scope([{'Type': 0, 'A': 380, 'B': -1, 'C': bad_c, 'D': 1.0}])

    def test_committed_units_and_effects_exact_invariants(self):
        self.assertEqual(len(self.units), 248)
        regen_map = {u['id']: u['regenRate'] for u in self.units if 'regenRate' in u}
        self.assertEqual(regen_map, {692: 40, 694: 40, 1966: 15})
        for uid in (1954, 1978):
            self.assertNotIn('regenRate', self.unit_by_id[uid])
        forms = [u['form'] for u in self.units if 'form' in u]
        self.assertEqual(len(forms), 7)
        for form in forms:
            self.assertNotIn('regenRate', form)

        # projectilePassThrough 键名必须与 techs.json 英文名完全对齐
        self.assertEqual(self.tech_by_id[902]['en'], 'Pirotechnia')
        self.assertEqual(self.tech_by_id[1379]['en'], 'Malon')
        self.assertEqual(
            self.effects['projectilePassThrough'],
            {
                'Malon': {'units': [6, 7, 185, 2569, 2571], 'buildings': [], 'ratio': 0.3},
                'Pirotechnia': {'units': [5], 'buildings': [], 'ratio': 0.15},
            },
        )
        self.assertNotIn('Thunderclap Bombs', self.effects['projectilePassThrough'])
        self.assertNotIn(1009, self.tech_by_id)

    def test_matches_pinned_dat_when_cached(self):
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if not dat_path.exists():
            self.skipTest('pinned .dat not cached locally')
        parsed = dat_source.parse(dat_path)
        du = parsed['Civs'][1]['Units']
        at = parsed['Techs']
        ae = parsed['Effects']

        # 248 目录单位固有回复速率逐一核验，7 副形态均为 0
        for u in self.units:
            uid = u['id']
            expected = units_build.derive_inherent_regen(du[uid])
            self.assertEqual(u.get('regenRate'), expected, f'unit {uid} regenRate mismatch vs .dat')
            if 'form' in u:
                fid = u['form']['id']
                self.assertIsNone(units_build.derive_inherent_regen(du[fid]), f'form {fid} expected 0 regenRate')

        # 固定 .dat 正反例弹丸集与倍率核验：902 / 1379 / 997 / 93 / 573 / 目录外 1009
        def cmds_of(tid):
            eid = at[tid]['EffectID']
            return ae[eid]['EffectCommands'] if 0 <= eid < len(ae) else []

        self.assertEqual(pass_through_projectile_scope(cmds_of(902)), ({380}, 0.15))
        self.assertEqual(
            pass_through_projectile_scope(cmds_of(1379)),
            ({187, 365, 366, 376, 377, 538, 2572, 2573, 2574, 2575}, 0.3),
        )
        self.assertEqual(pass_through_projectile_scope(cmds_of(997)), (set(), None))
        self.assertEqual(pass_through_projectile_scope(cmds_of(93)), (set(), None))
        # 573 火绳枪（eid=602）含 2 条 C=19 Type=0 D=3 弹丸（1119/1789，同时置 bit 0 与 bit 1），但缺 C=67/68/119，正确排除
        self.assertEqual(pass_through_projectile_scope(cmds_of(573)), (set(), None))
        # 目录外隐藏加成 1009（Type=5, A=-1, C=119）：锁作 fail-closed 固定数据反例
        with self.assertRaises(ValueError):
            pass_through_projectile_scope(cmds_of(1009))


if __name__ == '__main__':
    unittest.main()
