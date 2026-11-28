"""Issue 1583：通用组合隐藏科技（610/611）建筑激活标记（Tech 775）识别、导出防泄漏与防双算 Python 单测。"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import dat_source  # noqa: E402
from effects_build import (  # noqa: E402
    _collect_generic_req_markers,
    build_generic_entries,
    building_activation_markers,
    global_disabled_techs,
)


def _tech(civ=-1, loc=-1, eid=-1, req=(), need=0, name='', cost=()):
    padded = list(req) + [-1] * max(0, 6 - len(req))
    rec = {
        'Name': name,
        'Civ': civ,
        'ResearchLocation': loc,
        'EffectID': eid,
        'RequiredTechs': padded[:6],
        'RequiredTechCount': need,
    }
    if cost:
        rec['Cost'] = list(cost)
    return rec


def _cmd(tp, a=-1, b=-1, c=-1, d=0.0):
    return {'Type': tp, 'A': a, 'B': b, 'C': c, 'D': float(d)}


class TestEffectsReqMarkers1583(unittest.TestCase):
    def test_building_activation_markers_civ_type2_positive_and_negative_cases(self):
        AT = [_tech(name=f'T{i}') for i in range(1100)]
        AE = [{'EffectCommands': []} for _ in range(1100)]
        AC = [
            {'Name': 'Gaia', 'TechTreeID': -1},
            {'Name': 'Sicilians', 'TechTreeID': 10},
            {'Name': 'Khitans', 'TechTreeID': 11},
            {'Name': 'Turks', 'TechTreeID': 12},
            {'Name': 'Britons', 'TechTreeID': 13},
        ]
        # 全局开局禁用 79：禁用 811（被全局禁用的 Civ>0 Type=2 反例）
        AT[79] = _tech(civ=-1, loc=-1, eid=79, req=[], need=0, name='Disable')
        AE[79] = {'EffectCommands': [_cmd(102, d=811.0)]}

        # 合法正例：
        # 775 西西里黑暗时代启用城楼 1665（req=[104], need=1 -> age=1）
        AT[775] = _tech(civ=1, loc=-1, eid=775, req=[104], need=1, name='C-Bonus, Enable Donjon')
        AE[775] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 1008 契丹无前置启用牧场 1889（req=[], need=0 -> age=1）
        AT[1008] = _tech(civ=2, loc=-1, eid=1008, req=[], need=0, name='C-Bonus, Pastures')
        AE[1008] = {'EffectCommands': [_cmd(2, a=1889, b=1)]}
        # 354 土耳其城堡时代启用城堡 82（req=[102], need=1 -> age=3）
        AT[354] = _tech(civ=3, loc=-1, eid=354, req=[102], need=1, name='Turk Castle')
        AE[354] = {'EffectCommands': [_cmd(2, a=82, b=1)]}

        # 负例：
        # 811 被全局禁用
        AT[811] = _tech(civ=1, loc=-1, eid=811, req=[104], need=1, name='Disabled Civ Enable')
        AE[811] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 812 带资源费用
        AT[812] = _tech(civ=1, loc=-1, eid=812, req=[104], need=1, name='Costed Civ Enable', cost=[[0, 10, 1]])
        AE[812] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 813 不可达（need=2 > len(req)=1）
        AT[813] = _tech(civ=1, loc=-1, eid=813, req=[104], need=2, name='Unreachable Civ Enable')
        AE[813] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 814 含非时代研究科技前置（608）
        AT[814] = _tech(civ=1, loc=-1, eid=814, req=[608], need=1, name='Research Req Civ Enable')
        AE[814] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 815 OR 语义（len(rq)=2 != need=1）
        AT[815] = _tech(civ=1, loc=-1, eid=815, req=[101, 102], need=1, name='Or Age Req Civ Enable')
        AE[815] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 816 该文明不拥有目标建筑（不列颠无 1665）
        AT[816] = _tech(civ=4, loc=-1, eid=816, req=[104], need=1, name='Unowned Bld Civ Enable')
        AE[816] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        # 817 混合命令（Type=2 + Type=4）
        AT[817] = _tech(civ=1, loc=-1, eid=817, req=[104], need=1, name='Mixed Cmds Civ Enable')
        AE[817] = {'EffectCommands': [_cmd(2, a=1665, b=1), _cmd(4, a=1665, c=0, d=10.0)]}
        # 818 目标为非建筑单位（448）
        AT[818] = _tech(civ=1, loc=-1, eid=818, req=[104], need=1, name='Unit Target Civ Enable')
        AE[818] = {'EffectCommands': [_cmd(2, a=448, b=1)]}
        # 819 B != 1（禁用建筑 B=0）
        AT[819] = _tech(civ=1, loc=-1, eid=819, req=[104], need=1, name='Disable Bld Cmd')
        AE[819] = {'EffectCommands': [_cmd(2, a=1665, b=0)]}

        ours = {
            82: {'id': 82, 'en': 'Castle', '_b': 1, 'civs': ['Turks', 'Britons']},
            448: {'id': 448, 'en': 'Scout Cavalry', 'civs': ['Sicilians']},
            1665: {'id': 1665, 'en': 'Donjon', '_b': 1, 'civs': ['Sicilians']},
            1889: {'id': 1889, 'en': 'Pasture', '_b': 1, 'civs': ['Khitans']},
        }
        tech_by_id = {608: {'id': 608, 'en': 'Arrowslits'}}
        adat = {'Sicilians': 1, 'Khitans': 2, 'Turks': 3, 'Britons': 4}
        catalog_civ_ens = ['Sicilians', 'Khitans', 'Turks', 'Britons']

        disabled = global_disabled_techs(AT, AE)
        markers = building_activation_markers(AT, AE, AC, ours, tech_by_id, adat, catalog_civ_ens, disabled=disabled)
        self.assertEqual(set(markers.keys()), {354, 775, 1008})
        self.assertEqual(markers[775], {'civs': ['Sicilians'], 'buildings': frozenset({1665}), 'age': 1})
        self.assertEqual(markers[1008], {'civs': ['Khitans'], 'buildings': frozenset({1889}), 'age': 1})
        self.assertEqual(markers[354], {'civs': ['Turks'], 'buildings': frozenset({82}), 'age': 3})
        for rejected in range(811, 820):
            self.assertNotIn(rejected, markers)

    def test_build_generic_entries_req_markers_export_and_fail_closed_guards(self):
        AT = [_tech(name=f'T{i}') for i in range(1100)]
        AE = [{'EffectCommands': []} for _ in range(1100)]
        AC = [
            {'Name': 'Gaia', 'TechTreeID': -1},
            {'Name': 'Sicilians', 'TechTreeID': 10},
            {'Name': 'Britons', 'TechTreeID': 11},
            {'Name': 'Khitans', 'TechTreeID': 12},
        ]
        # 全局禁用 623（验证被禁用的组合科技不附 reqMarkers）
        AT[79] = _tech(civ=-1, loc=-1, eid=79, req=[], need=0, name='Disable')
        AE[79] = {'EffectCommands': [_cmd(102, d=623.0)]}

        # 合法标记：775（西西里 1665）、776（西西里 1665 第二个标记用于双标记 cnt>=need 负例）、1008（契丹 1889，无引用不外泄）
        AT[775] = _tech(civ=1, loc=-1, eid=775, req=[104], need=1, name='C-Bonus, Enable Donjon')
        AE[775] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        AT[776] = _tech(civ=1, loc=-1, eid=776, req=[104], need=1, name='Second Donjon Marker')
        AE[776] = {'EffectCommands': [_cmd(2, a=1665, b=1)]}
        AT[1008] = _tech(civ=3, loc=-1, eid=1008, req=[], need=0, name='C-Bonus, Pastures')
        AE[1008] = {'EffectCommands': [_cmd(2, a=1889, b=1)]}

        # 610 / 611 正例：Req=[608, 140/63, 775], Need=2，命中 [79, 234, 235, 1665]
        AT[610] = _tech(civ=-1, loc=-1, eid=610, req=[608, 140, 775], need=2, name='Arrowslits (Guard tower)')
        AE[610] = {'EffectCommands': [_cmd(4, a=bid, c=9, d=769.0) for bid in (79, 234, 235, 1665)]}
        AT[611] = _tech(civ=-1, loc=-1, eid=611, req=[608, 63, 775], need=2, name='Arrowslits (Keep)')
        AE[611] = {'EffectCommands': [_cmd(4, a=bid, c=9, d=769.0) for bid in (79, 234, 235, 1665)]}

        # 负例 620：同 (Sicilians, 1665) 命中 2 个标记 775+776，cnt=2 >= need=2，拒绝附 reqMarkers
        AT[620] = _tech(civ=-1, loc=-1, eid=620, req=[608, 140, 775, 776], need=2, name='Reject Self-Trigger Markers')
        AE[620] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0)]}
        # 负例 621：含时代前置 103，拒绝附 reqMarkers
        AT[621] = _tech(civ=-1, loc=-1, eid=621, req=[103, 608, 775], need=2, name='Reject Age Req')
        AE[621] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0)]}
        # 负例 622：目标不含 1665（仅 79），交集为空不附 reqMarkers
        AT[622] = _tech(civ=-1, loc=-1, eid=622, req=[608, 140, 775], need=2, name='Reject Disjoint Target')
        AE[622] = {'EffectCommands': [_cmd(4, a=79, c=9, d=769.0)]}
        # 负例 623：被全局禁用，不附 reqMarkers
        AT[623] = _tech(civ=-1, loc=-1, eid=623, req=[608, 140, 775], need=2, name='Reject Disabled Combo')
        AE[623] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0)]}
        # 负例 624：带费用，不附 reqMarkers
        AT[624] = _tech(civ=-1, loc=-1, eid=624, req=[608, 140, 775], need=2, name='Reject Costed Combo', cost=[[0, 50, 1]])
        AE[624] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0)]}
        # 负例 625：混入非建筑单位规则（448），不附 reqMarkers
        AT[625] = _tech(civ=-1, loc=-1, eid=625, req=[608, 140, 775], need=2, name='Reject Unit Rule')
        AE[625] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0), _cmd(4, a=448, c=9, d=769.0)]}
        # 负例 626：need == 1（< 2），不附 reqMarkers
        AT[626] = _tech(civ=-1, loc=-1, eid=626, req=[608, 775], need=1, name='Reject Need One')
        AE[626] = {'EffectCommands': [_cmd(4, a=1665, c=9, d=769.0)]}

        ours = {
            79: {'id': 79, 'en': 'Watch Tower', '_b': 1, 'civs': ['Britons']},
            234: {'id': 234, 'en': 'Guard Tower', '_b': 1, 'civs': ['Britons']},
            235: {'id': 235, 'en': 'Keep', '_b': 1, 'civs': ['Britons']},
            448: {'id': 448, 'en': 'Scout Cavalry', 'civs': ['Sicilians', 'Britons']},
            1665: {'id': 1665, 'en': 'Donjon', '_b': 1, 'civs': ['Sicilians']},
            1889: {'id': 1889, 'en': 'Pasture', '_b': 1, 'civs': ['Khitans']},
        }
        tech_by_id = {
            63: {'id': 63, 'en': 'Keep'},
            140: {'id': 140, 'en': 'Guard Tower'},
            608: {'id': 608, 'en': 'Arrowslits'},
        }
        adat = {'Sicilians': 1, 'Britons': 2, 'Khitans': 3}
        catalog_civ_ens = ['Sicilians', 'Britons', 'Khitans']

        def a_cmds(eid):
            if eid is None or eid < 0 or eid >= len(AE):
                return []
            return [(c['Type'], c['A'], c['B'], c['C'], c['D']) for c in AE[eid]['EffectCommands']]

        def compile_cmds(cmds):
            b_ids, u_ids = [], []
            for tp, a, _b, _c, _d in cmds:
                if tp != 4 or a not in ours:
                    continue
                if ours[a].get('_b'):
                    b_ids.append(a)
                else:
                    u_ids.append(a)
            rules = []
            if b_ids:
                rules.append({'t': sorted(set(b_ids)), 'fx': [{'s': 'atk', 'v': 1}], 'b': 1})
            if u_ids:
                rules.append({'t': sorted(set(u_ids)), 'fx': [{'s': 'atk', 'v': 1}]})
            return rules, []

        entries = build_generic_entries(AT, AE, AC, ours, tech_by_id, adat, catalog_civ_ens, a_cmds, compile_cmds)
        by_tech = {e['tech']: e for e in entries}

        expected_marker = [{'tech': 775, 'civs': ['Sicilians'], 'buildings': [1665], 'age': 1}]
        self.assertEqual(by_tech[610]['req'], ['Arrowslits', 'Guard Tower'])
        self.assertEqual(by_tech[610]['any'], False)
        self.assertEqual(by_tech[610]['reqMarkers'], expected_marker)
        self.assertEqual(by_tech[611]['req'], ['Arrowslits', 'Keep'])
        self.assertEqual(by_tech[611]['any'], False)
        self.assertEqual(by_tech[611]['reqMarkers'], expected_marker)

        for tid in (620, 621, 622, 623, 624, 625, 626):
            self.assertIn(tid, by_tech)
            self.assertNotIn('reqMarkers', by_tech[tid], f'tech {tid} must not attach reqMarkers')

        # 笛卡尔跨文明归属不一致负例：marker 声称 CivA/CivB 与 B1/B2，但 CivA 仅拥 B1、CivB 仅拥 B2
        non_cartesian_ours = {
            901: {'id': 901, '_b': 1, 'civs': ['Sicilians']},
            902: {'id': 902, '_b': 1, 'civs': ['Britons']},
        }
        non_cartesian_markers = {
            888: {'civs': ['Sicilians', 'Britons'], 'buildings': frozenset({901, 902}), 'age': 1},
        }
        self.assertEqual(
            _collect_generic_req_markers(
                tid=630,
                tech=_tech(civ=-1, loc=-1, eid=630, req=[608, 140, 888], need=2),
                ages=[],
                mine=['Arrowslits', 'Guard Tower'],
                other=[888],
                need=2,
                rules=[{'t': [901, 902], 'fx': [{'s': 'atk', 'v': 1}], 'b': 1}],
                ours=non_cartesian_ours,
                bld_markers=non_cartesian_markers,
                disabled=set(),
            ),
            [],
        )

    def test_committed_effects_json_has_expected_req_markers_only_on_610_and_611(self):
        fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        generic = fx['generic']
        self.assertEqual(len(generic), 24)
        self.assertEqual(len({g['tech'] for g in generic}), 24)
        self.assertEqual([g['tech'] for g in generic], sorted(g['tech'] for g in generic))

        with_markers = {g['tech']: g for g in generic if 'reqMarkers' in g}
        self.assertEqual(set(with_markers.keys()), {610, 611})
        expected = [{'tech': 775, 'civs': ['Sicilians'], 'buildings': [1665], 'age': 1}]
        self.assertEqual(with_markers[610]['req'], ['Arrowslits', 'Guard Tower'])
        self.assertEqual(with_markers[610]['any'], False)
        self.assertEqual(with_markers[610]['reqMarkers'], expected)
        self.assertEqual(with_markers[611]['req'], ['Arrowslits', 'Keep'])
        self.assertEqual(with_markers[611]['any'], False)
        self.assertEqual(with_markers[611]['reqMarkers'], expected)

    def test_pinned_dat_full_scan_recognizes_775_and_six_unused_markers_without_leakage(self):
        dat_file = dat_source.CACHE / ('empires2_x2_p1.%s.dat' % dat_source.DAT['commit'][:7])
        if not dat_file.exists():
            self.skipTest(f'local .dat cache absent: {dat_file}')
        A = dat_source.load()
        AT, AE, AC = A['Techs'], A['Effects'], A['Civs']
        blds = json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))
        units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        techs = json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))
        civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        from effects_build import CIV_DAT, fx_triggered_techs  # noqa: E402

        ours = {u['id']: u for u in units}
        ours.update({b['id']: dict(b, _b=1) for b in blds})
        tech_by_id = {t['id']: t for t in techs}
        adat = {CIV_DAT.get(c['Name'], c['Name']): i for i, c in enumerate(AC)}
        build_tech_ids = set((A.get('BuildTech') or {}).values())
        fx_triggered_ids = fx_triggered_techs(AE)
        disabled = global_disabled_techs(AT, AE)

        markers = building_activation_markers(
            AT, AE, AC, ours, tech_by_id, adat, [c['en'] for c in civs],
            disabled=disabled, build_tech_ids=build_tech_ids, fx_triggered_ids=fx_triggered_ids,
        )
        self.assertEqual(set(markers.keys()), {354, 518, 552, 570, 695, 775, 930, 941, 1008, 1353})
        self.assertEqual(markers[775], {'civs': ['Sicilians'], 'buildings': frozenset({1665}), 'age': 1})
        # 其余 6 条 Civ>0 纯 Type=2, B=1 建筑启用科技在固定 .dat 中均零引用
        for unused_tid in (354, 518, 552, 570, 695, 1008):
            refs = [j for j, tt in enumerate(AT) if unused_tid in tt['RequiredTechs']]
            self.assertEqual(refs, [], f'marker {unused_tid} unexpectedly referenced by {refs}')
        refs_775 = [j for j, tt in enumerate(AT) if 775 in tt['RequiredTechs']]
        self.assertEqual(refs_775, [610, 611])


if __name__ == '__main__':
    unittest.main()
