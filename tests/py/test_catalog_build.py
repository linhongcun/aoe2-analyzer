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


def _run_civs_build(civ_spec, zh, en, corrections_override=None, dat_civs_override=None):
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        (root / 'data/sources').mkdir(parents=True)
        (root / 'data/game').mkdir(parents=True)
        cache = root / 'cache'
        cache.mkdir()
        for fn, val in (('data.json', {'civs': civ_spec}), ('zh.json', zh), ('en.json', en)):
            (cache / fn).write_text(json.dumps(val, ensure_ascii=False), encoding='utf-8')
        dat_civs = dat_civs_override if dat_civs_override is not None else [{'Name': k, 'IconSet': (i % 13) + 1} for i, k in enumerate(civ_spec)]
        dat_fixture = root / 'dat-civs.json'
        dat_fixture.write_text(json.dumps(dat_civs, ensure_ascii=False), encoding='utf-8')
        meta = json.loads((ROOT / 'data/sources/civ_meta.json').read_text(encoding='utf-8'))
        (root / 'data/sources/civ_meta.json').write_text(json.dumps({k: meta[k] for k in civ_spec}, ensure_ascii=False), encoding='utf-8')
        corr_path = root / 'data/sources/civ_text_corrections.json'
        if corrections_override is None:
            corr_path.write_bytes((ROOT / 'data/sources/civ_text_corrections.json').read_bytes())
        else:
            corr_path.write_text(json.dumps(corrections_override, ensure_ascii=False), encoding='utf-8')
        env = {**os.environ, 'AOE_CACHE': str(cache), 'AOE_DAT_CIVS_JSON': str(dat_fixture)}
        res = subprocess.run([sys.executable, str(ROOT / 'scripts/civs_build.py')], cwd=root, env=env, capture_output=True, text=True, check=False)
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

    def test_building_dat_fields_and_fail_closed(self):
        import buildings_build

        # 9 种陆战核心防御建筑在已提交 buildings.json 中的精确 .dat 契约断言（Issue 2073）
        blds = {b['id']: b for b in json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))}
        self.assertEqual(len(blds), 38)
        for bid, exp in {
            79: (0.5, 0.75, 504, 7, 505, 7, [[16, 5], [3, 5], [13, 5], [30, 1]], 1, 3),
            234: (0.5, 0.75, 504, 7, 505, 7, [[16, 5], [3, 5], [13, 5], [30, 1]], 1, 3),
            235: (0.5, 0.75, 504, 7, 505, 7, [[16, 5], [3, 5], [13, 5], [30, 1]], 1, 0),
            82: (2, 2, 746, 7, 746, 7, [[16, 11], [3, 11], [13, 11], [30, 1]], 1, 0),
            109: (2, 2, None, None, 54, 8, [[11, 5], [16, 5], [3, 5], [30, 1]], 1, 0),
            236: (0.5, 0.75, 506, 3, None, None, None, 0.25, 6),
            1665: (1, 1, 504, 7, 505, 7, [[16, 5], [3, 5], [13, 5], [30, 1]], 1, 0),
            1251: (1.5, 1.6, 786, 7, 786, 7, [[16, 10], [3, 10], [13, 10], [30, 1]], 1, 0),
            1806: (1.5, 1.6, None, None, 1548, 8, [[11, 0], [16, 5], [3, 5], [30, 1]], 1, 0),
        }.items():
            b = blds[bid]
            col, out_r, p0, p0s, p1, p1s, p1_atks, bd, bal = exp
            self.assertEqual((b['collisionRadiusX'], b['collisionRadiusY']), (col, col), bid)
            self.assertEqual((b['outlineRadiusX'], b['outlineRadiusY']), (out_r, out_r), bid)
            self.assertEqual((b['acc'], b['accuracyDispersion'], b['attackDelaySeconds']), (100, 0, 0), bid)
            self.assertEqual((b['blastDamage'], b['blastAttackLevel']), (bd, bal), bid)
            if p0 is None:
                self.assertNotIn('projectileId', b, bid)
                self.assertNotIn('projectileSpeed', b, bid)
            else:
                self.assertEqual((b['projectileId'], b['projectileSpeed']), (p0, p0s), bid)
            if p1 is None:
                self.assertNotIn('secondaryProjectile', b, bid)
            else:
                sp = b['secondaryProjectile']
                self.assertEqual((sp['id'], sp['speed']), (p1, p1s), bid)
                self.assertEqual([[r['classId'], r['amount']] for r in sp['atks']], p1_atks, bid)
        # 236 炮塔既有穿刺攻击保持不变，598 哨站空攻击副弹丸自然省略
        self.assertEqual([[r['classId'], r['amount']] for r in blds[236]['atks']], [[16, 40], [3, 120], [30, 1]])
        self.assertNotIn('secondaryProjectile', blds[598])

        # derive_building_dat_fields fail-closed 单测
        base_du = {
            'CollisionSizeX': 1.0, 'CollisionSizeY': 1.0, 'OutlineSizeX': 1.0, 'OutlineSizeY': 1.0,
            'Accuracy': 100, 'AccuracyDispersion': 0.0, 'FrameDelay': 0, 'AttackDelaySeconds': 0,
            'Projectiles': [1, 2], 'BlastDamage': 1.0, 'BlastAttackLevel': 0,
        }
        projs = [None, {'Speed': 7.0, 'Attacks': []}, {'Speed': 8.0, 'Attacks': [[3, 5]]}]
        self.assertEqual(buildings_build.derive_building_dat_fields(99, base_du, projs)['projectileId'], 1)
        for bad_mut in (
            lambda u, p: u.__setitem__('CollisionSizeY', 0.0),
            lambda u, p: u.__setitem__('OutlineSizeX', 0.0),
            lambda u, p: u.__setitem__('Projectiles', [99, -1]),
            lambda u, p: u.__setitem__('Projectiles', [-1, 99]),
            lambda u, p: p[2].__setitem__('Attacks', [[3, 5], [3, 7]]),
            lambda u, p: (u.__setitem__('FrameDelay', 5), u.__setitem__('AttackDelaySeconds', None)),
        ):
            u_copy = dict(base_du)
            p_copy = [None, dict(projs[1]), dict(projs[2])]
            bad_mut(u_copy, p_copy)
            with self.assertRaises(ValueError):
                buildings_build.derive_building_dat_fields(99, u_copy, p_copy)

    def test_civ_text_corrections_and_fail_closed_guards(self):
        # 1) 全路径正例：tb/tbEn (Saracens)、bon (Chinese/Saxons)、nm(i) 三模式：
        #    corrected (Ethiopians ct / Georgians it / Wei it)、name_only (Jurchens ct)、name_string_id+help_string_id (Mapuche ct / Bohemians it)
        def mk_zh(desc, bons, uu, ct, it, tb):
            b_lines = '<br>\n'.join(f'• {b}' for b in bons)
            return f'{desc}<br>\n{b_lines}<br>\n<b>独特单位：</b>{uu}<br>\n<b>独特科技：</b><br>\n• {ct}<br>\n• {it}<br>\n<b>团队加成：</b>{tb}'

        def mk_en(desc, bons, uu, ct, it, tb):
            b_lines = '<br>\n'.join(f'• {b}' for b in bons)
            return f'{desc}<br>\n{b_lines}<br>\n<b>Unique Unit:</b>{uu}<br>\n<b>Unique Techs:</b><br>\n• {ct}<br>\n• {it}<br>\n<b>Team Bonus:</b>{tb}'

        civ_spec = {
            'Saracens': {'help_string_id': 1, 'name_string_id': 2},
            'Chinese': {'help_string_id': 3, 'name_string_id': 4},
            'Saxons': {'help_string_id': 5, 'name_string_id': 6},
            'Ethiopians': {'help_string_id': 7, 'name_string_id': 8},
            'Georgians': {'help_string_id': 9, 'name_string_id': 10},
            'Wei': {'help_string_id': 11, 'name_string_id': 12},
            'Jurchens': {'help_string_id': 13, 'name_string_id': 14},
            'Mapuche': {'help_string_id': 15, 'name_string_id': 16},
            'Bohemians': {'help_string_id': 17, 'name_string_id': 18},
            'Varangians': {'help_string_id': 19, 'name_string_id': 20},
        }
        zh = {
            '1': mk_zh('骆驼文明', ['市场交易费用仅 5%'], '马穆鲁克', 'A (a)', 'B (b)', '步弓手和掷矛手对建筑的攻击力 +2'), '2': '萨拉森',
            '3': mk_zh('弓兵文明', ['b0', 'b1', '城镇中心的视野 +7，提供的人口控件 +15'], '诸葛弩', 'A (a)', 'B (b)', '农田的食物 +10%'), '4': '中国',
            '5': mk_zh('步兵文明', ['磨坊、木料和采矿场建成后，提供的食物 +50、石料 +10', '每控制一个城镇中心或城堡，步兵花费 -5% (最多 -20%)'], '扈从部队', 'A (a)', 'B (b)', '修理工的工作速度 +25%'), '6': '撒克逊人',
            '7': mk_zh('弓兵文明', ['b0'], '弯刀勇士', '龙脉 (弯刀勇士和骆驼骑兵受到骑兵单位的伤害 -3)', '扭力弹射器 (攻城武器范围更大)', '哨站和塔视野 +3'), '8': '埃塞俄比亚',
            '9': mk_zh('骑兵文明', ['b0', 'b1', '骑兵单位在封建/城堡/帝王时代每分钟恢复 2/8/14 生命值'], '莫纳斯帕', '斯万塔 (防御塔攻击力 +2)', '阿兹瑙里骑兵 (骑兵单位所占人口空间 -20%)', '修理费用 -25%'), '10': '格鲁吉亚',
            '11': mk_zh('骑兵文明', ['b0'], '虎豹骑', '屯田 (士兵缓慢产出食物)', '明光铠 (骑兵单位近战护甲 +4)', '骑兵对攻城武器攻击力 +2'), '12': '魏',
            '13': mk_zh('骑兵文明', ['b0', '从封建时代开始，骑乘单位和火枪骑兵的攻击速度 +25%'], '铁浮屠', '加固堡垒 (防御工事每分钟恢复 500 生命值)', '雷霆弹 (掷弹兵爆炸范围更大)', '火药单位视野 +2'), '14': '女真',
            '15': mk_zh('骑兵文明', ['b0', 'b1', 'b2', '骑兵单位击败敌军时生成的黄金 +3'], '掷石绳骑兵', 'Malon (突袭) (掷石绳骑兵、投石手和掷矛手可可造成穿透伤害)•', '布塔马普 (联盟增援)', '斥候视野 +2'), '16': '马普切',
            '17': mk_zh('火药文明', ['b0'], '胡斯派战车', '大车阵战术 (火药单位移动速度 +15%)', '胡斯革新 (僧侣和修道院科技消耗黄金，而不消耗食物)', '市场工作速度 +80%'), '18': '波希米亚',
            '19': mk_zh('骑兵和海军文明', ['b0'], '首领', '文德尔之遗 (骑士系可造成践踏伤害)', '哥瑟砍 (瓦兰吉卫队定期投掷斧头)', '骑士系对步兵的攻击 +1'), '20': '瓦兰吉人',
            '17466': '强化<br>堡垒',
            '517015': '文德尔传承',
            '17495': '马隆突袭',
            '28495': '研究<b>马隆突袭</b> (‹cost›)<br>掷石绳骑兵、投石手和掷矛手可造成穿透伤害。',
            '17351': '胡斯革新',
            '28351': '研究<b>胡斯革新</b> (‹cost›)<br>僧侣和修道院科技消耗食物，而不消耗黄金。',
        }
        en = {
            '1': mk_en('Camel', ['Market 5%'], 'M', 'A (a)', 'B (b)', 'Foot Archers and Skirmishers +2 attack vs. buildings'), '2': 'Saracens',
            '3': mk_en('Archer', ['b0', 'b1', 'TC +15 pop'], 'CKN', 'A (a)', 'B (b)', 'Farms +10%'), '4': 'Chinese',
            '5': mk_en('Inf', ['Mills +35 food +10 stone', 'Keep'], 'HT', 'A (a)', 'B (b)', 'Repairers +25%'), '6': 'Saxons',
            '7': mk_en('Archer', ['b0'], 'SW', 'Royal Heirs (Mounted -3)', 'Torsion Engines (Blast)', 'Outposts +3'), '8': 'Ethiopians',
            '9': mk_en('Cav', ['b0', 'b1', 'Mounted regen'], 'M', 'Svan Towers (Towers)', 'Aznauri Cavalry (Mounted -20% pop)', 'Repair -25%'), '10': 'Georgians',
            '11': mk_en('Cav', ['b0'], 'TC', 'Tuntian (Food)', 'Ming Guang Armor (Mounted +4)', 'Cav +2 vs siege'), '12': 'Wei',
            '13': mk_en('Cav', ['b0', 'Fire Lancers +25%'], 'IP', 'Fortified Bastions (Regen 500)', 'Thunderclap Bombs (Blast)', 'GP +2 LOS'), '14': 'Jurchens',
            '15': mk_en('Cav', ['b0', 'b1', 'b2', 'Mounted +3g'], 'BS', 'Malon (Pass-through)', 'Butalmapu (Ally)', 'Scout +2'), '16': 'Mapuche',
            '17': mk_en('GP', ['b0'], 'HW', 'Wagenburg Tactics (Speed)', 'Hussite Reforms (Food)', 'Market +80%'), '18': 'Bohemians',
            '19': mk_en('Cav', ['b0'], 'Jarl', 'Vendel Legacy (Trample)', 'Gothikon (Axes)', 'Knight +1 vs inf'), '20': 'Varangians',
        }
        res, out = _run_civs_build(civ_spec, zh, en)
        self.assertEqual(res.returncode, 0, res.stderr)
        by_en = {c['en']: c for c in out}
        self.assertEqual((by_en['Saracens']['tb'], by_en['Saracens']['tbEn']), ('步弓手和掷矛手对建筑的攻击力 +3', 'Foot Archers and Skirmishers +3 attack vs. buildings'))
        self.assertEqual(by_en['Chinese']['bon'][2], '城镇中心的视野 +7，提供的人口空间 +15')
        self.assertEqual((by_en['Saxons']['bon'][0], by_en['Saxons']['bon'][1]), ('磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10', '每控制一个城镇中心或城堡，徒步士兵（步兵、步弓手与掷矛手）花费 -5% (最多 -20%)'))
        self.assertEqual(by_en['Ethiopians']['ct'], '龙脉 (弯刀勇士和骆驼骑兵受到骑乘单位的伤害 -3)｜Royal Heirs')
        self.assertEqual(by_en['Georgians']['it'], '阿兹瑙里骑兵 (骑乘单位所占人口空间 -20%)｜Aznauri Cavalry')
        self.assertEqual(by_en['Wei']['it'], '明光铠 (骑乘单位近战护甲 +4)｜Ming Guang Armor')
        self.assertEqual(by_en['Jurchens']['ct'], '强化堡垒 (防御工事每分钟恢复 500 生命值)｜Fortified Bastions')
        self.assertEqual(by_en['Jurchens']['bon'][1], '从封建时代开始，骑乘单位和火矛兵的攻击速度 +25%')
        self.assertEqual(by_en['Mapuche']['ct'], '马隆突袭 (掷石绳骑兵、投石手和掷矛手可造成穿透伤害)｜Malon')
        self.assertEqual(by_en['Mapuche']['bon'][3], '骑乘单位击败敌军时生成的黄金 +3')
        self.assertEqual(by_en['Bohemians']['it'], '胡斯革新 (僧侣和修道院科技消耗食物，而不消耗黄金)｜Hussite Reforms')
        self.assertEqual(by_en['Varangians']['ct'], '文德尔传承 (骑士系可造成践踏伤害)｜Vendel Legacy')

        # 2) 全路径漂移 / 非法规则 fail-closed（逐条锁具体报错并验证零落盘）
        base_corr = json.loads((ROOT / 'data/sources/civ_text_corrections.json').read_text(encoding='utf-8'))
        fail_cases = [
            ('Saracens team-bonus source changed', {'Saracens': civ_spec['Saracens']}, {**zh, '1': zh['1'].replace('+2', '+9')}, en, None),
            ('Saracens team-bonus corrected text is empty', {'Saracens': civ_spec['Saracens']}, zh, en, {'Saracens': {**base_corr['Saracens'], 'tb': {**base_corr['Saracens']['tb'], 'corrected': '   '}}}),
            ('Saxons bonus 0 source changed', {'Saxons': civ_spec['Saxons']}, {**zh, '5': zh['5'].replace('+50', '+35')}, en, None),
            ('Saxons bonus 1 source changed', {'Saxons': civ_spec['Saxons']}, {**zh, '5': zh['5'].replace('步兵花费 -5%', '徒步士兵花费 -5%')}, en, None),
            ('Ethiopians unique-tech source changed', {'Ethiopians': civ_spec['Ethiopians']}, {**zh, '7': zh['7'].replace('伤害 -3', '伤害 -4')}, en, None),
            ('Ethiopians unique-tech correction mode is ambiguous', {'Ethiopians': civ_spec['Ethiopians']}, zh, en, {'Ethiopians': {'ct': {**base_corr['Ethiopians']['ct'], 'name_string_id': 17495}}}),
            ('Ethiopians unique-tech corrected text is empty', {'Ethiopians': civ_spec['Ethiopians']}, zh, en, {'Ethiopians': {'ct': {**base_corr['Ethiopians']['ct'], 'corrected': '  '}}}),
            ('Ethiopians unique-tech correction is invalid', {'Ethiopians': civ_spec['Ethiopians']}, zh, en, {'Ethiopians': {'ct': {**base_corr['Ethiopians']['ct'], 'corrected': '龙脉|注入'}}}),
            ('Ethiopians unique-tech correction is invalid', {'Ethiopians': civ_spec['Ethiopians']}, zh, en, {'Ethiopians': {'ct': {**base_corr['Ethiopians']['ct'], 'corrected': '龙脉｜注入'}}}),
            ('Ethiopians unique-tech correction is invalid', {'Ethiopians': civ_spec['Ethiopians']}, zh, en, {'Ethiopians': {'ct': {**base_corr['Ethiopians']['ct'], 'corrected': base_corr['Ethiopians']['ct']['original']}}}),
            ('Jurchens unique-tech correction is invalid', {'Jurchens': civ_spec['Jurchens']}, zh, en, {'Jurchens': {'ct': {'original': base_corr['Jurchens']['ct']['original'], 'name_only': True}}}),
            ('Jurchens unique-tech name is empty', {'Jurchens': civ_spec['Jurchens']}, {**zh, '17466': ' <br> '}, en, None),
            ('Jurchens unique-tech description separator changed', {'Jurchens': civ_spec['Jurchens']}, {**zh, '13': zh['13'].replace('加固堡垒 (防御工事每分钟恢复 500 生命值)', '加固堡垒：无括号')}, en, {'Jurchens': {'ct': {**base_corr['Jurchens']['ct'], 'original': '加固堡垒：无括号'}}}),
            ('Mapuche unique-tech correction is invalid', {'Mapuche': civ_spec['Mapuche']}, zh, en, {'Mapuche': {'ct': {'original': base_corr['Mapuche']['ct']['original'], 'name_string_id': 17495}}}),
            ('Varangians unique-tech source changed', {'Varangians': civ_spec['Varangians']}, {**zh, '19': zh['19'].replace('文德尔之遗', '文德尔传承')}, en, None),
            ('Varangians unique-tech name is empty', {'Varangians': civ_spec['Varangians']}, {**zh, '517015': '  '}, en, None),
        ]
        for needle, c_spec, z_map, e_map, corr_ov in fail_cases:
            with self.subTest(needle=needle, corr_override=bool(corr_ov)):
                r_bad, o_bad = _run_civs_build(c_spec, z_map, e_map, corr_ov)
                self.assertNotEqual(r_bad.returncode, 0)
                self.assertIn(needle, r_bad.stderr)
                self.assertIsNone(o_bad)

    def test_civs_build_archset_dat_mapping_and_fail_closed(self):
        def mk_text(desc, bonus, uu, ct, it, tb, unique_label, tech_label, team_label):
            return f'{desc}<br>\n• {bonus}<br>\n<b>{unique_label}</b>{uu}<br>\n<b>{tech_label}</b><br>\n• {ct}<br>\n• {it}<br>\n<b>{team_label}</b>{tb}'

        names = ['Britons', 'Franks', 'Byzantines', 'Mayans']
        civ_spec = {k: {'help_string_id': i * 2 + 1, 'name_string_id': i * 2 + 2} for i, k in enumerate(names)}
        zh, en = {}, {}
        for i, k in enumerate(names):
            zh[str(i * 2 + 1)] = mk_text(f'{k}定位', '加成', f'{k}独特单位', '城科 (说明)', '帝科 (说明)', '团队加成', '独特单位：', '独特科技：', '团队加成：')
            zh[str(i * 2 + 2)] = f'{k}中文'
            en[str(i * 2 + 1)] = mk_text(f'{k} desc', 'bonus', f'{k} UU', 'Castle (desc)', 'Imp (desc)', 'team', 'Unique Unit:', 'Unique Techs:', 'Team Bonus:')
            en[str(i * 2 + 2)] = k
        alias_rows = [
            {'Name': 'British', 'IconSet': 2},
            {'Name': 'French', 'IconSet': 2},
            {'Name': 'Byzantine', 'IconSet': 6},
            {'Name': 'Mayan', 'IconSet': 5},
            {'Name': 'Gaia', 'IconSet': 2},
        ]
        res, out = _run_civs_build(civ_spec, zh, en, {}, alias_rows)
        self.assertEqual(res.returncode, 0, res.stderr)
        by_en = {c['en']: c for c in out}
        self.assertEqual({k: by_en[k]['archSet'] for k in names}, {'Britons': 2, 'Franks': 2, 'Byzantines': 6, 'Mayans': 5})

        valid_rows = [{'Name': 'British', 'IconSet': 2}, {'Name': 'French', 'IconSet': 2}, {'Name': 'Byzantine', 'IconSet': 6}, {'Name': 'Mayan', 'IconSet': 5}]
        fail_cases = [
            ('missing dat IconSet for civilizations: Mayans', valid_rows[:-1]),
            ('Britons: duplicate dat civilization mapping for IconSet', valid_rows + [{'Name': 'Britons', 'IconSet': 2}]),
            ('dat Civs payload must be a list', {'Civs': valid_rows}),
        ]
        for invalid in (None, True, 1.5, 0, 14):
            rows = valid_rows[:1] + valid_rows[1:]
            rows[0] = {'Name': 'British', 'IconSet': invalid}
            fail_cases.append((f'Britons: invalid dat IconSet {invalid!r}', rows))
        for needle, rows in fail_cases:
            with self.subTest(needle=needle):
                r_bad, o_bad = _run_civs_build(civ_spec, zh, en, {}, rows)
                self.assertNotEqual(r_bad.returncode, 0)
                self.assertIn(needle, r_bad.stderr)
                self.assertIsNone(o_bad)

    def test_tech_text_corrections_and_committed_data_invariants(self):
        # 1) 带真实上游科技夹具的 techs_build 正例 + 全分支 fail-closed（assertRaisesRegex 锁具体分支）+ 上游漂移拦截（不调用 .dat）
        real_corr = json.loads((ROOT / 'data/sources/tech_text_corrections.json').read_text(encoding='utf-8'))
        mounted_specs = {
            39: ('Husbandry', '畜牧', 'Research', 3, 101, 10, 'Mounted Units move +10% faster.'),
            435: ('Bloodlines', '血统', 'Research', 2, 101, 110, 'Mounted Units +20 HP.'),
            574: ('Royal Heirs', '龙脉', 'UniqueTech', 3, 82, 33, 'Shotel Warriors and Camel Riders receive -3 damage from Mounted Units.'),
            924: ('Aznauri Cavalry', '阿兹瑙里骑兵', 'UniqueTech', 4, 82, 107, 'Mounted Units take -20% population space.'),
            1062: ('Ming-Kuang Armor', '明光铠', 'UniqueTech', 4, 82, 107, 'Mounted Units +4 melee armor.'),
        }

        def write_tech_cache(cache: Path, desc_875=None):
            (cache / 'trees').mkdir(parents=True, exist_ok=True)
            tech_meta = {'3': {'LanguageNameId': 7003, 'Cost': {'Wood': 750, 'Gold': 450}, 'ResearchTime': 60, 'Repeatable': True}, '875': {'LanguageNameId': 7875, 'Cost': {'Food': 50, 'Gold': 100}, 'ResearchTime': 25, 'Repeatable': False}}
            units_techs = [
                {'use_type': 'Tech', 'node_id': 3, 'name': 'Yeomen', 'name_string_id': 7003, 'node_type': 'UniqueTech', 'age_id': 3, 'building_id': 82, 'picture_index': 33, 'link_id': -1, 'link_node_type': 'Building', 'node_status': 'Research'},
                {'use_type': 'Tech', 'node_id': 875, 'name': 'Gambesons', 'name_string_id': 7875, 'node_type': 'Research', 'age_id': 3, 'building_id': 12, 'picture_index': 116, 'link_id': -1, 'link_node_type': 'Building', 'node_status': 'Research'},
            ]
            zh_map = {'5012': '兵营', '5082': '城堡', '5101': '马厩', '7003': '英皇侍卫', '28003': '研究<b>英皇侍卫</b> (‹cost›)<br>\n未校正说明。', '7875': '软甲', '28875': f"研究<b>软甲</b> (‹cost›)<br>\n{desc_875 if desc_875 is not None else real_corr['875']['desc']['original']}"}
            en_map = {'7003': 'Yeomen', '28003': 'Research <b>Yeomen</b> (‹cost›)<br>\nUncorrected en.', '7875': 'Gambesons', '28875': 'Research <b>Gambesons</b> (‹cost›)<br>\nMilitia-line, Fire Lancers and Varangian Guards +1 pierce armor.'}
            for tid, (nm_en, nm_zh, ntype, age, bld, pic, en_desc) in mounted_specs.items():
                lid = 7000 + tid
                tech_meta[str(tid)] = {'LanguageNameId': lid, 'Cost': {'Food': 150}, 'ResearchTime': 40, 'Repeatable': False}
                units_techs.append({'use_type': 'Tech', 'node_id': tid, 'name': nm_en, 'name_string_id': lid, 'node_type': ntype, 'age_id': age, 'building_id': bld, 'picture_index': pic, 'link_id': -1, 'link_node_type': 'Building', 'node_status': 'Research'})
                zh_map[str(lid)] = nm_zh
                zh_map[str(lid + 21000)] = f"研究<b>{nm_zh}</b> (‹cost›)<br>\n{real_corr[str(tid)]['desc']['original']}"
                en_map[str(lid)] = nm_en
                en_map[str(lid + 21000)] = f'Research <b>{nm_en}</b> (‹cost›)<br>\n{en_desc}'
            (cache / 'data.json').write_text(json.dumps({'civs': {'Britons': {'internal_name': 'Britons'}}, 'data': {'Tech': tech_meta}}), encoding='utf-8')
            (cache / 'zh.json').write_text(json.dumps(zh_map, ensure_ascii=False), encoding='utf-8')
            (cache / 'en.json').write_text(json.dumps(en_map, ensure_ascii=False), encoding='utf-8')
            (cache / 'trees/BRITONS.json').write_text(json.dumps({'buildings': [{'building_id': 12, 'name': 'Barracks', 'name_string_id': 5012}, {'building_id': 82, 'name': 'Castle', 'name_string_id': 5082}, {'building_id': 101, 'name': 'Stable', 'name_string_id': 5101}], 'units_techs': units_techs}), encoding='utf-8')

        with tempfile.TemporaryDirectory() as d:
            cache = Path(d) / 'cache'
            write_tech_cache(cache)
            # 正例：全部 6 项校正生效，descEn 与未校正项 3 保持原样，且 .dat ResearchAt 覆盖生效
            dat_techs = [{'ResearchAt': [], 'RequiredTechs': []} for _ in range(1100)]
            dat_techs[875] = {'ResearchAt': [(12, 0)], 'RequiredTechs': []}
            rows = techs_build.build_techs(cache, copy.deepcopy(real_corr), lambda: dat_techs)
            by_id = {r['id']: r for r in rows}
            for raw_id, fields in real_corr.items():
                self.assertEqual(by_id[int(raw_id)]['desc'], fields['desc']['corrected'])
            self.assertEqual(by_id[875]['descEn'], 'Militia-line, Fire Lancers and Varangian Guards +1 pierce armor.')
            self.assertEqual((by_id[3]['desc'], by_id[3]['descEn'], by_id[3]['repeatable'], by_id[875]['bz']), ('未校正说明。', 'Uncorrected en.', True, '兵营'))

            # 逐分支 fail-closed（在 load_dat_techs 前拦截，regex 锁死具体错误）
            valid_rule = real_corr['875']['desc']
            for regex, bad_payload in (
                (r'invalid tech text corrections root', []),
                (r"invalid tech id '0875'", {'0875': {'desc': valid_rule}}),
                (r'tech 999999 missing from upstream data', {'999999': {'desc': valid_rule}}),
                (r'tech 875 correction fields must be non-empty object', {'875': {}}),
                (r"tech 875 unsupported correction field 'descEn'", {'875': {'descEn': valid_rule}}),
                (r'tech 875 desc invalid correction rule', {'875': {'desc': {**valid_rule, 'corrected': '  '}}}),
                (r'tech 875 desc invalid correction rule', {'875': {'desc': {**valid_rule, 'corrected': valid_rule['original']}}}),
                (r'tech 875 desc invalid correction rule', {'875': {'desc': {**valid_rule, 'source': ''}}}),
            ):
                with self.subTest(regex=regex):
                    with self.assertRaisesRegex(ValueError, regex):
                        techs_build.build_techs(cache, copy.deepcopy(bad_payload), lambda: (_ for _ in ()).throw(AssertionError('dat called')))

            # 上游文本漂移（包括已改写或全新文案）fail-closed 且不触发 .dat
            for drifted in (valid_rule['corrected'], '上游已更新文案。'):
                drift_cache = Path(d) / ('drift_' + str(abs(hash(drifted))))
                write_tech_cache(drift_cache, desc_875=drifted)
                with self.assertRaisesRegex(ValueError, r'tech 875 desc source changed'):
                    techs_build.build_techs(drift_cache, copy.deepcopy(real_corr), lambda: (_ for _ in ()).throw(AssertionError('dat called')))

        # 已提交 civs.json / techs.json / units.json / effects.json / page-metadata.json 术语一致性不变量
        civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        by_en = {c['en']: c for c in civs}
        self.assertEqual((by_en['Saracens']['tb'], by_en['Saracens']['tbEn']), ('步弓手和掷矛手对建筑的攻击力 +3', 'Foot Archers and Skirmishers +3 attack vs. buildings'))
        self.assertEqual(by_en['Chinese']['bon'][2], '城镇中心的视野 +7，提供的人口空间 +15')
        self.assertEqual(by_en['Saxons']['bon'][0], '磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10')
        self.assertEqual(by_en['Saxons']['bon'][1], '每控制一个城镇中心或城堡，徒步士兵（步兵、步弓手与掷矛手）花费 -5% (最多 -20%)')
        self.assertEqual(by_en['Varangians']['ct'], '文德尔传承 (骑士系可造成践踏伤害)｜Vendel Legacy')
        self.assertNotIn('文德尔之遗', json.dumps(civs, ensure_ascii=False))
        arch_counts = {}
        for c in civs:
            self.assertIs(type(c['archSet']), int, c['en'])
            self.assertGreaterEqual(c['archSet'], 1, c['en'])
            self.assertLessEqual(c['archSet'], 13, c['en'])
            arch_counts[c['archSet']] = arch_counts.get(c['archSet'], 0) + 1
            for txt in [c['ct'], c['it'], c['tb'], *c['bon']]:
                self.assertNotIn('骑兵单位', txt, c['en'])
                self.assertNotIn('骑马单位', txt, c['en'])
        self.assertEqual([arch_counts.get(i, 0) for i in range(1, 14)], [3, 5, 10, 4, 2, 8, 4, 6, 2, 3, 2, 4, 3])
        for en, arch_set in {'Aztecs': 5, 'Britons': 2, 'Franks': 2, 'Byzantines': 6, 'Mayans': 5, 'Incas': 12, 'Danes': 13, 'Khitans': 3}.items():
            self.assertEqual(by_en[en]['archSet'], arch_set, en)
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

    def test_techs_build_filters_fake_pre_against_dat_required_techs(self):
        # 上游科技树将挂在建筑 199（养鱼场）下的钓线标为 Research/199，须对照 .dat RequiredTechs 拦截假前置。
        specs = [(199, 'Fletching', '箭羽', 103, 2, -1, 'Building'), (200, 'Bodkin Arrow', '锥子箭', 103, 3, 199, 'Research'),
                 (906, 'Fishing Lines', '钓线', 45, 2, 199, 'Research'), (65, 'Gillnets', '刺网', 45, 3, 906, 'Research'),
                 (1100, 'Out Of Bounds', '越界', 45, 3, 199, 'Research')]
        with tempfile.TemporaryDirectory() as d:
            cache = Path(d) / 'cache'
            (cache / 'trees').mkdir(parents=True)
            meta = {str(tid): {'LanguageNameId': 7000 + tid, 'Cost': {'Food': 100}, 'ResearchTime': 30} for tid, *_ in specs}
            nodes = [{'use_type': 'Tech', 'node_id': tid, 'name': ename, 'name_string_id': 7000 + tid, 'node_type': 'Research',
                      'age_id': age, 'building_id': bld, 'picture_index': tid, 'link_id': link, 'link_node_type': ltype, 'node_status': 'Research'}
                     for tid, ename, _, bld, age, link, ltype in specs]
            (cache / 'data.json').write_text(json.dumps({'civs': {'Franks': {'internal_name': 'Franks'}}, 'data': {'Tech': meta}}), encoding='utf-8')
            (cache / 'zh.json').write_text(json.dumps({'5045': '船坞', '5103': '铁匠铺', **{str(7000 + tid): z for tid, _, z, *_ in specs}}, ensure_ascii=False), encoding='utf-8')
            (cache / 'en.json').write_text(json.dumps({str(7000 + tid): e for tid, e, *_ in specs}), encoding='utf-8')
            (cache / 'trees/FRANKS.json').write_text(json.dumps({'buildings': [{'building_id': 45, 'name': 'Dock', 'name_string_id': 5045}, {'building_id': 103, 'name': 'Blacksmith', 'name_string_id': 5103}], 'units_techs': nodes}), encoding='utf-8')
            dat_techs = [{'ResearchAt': [], 'RequiredTechs': []} for _ in range(1100)]
            dat_techs[199]['RequiredTechs'], dat_techs[200]['RequiredTechs'] = [101, -1], [102, 199, -1]
            dat_techs[906]['RequiredTechs'], dat_techs[65]['RequiredTechs'] = [101, 758, -1], [102, 912, 906, -1]
            by_id = {r['id']: r for r in techs_build.build_techs(cache, {}, lambda: dat_techs)}
            self.assertEqual({tid: by_id[tid]['pre'] for tid, *_ in specs}, {199: None, 200: 199, 906: None, 65: 906, 1100: None})
        committed = {t['id']: t for t in json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))}
        self.assertEqual((committed[906]['pre'], committed[65]['pre'], committed[199]['pre'], committed[200]['pre']), (None, 906, None, 199))


if __name__ == '__main__':
    unittest.main()
