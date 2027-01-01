"""eco_build（渔船倍率、禁用科技、大干道、农田依赖、越南免单资源、七项文明供给）与 army_research_build 回归校验。"""
import contextlib
import copy
import io
import json
import math
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import eco_build  # noqa: E402


def _export_eco(data):
    with tempfile.TemporaryDirectory(prefix='eco-build-test-') as d:
        root = Path(d)
        for sub in ('data/game', 'data/reports', 'docs/reports'):
            (root / sub).mkdir(parents=True)
        for name in ('units', 'techs', 'buildings', 'civs', 'effects'):
            shutil.copyfile(ROOT / f'data/game/{name}.json', root / f'data/game/{name}.json')
        with patch.object(eco_build, 'ROOT', root), patch.object(eco_build, 'load', return_value=data), contextlib.redirect_stdout(io.StringIO()):
            eco_build.main()
        return (
            (root / 'data/game/eco.json').read_text(encoding='utf-8'),
            (root / 'data/reports/eco-data.json').read_text(encoding='utf-8'),
        )


class EcoAndArmyBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = eco_build.load()
        cls.checked_eco_text = (ROOT / 'data/game/eco.json').read_text(encoding='utf-8')
        cls.checked_eco = json.loads(cls.checked_eco_text)
        cls.checked_report_text = (ROOT / 'data/reports/eco-data.json').read_text(encoding='utf-8')
        cls.gen_eco_text, cls.gen_report_text = _export_eco(cls.data)
        cls.gen_eco = json.loads(cls.gen_eco_text)

    def test_eco_deterministic_reexport_fishing_vietnam_and_farm_food(self):
        self.assertEqual((self.gen_eco_text, self.gen_report_text), (self.checked_eco_text, self.checked_report_text))
        eco_build.validate_civ_supply(self.checked_eco['civSupply'])
        rep = json.loads(self.gen_report_text)
        self.assertEqual((rep['differences'], rep['missingInDat']), ([], []))
        self.assertIn('深海倍率 1.75，养鱼场倍率 1.45', eco_build.report_view(self.gen_eco, rep))
        self.assertEqual((self.gen_eco['fishingShip']['deepFishMultiplier'], self.gen_eco['fishingShip']['fishTrapMultiplier']), (1.75, 1.45))

        # 渔船倍率提取器归一与 fail-closed
        self.assertEqual(eco_build._fishing_task_multiplier([{'Value': 1.4500000476837158}], lambda _: True, 't'), 1.45)
        self.assertEqual(eco_build._fishing_task_multiplier([{'Value': 0}], lambda _: True, 'z'), 0.0)
        for bad_rows in ([], [{'Value': 1.45}, {'Value': 1.5}], [{'Value': math.nan}], [{'Value': True}], [{'Value': -0.1}]):
            with self.assertRaises(ValueError):
                eco_build._fishing_task_multiplier(bad_rows, lambda _: True, 'bad')

        # 越南免木不等于免费科技；真实自动免费科技保留；split_tree_effects 守卫
        tree_fx = lambda civ: [e for r in self.gen_eco['civEco'][civ] if r['source'] == 'tree' for e in r['effects']]
        vn = tree_fx('Vietnamese')
        self.assertIn({'kind': 'techCost', 'tech': 202, 'techName': 'Double Bit Axe', 'res': 'Wood', 'op': 'set', 'v': 0}, vn)
        self.assertEqual([e['techName'] for e in vn if e['kind'] == 'freeTech'], ['Conscription'])
        self.assertFalse(any(e['kind'] == 'freeTech' for e in tree_fx('Spanish')))
        self.assertEqual({e['techName'] for e in tree_fx('Franks') if e['kind'] == 'freeTech'}, {'Horse collar', 'Heavy plow', 'Crop rotation'})
        self.assertEqual(eco_build.split_tree_effects([{'kind': 'techCost', 'tech': 202, 'techName': 'Double Bit Axe', 'res': 'Wood', 'op': 'set', 'v': 0}, {'kind': 'techTime', 'tech': 322, 'techName': 'Murder Holes', 'op': 'set', 'v': 0}]), ([{'kind': 'techCost', 'tech': 202, 'techName': 'Double Bit Axe', 'res': 'Wood', 'op': 'set', 'v': 0}], ['Murder Holes']))

        # 农田依赖命令 depRes / resourceBaseline / resourceStorageEvidence
        fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        horse = next(x for x in self.checked_eco['ecoTechs']['14']['effects'] if x.get('res') == 36)
        self.assertEqual((horse['op'], horse['depRes'], horse['resMode'], horse['v']), ('dep-add', 69, 1, 75))
        dom = next(x for x in fx['techs']['Domestication']['eco'] if x.get('res') == 288)
        self.assertEqual((dom['op'], dom['depRes'], dom['resMode']), ('dep-add', 69, 1))
        bl = self.checked_eco['resourceBaseline']
        self.assertEqual((bl['farmFoodResource36'], bl['farmFoodDependencyResource69'], bl['fishTrapFoodResource88'], bl['consistentNonGaiaCivs']), (175, 1, 700, 62))
        self.assertEqual((bl['pastureFoodResource288'], bl['pastureAnimalsResource289']), (345, 3))
        self.assertTrue(bl['consistent']['288'])
        self.assertNotIn('289', bl['consistent'])
        self.assertEqual(self.checked_eco['resourceStorageEvidence']['fishTrap'][0], {'unitId': 199, 'resourceType': 17, 'amount': 15, 'flag': 0})
        self.assertEqual(self.checked_eco['resourceStorageEvidence']['pasture'][0], {'unitId': 1897, 'resourceType': 0, 'amount': 15.0, 'flag': 0})
        self.assertEqual(
            self.checked_eco['resourceStorageEvidence']['pastureAnimals'],
            [
                {'unitId': 1899, 'resourceType': 0, 'amount': 100.0, 'flag': 0},
                {'unitId': 1900, 'resourceType': 0, 'amount': 100.0, 'flag': 0},
            ],
        )

    def test_eco_disabled_civs_grand_trunk_and_civ_supply_invariants(self):
        # 1) ecoTechDisabledCivs 与 56 国科技树一致 + fail-closed
        trees = json.loads((ROOT / 'data/game/trees.json').read_text(encoding='utf-8'))
        civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        disabled = self.checked_eco['ecoTechDisabledCivs']
        self.assertEqual(sorted(disabled, key=int), ['13', '14', '55', '182', '202', '203', '213', '221', '249', '278', '279'])
        lit = {c['en']: {cell[3] for blk in trees['t'][c['en']] for cell in blk[3] if cell[2] == 't' and cell[4] == 1} for c in civs}
        for tid_s in disabled:
            self.assertEqual(disabled[tid_s], sorted(c['en'] for c in civs if int(tid_s) not in lit[c['en']]), tid_s)
        self.assertEqual((disabled['13'], len(disabled['182']), len(disabled['221']), len(disabled['279'])), (['Khitans'], 13, 20, 19))
        for bad_d in (True, '221', float('nan'), 221.5):
            with self.assertRaises(ValueError):
                eco_build.extract_disabled_gather_techs([{'Type': 102, 'D': bad_d}], {221}, 'Bad')

        # 2) civEcoTechs 仅大干道 506；ecoTechs 保持 26 项
        self.assertEqual((len(self.checked_eco['ecoTechs']), list(self.checked_eco['civEcoTechs'])), (26, ['506']))
        gtr = self.checked_eco['civEcoTechs']['506']
        self.assertEqual((gtr['civ'], gtr['en'], gtr['age'], gtr['cost']), ('Hindustanis', 'Grand Trunk Road', 3, {'Food': 250, 'Wood': 200}))

        # 3) civSupply 七项精确锚点（大商站/葡萄园/纸币/强化教堂/瞿折罗磨坊/契丹牧场/屯田）
        cs = self.checked_eco['civSupply']
        self.assertEqual(cs['feitoria']['ratesPerSecond'], {'Food': 1.6, 'Wood': 0.7, 'Gold': 1.0, 'Stone': 0.3})
        self.assertEqual(cs['feitoria']['population'], 20)
        self.assertEqual(cs['vineyards'], {'civ': 'Burgundians', 'tech': 754, 'effectId': 790, 'age': 3, 'researchBuilding': 82, 'res236': 2.0, 'effectFunction': 14})
        self.assertEqual((cs['paperMoney']['baseRes266'], [t['mul'] for t in cs['paperMoney']['lumberTiers']]), (1.5, [1.2, 1.2, 1.1]))
        self.assertEqual((cs['fortifiedChurch']['civ'], cs['fortifiedChurch']['workRateMultiplier'], cs['fortifiedChurch']['radiusTiles']), ('Georgians', 1.1, 9))
        self.assertEqual((cs['gurjaraMill']['res254'], cs['gurjaraMill']['formulaDivisor'], cs['gurjaraMill']['capacityPerMill']), (15.0, 200, 10))
        kp = cs['khitanPasture']
        self.assertEqual((kp['cost'], kp['maxWorkers'], kp['steadyRateClosed']), ({'Wood': 110}, 2, False))
        self.assertEqual(
            (kp['annexBuilding'], kp['footprintTiles'], kp['baseFood'], kp['baseAnimals'], kp['foodPerAnimal']),
            (1890, 4, 345, 3, 115),
        )
        self.assertEqual((kp['ageFood'], kp['ageAnimals']), ([345, 460, 690, 1035], [3, 4, 6, 9]))
        self.assertEqual(
            kp['upgradeSteps'],
            [
                {'tech': 1014, 'age': 2, 'addFood': 115, 'addAnimals': 1},
                {'tech': 1013, 'age': 3, 'addFood': 230, 'addAnimals': 2},
                {'tech': 1012, 'age': 4, 'addFood': 345, 'addAnimals': 3},
            ],
        )
        self.assertEqual(cs['tuntian'], {'civ': 'Wei', 'tech': 1061, 'effectId': 1061, 'age': 3, 'researchBuilding': 82, 'res287': 3.0, 'effectFunction': 4, 'periodSeconds': 100})
        self.assertEqual(cs['saxonsDropOff'], {'age': 1, 'buildTime': 35, 'buildings': [68, 562, 584], 'civ': 'Saxons', 'cost': {'Wood': 100}, 'effectId': 1465, 'grant': {'Food': 35, 'Stone': 10}, 'storageFlag': 8, 'tech': 1465})
        self.assertEqual(cs['saxonsFootDiscount'], {'age': 1, 'builtEffectFunction': 38, 'builtTech': 1498, 'civ': 'Saxons', 'countBuildings': [82, 109, 71, 141, 142], 'counterRes': 275, 'destroyedEffectFunction': 39, 'destroyedTech': 1497, 'effectId': 1469, 'maxStacks': 4, 'stacking': 'linear', 'stepDiscount': 0.05, 'targetClasses': [6, 0, 44], 'tech': 1469})

        # 4) 篡改反例 fail-closed（大商站缺任务 / 错文明 / 养鱼场缺失 / 牧场畸形储量 / validate_civ_supply 拒收）
        for mut in (
            lambda d: d['Tasks'].__setitem__('1021', d['Tasks']['1021'][:3]),
            lambda d: d['Techs'][754].__setitem__('Civ', 1),
            lambda d: d['Tasks'].__setitem__('13', [t for t in d['Tasks']['13'] if not (t.get('Action') == 5 and t.get('Unit') == 199)]),
            lambda d: d['Civs'][1]['Units'][1889].__setitem__('OutlineSizeX', 1.5),
            lambda d: d['Civs'][1]['Units'][1890].__setitem__('OutlineSizeX', 2.0),
            lambda d: d['Effects'][d['Techs'][1012]['EffectID']]['EffectCommands'][0].__setitem__('D', 346.0),
        ):
            m = copy.deepcopy(self.data)
            mut(m)
            with self.assertRaises(ValueError):
                _export_eco(m)
        bad_cs_1036 = copy.deepcopy(cs)
        bad_cs_1036['khitanPasture']['ageFood'] = [345, 460, 690, 1036]
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(bad_cs_1036)
        bad_cs_base = copy.deepcopy(cs)
        bad_cs_base['khitanPasture']['ageFood'] = [340, 460, 690, 1035]
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(bad_cs_base)
        bad_cs_step = copy.deepcopy(cs)
        bad_cs_step['khitanPasture']['upgradeSteps'][0]['addFood'] = 116
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(bad_cs_step)
        # 5) 撒克逊 1469 (C=66 / 升级 2717 / 缺失 / 重复) 与 1465 (ResourceStorages flag!=8) fail-closed
        def mut_1469_c(d):
            for c in d['Effects'][d['Techs'][1469]['EffectID']]['EffectCommands']:
                if c.get('Type') == 0 and c.get('A') == 82:
                    c['C'] = 57
        def mut_1469_missing(d):
            e = d['Effects'][d['Techs'][1469]['EffectID']]
            e['EffectCommands'] = [c for c in e['EffectCommands'] if not (c.get('Type') == 0 and c.get('A') == 109)]
        def mut_1469_dup(d):
            d['Effects'][d['Techs'][1469]['EffectID']]['EffectCommands'].append({'Type': 0, 'A': 82, 'B': -1, 'C': 66, 'D': 2716.0})
        def mut_1469_upgrade(d):
            e = d['Effects'][d['Techs'][1469]['EffectID']]
            e['EffectCommands'] = [c for c in e['EffectCommands'] if not (c.get('Type') == 3 and c.get('A') == 890)]
        def mut_1465_flag(d):
            d['Civs'][1]['Units'][68]['ResourceStorages'] = [[4, 0.0, 4], [2, 0.0, 0], [0, 0.0, 8]]
        for mut in (mut_1469_c, mut_1469_missing, mut_1469_dup, mut_1469_upgrade, mut_1465_flag):
            m = copy.deepcopy(self.data)
            mut(m)
            with self.assertRaises(ValueError):
                _export_eco(m)
        d934 = copy.deepcopy(self.data)
        d934['Techs'][934]['EffectID'] = -1
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(json.loads(_export_eco(d934)[0])['civSupply'])

    def test_eco_building_pop_exact_and_fail_closed(self):
        bp = self.checked_eco['buildingPop']
        self.assertEqual(bp['base'], {'70': 5, '82': 20, '109': 5, '1251': 20, '1734': 5, '2556': 5})
        self.assertEqual(bp['civAdd'], {'Incas': {'tech': 495, 'effectId': 550, 'buildings': {'70': 5, '2556': 5}}})
        eco_build.validate_building_pop(bp)

        # 反例 1：篡改 Tech 495 归属文明
        m_civ = copy.deepcopy(self.data)
        m_civ['Techs'][495]['Civ'] = 1
        with self.assertRaises(ValueError):
            _export_eco(m_civ)

        # 反例 2：向 Effect 550 注入重复的对房屋 70 attr 21 命令
        m_dup = copy.deepcopy(self.data)
        e550 = m_dup['Techs'][495]['EffectID']
        m_dup['Effects'][e550]['EffectCommands'].append({'Type': 4, 'A': 70, 'B': -1, 'C': 21, 'D': 5.0})
        with self.assertRaises(ValueError):
            _export_eco(m_dup)

        # 反例 3：篡改 Tech 495 房屋增量 D 为非法非正整数
        m_bad_d = copy.deepcopy(self.data)
        e550 = m_bad_d['Techs'][495]['EffectID']
        for cmd in m_bad_d['Effects'][e550]['EffectCommands']:
            if cmd.get('Type') == 4 and cmd.get('A') == 70 and cmd.get('C') == 21:
                cmd['D'] = 0.0
        with self.assertRaises(ValueError):
            _export_eco(m_bad_d)

        # 反例 4：向其他文明自动科技注入未登记的对 70/2556 attr 21 命令
        m_unknown = copy.deepcopy(self.data)
        m_unknown['Effects'].append({'Name': 'UnknownPop', 'EffectCommands': [{'Type': 4, 'A': 2556, 'B': -1, 'C': 21, 'D': 5.0}]})
        m_unknown['Techs'].append({
            'Name': 'FakeCivPop',
            'EffectID': len(m_unknown['Effects']) - 1,
            'Civ': 1,
            'RequiredTechs': [-1] * 6,
            'RequiredTechCount': 0,
            'ResearchLocation': -1,
            'ResearchAt': [],
            'ResearchTime': 0,
            'Cost': [],
        })
        with self.assertRaises(ValueError):
            _export_eco(m_unknown)

        # 团队加成建筑人口（达罗毗荼 Eff 839 + 斯拉夫 Tech 721/Eff 758 + 图皮 Tech 1403/Eff 1403）精确值与 fail-closed 负例
        self.assertEqual(bp['team'], {
            'Dravidians': {'1189': 5, '133': 5, '45': 5, '47': 5, '51': 5},
            'Slavs': {'10': 5, '101': 5, '12': 5, '132': 5, '14': 5, '150': 5, '153': 5, '20': 5, '49': 5, '498': 5, '86': 5, '87': 5},
            'Tupi': {'1251': 10, '1665': 10, '234': 10, '235': 10, '236': 10, '79': 10, '82': 10},
        })
        self.assertNotIn('82', bp['team']['Slavs'])
        self.assertNotIn('598', bp['team']['Tupi'])
        dr_id = next(i for i, c in enumerate(self.data['Civs']) if c.get('Name') == 'Dravidians')
        dr_eff = self.data['Civs'][dr_id]['TeamBonusID']
        # 团队负例 1：非 Type=0 命令
        m_t_type = copy.deepcopy(self.data)
        for cmd in m_t_type['Effects'][dr_eff]['EffectCommands']:
            if cmd.get('C') == 21 and cmd.get('A') == 45:
                cmd['Type'] = 4
        with self.assertRaises(ValueError):
            _export_eco(m_t_type)
        # 团队负例 2：按类命令（B != -1）
        m_t_cls = copy.deepcopy(self.data)
        for cmd in m_t_cls['Effects'][dr_eff]['EffectCommands']:
            if cmd.get('C') == 21 and cmd.get('A') == 45:
                cmd['B'] = 3
        with self.assertRaises(ValueError):
            _export_eco(m_t_cls)
        # 团队负例 3：目标建筑基础 PopSpace 非零（房屋 70）
        m_t_house = copy.deepcopy(self.data)
        m_t_house['Effects'][dr_eff]['EffectCommands'].append({'Type': 0, 'A': 70, 'B': -1, 'C': 21, 'D': 10.0})
        with self.assertRaises(ValueError):
            _export_eco(m_t_house)
        # 团队负例 4：同一文明团队加成重复目标建筑 45
        m_t_dup = copy.deepcopy(self.data)
        m_t_dup['Effects'][dr_eff]['EffectCommands'].append({'Type': 0, 'A': 45, 'B': -1, 'C': 21, 'D': 5.0})
        with self.assertRaises(ValueError):
            _export_eco(m_t_dup)

        # 轨 2 负例（含排雷 #10 d721）：D 等于基值 / 重复目标 / 非法空类交集 / 未登记自动团队科技 / Tech 721 EffectID=-1
        m_t_eq = copy.deepcopy(self.data)
        e1403 = m_t_eq['Techs'][1403]['EffectID']
        for cmd in m_t_eq['Effects'][e1403]['EffectCommands']:
            if cmd.get('A') == 82 and cmd.get('C') == 21:
                cmd['D'] = 20.0
        with self.assertRaises(ValueError):
            _export_eco(m_t_eq)

        m_t_tdup = copy.deepcopy(self.data)
        e1403 = m_t_tdup['Techs'][1403]['EffectID']
        m_t_tdup['Effects'][e1403]['EffectCommands'].append({'Type': 10, 'A': 79, 'B': -1, 'C': 21, 'D': 10.0})
        with self.assertRaises(ValueError):
            _export_eco(m_t_tdup)

        m_t_empty = copy.deepcopy(self.data)
        e1403 = m_t_empty['Techs'][1403]['EffectID']
        for cmd in m_t_empty['Effects'][e1403]['EffectCommands']:
            if cmd.get('A') == -1 and cmd.get('B') == 52:
                cmd['B'] = 999
        with self.assertRaises(ValueError):
            _export_eco(m_t_empty)

        m_t_unreg = copy.deepcopy(self.data)
        m_t_unreg['Effects'].append({'Name': 'FakeTeamPop', 'EffectCommands': [{'Type': 10, 'A': 12, 'B': -1, 'C': 21, 'D': 5.0}]})
        m_t_unreg['Techs'].append({
            'Name': 'FakeTeamPopTech',
            'EffectID': len(m_t_unreg['Effects']) - 1,
            'Civ': 1,
            'RequiredTechs': [-1] * 6,
            'RequiredTechCount': 0,
            'ResearchLocation': -1,
            'ResearchAt': [],
            'ResearchTime': 0,
            'Cost': [],
        })
        with self.assertRaises(ValueError):
            _export_eco(m_t_unreg)

        d721 = copy.deepcopy(self.data)
        d721['Techs'][721]['EffectID'] = -1
        with self.assertRaises(ValueError):
            eco_build.validate_building_pop(json.loads(_export_eco(d721)[0])['buildingPop'])

        # 未登记正人口目录建筑 fail-closed
        m_cat = copy.deepcopy(self.data)
        m_cat['Civs'][1]['Units'][1665]['PopSpace'] = 5.0
        with self.assertRaises(ValueError):
            _export_eco(m_cat)

    def test_army_research_build_team_disables_enables_and_dead_tech_stripping(self):
        units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        du = [{'Class': 0, 'Projectiles': [-1, -1], 'ChargeProjectile': -1, 'ChargeEvent': 0, 'RechargeRate': 0, 'Transform': -1} for _ in range(max(u['id'] for u in units) + 1)]
        fake = {
            'Techs': [
                {'Name': 'Champi', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 12, 'ResearchTime': 0, 'Cost': []},
                {'Name': 'Hidden', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': -1, 'ResearchTime': 0, 'Cost': []},
                {'Name': 'Dead', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 1, 'ResearchLocation': -1, 'ResearchTime': 0, 'Cost': []},
                {'Name': 'BuildTriggered', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 1, 'ResearchLocation': -1, 'ResearchTime': 0, 'Cost': []},
            ],
            'Effects': [
                {'Name': 'En', 'EffectCommands': [{'Type': 2, 'A': 2550, 'B': 1, 'C': -1, 'D': 0.0}]},
                {'Name': 'Tree', 'EffectCommands': [{'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 265.0}, {'Type': 8, 'A': 1451, 'B': 12, 'C': -1, 'D': 1.0}, {'Type': 18, 'A': 599, 'B': 12, 'C': -1, 'D': 1.0}, {'Type': 8, 'A': 999, 'B': 5, 'C': -1, 'D': 1.0}]},
                {'Name': 'Team', 'EffectCommands': [{'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 656.0}]},
            ],
            'Civs': [{'Name': 'Gaia', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': du}, {'Name': 'Vietnamese', 'TechTreeID': 1, 'TeamBonusID': 2, 'Units': du}],
            'BuildTech': {'1118': 3},
        }
        built = army_research_build.hydrate_data(army_research_build.build(fake))
        self.assertEqual((built['nodes']['0']['name'], built['nodes']['1']['name']), ('启用：蔷琵斥候', None))
        self.assertEqual((built['civs']['Vietnamese']['disabled'], built['civs']['Vietnamese']['enabled']), ([265, 656], [599, 1451]))
        self.assertEqual((built['nodes']['2']['enables'], built['nodes']['3']['enables']), ([], [2550]))

        ar = army_research_build.hydrate_data(json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8')))
        self.assertEqual((len(ar['nodes']), ar['nodes']['1350']['name']), (1510, '启用：蔷琵斥候'))
        self.assertIn(656, ar['civs']['Vietnamese']['disabled'])
        for civ in ('Incas', 'Mapuche', 'Muisca', 'Tupi'):
            self.assertTrue({1350, 1402, 1351, 1352}.issubset(ar['civs'][civ]['enabled']))
        for dead in ('396', '598'):
            self.assertEqual((ar['nodes'][dead]['enables'], ar['nodes'][dead]['combatUnits']), ([], []))

    def test_unreachable_hidden_techs_closure_and_eco_guard(self):
        # 1) 真实固定 .dat 不可达闭包命中非标准起始/后帝王与 GS 衍生行，且不误杀建筑影子/部分依赖/Loc=0 文明身份科技
        techs = self.data['Techs']
        bad = eco_build.unreachable_hidden_techs(techs)
        self.assertTrue({298, 309, 311, 606, 636, 790, 791, 871, 872, 873, 310}.issubset(bad))
        self.assertTrue({107, 307, 308, 722}.isdisjoint(bad))
        self.assertTrue({45, 135, 1221}.isdisjoint(bad))
        loc0_ids = {i for i, t in enumerate(techs) if t['ResearchLocation'] == 0}
        self.assertGreaterEqual(len(loc0_ids), 62)
        self.assertTrue(loc0_ids.isdisjoint(bad))

        # 2) 已提交 data/game/eco.json civEco 共 258 行，零包含剔除 5 行及非标准起始依赖
        all_rows = [r for rows in self.checked_eco['civEco'].values() for r in rows]
        self.assertEqual(len(all_rows), 258)
        for r in all_rows:
            self.assertNotIn(r.get('tech'), {871, 872, 873, 790, 791})
            self.assertTrue(set(r.get('requires', [])).isdisjoint({298, 309, 311, 636, 606}))

        # 3) 合成用例：两跳依赖传播、部分依赖放行、reqs==[] 影子科技保护、Loc=0 非种子
        synthetic = [
            {'ResearchLocation': -1, 'Cost': [[0, 1, 1]], 'ResearchTime': 0, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 0},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 1, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 0},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 0, 'RequiredTechs': [0], 'RequiredTechCount': 1},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 0, 'RequiredTechs': [2], 'RequiredTechCount': 1},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 0, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 1},
            {'ResearchLocation': 0, 'Cost': [[1, 1, 1]], 'ResearchTime': 5, 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 0},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 0, 'RequiredTechs': [0, 4, 5], 'RequiredTechCount': 2},
            {'ResearchLocation': -1, 'Cost': [], 'ResearchTime': 0, 'RequiredTechs': [1, 4], 'RequiredTechCount': 2},
        ]
        self.assertEqual(eco_build.unreachable_hidden_techs(synthetic), {0, 1, 2, 3, 7})

    def test_bonus_free_eco_techs_in_place_and_military_negative_guards(self):
        # 1) split_tree_effects 白名单：默认全拆；限定 ecoTechs 时保留非白名单 techCost/techTime:set:0
        sample = [
            {'kind': 'techTime', 'tech': 202, 'techName': 'Double Bit Axe', 'op': 'set', 'v': 0},
            {'kind': 'techCost', 'tech': 202, 'techName': 'Double Bit Axe', 'op': 'set', 'v': 0},
            {'kind': 'techTime', 'tech': 693, 'techName': 'Militia Line', 'op': 'set', 'v': 0},
            {'kind': 'techCost', 'tech': 693, 'techName': 'Militia Line', 'op': 'set', 'v': 0},
        ]
        default_tree, default_free = eco_build.split_tree_effects(sample)
        self.assertEqual((default_tree, default_free), ([], ['Double Bit Axe', 'Militia Line']))
        filtered_tree, filtered_free = eco_build.split_tree_effects(sample, {202})
        self.assertEqual(filtered_free, ['Double Bit Axe'])
        self.assertEqual([x['tech'] for x in filtered_tree], [693, 693])

        # 2) 已生成 eco.json：civEco 总行数不变，仅缅甸 645 与穆伊斯卡 1374 原地转为 freeTech
        civ_eco = self.checked_eco['civEco']
        self.assertEqual(sum(len(rows) for rows in civ_eco.values()), 258)
        for civ, tid, expected in (
            ('Burmese', 645, {'Bow Saw', 'Double Bit Axe', 'Two Man Saw'}),
            ('Muisca', 1374, {'Caravan', 'Guilds'}),
        ):
            row = next(r for r in civ_eco[civ] if r.get('tech') == tid)
            self.assertEqual(row['source'], 'bonus')
            self.assertEqual({e['techName'] for e in row['effects'] if e['kind'] == 'freeTech'}, expected)
            self.assertFalse(any(e['kind'] in ('techTime', 'techCost') and e.get('op') == 'set' and e.get('v') == 0 for e in row['effects']))

        # 3) 5 个非 ecoTechs 军事免费升级负例：0 误拆
        for civ, tid in (('Bulgarians', 693), ('Ethiopians', 590), ('Koreans', 451), ('Tatars', 698), ('Wu', 1079)):
            row = next(r for r in civ_eco[civ] if r.get('tech') == tid)
            self.assertFalse(any(e['kind'] == 'freeTech' for e in row['effects']), f'{civ} {tid}')


if __name__ == '__main__':
    unittest.main()
