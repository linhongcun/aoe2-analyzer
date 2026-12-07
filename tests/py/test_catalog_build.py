"""目录构建脚本（buildings_build / civs_build / techs_build / catalog_description / res_names / tech_cost）回归校验。"""
import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

from catalog_description import clean_description  # noqa: E402
import eco_build  # noqa: E402
import effects_build  # noqa: E402
from res_names import RES_ZH  # noqa: E402
import techs_build  # noqa: E402


def _run_civs_build(civ_spec, zh, en, corrections_override=None):
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        (root / 'data/sources').mkdir(parents=True)
        (root / 'data/game').mkdir(parents=True)
        cache = root / 'cache'
        cache.mkdir()
        for fn, val in (('data.json', {'civs': civ_spec}), ('zh.json', zh), ('en.json', en)):
            (cache / fn).write_text(json.dumps(val, ensure_ascii=False), encoding='utf-8')
        meta = json.loads((ROOT / 'data/sources/civ_meta.json').read_text(encoding='utf-8'))
        (root / 'data/sources/civ_meta.json').write_text(json.dumps({k: meta[k] for k in civ_spec}, ensure_ascii=False), encoding='utf-8')
        corr_path = root / 'data/sources/civ_text_corrections.json'
        if corrections_override is None:
            corr_path.write_bytes((ROOT / 'data/sources/civ_text_corrections.json').read_bytes())
        else:
            corr_path.write_text(json.dumps(corrections_override, ensure_ascii=False), encoding='utf-8')
        res = subprocess.run([sys.executable, str(ROOT / 'scripts/civs_build.py')], cwd=root, env={**os.environ, 'AOE_CACHE': str(cache)}, capture_output=True, text=True, check=False)
        out = root / 'data/game/civs.json'
        return res, json.loads(out.read_text(encoding='utf-8')) if out.exists() else None


class CatalogBuildTests(unittest.TestCase):
    def test_description_cleaner_res_names_and_tech_cost_ops(self):
        body = '用于运载单位。\n升级：护甲 (大学)。'
        for action in ('建造', '生产', '创建'):
            self.assertEqual(clean_description(f'{action}<b>载具</b> \t( ‹cost› ) \t<br>\n{body}‹DEFAULT›', ('建造', '生产', '创建')), body)
        for action in ('研究', 'Research', '升级到', 'Upgrade to'):
            self.assertEqual(clean_description(f'{action} <b>科技</b> (‹cost›)<br>\nBody.', (action,)), 'Body.')
        for keep in ('可建造\n名称\n()\n正文', '建造\n名称\n(大学)\n正文', '只说明作用 (大学)。'):
            self.assertEqual(clean_description(keep, ('建造',)), keep)
        self.assertEqual(clean_description(None, ('建造',)), '')
        self.assertIs(effects_build.RES, RES_ZH)
        self.assertIs(eco_build.RES_LABEL, RES_ZH)
        self.assertEqual((RES_ZH[47], RES_ZH[79], RES_ZH[92], RES_ZH[190], RES_ZH[216]), ('采金产量倍率', '采石产量倍率', '起始木材', '食物采集产量倍率', '牧羊产量倍率'))
        self.assertEqual([effects_build.tech_cost_op(c) for c in (2, 1, -1, 0)], ['mul', 'add', 'add', 'set'])
        self.assertEqual([effects_build.tech_cost_what(b) for b in (-1, 0, 3)], ['全部资源', '食物', '黄金'])
        self.assertEqual([eco_build.TECH_OP[c] for c in (0, 1, 2, -1)], ['set', 'add', 'mul', 'add'])

    def test_buildings_build_availability_armours_and_grid_fail_closed(self):
        db = lambda bid: {'AccuracyPercent': 0, 'Armours': [], 'Attack': 0, 'Cost': {}, 'GarrisonCapacity': 0, 'HP': 480, 'ID': bid, 'LanguageNameId': 0, 'LineOfSight': 1, 'MeleeArmor': 0, 'MinRange': 0, 'PierceArmor': 0, 'Range': 0, 'ReloadTime': 0, 'TrainTime': 15, 'internal_name': 'B'}
        tnode = lambda nid, hid, st, nm, lid=-1: {'age_id': 1, 'building_id': hid, 'building_in_new_column': False, 'building_upgraded_from_id': -1, 'grid': [[None]], 'help_string_id': 79000 + nid, 'id': f'Building_{nid}_{hid}', 'link_id': lid, 'link_node_type': 'BuildingTech' if lid >= 0 else '', 'name': nm, 'name_string_id': 14000 + nid, 'node_id': nid, 'node_status': st, 'node_type': 'BuildingNonTech', 'picture_index': 35, 'row': 0, 'use_type': 'Building'}
        gcell = lambda ut, nid, hid, nm: {'age_id': 1, 'building_id': hid, 'building_in_new_column': False, 'building_upgraded_from_id': -1, 'grid': [[None]], 'help_string_id': 79000 + nid, 'id': f'{ut or "Unknown"}_{nid}_{hid}', 'link_id': -1, 'link_node_type': '', 'name': nm, 'name_string_id': 14000 + nid, 'node_id': nid, 'node_status': 'ResearchedCompleted', 'node_type': 'BuildingNonTech' if ut == 'Building' else 'Research', 'picture_index': 35, 'row': 0, **({'use_type': ut} if ut is not None else {})}

        def run_bld(mutate=None):
            with tempfile.TemporaryDirectory() as d:
                root = Path(d)
                cache = root / 'cache'
                (cache / 'trees').mkdir(parents=True)
                (root / 'data/game').mkdir(parents=True)
                (root / 'public/img/buildings').mkdir(parents=True)
                (root / 'public/img/buildings/35.webp').write_bytes(b'x')
                blds = {str(i): db(i) for i in (45, 50, 68, 103, 199, 1734, 1889, 2556)}
                blds['50']['Armours'] = [{'Class': 3, 'Amount': 11}, {'Class': 0, 'Amount': 0}, {'Class': 999, 'Amount': -2}, {'Class': 11, 'Amount': 16}]
                blds['1734'].pop('Armours')
                civs = {'Franks': {'internal_name': 'Franks', 'Building': [45, 50, 68, 103, 199], 'Tech': [], 'Unit': []}, 'Incas': {'internal_name': 'Incas', 'Building': [50, 2556], 'Tech': [], 'Unit': []}, 'Poles': {'internal_name': 'Poles', 'Building': [50, 1734], 'Tech': [], 'Unit': []}, 'Khitans': {'internal_name': 'Khitans', 'Building': [68, 1889], 'Tech': [], 'Unit': []}}
                dock = tnode(45, 45, 'ResearchedCompleted', 'Dock')
                dock['grid'] = [['Unit_21_45', 'Tech_34_45'], ['Building_199_45', None]]
                smith = tnode(103, 103, 'ResearchedCompleted', 'Blacksmith')
                smith['grid'] = [['Tech_199_103']]
                trees = {
                    'FRANKS': {'buildings': [tnode(68, 68, 'ResearchedCompleted', 'Mill'), tnode(50, 68, 'ResearchedCompleted', 'Farm', 68), dock, smith], 'units_techs': [gcell('Unit', 21, 45, 'WG'), gcell('Tech', 34, 45, 'MW'), gcell('Building', 199, 45, 'FT'), gcell('Tech', 199, 103, 'Fletch')]},
                    'INCAS': {'buildings': [tnode(2556, 2556, 'ResearchedCompleted', 'Set'), tnode(68, 68, 'NotAvailable', 'Mill'), tnode(50, 50, 'ResearchedCompleted', 'Farm', 2556)], 'units_techs': []},
                    'POLES': {'buildings': [tnode(1734, 1734, 'ResearchedCompleted', 'Fol'), tnode(68, 68, 'NotAvailable', 'Mill'), tnode(50, 1734, 'ResearchedCompleted', 'Farm', 1734)], 'units_techs': []},
                    'KHITANS': {'buildings': [tnode(68, 68, 'ResearchedCompleted', 'Mill'), tnode(1889, 1889, 'ResearchedCompleted', 'Pas'), tnode(50, 50, 'NotAvailable', 'Farm', 1889)], 'units_techs': []},
                }
                if mutate:
                    mutate(civs, blds, trees)
                (cache / 'data.json').write_text(json.dumps({'civs': civs, 'data': {'Building': blds}}), encoding='utf-8')
                for fn in ('en.json', 'zh.json'):
                    (cache / fn).write_text('{}', encoding='utf-8')
                for k, v in trees.items():
                    (cache / 'trees' / f'{k}.json').write_text(json.dumps(v), encoding='utf-8')
                res = subprocess.run([sys.executable, str(ROOT / 'scripts/buildings_build.py')], cwd=root, env={**os.environ, 'AOE_CACHE': str(cache)}, text=True, capture_output=True, check=False)
                out = root / 'data/game/buildings.json'
                return res, ({r['id']: r for r in json.loads(out.read_text(encoding='utf-8'))} if out.exists() else None)

        res, rows = run_bld()
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual((rows[50]['civs'], rows[50]['barm'], len(rows[50]['armours']), 'armours' in rows[1734]), (['Franks', 'Incas', 'Poles'], 16, 4, False))
        self.assertEqual((rows[45]['units'], rows[45]['techs'], rows[103]['techs']), ([21], [34], [199]))
        # 双向规范不匹配 / 非法护甲表 / 未知 use_type 均 fail-closed 且不落盘
        for needle, mut in (
            ("tree-only=['Incas']", lambda c, b, t: c['Incas']['Building'].remove(50)),
            ("source-only=['Khitans']", lambda c, b, t: c['Khitans']['Building'].append(50)),
            ('Class IDs must be unique', lambda c, b, t: b['50'].__setitem__('Armours', [{'Class': 3, 'Amount': 1}, {'Class': 3, 'Amount': 2}])),
            ('non-negative integer', lambda c, b, t: b['50'].__setitem__('Armours', [{'Class': -1, 'Amount': 1}])),
            ('Mystery_777_45', lambda c, b, t: (t['FRANKS']['buildings'][2]['grid'][1].__setitem__(1, 'Mystery_777_45'), t['FRANKS']['units_techs'].append(gcell('Mystery', 777, 45, 'M')))),
        ):
            r, out = run_bld(mut)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn(needle, r.stderr)
            self.assertIsNone(out)

    def test_civ_text_corrections_and_fail_closed_guards(self):
        # 1) 萨拉森 tb/tbEn + 埃塞俄比亚/格鲁吉亚/魏 独特科技 + 中国 bon[2] + 撒克逊 bon[0] + 女真名称 + 马普切引用
        res, out = _run_civs_build(
            {'Saracens': {'help_string_id': 1, 'name_string_id': 2}, 'Chinese': {'help_string_id': 3, 'name_string_id': 4}, 'Saxons': {'help_string_id': 5, 'name_string_id': 6}},
            {
                '1': '骆驼文明<br>\n• 市场交易费用仅 5%<br>\n<b>独特单位：</b>马穆鲁克<br>\n<b>独特科技：</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>团队加成：</b>步弓手和掷矛手对建筑的攻击力 +2', '2': '萨拉森',
                '3': '弓兵文明<br>\n• b0<br>\n• b1<br>\n• 城镇中心的视野 +7，提供的人口控件 +15<br>\n<b>独特单位：</b>诸葛弩<br>\n<b>独特科技：</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>团队加成：</b>农田的食物 +10%', '4': '中国',
                '5': '步兵文明<br>\n• 磨坊、木料和采矿场建成后，提供的食物 +50、石料 +10<br>\n<b>独特单位：</b>扈从部队<br>\n<b>独特科技：</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>团队加成：</b>修理工的工作速度 +25%', '6': '撒克逊人',
            },
            {
                '1': 'Camel<br>\n• Market 5%<br>\n<b>Unique Unit:</b>M<br>\n<b>Unique Techs:</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>Team Bonus:</b>Foot Archers and Skirmishers +2 attack vs. buildings', '2': 'Saracens',
                '3': 'Archer<br>\n• b0<br>\n• b1<br>\n• Town Centers +7 LOS and +15 pop<br>\n<b>Unique Unit:</b>CKN<br>\n<b>Unique Techs:</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>Team Bonus:</b>Farms +10%', '4': 'Chinese',
                '5': 'Inf<br>\n• Mills +35 food +10 stone<br>\n<b>Unique Units:</b>HT<br>\n<b>Unique Techs:</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>Team Bonus:</b>Repairers +25%', '6': 'Saxons',
            },
        )
        self.assertEqual(res.returncode, 0, res.stderr)
        by_en = {c['en']: c for c in out}
        self.assertEqual((by_en['Saracens']['tb'], by_en['Saracens']['tbEn']), ('步弓手和掷矛手对建筑的攻击力 +3', 'Foot Archers and Skirmishers +3 attack vs. buildings'))
        self.assertEqual(by_en['Chinese']['bon'][2], '城镇中心的视野 +7，提供的人口空间 +15')
        self.assertEqual(by_en['Saxons']['bon'][0], '磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10')

        # 漂移 / 非法规则 fail-closed
        base_corr = json.loads((ROOT / 'data/sources/civ_text_corrections.json').read_text(encoding='utf-8'))
        r_stale, o_stale = _run_civs_build({'Saracens': {'help_string_id': 1, 'name_string_id': 2}}, {'1': 'c<br>\n• a<br>\n<b>独特单位：</b>m<br>\n<b>独特科技：</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>团队加成：</b>已改', '2': '萨拉森'}, {'1': 'c<br>\n• a<br>\n<b>Unique Unit:</b>m<br>\n<b>Unique Techs:</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>Team Bonus:</b>Foot Archers and Skirmishers +2 attack vs. buildings', '2': 'Saracens'})
        self.assertNotEqual(r_stale.returncode, 0)
        self.assertIsNone(o_stale)
        bad_corr = copy.deepcopy(base_corr)
        bad_corr['Saracens']['tb']['corrected'] = '   '
        r_empty, o_empty = _run_civs_build({'Saracens': {'help_string_id': 1, 'name_string_id': 2}}, {'1': 'c<br>\n• a<br>\n<b>独特单位：</b>m<br>\n<b>独特科技：</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>团队加成：</b>步弓手和掷矛手对建筑的攻击力 +2', '2': '萨拉森'}, {'1': 'c<br>\n• a<br>\n<b>Unique Unit:</b>m<br>\n<b>Unique Techs:</b><br>\n• A (a)<br>\n• B (b)<br>\n<b>Team Bonus:</b>Foot Archers and Skirmishers +2 attack vs. buildings', '2': 'Saracens'}, bad_corr)
        self.assertNotEqual(r_empty.returncode, 0)
        self.assertIsNone(o_empty)

    def test_tech_text_corrections_and_committed_data_invariants(self):
        # techs_build 非法规则在读 .dat 前 fail-closed
        with tempfile.TemporaryDirectory() as d:
            cache = Path(d) / 'cache'
            (cache / 'trees').mkdir(parents=True)
            (cache / 'data.json').write_text(json.dumps({'civs': {'Britons': {'internal_name': 'Britons'}}, 'data': {'Tech': {}}}), encoding='utf-8')
            (cache / 'zh.json').write_text('{}', encoding='utf-8')
            (cache / 'en.json').write_text('{}', encoding='utf-8')
            (cache / 'trees/BRITONS.json').write_text(json.dumps({'buildings': [], 'units_techs': []}), encoding='utf-8')
            real_corr = json.loads((ROOT / 'data/sources/tech_text_corrections.json').read_text(encoding='utf-8'))
            valid_rule = real_corr['875']['desc']
            for bad_payload in ([], {'0875': {'desc': valid_rule}}, {'875': {'descEn': valid_rule}}, {'875': {'desc': {**valid_rule, 'corrected': '  '}}}, {'875': {'desc': {**valid_rule, 'corrected': valid_rule['original']}}}):
                with self.assertRaises(ValueError):
                    techs_build.build_techs(cache, copy.deepcopy(bad_payload), lambda: (_ for _ in ()).throw(AssertionError('dat called')))

        # 已提交 civs.json / techs.json / units.json / effects.json / page-metadata.json 术语一致性不变量
        civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        by_en = {c['en']: c for c in civs}
        self.assertEqual((by_en['Saracens']['tb'], by_en['Saracens']['tbEn']), ('步弓手和掷矛手对建筑的攻击力 +3', 'Foot Archers and Skirmishers +3 attack vs. buildings'))
        self.assertEqual(by_en['Chinese']['bon'][2], '城镇中心的视野 +7，提供的人口空间 +15')
        self.assertEqual(by_en['Saxons']['bon'][0], '磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10')
        for c in civs:
            for txt in [c['ct'], c['it'], c['tb'], *c['bon']]:
                self.assertNotIn('骑兵单位', txt, c['en'])
                self.assertNotIn('骑马单位', txt, c['en'])
        techs = json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))
        t_by_id = {t['id']: t for t in techs}
        self.assertEqual(t_by_id[875]['desc'], '民兵系、火矛兵和瓦兰吉卫队的远程护甲 +1。')
        self.assertEqual(sorted(t['id'] for t in techs if 'mounted units' in t['descEn'].lower()), [39, 435, 574, 924, 1062])
        for t in techs:
            self.assertNotIn('骑兵单位', t['desc'])
            self.assertNotIn('骑马单位', t['desc'])
            self.assertNotIn('火枪骑兵', t['desc'])
        for tid in (47, 93, 436, 491, 515):
            self.assertIn('骑射手', t_by_id[tid]['desc'])
        # 护甲类 39 改名「骑乘减伤」且无「村民」残留
        units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        self.assertEqual(len([u for u in units if any(n == '骑乘减伤' for n, _ in u.get('atks', []))]), 89)
        self.assertNotIn('村民', (ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        meta = json.loads((ROOT / 'data/game/page-metadata.json').read_text(encoding='utf-8'))
        self.assertEqual(meta['/civ/Saracens/bonus/team']['description'], '步弓手和掷矛手对建筑的攻击力 +3')


if __name__ == '__main__':
    unittest.main()
