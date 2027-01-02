"""effects_build 特殊机制/属性/去重/RoF/未拥有目标与 freshness 回归校验（归并 blast_damage1877 / charge_reflection1482 / butalmapu1464 / trebuchet1293 / unowned_rules1497）。"""
import copy
import inspect
import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import dat_source  # noqa: E402
import effects_build  # noqa: E402
from effects_build import (  # noqa: E402
    UNIT_FORM_ALIASES,
    castle_unique_units,
    cmd_dedup_key,
    compile_rof_cmd,
    filter_aliased_cmds,
    finalize_rof_fx,
    main_atk,
    merge_rof_fx,
    resolve_unit_alias,
    supplement_script_cost_eco,
)

VENDEL_UNITS = [38, 283, 569, 1813]
CHARGE_REFLECT_ATTRS = {59, 60, 61, 62, 118}
EXPECTED_1006_UNITS = [
    6, 7, 25, 41, 74, 75, 77, 93, 232, 281, 291, 358, 359, 473, 531, 534, 554, 555, 560, 567,
    692, 694, 725, 726, 751, 752, 753, 759, 761, 879, 881, 882, 1010, 1012, 1013, 1015, 1016,
    1018, 1123, 1125, 1155, 1658, 1659, 1660, 1661, 1699, 1701, 1703, 1735, 1737, 1741, 1743,
    1747, 1749, 1786, 1787, 1788, 1793, 1811, 1901, 1903, 1920, 1922, 1959, 1961, 1966, 1974,
    2550, 2552, 2554, 2582, 2584, 2586, 2587, 2588, 2703, 2704, 2705, 2706, 2711, 2712,
]
EXPECTED_884_UNITS = [38, 74, 75, 77, 283, 473, 567, 569, 1790, 1792, 1793, 1813]
EXPECTED_909_UNITS = [529, 532, 1103, 1302]
EXPECTED_1474_UNITS = [2703, 2704]


class EffectsBuildMechanicsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.ar = json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8'))
        cls.usage = json.loads((ROOT / 'data/game/army_cost_usage.json').read_text(encoding='utf-8'))
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.blds = json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))
        cls.tech_by_id = {t['id']: t for t in json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))}
        cls.unit_ids = {u['id'] for u in cls.units}

    def test_eco_attrs_115_118_59_to_62_synthetic_committed_and_dat_scan(self):
        # 注册与零硬编码校验
        self.assertEqual(effects_build.ECO_ATTR.get(115), '溅射伤害')
        self.assertNotIn(115, effects_build.ATTR)
        ar_src = inspect.getsource(army_research_build.build)
        for attr in CHARGE_REFLECT_ATTRS | {115}:
            self.assertIn(attr, effects_build.ECO_ATTR)
            self.assertRegex(ar_src, rf'\b{attr}\b')

        # 合成 army_research_build 校验（按单位 + 按类 + 忽略未知属性）
        max_uid = max(self.unit_ids) + 1
        dat_units = [{'Class': 0, 'Projectiles': [-1, -1], 'ChargeProjectile': -1, 'ChargeEvent': 0, 'RechargeRate': 0, 'Transform': -1} for _ in range(max_uid)]
        for uid in (38, 283, 569):
            dat_units[uid]['Class'] = 12
        for uid in (1793, 1922, 2704):
            dat_units[uid]['Class'] = 6
        fake_dat = {
            'Techs': [
                {'Name': f'S{i}', 'EffectID': i, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 82, 'ResearchTime': 30, 'Cost': []}
                for i in range(4)
            ],
            'Effects': [
                {'Name': 'E115U', 'EffectCommands': [{'Type': 0, 'A': 38, 'B': -1, 'C': 115, 'D': -5.0}, {'Type': 4, 'A': 283, 'B': -1, 'C': 115, 'D': -2.0}, {'Type': 5, 'A': 1813, 'B': -1, 'C': 115, 'D': 1.5}, {'Type': 0, 'A': 569, 'B': -1, 'C': 999, 'D': -5.0}]},
                {'Name': 'E115C', 'EffectCommands': [{'Type': 0, 'A': -1, 'B': 12, 'C': 115, 'D': -5.0}]},
                {'Name': 'E118', 'EffectCommands': [{'Type': 4, 'A': -1, 'B': 6, 'C': 118, 'D': 0.25}, {'Type': 4, 'A': 7, 'B': -1, 'C': 118, 'D': 0.25}, {'Type': 4, 'A': 6, 'B': -1, 'C': 118, 'D': 0.25}]},
                {'Name': 'EChg', 'EffectCommands': [{'Type': 0, 'A': 529, 'B': -1, 'C': 62, 'D': 6.0}, {'Type': 0, 'A': 532, 'B': -1, 'C': 59, 'D': 1.0}, {'Type': 4, 'A': 1948, 'B': -1, 'C': 61, 'D': 1.0}, {'Type': 0, 'A': 2704, 'B': -1, 'C': 60, 'D': 0.033}]},
            ],
            'Civs': [{'Name': 'Gaia', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': dat_units}, {'Name': 'Byzantine', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': dat_units}],
            'BuildTech': {},
        }
        built = army_research_build.build(fake_dat)['nodes']
        self.assertEqual([built[str(i)]['combatUnits'] for i in range(4)], [[38, 283, 1813], [38, 283, 569], [6, 7, 1793, 1922, 2704], [529, 532, 1948, 2704]])

        # 已提交 effects.json / army_research.json / army_cost_usage.json 精确不变量
        techs = self.fx['techs']
        self.assertEqual([en for en, rec in sorted(techs.items()) if any(e.get('a') == 115 for e in rec.get('eco', []))], ['Vendel Legacy'])
        self.assertEqual(techs['Vendel Legacy']['eco'], [{'a': 22, 'op': 'add', 'v': 0.5, 't': [u], 'cls': None, 'unit': u} for u in VENDEL_UNITS] + [{'a': 115, 'op': 'set', 'v': -5, 't': [u], 'cls': None, 'unit': u} for u in VENDEL_UNITS])
        self.assertEqual(sorted(en for en, rec in techs.items() if any(e.get('a') in CHARGE_REFLECT_ATTRS for e in rec.get('eco', []))),
                         ['Bodkin Arrow', 'Bracer', 'Comitatenses', 'Fletching', 'Gothikon', 'Lamellar Armor', 'Siege Engineers', 'Siphons', 'Thunderclap Bombs'])
        nodes = self.ar['nodes']
        self.assertEqual((nodes['1473']['combatUnits'], nodes['1006']['combatUnits'], nodes['884']['combatUnits'], nodes['909']['combatUnits'], nodes['1474']['combatUnits'], nodes['997']['combatUnits']),
                         (VENDEL_UNITS, EXPECTED_1006_UNITS, EXPECTED_884_UNITS, EXPECTED_909_UNITS, EXPECTED_1474_UNITS, [1948]))
        self.assertIn(909, self.usage['bonuses']['Italians-2']['tids'])
        self.assertIn(909, self.usage['bonuses']['Chinese-1']['tids'])

        # 固定 .dat 全量扫描交叉核验
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if dat_path.exists():
            parsed = dat_source.parse(dat_path)
            du, at, ae = parsed['Civs'][1]['Units'], parsed['Techs'], parsed['Effects']
            by_cls = {}
            for uid in self.unit_ids:
                by_cls.setdefault(du[uid]['Class'], []).append(uid)
            hits_115, hits_cr = {}, {}
            for tid, tech in enumerate(at):
                eid = tech['EffectID']
                if tid not in self.tech_by_id or not (0 <= eid < len(ae)):
                    continue
                for target_attrs, bucket in (({115}, hits_115), (CHARGE_REFLECT_ATTRS, hits_cr)):
                    s = {u for c in ae[eid]['EffectCommands'] if c['Type'] in (0, 4, 5) and c['C'] in target_attrs for u in ([c['A']] if c['A'] >= 0 else by_cls.get(c['B'], [])) if u in self.unit_ids}
                    if s:
                        bucket[tid] = sorted(s)
            self.assertEqual(hits_115, {1473: VENDEL_UNITS})
            self.assertEqual(sorted(hits_cr), [199, 200, 201, 377, 884, 909, 997, 1006, 1474])
            self.assertEqual((hits_cr[1006], hits_cr[884], hits_cr[909], hits_cr[1474]), (EXPECTED_1006_UNITS, EXPECTED_884_UNITS, EXPECTED_909_UNITS, EXPECTED_1474_UNITS))

    def test_butalmapu_supplement_and_fail_closed_guards(self):
        tech = {'id': 1380, 'en': 'Butalmapu', 'civs': ['Mapuche'], 'desc': '成本 -15%。', 'descEn': 'cost -15%.'}
        base_eco = [{'res': 33, 'name': '资源33', 'op': 'set', 'v': 51}, {'a': 100, 'op': 'mul', 'v': 0.85, 't': [2569], 'cls': None, 'unit': 2569}, {'a': 100, 'op': 'mul', 'v': 0.85, 't': [2571], 'cls': None, 'unit': 2571}]
        trees = {'t': {'Mapuche': [[82, 4, 5, [[5, 0, 'u', 2566, 1, None], [6, 0, 'u', 2568, 1, 2566], [6, 3, 'u', 2999, 0, None]]]]}}
        u_map = {2566: {'id': 2566, 'type': 'UniqueUnit', 'b': 82, 'civs': ['Mapuche']}, 2568: {'id': 2568, 'type': 'UniqueUnit', 'b': 82, 'civs': ['Mapuche']}, 2999: {'id': 2999, 'type': 'UniqueUnit', 'b': 82, 'civs': ['Mapuche']}}
        self.assertEqual(castle_unique_units(trees, u_map, 'Mapuche'), [2566, 2568])
        snap = copy.deepcopy(base_eco)
        res = supplement_script_cost_eco(tech, base_eco, trees, u_map)
        self.assertEqual((base_eco, [e.get('unit') for e in res if e.get('a') == 100]), (snap, [2569, 2571, 2566, 2568]))
        # 幂等去重 & fail-closed 反例
        self.assertEqual([e.get('unit') for e in supplement_script_cost_eco(tech, base_eco + [{'a': 100, 'op': 'mul', 'v': 0.85, 't': [2566], 'cls': None, 'unit': 2566}], trees, u_map) if e.get('a') == 100], [2569, 2571, 2566, 2568])
        for t_override, eco_override, tr_override in (
            ({**tech, 'id': 1379}, base_eco, trees),
            ({**tech, 'civs': ['Mapuche', 'Incas']}, base_eco, trees),
            ({**tech, 'desc': '无折扣'}, base_eco, trees),
            (tech, [{'res': 33, 'name': '资源33', 'op': 'set', 'v': 52}] + base_eco[1:], trees),
            (tech, [base_eco[0], {'a': 100, 'op': 'mul', 'v': 0.8, 't': [2569], 'cls': None, 'unit': 2569}], trees),
            (tech, base_eco, {'t': {'Mapuche': []}}),
        ):
            self.assertEqual(supplement_script_cost_eco(t_override, eco_override, tr_override, u_map), eco_override)
        self.assertEqual([e.get('unit') for e in self.fx['techs']['Butalmapu']['eco'] if e.get('a') == 100], [2569, 2571, 2566, 2568])

    def test_trebuchet_alias_dedup_main_atk_and_rof_multipliers(self):
        ours = {331: {'id': 331}, 1923: {'id': 1923}, 1942: {'id': 1942}}
        dcls = {331: 51, 1923: 12, 1942: 13}
        # main_atk 对象/数组兼容
        self.assertEqual(main_atk({'id': 45, '_b': 1, 'atks': [{'classId': 16, 'amount': 0}, {'classId': 3, 'amount': 5}]}), 3)
        self.assertEqual(main_atk({'id': 38, 'atks': [['穿刺', 0], ['近战', 10]]}), 4)
        self.assertIsNone(main_atk({'id': 125, 'atks': []}))
        # 42->331 别名与匈奴准确度守卫
        self.assertEqual((UNIT_FORM_ALIASES, resolve_unit_alias(42, 11, 'set'), resolve_unit_alias(42, 11, 'add'), resolve_unit_alias(42, 11, 'mul')), ({42: 331}, 331, None, None))
        # 正反顺序去重、跨变体与攻防类去重
        self.assertEqual(filter_aliased_cmds([(4, 42, -1, 12, 2.0), (4, 331, -1, 12, 2.0)], ours, dcls), [(4, 331, -1, 12, 2.0)])
        self.assertEqual(filter_aliased_cmds([(5, 42, -1, 0, 1.4), (5, -1, 51, 0, 1.4), (14, 42, -1, 11, 35.0)], ours, dcls), [(5, -1, 51, 0, 1.4)])
        self.assertEqual((cmd_dedup_key(4, 9, -769.0), cmd_dedup_key(5, 9, 2931.0)), ((4, 9, 3), (5, 9, 11)))
        self.assertEqual(filter_aliased_cmds([(4, 331, -1, 9, 769.0), (4, 42, -1, 9, 769.0), (4, 42, -1, 9, 1025.0)], ours, dcls), [(4, 331, -1, 9, 769.0), (4, 331, -1, 9, 1025.0)])
        # 已提交 Warwolf / Kataparuto / Huns
        self.assertEqual([e['unit'] for e in self.fx['techs']['Warwolf']['eco']], [331, 1923, 1942])
        self.assertEqual(self.fx['techs']['Kataparuto']['rules'], [{'t': [331, 1923, 1942], 'fx': [{'s': 'rof', 'v': 0.333333, 'm': 0.75}]}])
        self.assertFalse(any(331 in r['t'] for b in self.fx['civs']['Huns']['bonus'] for r in b['rules']))
        # RoF 浮点归一化与非 mul 精度
        self.assertEqual(finalize_rof_fx(compile_rof_cmd(2.0, 'mul', 0.8500000238418579)), {'s': 'rof', 'v': 0.176471, 'm': 0.85})
        tr = compile_rof_cmd(2.0, 'mul', 0.8500000238418579)
        merge_rof_fx(tr, compile_rof_cmd(2.0, 'mul', 1.058823585510254))
        self.assertEqual(finalize_rof_fx(tr), {'s': 'rof', 'v': 0.111111, 'm': 0.9})
        sh = finalize_rof_fx(compile_rof_cmd(5.5, 'add', -0.3499999940395355))
        self.assertEqual((sh['v'], sh['m']), (0.067961, 0.936363636364))
        # 全库（techs + civs）rof 均携带正值 m
        rofs = [f for t in self.fx['techs'].values() for r in t['rules'] for f in r['fx'] if f['s'] == 'rof'] + [
            f for c in self.fx['civs'].values() for b in c['bonus'] for r in b['rules'] for f in r['fx'] if f['s'] == 'rof'
        ]
        self.assertTrue(len(rofs) >= 25 and all(f.get('m', 0) > 0 for f in rofs))

    def test_unowned_rules_and_freshness_convergence(self):
        ours = {**{u['id']: u for u in self.units}, **{b['id']: dict(b, _b=1) for b in self.blds}}
        self.assertFalse(effects_build.rules_have_owned_target([{'t': [1901], 'fx': [{'s': 'hp', 'op': 'mul', 'v': 1.25}]}], 'Italians', ours))
        self.assertTrue(effects_build.rules_have_owned_target([{'t': [5, 1901], 'fx': [{'s': 'atk', 'op': 'mul', 'v': 1.25}]}], 'Burgundians', ours))
        self.assertFalse(effects_build.rules_have_owned_target([{'t': [70], 'b': 1, 'fx': [{'s': 'hp', 'op': 'set', 'v': -1}]}], 'Huns', ours))
        self.assertTrue(effects_build.rules_have_owned_target([{'t': [70], 'b': 1, 'fx': [{'s': 'hp', 'op': 'add', 'v': 50}]}], 'Britons', ours))
        self.assertFalse(effects_build.rules_have_owned_target([{'t': [70], 'fx': [{'s': 'hp', 'op': 'add', 'v': 50}]}], 'Britons', ours))
        self.assertFalse(effects_build.rules_have_owned_target([{'t': [5], 'b': 1, 'fx': [{'s': 'hp', 'op': 'add', 'v': 50}]}], 'Italians', ours))
        self.assertFalse(effects_build.rules_have_owned_target([], 'Italians', ours))
        # 已提交 effects.json 的 rulesUnowned 仅 Huns-289 与 Italians-500
        flagged = [(c, sec, e['tech'], e['idx']) for c, rec in sorted(self.fx['civs'].items()) for sec in ('bonus', 'conditional') for e in rec.get(sec, []) if e.get('rulesUnowned')]
        self.assertEqual(flagged, [('Huns', 'bonus', 289, 0), ('Italians', 'bonus', 500, 3)])

        # (a) rulesUnowned=True 跳过非本国 rules 但保留 eco，且不带 rulesUnowned 对照例判 False
        unowned_e = {'age': 4, 'rulesUnowned': True, 'rules': [{'t': [1901], 'fx': [{'s': 'hp', 'op': 'mul', 'v': 1.9}]}], 'eco': [{'a': 100, 'op': 'mul', 'v': 0.8, 't': [5], 'cls': None, 'unit': 5}]}
        self.assertEqual(effects_build.freshness('Gunpowder Units cost -20%', [unowned_e]), {'ok': True, 'dat': [[20, 25]], 'text': [20.0]})
        self.assertIs(effects_build.freshness('Gunpowder Units cost -20%', [{k: v for k, v in unowned_e.items() if k != 'rulesUnowned'}])['ok'], False)

        # (b) req 跳过与去 req 负例对照；多时代复位后续乘（Incas-2）与恒等抵消（Incas-1 / 纯抵消）
        req_e = {'age': 1, 'req': ['Caravan'], 'rules': [{'t': [17], 'fx': [{'s': 'spd', 'op': 'mul', 'v': 1.0835}]}], 'eco': [{'a': 13, 'op': 'mul', 'v': 1.0835, 't': [17], 'cls': None, 'unit': 17}]}
        self.assertEqual(effects_build.freshness('Bloodlines and Caravan effects +50%', [req_e]), {'ok': None, 'dat': [], 'text': [50.0]})
        self.assertEqual(effects_build.freshness('Bloodlines and Caravan effects +50%', [{**req_e, 'req': []}]), {'ok': False, 'dat': [8], 'text': [50.0]})
        incas_es = [
            {'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 103, 'op': 'mul', 'v': 0.85, 't': [4, 74], 'cls': 0, 'unit': None}]},
            {'age': 2, 'req': [], 'rules': [], 'eco': [{'a': 103, 'op': 'mul', 'v': 1.174, 't': [4, 74], 'cls': 0, 'unit': None}, {'a': 103, 'op': 'mul', 'v': 0.8, 't': [4, 74], 'cls': 0, 'unit': None}]},
            {'age': 3, 'req': [], 'rules': [], 'eco': [{'a': 103, 'op': 'mul', 'v': 1.25, 't': [4, 74], 'cls': 0, 'unit': None}, {'a': 103, 'op': 'mul', 'v': 0.75, 't': [4, 74], 'cls': 0, 'unit': None}]},
            {'age': 4, 'req': [], 'rules': [], 'eco': [{'a': 103, 'op': 'mul', 'v': 1.328, 't': [4, 74], 'cls': 0, 'unit': None}, {'a': 103, 'op': 'mul', 'v': 0.7, 't': [4, 74], 'cls': 0, 'unit': None}]},
        ]
        self.assertEqual(effects_build.freshness('Military Units cost -15/20/25/30% food in Dark/Feudal/Castle/Imperial Age', incas_es), {'ok': True, 'dat': [[15, 18], [20, 25], [25, 34], [30, 44]], 'text': [15.0, 20.0, 25.0, 30.0]})
        cancel_es = [
            {'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 106, 'op': 'mul', 'v': 0.85, 't': [109], 'cls': None, 'unit': 109}]},
            {'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 106, 'op': 'mul', 'v': 0.85, 't': [12, 109], 'cls': 3, 'unit': None}, {'a': 106, 'op': 'mul', 'v': 1.17647, 't': [109], 'cls': None, 'unit': 109}]},
        ]
        self.assertEqual(effects_build.freshness('Buildings cost -15% stone', cancel_es), {'ok': True, 'dat': [[15, 18]], 'text': [15.0]})
        self.assertEqual(effects_build.freshness('Buildings cost -15% stone', [{'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 106, 'op': 'mul', 'v': 0.85, 't': [109], 'cls': 3, 'unit': None}, {'a': 106, 'op': 'mul', 'v': 1.17647, 't': [109], 'cls': None, 'unit': 109}]}]), {'ok': None, 'dat': [], 'text': [15.0]})

        # (c) 拆分子规则按本国拥有目标独立累计（Shu-2 / Wei-1 模式）
        shu_es = [
            {'age': 3, 'req': [], 'rules': [{'t': [36, 1948, 1962], 'fx': [{'s': 'spd', 'op': 'mul', 'v': 1.1}]}], 'eco': []},
            {'age': 4, 'req': [], 'rules': [{'t': [36], 'fx': [{'s': 'spd', 'op': 'mul', 'v': 1.045455}]}, {'t': [1948, 1962], 'fx': [{'s': 'spd', 'op': 'mul', 'v': 1.04545}]}], 'eco': []},
        ]
        self.assertEqual(effects_build.freshness('Siege Weapons and Siege Warships move +10/15% faster in Castle/Imperial Age', shu_es), {'ok': True, 'dat': [[9, 10], [13, 15]], 'text': [10.0, 15.0]})
        wei_es = [
            {'age': 3, 'req': [], 'rules': [{'t': [1944, 1946, 1952], 'fx': [{'s': 'hp', 'op': 'mul', 'v': 1.2}]}], 'eco': []},
            {'age': 4, 'req': [], 'rules': [{'t': [1944, 1946], 'fx': [{'s': 'hp', 'op': 'mul', 'v': 1.08333}]}, {'t': [1952], 'fx': [{'s': 'hp', 'op': 'mul', 'v': 1.098}]}], 'eco': []},
        ]
        self.assertEqual(effects_build.freshness('Hei Guang Cavalry and Xianbei Raider +20/30% HP in Castle/Imperial Age', wei_es), {'ok': False, 'dat': [[17, 20], [23, 30], [24, 32]], 'text': [20.0, 30.0]})

        # (d) ours + civ_en 过滤与空 t 回退 (cls, unit)（Persians / Vikings 模式）+ 不同 tol 去重不短路
        mini_ours = {45: {'id': 45, '_b': 1, 'civs': ['Persians', 'Malay']}, 109: {'id': 109, '_b': 1, 'civs': ['Persians', 'Malay']}, 1189: {'id': 1189, '_b': 1, 'civs': ['Malay']}}
        per_es = [{'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 13, 'op': 'mul', 'v': 1.05, 't': [109], 'cls': None, 'unit': 109}, {'a': 13, 'op': 'mul', 'v': 1.05, 't': [45], 'cls': None, 'unit': 45}, {'a': 13, 'op': 'mul', 'v': 1.9, 't': [1189], 'cls': None, 'unit': 1189}]}]
        self.assertEqual(effects_build.freshness('Town Centers and Docks work +5% faster', per_es, civ_en='Persians', ours=mini_ours), {'ok': True, 'dat': [5], 'text': [5.0]})
        self.assertIs(effects_build.freshness('Town Centers and Docks work +5% faster', per_es)['ok'], False)
        vik_es = [
            {'age': 2, 'req': [], 'rules': [], 'eco': [{'a': 100, 'op': 'mul', 'v': 0.9, 't': [], 'cls': 53, 'unit': None}]},
            {'age': 3, 'req': [], 'rules': [], 'eco': [{'a': 100, 'op': 'mul', 'v': 0.94117, 't': [], 'cls': 53, 'unit': None}]},
            {'age': 4, 'req': [], 'rules': [], 'eco': [{'a': 100, 'op': 'mul', 'v': 0.94117, 't': [], 'cls': 53, 'unit': None}]},
        ]
        self.assertEqual(effects_build.freshness('Warships cost -10/15/20% in Feudal/Castle/Imperial Age', vik_es, civ_en='Vikings', ours=mini_ours), {'ok': True, 'dat': [[10, 11], [15, 18], [20, 25]], 'text': [10.0, 15.0, 20.0]})
        self.assertEqual(effects_build.freshness('Units +2.05 attack and +2.05% faster', [{'age': 1, 'req': [], 'rules': [{'t': [4], 'fx': [{'s': 'rof', 'v': 0.02}, {'s': 'atk', 'v': 2}]}], 'eco': []}]), {'ok': False, 'dat': [2], 'text': [2.05]})

        # (e) 高丽拆句 fail-closed + costPolicy 解析器 fail-closed + cost_discounts 分桶前剔除子形态合成单测
        row = effects_build.REVIEWED_SPLIT_COST_GROUPS[0]
        ship_ids = list(row['units'])
        bon = ['a', 'Ranged Soldiers and Infantry cost -50% wood', 'c', 'Warships cost -20% wood']
        t390 = [{'age': 1, 'req': [], 'rules': [], 'eco': [{'a': 104, 'op': 'mul', 'v': 0.5, 't': [4], 'cls': 0, 'unit': None}, {'a': 104, 'op': 'mul', 'v': 0.8, 't': ship_ids, 'cls': 22, 'unit': None}]}]
        self.assertIs(effects_build.freshness(bon[1], t390, civ_en='Koreans', filed_idx=1, bon_en=bon)['ok'], True)
        for bad_ship in ({'a': 104, 'op': 'mul', 'v': 0.75, 't': ship_ids, 'cls': 22, 'unit': None}, {'a': 105, 'op': 'mul', 'v': 0.8, 't': ship_ids, 'cls': 22, 'unit': None}, {'a': 104, 'op': 'mul', 'v': 0.8, 't': ship_ids[:-1], 'cls': 22, 'unit': None}):
            self.assertIs(effects_build.freshness(bon[1], [{'age': 1, 'req': [], 'rules': [], 'eco': [t390[0]['eco'][0], bad_ship]}], civ_en='Koreans', filed_idx=1, bon_en=bon)['ok'], False)
        for bad_line in ('Warships receive -20% bonus damage', 'Warships cost -20% gold', 'Warships cost -25% wood', 'Warships cost -20% wood in Castle/Imperial Age'):
            self.assertIs(effects_build.freshness(bon[1], t390, civ_en='Koreans', filed_idx=1, bon_en=[bon[0], bon[1], bon[2], bad_line])['ok'], False)
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'costPolicy.ts'
            for bad_src in ('export const OTHER = [];', 'export const REVIEWED_SPLIT_COST_GROUPS = [];'):
                p.write_text(bad_src, encoding='utf-8')
                with self.assertRaises(ValueError):
                    effects_build.load_reviewed_split_cost_groups(p)

        fake_civs = [{'en': 'SynthCiv', 'bonEn': ['Units cost -20% in Castle Age']}]
        mk_out = lambda tids: {'civs': {'SynthCiv': {'bonus': [{'tech': 99991, 'age': 3, 'idx': 0, 'req': [], 'eco': [{'a': 100, 'op': 'mul', 'v': 0.8, 't': tids}], 'rules': []}]}}}
        # 纯子形态必须在分桶前跳过，不得生成空 groups；混合时仅保留主形态并剔除子形态
        self.assertEqual(effects_build.cost_discounts(mk_out([1738, 1740]), fake_civs), {})
        cd_mixed = effects_build.cost_discounts(mk_out([4, 1738, 1740]), fake_civs)
        self.assertEqual(cd_mixed['SynthCiv'][0]['groups'][0]['units'], [4])

        # 全站 freshness 收敛锚点（252 条：136 True / 114 None / 2 False = Gurjaras-2 & Wei-1，含 issue 2022 女真 1009）
        counts, falses = Counter(), []
        for c, rec in sorted(self.fx['civs'].items()):
            for k, fr in sorted(rec['fresh'].items()):
                counts[fr['ok']] += 1
                if fr['ok'] is False:
                    falses.append((c, k))
        self.assertEqual((sum(counts.values()), counts[True], counts[None], counts[False], falses),
                         (252, 136, 114, 2, [('Gurjaras', '2'), ('Wei', '1')]))
        self.assertEqual(json.loads((ROOT / 'data/reports/effects-audit.json').read_text(encoding='utf-8'))['textMismatches'], 2)

        # issue 2022：女真 Tech[1009]（a=119 × 0.5 覆盖 12 个军事大类，不含村民 83 / 僧侣 125），其余文明与普通科技零 a=119 污染
        j_1009 = [b for b in self.fx['civs']['Jurchens']['bonus'] if b['tech'] == 1009]
        self.assertEqual(len(j_1009), 1)
        self.assertEqual((j_1009[0]['idx'], j_1009[0]['linked'], len(j_1009[0]['eco'])), (4, 'manual', 12))
        self.assertEqual({e['cls'] for e in j_1009[0]['eco']}, {0, 6, 12, 13, 22, 35, 36, 44, 47, 51, 54, 55})
        self.assertTrue(all(e['a'] == 119 and e['op'] == 'mul' and e['v'] == 0.5 for e in j_1009[0]['eco']))
        j_targets = {uid for e in j_1009[0]['eco'] for uid in e['t']}
        self.assertTrue({359, 1908, 36, 1911}.issubset(j_targets))
        self.assertFalse(83 in j_targets or 125 in j_targets)
        self.assertEqual([(c, b['tech']) for c, rec in self.fx['civs'].items() if c != 'Jurchens' for b in rec['bonus'] if any(e.get('a') == 119 for e in b['eco'])], [])
        self.assertEqual([k for k, rec in self.fx['techs'].items() if any(e.get('a') == 119 for e in rec['eco'])], [])

    def test_builder_work_rate_villager_buildings_and_no_1265_leak(self):
        # 养鱼场 199 仅渔船建造：脚踏起重机与西班牙建造工规则不得包含 199
        tc_rules = self.fx['techs']['Treadmill Crane']['rules']
        sp_b0 = self.fx['civs']['Spanish']['bonus'][0]
        self.assertEqual(len(tc_rules), 1)
        self.assertEqual(len(tc_rules[0]['t']), 37)
        self.assertNotIn(199, tc_rules[0]['t'])
        self.assertEqual(len(sp_b0['rules']), 1)
        self.assertEqual(len(sp_b0['rules'][0]['t']), 36)
        self.assertNotIn(199, sp_b0['rules'][0]['t'])

        # 罗马 T887 类级建造工：同时导出 37 座村民建筑 bt 乘数与原 eco 条目 [83, 50]
        ro_b0 = self.fx['civs']['Romans']['bonus'][0]
        self.assertEqual(ro_b0['tech'], 887)
        self.assertEqual(len(ro_b0['rules']), 1)
        self.assertEqual(ro_b0['rules'][0]['t'], tc_rules[0]['t'])
        self.assertNotIn(199, ro_b0['rules'][0]['t'])
        self.assertEqual(ro_b0['rules'][0]['fx'], [{'op': 'mul', 's': 'bt', 'v': 0.952381}])
        self.assertEqual(ro_b0['rules'][0]['b'], 1)
        self.assertEqual(sorted(t for e in ro_b0['eco'] if e['a'] == 13 and e['op'] == 'mul' and e['v'] == 1.05 for t in e['t']), [50, 83])

        # 保留西班牙世界奇观 276、吴国团队房屋 70；玛雅养鱼场 199 bt 双边对偶抵消，保留 eco class 21 C=13 与 fresh['1'].ok
        self.assertEqual(self.fx['civs']['Spanish']['bonus'][2]['rules'], [{'t': [276], 'fx': [{'op': 'mul', 's': 'bt', 'v': 0.833331}], 'b': 1}])
        mayans = self.fx['civs']['Mayans']
        self.assertFalse(any(199 in r.get('t', ()) and any(f.get('s') == 'bt' for f in r.get('fx', ())) for e in mayans['bonus'] for r in e.get('rules', ())))
        self.assertTrue(any(x.get('a') == 13 and x.get('op') == 'mul' and x.get('cls') == 21 and x.get('v') == 0.87 for e in mayans['bonus'] for x in e.get('eco', ())))
        self.assertIs(mayans['fresh']['1']['ok'], True)
        self.assertEqual(self.fx['civs']['Wu']['team']['rules'], [{'t': [70], 'fx': [{'op': 'mul', 's': 'bt', 'v': 0.5}], 'b': 1}])
        # 护航日本 T306/422-424、刺网 T65、钓线 T906 及双边抵消纯函数边界
        jp_fish = [e for e in self.fx['civs']['Japanese']['bonus'] if e['tech'] in (306, 422, 423, 424)]
        self.assertEqual(len(jp_fish), 4)
        for e in jp_fish:
            self.assertTrue(any(x.get('a') == 13 and x.get('op') == 'mul' for x in e['eco']))
            self.assertFalse(any(199 in r.get('t', ()) for r in e['rules']))
        for name in ('Gillnets', 'Fishing Lines'):
            self.assertTrue(any(x.get('a') == 13 and x.get('op') == 'mul' for x in self.fx['techs'][name]['eco']))
            self.assertFalse(any(199 in r.get('t', ()) for r in self.fx['techs'][name]['rules']))
        fn = effects_build.fish_trap_dual_cancellations
        self.assertEqual(fn([(5, -1, 21, 13, 0.87), (5, 199, -1, 101, 0.87)], 21, [199]), [(199, 1.149425)])
        self.assertEqual(fn([(15, 13, -1, 13, 0.5), (15, 199, -1, 101, 0.5)], 21, [199]), [(199, 2.0)])
        self.assertEqual(fn([(5, -1, 21, 13, 0.5), (5, -1, 21, 13, 0.8), (5, 199, -1, 101, 0.4)], 21, [199]), [(199, 2.5)])
        for bad in ([(5, -1, 21, 13, 0.87)], [(5, 199, -1, 101, 0.87)], [(5, -1, 21, 13, 0.87), (5, 199, -1, 101, 0.5)],
                    [(4, -1, 21, 13, 0.87), (4, 199, -1, 101, 0.87)], [(5, -1, 21, 13, 0.0), (5, 199, -1, 101, 0.0)]):
            self.assertEqual(fn(bad, 21, [199]), [])

        # Eff 1265（科技 1311-1322）不泄漏到 generic 规则
        generic_techs = {g['tech'] for g in self.fx.get('generic', [])}
        self.assertTrue(generic_techs.isdisjoint(range(1311, 1323)))
        self.assertFalse(any('Vedic' in g.get('name', '') or 'Masonry Researched' in g.get('name', '') for g in self.fx.get('generic', [])))

    def test_civ_projectile_guidance_exact_and_fail_closed(self):
        self.assertEqual(self.fx['civProjectileGuidance'], {'Spanish': {'420': 3.5, '691': 3.5}})
        self.assertEqual(list(self.fx['projectileGuidance'].keys()), ['Arquebus'])

        from projectile_scope import transform_closure

        civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if not dat_path.exists():
            self.skipTest('pinned .dat cache absent')
        parsed = dat_source.parse(dat_path)
        at, ae, ac = parsed['Techs'], parsed['Effects'], parsed['Civs']
        dat_units = ac[1]['Units']
        adat = {effects_build.CIV_DAT.get(c['Name'], c['Name']): i for i, c in enumerate(ac)}
        subforms = effects_build.catalog_subforms(self.units)
        units_and_subforms = self.units + subforms
        unit_forms = transform_closure(dat_units, [u['id'] for u in self.units])
        for sf in subforms:
            unit_forms[sf['id']] = {sf['id']}
        bld_forms = transform_closure(dat_units, [b['id'] for b in self.blds])
        attacking_blds = [b for b in self.blds if effects_build.building_can_attack(b)]
        build_tech_ids = {btid for btid in (parsed.get('BuildTech') or {}).values() if isinstance(btid, int) and btid >= 0}
        fx_triggered_ids = effects_build.fx_triggered_techs(ae)
        run_extract = lambda m_at, m_ae, m_ac: effects_build.build_civ_projectile_guidance(
            civs, adat, m_ac, m_ae, m_at, self.tech_by_id, build_tech_ids, fx_triggered_ids,
            units_and_subforms, attacking_blds, unit_forms, bld_forms, dat_units,
        )
        self.assertEqual(run_extract(at, ae, ac), {'Spanish': {'420': 3.5, '691': 3.5}})

        sp_idx = adat['Spanish']
        sp_tree = ac[sp_idx]['TechTreeID']
        # 负例 1：团队加成出现弹速/追踪命令
        m_ac, m_ae = copy.deepcopy(ac), copy.deepcopy(ae)
        m_ae.append({'Name': 'FakeTeamGuid', 'EffectCommands': [{'Type': 0, 'A': 374, 'B': -1, 'C': 19, 'D': 1.0}]})
        m_ac[sp_idx]['TeamBonusID'] = len(m_ae) - 1
        with self.assertRaises(ValueError):
            run_extract(at, m_ae, m_ac)
        # 负例 2：TechTree 仅追踪无提速（不对称能力）
        m_ae = copy.deepcopy(ae)
        m_ae[sp_tree]['EffectCommands'] = [c for c in m_ae[sp_tree]['EffectCommands'] if not (c['Type'] == 0 and c['A'] == 374 and c['C'] == 5)]
        with self.assertRaises(ValueError):
            run_extract(at, m_ae, ac)
        # 负例 3：TechTree 仅提速无追踪（不对称能力）
        m_ae = copy.deepcopy(ae)
        m_ae[sp_tree]['EffectCommands'] = [c for c in m_ae[sp_tree]['EffectCommands'] if not (c['Type'] == 0 and c['A'] == 374 and c['C'] == 19)]
        with self.assertRaises(ValueError):
            run_extract(at, m_ae, ac)
        # 负例 4：TechTree 命中可攻击建筑弹丸
        m_ae = copy.deepcopy(ae)
        castle_proj = next(p for p in dat_units[82]['Projectiles'] if p >= 0)
        m_ae[sp_tree]['EffectCommands'].extend([
            {'Type': 0, 'A': castle_proj, 'B': -1, 'C': 19, 'D': 1.0},
            {'Type': 0, 'A': castle_proj, 'B': -1, 'C': 5, 'D': float(dat_units[castle_proj]['Speed']) + 2.0},
        ])
        with self.assertRaises(ValueError):
            run_extract(at, m_ae, ac)

    def test_tree_disabled_empty_contract_and_schema(self) -> None:
        src = inspect.getsource(effects_build.main)
        self.assertIn("out['treeDisabled'] = dict(sorted(tree_disabled.items()))", src)
        self.assertNotIn('if tree_disabled:', src)

        effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        empty_case = copy.deepcopy(effects)
        empty_case['treeDisabled'] = {}
        missing_case = copy.deepcopy(effects)
        missing_case.pop('treeDisabled', None)

        script = (
            "import { validateDocument } from './scripts/content-schema.mjs';"
            "const payload = JSON.parse(await new Promise((res, rej) => {"
            "  let buf = ''; process.stdin.setEncoding('utf8');"
            "  process.stdin.on('data', (c) => { buf += c; });"
            "  process.stdin.on('end', () => res(buf));"
            "  process.stdin.on('error', rej);"
            "}));"
            "const out = payload.map((doc) => validateDocument('data/game/effects.json', doc));"
            "console.log(JSON.stringify(out));"
        )
        proc = subprocess.run(
            ['node', '--input-type=module', '-e', script],
            input=json.dumps([empty_case, missing_case]),
            text=True,
            capture_output=True,
            cwd=ROOT,
            check=True,
        )
        empty_res, missing_res = json.loads(proc.stdout)
        self.assertTrue(empty_res['valid'], empty_res)
        self.assertEqual(empty_res['problems'], [])
        self.assertFalse(missing_res['valid'], missing_res)
        self.assertTrue(
            any("must have required property 'treeDisabled'" in p['message'] for p in missing_res['problems']),
            missing_res['problems'],
        )

    def test_tree_enabled_empty_contract_and_schema(self) -> None:
        src = inspect.getsource(effects_build.main)
        self.assertIn("out['treeEnabled'] = dict(sorted(tree_enabled.items()))", src)
        self.assertNotIn('if tree_enabled:', src)

        effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        self.assertEqual(
            effects['treeEnabled'],
            {'Gurjaras': [321], 'Malay': [15], 'Mapuche': [252], 'Shu': [441]},
        )
        for ids in effects['treeEnabled'].values():
            self.assertNotIn(408, ids)
            self.assertNotIn(1452, ids)

        empty_case = copy.deepcopy(effects)
        empty_case['treeEnabled'] = {}
        missing_case = copy.deepcopy(effects)
        missing_case.pop('treeEnabled', None)

        script = (
            "import { validateDocument } from './scripts/content-schema.mjs';"
            "const payload = JSON.parse(await new Promise((res, rej) => {"
            "  let buf = ''; process.stdin.setEncoding('utf8');"
            "  process.stdin.on('data', (c) => { buf += c; });"
            "  process.stdin.on('end', () => res(buf));"
            "  process.stdin.on('error', rej);"
            "}));"
            "const out = payload.map((doc) => validateDocument('data/game/effects.json', doc));"
            "console.log(JSON.stringify(out));"
        )
        proc = subprocess.run(
            ['node', '--input-type=module', '-e', script],
            input=json.dumps([empty_case, missing_case]),
            text=True,
            capture_output=True,
            cwd=ROOT,
            check=True,
        )
        empty_res, missing_res = json.loads(proc.stdout)
        self.assertTrue(empty_res['valid'], empty_res)
        self.assertEqual(empty_res['problems'], [])
        self.assertFalse(missing_res['valid'], missing_res)
        self.assertTrue(
            any("must have required property 'treeEnabled'" in p['message'] for p in missing_res['problems']),
            missing_res['problems'],
        )


if __name__ == '__main__':
    unittest.main()
