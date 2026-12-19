"""投射物范围（弹道学 / 追踪与弹速 / 直线穿透）与 army_research 隔离校验（归并 ballistics_scope1328 / duel_unmodeled1446 / projectile_guidance1509）。"""
import json
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import dat_source  # noqa: E402
import effects_build  # noqa: E402
from projectile_scope import (  # noqa: E402
    guidance_projectile_scopes,
    guidance_projectile_speed_deltas,
    guided_projectile_ids,
    is_regular_cooldown_charge,
    normalize_positive_ratio,
    pass_through_projectile_scope,
    split_projectile_units,
    transform_closure,
)


def _du(*, cls=0, p1=-1, p2=-1, pc=-1, ce=0, rr=0, transform=-1):
    return {'Class': cls, 'Projectiles': [p1, p2], 'ChargeProjectile': pc, 'ChargeEvent': ce, 'RechargeRate': rr, 'Transform': transform}


class ProjectileScopePipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.ar = json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8'))
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.blds = json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))
        cls.techs = json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))
        cls.dat = dat_source.load()

    def test_ballistics_charge_predicate_split_and_army_research_isolation(self):
        # 常规冷却 vs 非常规/边界 & fail-closed
        for row, want in (
            ({'ChargeEvent': 6, 'RechargeRate': 0.067}, True),
            ({'ChargeEvent': 4, 'RechargeRate': 0.03333}, True),
            ({'ChargeEvent': -3, 'RechargeRate': 100000}, False),
            ({'ChargeEvent': 3, 'RechargeRate': 100000}, False),
            ({'ChargeEvent': -1, 'RechargeRate': 0.1}, False),
            ({'ChargeEvent': 0, 'RechargeRate': 1000}, False),
        ):
            self.assertIs(is_regular_cooldown_charge(row), want)
        with self.assertRaises(KeyError):
            is_regular_cooldown_charge({'ChargeEvent': 6})

        # guided_projectile_ids 正反例
        self.assertEqual(guided_projectile_ids([{'Type': 0, 'A': 361, 'B': -1, 'C': 19, 'D': 1.0}, {'Type': 4, 'A': 2702, 'B': -1, 'C': 19, 'D': 1.0}, {'Type': 0, 'A': 500, 'B': -1, 'C': 12, 'D': 1.0}], attrs=(19,)), {361, 2702})
        with self.assertRaises(TypeError):
            guided_projectile_ids([(0, 361, -1, 19, 1.0)], attrs=(19,))
        with self.assertRaises(ValueError):
            guided_projectile_ids([{'Type': 0, 'A': -1, 'B': 15, 'C': 19, 'D': 1.0}], attrs=(19,))

        # split_projectile_units 7 类原型 + transform 闭包 + 缺键 fail-closed
        du = [None] * 2800
        du[4] = _du(p1=361)
        du[1952] = _du(p1=1981, pc=1982, ce=6, rr=0.05)
        du[2705], du[2706] = _du(pc=2702, ce=6, rr=0.067), _du(pc=2707, ce=6, rr=0.083)
        du[1948] = _du(p1=1938, p2=1934, pc=1936, ce=-3, rr=100000)
        du[331], du[42] = _du(transform=42), _du(p1=999, transform=331)
        cat = [{'id': u} for u in (4, 331, 1948, 1952, 2705, 2706)]
        forms = transform_closure(du, [u['id'] for u in cat])
        self.assertEqual(forms[331], {42, 331})
        self.assertEqual(split_projectile_units(du, forms, cat, {361, 999, 1936, 1981, 1982, 2702, 2707}), ([4, 331, 1948, 1952, 2705, 2706], [2705, 2706]))
        stale = list(du)
        stale[2705] = {'Projectiles': [-1, -1], 'ChargeEvent': 6, 'RechargeRate': 0.067, 'Transform': -1}
        with self.assertRaises(KeyError):
            split_projectile_units(stale, forms, [{'id': 2705}], {2702})

        # army_research_build：直接战斗属性排除出 chargeOnlyCombatUnits，populationUnits 隔离出 combatUnits
        max_uid = max(u['id'] for u in self.units) + 1
        du2 = [_du() for _ in range(max_uid)]
        du2[2705], du2[2706], du2[1948] = _du(cls=6, pc=2702, ce=6, rr=0.067), _du(cls=6, pc=2707, ce=6, rr=0.083), _du(cls=22, p1=1938, pc=1936, ce=-3, rr=100000)
        du2[83]['Class'], du2[125]['Class'] = 4, 18
        fake = {
            'Techs': [
                {'Name': 'GuidedDirect', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 209, 'ResearchTime': 60, 'Cost': []},
                {'Name': 'PopOnly', 'EffectID': 1, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 82, 'ResearchTime': 40, 'Cost': []},
            ],
            'Effects': [
                {'Name': 'E0', 'EffectCommands': [{'Type': 0, 'A': 2702, 'B': -1, 'C': 19, 'D': 1.0}, {'Type': 0, 'A': 2707, 'B': -1, 'C': 19, 'D': 1.0}, {'Type': 0, 'A': 1936, 'B': -1, 'C': 19, 'D': 3.0}, {'Type': 4, 'A': 2705, 'B': -1, 'C': 9, 'D': 1025.0}]},
                {'Name': 'E1', 'EffectCommands': [{'Type': 0, 'A': -1, 'B': 4, 'C': 110, 'D': -0.9}, {'Type': 0, 'A': -1, 'B': 18, 'C': 110, 'D': -0.9}]},
            ],
            'Civs': [{'Name': 'Gaia', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': du2}, {'Name': 'British', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': du2}],
            'BuildTech': {},
        }
        nodes = army_research_build.hydrate_data(army_research_build.build(fake))['nodes']
        self.assertEqual((nodes['0']['combatUnits'], nodes['0']['chargeOnlyCombatUnits']), ([1948, 2705, 2706], [2706]))
        self.assertEqual((nodes['1']['combatUnits'], nodes['1']['populationUnits']), ([], [83, 125]))

    def test_pass_through_and_guidance_state_machines_and_fail_closed(self):
        # normalize_positive_ratio
        self.assertEqual((normalize_positive_ratio(1.0), normalize_positive_ratio(0.15000000596046448), normalize_positive_ratio(0.30000001192092896)), (1, 0.15, 0.3))
        for bad in (0, -0.5, 1e-9, True, math.nan, math.inf):
            with self.assertRaises(ValueError):
                normalize_positive_ratio(bad)

        pt4 = lambda pid, v=1, sm_type=4, sm=2, ratio=0.15: [
            {'Type': 0, 'A': pid, 'B': -1, 'C': 67, 'D': 1.0}, {'Type': 0, 'A': pid, 'B': -1, 'C': 68, 'D': float(v)},
            {'Type': sm_type, 'A': pid, 'B': -1, 'C': 19, 'D': float(sm)}, {'Type': 0, 'A': pid, 'B': -1, 'C': 119, 'D': float(ratio)},
        ]
        self.assertEqual(pass_through_projectile_scope(pt4(380, v=3, ratio=0.15000000596046448)), ({380}, 0.15))
        self.assertEqual(pass_through_projectile_scope(pt4(187, ratio=0.3) + pt4(365, ratio=0.3)), ({187, 365}, 0.3))
        # 反例：V=2 / 负补码 / 先设后清 / 异倍率 fail-closed / 畸形 Type/C/A/D
        self.assertEqual(pass_through_projectile_scope(pt4(380, v=2)), (set(), None))
        self.assertEqual(pass_through_projectile_scope(pt4(380, v=-1)), (set(), None))
        self.assertEqual(pass_through_projectile_scope(pt4(380) + [{'Type': 4, 'A': 380, 'B': -1, 'C': 19, 'D': -2.0}]), (set(), None))
        with self.assertRaises(ValueError):
            pass_through_projectile_scope(pt4(100, ratio=0.15) + pt4(200, ratio=0.3))
        with self.assertRaises(TypeError):
            pass_through_projectile_scope([(0, 380, -1, 67, 1.0)])
        for bad_cmd in (
            {'Type': 5, 'A': 380, 'B': -1, 'C': 67, 'D': 1.0}, {'Type': 0, 'A': -1, 'B': 15, 'C': 19, 'D': 2.0},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 68, 'D': 1.5}, {'Type': 0, 'A': 380, 'B': -1, 'C': 119, 'D': math.nan},
            {'Type': 0, 'A': 380, 'B': -1, 'C': 67.0, 'D': 1.0},
        ):
            with self.assertRaises(ValueError):
                pass_through_projectile_scope([bad_cmd])

        # Type=3 投射物升级穿透正反例与 fail-closed（Issue 2073）
        pt_du = [None] * 10
        pt_du[1] = {'Type': 60, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0}
        pt_du[2] = {'Type': 60, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0}
        pt_du[3] = {'Type': 60, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.5}
        pt_du[4] = {'Type': 60, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0}
        pt_du[5] = {'Type': 60, 'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0}
        self.assertEqual(pass_through_projectile_scope([{'Type': 3, 'A': 1, 'B': 2, 'C': -1, 'D': 0.0}], pt_du), ({1}, 1))
        # 目标 SM=0 或源弹丸原本已穿透时零误报
        self.assertEqual(pass_through_projectile_scope([{'Type': 3, 'A': 1, 'B': 4, 'C': -1, 'D': 0.0}], pt_du), (set(), None))
        self.assertEqual(pass_through_projectile_scope([{'Type': 3, 'A': 2, 'B': 3, 'C': -1, 'D': 0.0}], pt_du), (set(), None))
        # 异倍率 / 负目标 / 缺失目标均 fail-closed
        with self.assertRaises(ValueError):
            pass_through_projectile_scope(
                [{'Type': 3, 'A': 1, 'B': 2, 'C': -1, 'D': 0.0}, {'Type': 3, 'A': 5, 'B': 3, 'C': -1, 'D': 0.0}],
                pt_du,
            )
        for bad_t3 in (
            {'Type': 3, 'A': -1, 'B': 2, 'C': -1, 'D': 0.0},
            {'Type': 3, 'A': 1, 'B': 99, 'C': -1, 'D': 0.0},
            {'Type': 3, 'A': 0, 'B': 2, 'C': -1, 'D': 0.0},
        ):
            with self.assertRaises(ValueError):
                pass_through_projectile_scope([bad_t3], pt_du)

        # _collect_entity_speed_deltas 正反例（建筑同实体异增量 fail-closed）
        spd_du = [None] * 10
        spd_du[1] = {'Projectiles': [5, -1], 'ChargeProjectile': -1}
        spd_du[2] = {'Projectiles': [5, 6], 'ChargeProjectile': -1}
        self.assertEqual(
            effects_build._collect_entity_speed_deltas([1], {1: {1}}, spd_du, {5: 0.2}, tech_id=573, tech_en='Arquebus', kind='building'),
            {'1': 0.2},
        )
        with self.assertRaises(ValueError):
            effects_build._collect_entity_speed_deltas([2], {2: {2}}, spd_du, {5: 0.2, 6: 0.5}, tech_id=573, tech_en='Arquebus', kind='building')

        # guidance_projectile_scopes (C=19 bit0 & C=5 speed on Type==60)
        du = [None] * 600
        du[5], du[380], du[506] = {'Type': 70, 'Class': 0, 'Speed': 0.96}, {'Type': 60, 'Class': 11, 'Speed': 7.5}, {'Type': 60, 'Class': 11, 'Speed': 3.0}
        self.assertEqual(guidance_projectile_scopes([{'Type': 0, 'A': 380, 'B': -1, 'C': 19, 'D': 1.0}, {'Type': 0, 'A': 506, 'B': -1, 'C': 19, 'D': 3.0}], du), ({380, 506}, set()))
        self.assertEqual(guidance_projectile_scopes([{'Type': 4, 'A': 380, 'B': -1, 'C': 19, 'D': 2.0}, {'Type': 4, 'A': 506, 'B': -1, 'C': 19, 'D': -1.0}], du), (set(), set()))
        self.assertEqual(guidance_projectile_scopes([{'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': 0.5}, {'Type': 5, 'A': 506, 'B': -1, 'C': 5, 'D': 1.2}, {'Type': 5, 'A': -1, 'B': 12, 'C': 5, 'D': 1.1}], du), (set(), {380, 506}))
        self.assertEqual(guidance_projectile_speed_deltas([{'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': 0.5}, {'Type': 5, 'A': 506, 'B': -1, 'C': 5, 'D': 1.2}], du), {380: 0.5, 506: 0.6})
        self.assertEqual(guidance_projectile_speed_deltas([{'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': 0.5}, {'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': -0.5}], du), {})
        self.assertEqual(guidance_projectile_scopes([{'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': 0.5}, {'Type': 4, 'A': 380, 'B': -1, 'C': 5, 'D': -0.5}], du), (set(), set()))
        with self.assertRaises(ValueError):
            guidance_projectile_scopes([{'Type': 4, 'A': -1, 'B': 11, 'C': 5, 'D': 0.5}], du)
        with self.assertRaises(TypeError):
            guidance_projectile_scopes([(0, 380, -1, 19, 1.0)], du)

    def test_committed_ballistics_pass_through_guidance_and_pinned_dat(self):
        # Ballistics 67 单位（含 1980）、2 仅蓄力（2705/2706）、11 建筑；全库 1510 科技仅 93 含 chargeOnlyCombatUnits
        cat_ids = {u['id'] for u in self.units}
        b = self.fx['ballistics']
        self.assertEqual((len(b['units']), sorted(set(b['units']) - cat_ids), b['chargeOnly']), (67, [1980], [2705, 2706]))
        self.assertEqual(b['buildings'], [45, 79, 82, 109, 234, 235, 236, 1189, 1251, 1665, 1806])
        self.assertEqual([u for u in b['units'] if u in cat_ids], self.ar['nodes']['93']['combatUnits'])
        self.assertEqual({k: n['chargeOnlyCombatUnits'] for k, n in self.ar['nodes'].items() if 'chargeOnlyCombatUnits' in n}, {'93': [2705, 2706]})
        self.assertEqual((self.fx['techs']['Ballistics']['rules'], self.fx['techs']['Ballistics']['eco']), ([], []))
        # projectilePassThrough & projectileGuidance
        self.assertEqual(
            self.fx['projectilePassThrough'],
            {
                'Svan Towers': {'units': [], 'buildings': [79, 234, 235], 'ratio': 1},
                'Malon': {'units': [6, 7, 185, 2569, 2571], 'buildings': [], 'ratio': 0.3},
                'Pirotechnia': {'units': [5], 'buildings': [], 'ratio': 0.15},
            },
        )
        self.assertEqual(
            self.fx['projectileGuidance'],
            {
                'Arquebus': {
                    'units': [5, 36, 420, 691, 1001, 1003],
                    'buildings': [236],
                    'tracking': True,
                    'speed': True,
                    'unitSpeedDeltas': {'5': 0.5, '36': 0.2, '420': 0.5, '691': 0.5, '1001': 0.5, '1003': 0.5},
                    'buildingSpeedDeltas': {'236': 0.2},
                }
            },
        )
        self.assertEqual(self.fx['techs']['Arquebus'], {'id': 573, 'combat': True, 'rules': [], 'eco': []})

        # 固定 .dat 交叉核验（902 / 1379 / 923 / 47 / 573 / 93 / 997 / 1009）
        du, at, ae = self.dat['Civs'][1]['Units'], self.dat['Techs'], self.dat['Effects']
        cmds_of = lambda tid: ae[at[tid]['EffectID']]['EffectCommands'] if 0 <= at[tid]['EffectID'] < len(ae) else []
        self.assertEqual(pass_through_projectile_scope(cmds_of(902), du), ({380}, 0.15))
        self.assertEqual(pass_through_projectile_scope(cmds_of(1379), du), ({187, 365, 366, 376, 377, 538, 2572, 2573, 2574, 2575}, 0.3))
        self.assertEqual(pass_through_projectile_scope(cmds_of(923), du), ({504, 505}, 1))
        for neg in (47, 997, 93, 573):
            self.assertEqual(pass_through_projectile_scope(cmds_of(neg), du), (set(), None))
        with self.assertRaises(ValueError):
            pass_through_projectile_scope(cmds_of(1009))
        exp_573 = {368, 374, 380, 506, 537, 1119, 1733, 1789}
        self.assertEqual(guidance_projectile_scopes(cmds_of(573), du), (exp_573, exp_573))
        self.assertEqual([t['id'] for t in self.techs if t['id'] != 93 and any(guidance_projectile_scopes(cmds_of(t['id']), du))], [573])


if __name__ == '__main__':
    unittest.main()
