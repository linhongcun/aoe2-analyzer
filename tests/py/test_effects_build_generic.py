"""effects_build 通用/隐藏/时代/条件/不可达科技导出与已提交 effects.json 校验（归并 age_auto1324 / req_markers1583 / dead_tech1408 / relic_cond1383）。"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import data_diff  # noqa: E402
import dat_source  # noqa: E402
import effects_build  # noqa: E402
from effects_build import (  # noqa: E402
    CIV_DAT,
    _collect_generic_req_markers,
    age_alias_techs,
    build_generic_entries,
    building_activation_markers,
    fx_triggered_techs,
    global_disabled_techs,
    is_unreachable_tech,
    regional_unit_unlocks,
)


def _tech(civ=-1, loc=-1, eid=-1, req=(), need=0, name='T', cost=()):
    padded = list(req) + [-1] * max(0, 6 - len(req))
    rec = {'Name': name, 'Civ': civ, 'ResearchLocation': loc, 'EffectID': eid, 'RequiredTechs': padded[:6], 'RequiredTechCount': need}
    if cost:
        rec['Cost'] = list(cost)
    return rec


def _cmd(tp, a=-1, b=-1, c=-1, d=0.0):
    return {'Type': tp, 'A': a, 'B': b, 'C': c, 'D': float(d)}


def _a_cmds(ae):
    return lambda eid: [(c['Type'], c['A'], c['B'], c['C'], c['D']) for c in ae[eid]['EffectCommands']] if eid is not None and 0 <= eid < len(ae) else []


class EffectsBuildGenericTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.by_tech = {g['tech']: g for g in cls.fx['generic']}

    def test_global_disabled_regional_unlocks_and_age_auto_entries(self):
        at = [_tech(name=f'T{i}') for i in range(500)]
        ae = [{'EffectCommands': []} for _ in range(500)]
        ac = [{'Name': 'Gaia', 'TechTreeID': -1}, {'Name': 'Aztecs', 'TechTreeID': 10}, {'Name': 'Mayan', 'TechTreeID': 11}, {'Name': 'Franks', 'TechTreeID': 12}, {'Name': 'Athenians', 'TechTreeID': 13}]
        at[79] = _tech(eid=79, name='Disable Regionals')
        ae[79] = {'EffectCommands': [_cmd(102, d=t) for t in (433, 434, 435, 436, 437)]}
        # 非开局禁用科技不得进入 global_disabled_techs
        for tid, kwargs, target in (
            (80, dict(req=[101], need=1), 440), (81, dict(loc=12), 441),
            (82, dict(civ=1), 442), (83, dict(need=1), 443),
        ):
            at[tid] = _tech(eid=tid, **kwargs)
            ae[tid] = {'EffectCommands': [_cmd(102, d=target)]}
        ae[10] = {'EffectCommands': [_cmd(8, a=433, b=12, d=1), _cmd(8, a=434, b=12, d=1)]}
        ae[11] = {'EffectCommands': [_cmd(8, a=433, b=12, d=1), _cmd(8, a=436, b=12, d=1)]}
        ae[12] = {'EffectCommands': [_cmd(8, a=437, b=12, d=1)]}
        ae[13] = {'EffectCommands': [_cmd(8, a=435, b=12, d=1)]}
        for tid, req, unit_id in ((433, [101], 751), (434, [101], 1665), (435, [101], 751), (436, [102], 751), (437, [101], 751)):
            at[tid] = _tech(eid=tid, req=req, need=1)
            ae[tid] = {'EffectCommands': [_cmd(2, a=unit_id, b=1)]}
        at[101] = _tech(loc=109, eid=101, name='Feudal Age')
        ae[101] = {'EffectCommands': [_cmd(4, a=1665, c=0, d=250), _cmd(4, a=1665, c=102, d=1)]}
        at[102] = _tech(loc=109, eid=102, name='Feudal Age')
        ae[102] = {'EffectCommands': [_cmd(4, a=448, c=1, d=2), _cmd(4, a=1665, c=0, d=500)]}
        at[103] = _tech(loc=109, eid=103, name='Imperial Age')
        ae[103] = {'EffectCommands': [_cmd(4, a=448, c=1, d=2)]}
        # 387/388 合法；389-393 均应被守卫拒绝
        for tid, req, need, cmd in (
            (387, [102, 433], 2, _cmd(5, a=751, c=101, d=0.76)),
            (388, [433], 1, _cmd(4, a=751, c=1, d=1)),
            (389, [102, 433, 436], 2, _cmd(4, a=751, c=1, d=1)),  # OR
            (390, [102, 433, 499], 2, _cmd(4, a=751, c=1, d=1)),  # unknown req
            (391, [102, 433], 2, _cmd(4, a=753, c=1, d=1)),       # out of subset
            (392, [102, 433], 2, _cmd(4, a=1665, c=0, d=100)),    # building rule
            (393, [433, 437], 2, _cmd(4, a=751, c=1, d=1)),       # empty civ intersection
        ):
            at[tid] = _tech(eid=tid, req=req, need=need)
            ae[tid] = {'EffectCommands': [cmd]}

        ours = {448: {'id': 448}, 751: {'id': 751}, 753: {'id': 753}, 1665: {'id': 1665, '_b': 1}}
        tech_by_id = {101: {'id': 101, 'en': 'Feudal Age'}, 102: {'id': 102, 'en': 'Castle Age'}, 103: {'id': 103, 'en': 'Imperial Age'}}
        adat = {'Aztecs': 1, 'Mayans': 2, 'Franks': 3, 'Athenians': 4}
        self.assertEqual(global_disabled_techs(at, ae), {433, 434, 435, 436, 437})
        unlocks = regional_unit_unlocks(at, ae, ac, ours, adat, ['Aztecs', 'Mayans', 'Franks'])
        self.assertEqual(set(unlocks), {433, 436, 437})
        self.assertEqual(unlocks[433], {'civs': ['Aztecs', 'Mayans'], 'units': frozenset({751}), 'age': 2})

        def compile_cmds(cmds):
            rules, eco = [], []
            for t, a, _b, attr, d in cmds:
                if t not in (0, 4, 5) or a not in ours:
                    continue
                if attr == 102:
                    eco.append({'a': 102, 'op': 'add', 'v': int(d), 't': [a], 'cls': None, 'unit': a})
                    continue
                fx = {1: {'s': 'los', 'v': int(d)}, 0: {'s': 'hp', 'v': int(d)}, 101: {'op': 'mul', 's': 'bt', 'v': d}}.get(attr)
                if fx:
                    rules.append({**({'b': 1} if ours[a].get('_b') else {}), 't': [a], 'fx': [fx]})
            return rules, eco

        by_t = {e['tech']: e for e in build_generic_entries(at, ae, ac, ours, tech_by_id, adat, ['Aztecs', 'Mayans', 'Franks'], _a_cmds(ae), compile_cmds)}
        self.assertNotIn('eco', by_t[101])
        self.assertEqual((by_t[102]['name'], by_t[102]['age'], len(by_t[102]['rules'])), ('Castle Age', 3, 2))
        self.assertEqual((by_t[387]['civs'], by_t[387]['age'], by_t[388]['age']), (['Aztecs', 'Mayans'], 3, 2))
        for rejected in (389, 390, 391, 392, 393):
            self.assertNotIn(rejected, by_t)

    def test_age_aliases_building_markers_and_req_markers_guards(self):
        at = [_tech(name=f'T{i}') for i in range(1500)]
        ae = [{'EffectCommands': []} for _ in range(1500)]
        ac = [{'Name': 'Gaia', 'TechTreeID': -1}, {'Name': 'Armenians', 'TechTreeID': 10}, {'Name': 'Georgians', 'TechTreeID': 11}, {'Name': 'Mapuche', 'TechTreeID': 12}, {'Name': 'Sicilians', 'TechTreeID': 13}, {'Name': 'Britons', 'TechTreeID': 14}]
        at[79] = _tech(eid=79)
        ae[79] = {'EffectCommands': [_cmd(102, d=t) for t in (1353, 935, 953, 811, 623)]}
        ae[12] = {'EffectCommands': [_cmd(8, a=1353, b=12, d=1)]}
        # 时代别名正反例
        at[115] = _tech(req=[103], need=1, name='Dupl. Imperial Age')
        at[134] = _tech(req=[101], need=2, name='Unreachable Age Two')
        at[427] = _tech(req=[102], need=1, name='Genitour')
        at[606] = _tech(req=[103], need=1, name='Imperial Age Costed', cost=[[0, 1, 1]])
        # 建筑激活标记正反例（Type=3 替换 & Type=2 启用）
        for tid, civ, req, need, cmds, cost in (
            (930, 2, [], 0, [_cmd(3, a=104, b=1806)], ()),
            (941, 1, [], 0, [_cmd(3, a=104, b=1806)], ()),
            (940, 1, [], 0, [_cmd(3, a=104, b=1806), _cmd(3, a=104, b=1807)], ()),
            (948, 1, [], 0, [_cmd(3, a=104, b=1806)], ()),
            (1353, -1, [104], 1, [_cmd(2, a=2556, b=1)], ()),
            (775, 4, [104], 1, [_cmd(2, a=1665, b=1)], ()),
            (776, 4, [104], 1, [_cmd(2, a=1665, b=1)], ()),
            # 拒绝项
            (935, 1, [], 0, [_cmd(3, a=104, b=1806)], ()),                       # globally disabled
            (936, 1, [], 0, [_cmd(3, a=104, b=1806)], [[7, 1, 1]]),              # costed
            (937, 1, [999], 2, [_cmd(3, a=104, b=1806)], ()),                    # unreachable
            (938, 5, [], 0, [_cmd(3, a=104, b=1806)], ()),                       # unowned
            (939, 1, [], 0, [_cmd(3, a=104, b=1806), _cmd(4, a=1806, c=0, d=10)], ()),  # mixed
            (811, 4, [104], 1, [_cmd(2, a=1665, b=1)], ()),                      # disabled Type=2
            (814, 4, [608], 1, [_cmd(2, a=1665, b=1)], ()),                      # research req
            (815, 4, [101, 102], 1, [_cmd(2, a=1665, b=1)], ()),                 # OR age req
            (818, 4, [104], 1, [_cmd(2, a=448, b=1)], ()),                       # unit target
            (819, 4, [104], 1, [_cmd(2, a=1665, b=0)], ()),                      # B != 1
        ):
            at[tid] = _tech(civ=civ, eid=tid, req=req, need=need, cost=cost)
            ae[tid] = {'EffectCommands': cmds}

        ours = {
            79: {'id': 79, '_b': 1, 'civs': ['Britons']}, 104: {'id': 104, '_b': 1, 'civs': ['Britons']},
            448: {'id': 448, 'civs': ['Sicilians', 'Britons']}, 1665: {'id': 1665, '_b': 1, 'civs': ['Sicilians']},
            1806: {'id': 1806, '_b': 1, 'civs': ['Armenians', 'Georgians']},
            1807: {'id': 1807, '_b': 1, 'civs': ['Armenians']}, 2556: {'id': 2556, '_b': 1, 'civs': ['Mapuche']},
        }
        tech_by_id = {101: {'id': 101, 'en': 'Feudal Age'}, 102: {'id': 102, 'en': 'Castle Age'}, 103: {'id': 103, 'en': 'Imperial Age'},
                      140: {'id': 140, 'en': 'Guard Tower'}, 199: {'id': 199, 'en': 'Fletching'}, 322: {'id': 322, 'en': 'Murder Holes'}, 608: {'id': 608, 'en': 'Arrowslits'}}
        adat = {'Armenians': 1, 'Georgians': 2, 'Mapuche': 3, 'Sicilians': 4, 'Britons': 5}
        civs = list(adat)
        disabled = global_disabled_techs(at, ae)
        self.assertEqual(age_alias_techs(at, tech_by_id, disabled=disabled), {115: 4})
        markers = building_activation_markers(at, ae, ac, ours, tech_by_id, adat, civs, disabled=disabled)
        self.assertEqual(set(markers), {775, 776, 930, 940, 941, 948, 1353})

        # 条件建筑隐藏科技 & reqMarkers 正反例
        for tid, req, need, cmds, cost in (
            (942, [115, 930, 941], 2, [_cmd(4, a=104, c=0, d=10), _cmd(4, a=1806, c=0, d=10)], ()),
            (947, [322, 930, 941], 2, [_cmd(4, a=1806, c=20, d=-1)], ()),
            (949, [322, 940], 2, [_cmd(4, a=1806, c=20, d=-1), _cmd(4, a=1807, c=20, d=-1)], ()),
            (950, [199, 941, 948], 2, [_cmd(4, a=1806, c=12, d=1)], ()),
            (951, [199, 930, 940], 2, [_cmd(4, a=1806, c=12, d=1)], ()),
            (610, [608, 140, 775], 2, [_cmd(4, a=79, c=9, d=769), _cmd(4, a=1665, c=9, d=769)], ()),
            (620, [608, 140, 775, 776], 2, [_cmd(4, a=1665, c=9, d=769)], ()),
            (621, [103, 608, 775], 2, [_cmd(4, a=1665, c=9, d=769)], ()),
            (622, [608, 140, 775], 2, [_cmd(4, a=79, c=9, d=769)], ()),
            (624, [608, 140, 775], 2, [_cmd(4, a=1665, c=9, d=769)], [[0, 50, 1]]),
            (625, [608, 140, 775], 2, [_cmd(4, a=1665, c=9, d=769), _cmd(4, a=448, c=9, d=769)], ()),
        ):
            at[tid] = _tech(eid=tid, req=req, need=need, cost=cost)
            ae[tid] = {'EffectCommands': cmds}

        def compile_cmds(cmds):
            rules = []
            for tp, a, _b, attr, d in cmds:
                if tp != 4 or a not in ours:
                    continue
                stat = {0: 'hp', 9: 'atk', 12: 'rng', 20: 'minr'}.get(attr)
                if stat:
                    rules.append({**({'b': 1} if ours[a].get('_b') else {}), 't': [a], 'fx': [{'s': stat, 'v': int(d)}]})
            return rules, []

        tech_rules = {'Murder Holes': {'rules': [{'t': [104, 1806], 'fx': [{'op': 'set', 's': 'minr', 'v': 0}], 'b': 1}]}}
        by_t = {e['tech']: e for e in build_generic_entries(at, ae, ac, ours, tech_by_id, adat, civs, _a_cmds(ae), compile_cmds, tech_rules_by_en=tech_rules)}
        self.assertEqual((by_t[942]['age'], by_t[942]['civs'], by_t[942]['rules']), (4, ['Armenians', 'Georgians'], [{'b': 1, 't': [1806], 'fx': [{'s': 'hp', 'v': 10}]}]))
        self.assertEqual(by_t[949]['rules'], [{'b': 1, 't': [1807], 'fx': [{'s': 'minr', 'v': -1}]}])
        for rejected in (947, 950, 951):
            self.assertNotIn(rejected, by_t)
        self.assertEqual(by_t[610]['reqMarkers'], [{'tech': 775, 'civs': ['Sicilians'], 'buildings': [1665], 'age': 1}])
        for tid in (620, 621, 622, 624, 625):
            self.assertNotIn('reqMarkers', by_t[tid])
        # 非笛卡尔跨文明归属负例 fail-closed
        self.assertEqual(_collect_generic_req_markers(
            tid=630, tech=_tech(eid=630, req=[608, 140, 888], need=2), ages=[], mine=['Arrowslits', 'Guard Tower'],
            other=[888], need=2, rules=[{'t': [901, 902], 'fx': [{'s': 'atk', 'v': 1}], 'b': 1}],
            ours={901: {'id': 901, '_b': 1, 'civs': ['Sicilians']}, 902: {'id': 902, '_b': 1, 'civs': ['Britons']}},
            bld_markers={888: {'civs': ['Sicilians', 'Britons'], 'buildings': frozenset({901, 902}), 'age': 1}}, disabled=set(),
        ), [])

    def test_unreachable_techs_and_relic_conditional_guards(self):
        ae = [
            {'EffectCommands': [_cmd(8, a=433, b=12, d=1)]}, {'EffectCommands': [_cmd(18, a=707, b=12, c=26, d=3)]},
            {'EffectCommands': [_cmd(8, a=396, b=0, d=1)]}, {'EffectCommands': [_cmd(8, a=396, b=12, d=0)]},
            {'EffectCommands': [_cmd(18, a=396, b=12, d=2)]}, {'EffectCommands': [_cmd(102, d=396)]},
        ]
        self.assertEqual(fx_triggered_techs(ae), {433, 707})
        t396 = {'RequiredTechs': [-1] * 6, 'RequiredTechCount': 1}
        self.assertTrue(is_unreachable_tech(396, t396))
        self.assertTrue(is_unreachable_tech(598, {'RequiredTechs': [102, 266, -1, -1, -1, -1], 'RequiredTechCount': 5}))
        self.assertFalse(is_unreachable_tech(226, {'RequiredTechs': [-1] * 6, 'RequiredTechCount': 0}))
        self.assertFalse(is_unreachable_tech(957, t396, build_tech_ids={957}))
        self.assertFalse(is_unreachable_tech(707, t396, fx_triggered_ids={707}))
        # 圣物条件与 fail-closed 年龄推导 + data_diff
        self.assertEqual(effects_build.tech_resource_costs({'Cost': [[-1, 5, 1], [7, 0, 1], [7, 2, 0]]}), [])
        self.assertEqual(effects_build.relic_condition([[7, 2, 1]]), {'kind': 'relics', 'min': 2})
        for bad_rc in ([[0, 1, 1]], [[7, 1, 1], [0, 100, 1]], [[7, 0, 1]]):
            self.assertIsNone(effects_build.relic_condition(bad_rc))
        at = [{'Name': f'T{i}', 'RequiredTechs': []} for i in range(105)]
        for idx, req in ((2, [1]), (3, [2]), (4, [5]), (5, [4]), (6, [101])):
            at[idx]['RequiredTechs'] = req
        blds = {104: {'id': 104, 'age': 3, 'civs': ['Lithuanians']}}
        self.assertEqual(effects_build.conditional_age_req(at, {1: [104]}, blds, {}, 3, 'Lithuanians'), (3, []))
        for tid, civ in ((3, 'Franks'), (4, 'Lithuanians'), (6, 'Lithuanians')):
            with self.assertRaises(ValueError):
                effects_build.conditional_age_req(at, {1: [104]}, blds, {}, tid, civ)
        # data_diff 检测 conditional 新增/修改/删除
        civ_list = [{'en': 'Lithuanians', 'zh': '立陶宛', 'bonEn': ['a', 'b', 'Relics +1 atk'], 'tbEn': 't'}]
        e1 = {'tech': 699, 'name': 'Relic +1', 'age': 3, 'req': [], 'combat': True, 'rules': [{'t': [569], 'fx': [{'s': 'atk', 'v': 1}]}], 'eco': [], 'idx': 2, 'linked': 'auto', 'condition': {'kind': 'relics', 'min': 1}}
        base, fx1, fx2 = ({'civs': {'Lithuanians': {'bonus': [], 'team': {}}}}, {'civs': {'Lithuanians': {'bonus': [], 'conditional': [e1], 'team': {}}}}, {'civs': {'Lithuanians': {'bonus': [], 'conditional': [{**e1, 'condition': {'kind': 'relics', 'min': 2}}], 'team': {}}}})
        self.assertEqual([x['kind'] for x in data_diff.diff({'civs': civ_list, 'effects': base}, {'civs': civ_list, 'effects': fx1})['civBonuses']], ['datBonusAdded'])
        self.assertEqual([x['kind'] for x in data_diff.diff({'civs': civ_list, 'effects': fx1}, {'civs': civ_list, 'effects': fx2})['civBonuses']], ['datBonusChanged'])
        self.assertEqual([x['kind'] for x in data_diff.diff({'civs': civ_list, 'effects': fx1}, {'civs': civ_list, 'effects': base})['civBonuses']], ['datBonusRemoved'])

    def test_committed_effects_json_and_pinned_dat_invariants(self):
        generic = self.fx['generic']
        self.assertEqual((len(generic), [g['tech'] for g in generic]), (24, sorted(g['tech'] for g in generic)))
        self.assertFalse(any('eco' in g for g in generic))
        # 101/102/103 建筑限定 5 座目录建筑 & 387 仅 Aztecs/Mayans 无建筑规则
        self.assertEqual(sorted({bid for tid in (101, 102, 103) for r in self.by_tech[tid]['rules'] if r.get('b') for bid in r['t']}), [49, 79, 598, 1189, 1665])
        self.assertEqual((self.by_tech[387]['civs'], any(r.get('b') for r in self.by_tech[387]['rules'])), (['Aztecs', 'Mayans'], False))
        # 条件建筑隐藏科技 931/942-946/1356 存在，947/1354/1355 不存在，仅 610/611 含 reqMarkers
        for tid in (931, 942, 943, 944, 945, 946, 1356):
            self.assertIn(tid, self.by_tech)
            self.assertFalse(any(104 in r['t'] for r in self.by_tech[tid]['rules']))
        for excluded in (947, 1353, 1354, 1355):
            self.assertNotIn(excluded, self.by_tech)
        with_markers = {g['tech']: g['reqMarkers'] for g in generic if 'reqMarkers' in g}
        self.assertEqual(with_markers, {t: [{'tech': 775, 'civs': ['Sicilians'], 'buildings': [1665], 'age': 1}] for t in (610, 611)})
        # 立陶宛圣物条件
        lt = self.fx['civs']['Lithuanians']
        self.assertEqual([e['tech'] for e in lt['conditional']], [699, 700, 701, 702])
        self.assertEqual([c for c, r in self.fx['civs'].items() if c != 'Lithuanians' and 'conditional' in r], [])
        # 固定 .dat 交叉校验（死科技零泄漏 + 10 个建筑激活标记）
        a = dat_source.load()
        at, ae, ac = a['Techs'], a['Effects'], a['Civs']
        bt_ids = {v for v in (a.get('BuildTech') or {}).values() if isinstance(v, int) and v >= 0}
        fx_ids = fx_triggered_techs(ae)
        self.assertEqual(a['BuildTech'].get('1118'), 957)
        self.assertNotIn(396, {e['tech'] for e in self.fx['civs']['Chinese']['bonus']})
        for civ_en, rec in self.fx['civs'].items():
            for sec in ('bonus', 'conditional'):
                for e in rec.get(sec, []):
                    if e['tech'] >= 0:
                        self.assertFalse(is_unreachable_tech(e['tech'], at[e['tech']], bt_ids, fx_ids), f'{civ_en}.{sec}.{e["tech"]}')
        ours = {u['id']: u for u in json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))}
        ours.update({b['id']: dict(b, _b=1) for b in json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))})
        tech_by_id = {t['id']: t for t in json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))}
        civs = [c['en'] for c in json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))]
        adat = {CIV_DAT.get(c['Name'], c['Name']): i for i, c in enumerate(ac)}
        markers = building_activation_markers(at, ae, ac, ours, tech_by_id, adat, civs, disabled=global_disabled_techs(at, ae), build_tech_ids=bt_ids, fx_triggered_ids=fx_ids)
        self.assertEqual(set(markers), {354, 518, 552, 570, 695, 775, 930, 941, 1008, 1353})
        self.assertEqual([j for j, tt in enumerate(at) if 775 in tt['RequiredTechs']], [610, 611])


if __name__ == '__main__':
    unittest.main()
