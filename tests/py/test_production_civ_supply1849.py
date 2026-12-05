"""#1849：七项文明专属供给固定 .dat 确定性导出、反例隔离与 fail-closed 断言。"""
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

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import dat_source  # noqa: E402
import eco_build  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


class ProductionCivSupply1849Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = eco_build.load()
        cls.checked_text = (ROOT / 'data/game/eco.json').read_text('utf-8')
        cls.checked = json.loads(cls.checked_text)
        cls.checked_report = (ROOT / 'data/reports/eco-data.json').read_text('utf-8')

    @staticmethod
    def run_export(data):
        with tempfile.TemporaryDirectory(prefix='civ-supply-1849-') as directory:
            root = Path(directory)
            (root / 'data/game').mkdir(parents=True)
            (root / 'data/reports').mkdir(parents=True)
            (root / 'docs/reports').mkdir(parents=True)
            for name in ('units', 'techs', 'buildings', 'civs', 'effects'):
                shutil.copyfile(ROOT / f'data/game/{name}.json', root / f'data/game/{name}.json')
            with patch.object(eco_build, 'ROOT', root), patch.object(eco_build, 'load', return_value=data), contextlib.redirect_stdout(io.StringIO()):
                eco_build.main()
            return (
                (root / 'data/game/eco.json').read_text('utf-8'),
                (root / 'data/reports/eco-data.json').read_text('utf-8'),
            )

    def test_deterministic_reexport_and_zero_report_diff(self):
        first_eco, first_rep = self.run_export(self.data)
        second_eco, second_rep = self.run_export(self.data)
        self.assertEqual(first_eco, second_eco)
        self.assertEqual(first_eco, self.checked_text)
        self.assertEqual(first_rep, self.checked_report)
        self.assertEqual(second_rep, self.checked_report)
        eco_build.validate_civ_supply(self.checked['civSupply'])

    def test_existing_eco_techs_and_civ_eco_techs_untouched(self):
        self.assertEqual(len(self.checked['ecoTechs']), 26)
        self.assertEqual(list(self.checked['civEcoTechs'].keys()), ['506'])
        for tid in ('629', '754', '1061'):
            self.assertNotIn(tid, self.checked['ecoTechs'])
            self.assertNotIn(tid, self.checked['civEcoTechs'])

    def test_feitoria_exact_rates_population_and_no_1654(self):
        f = self.checked['civSupply']['feitoria']
        self.assertEqual(f['civ'], 'Portuguese')
        self.assertEqual(f['building'], 1021)
        self.assertEqual(f['enableTech'], 570)
        self.assertEqual(f['enableEffectId'], 600)
        self.assertEqual(f['age'], 4)
        self.assertEqual(f['population'], 20)
        self.assertEqual(f['ratesPerSecond'], {'Food': 1.6, 'Wood': 0.7, 'Gold': 1.0, 'Stone': 0.3})
        self.assertEqual(
            f['taskSources'],
            [
                {'resource': 'Food', 'resOut': 0, 'resMul': 205, 'workValue': 1.6, 'civMultiplier': 1.0},
                {'resource': 'Wood', 'resOut': 1, 'resMul': 206, 'workValue': 0.7, 'civMultiplier': 1.0},
                {'resource': 'Gold', 'resOut': 3, 'resMul': 208, 'workValue': 1.0, 'civMultiplier': 1.0},
                {'resource': 'Stone', 'resOut': 2, 'resMul': 207, 'workValue': 0.3, 'civMultiplier': 1.0},
            ],
        )
        self.assertNotIn('1654', self.data['Tasks'])
        self.assertNotIn('1654', json.dumps(f))

    def test_vineyards_and_paper_money_exact_values_and_tiers(self):
        v = self.checked['civSupply']['vineyards']
        self.assertEqual(
            v,
            {'civ': 'Burgundians', 'tech': 754, 'effectId': 790, 'age': 3, 'researchBuilding': 82, 'res236': 2.0, 'effectFunction': 14},
        )
        pm = self.checked['civSupply']['paperMoney']
        self.assertEqual(pm['civ'], 'Vietnamese')
        self.assertEqual(pm['tech'], 629)
        self.assertEqual(pm['effectId'], 669)
        self.assertEqual(pm['age'], 4)
        self.assertEqual(pm['researchBuilding'], 82)
        self.assertEqual(pm['baseRes266'], 1.5)
        self.assertEqual(pm['effectFunction'], 15)
        self.assertEqual(
            pm['lumberTiers'],
            [
                {'tech': 867, 'requiresLumberTech': 202, 'mul': 1.2},
                {'tech': 868, 'requiresLumberTech': 203, 'mul': 1.2},
                {'tech': 869, 'requiresLumberTech': 221, 'mul': 1.1},
            ],
        )
        cur = pm['baseRes266']
        tiers = [cur]
        for tier in pm['lumberTiers']:
            cur = round(cur * tier['mul'], 6)
            tiers.append(cur)
        self.assertEqual(tiers, [1.5, 1.8, 2.16, 2.376])

    def test_fortified_church_upgrade_chain_and_armenian_exclusion(self):
        fc = self.checked['civSupply']['fortifiedChurch']
        self.assertEqual(fc['civ'], 'Georgians')
        self.assertEqual(fc['building'], 1806)
        self.assertEqual(fc['upgradeTech'], 930)
        self.assertEqual(fc['upgradeEffectId'], 941)
        self.assertEqual(fc['baseBuilding'], 104)
        self.assertEqual(fc['baseEnableTech'], 210)
        self.assertEqual(fc['age'], 3)
        self.assertEqual(fc['auraTech'], 934)
        self.assertEqual(fc['auraEffectId'], 939)
        self.assertEqual(fc['effectFunction'], 9)
        self.assertEqual(fc['radiusTiles'], 9)
        self.assertEqual(fc['workRateMultiplier'], 1.1)
        self.assertIs(fc['stacks'], False)
        self.assertEqual(fc['appliesTo'], 'landVillagers')
        self.assertNotIn('2275', json.dumps(fc))
        self.assertFalse(any(t.get('Action') == 155 for t in self.data['Tasks']['1806']))
        dat_civ = {c['Name']: k for k, c in enumerate(self.data['Civs'])}
        self.assertEqual(self.data['Techs'][934]['Civ'], dat_civ['Georgians'])
        self.assertNotEqual(self.data['Techs'][934]['Civ'], dat_civ['Armenians'])

    def test_gurjara_mill_and_khitan_pasture(self):
        gm = self.checked['civSupply']['gurjaraMill']
        self.assertEqual(gm['civ'], 'Gurjaras')
        self.assertEqual(gm['tech'], 856)
        self.assertEqual(gm['effectId'], 871)
        self.assertEqual(gm['age'], 1)
        self.assertEqual(gm['millUnits'], [68, 129, 130, 131])
        self.assertEqual(gm['capacityPerMill'], 10)
        self.assertEqual(gm['res254'], 15.0)
        self.assertEqual(gm['formulaDivisor'], 200)
        self.assertIs(gm['globalDiminishing'], True)
        self.assertEqual(gm['livestock'], {'sheep': {'unit': 594, 'food': 100.0}, 'cow': {'unit': 705, 'food': 150.0}})

        kp = self.checked['civSupply']['khitanPasture']
        self.assertEqual(kp['civ'], 'Khitans')
        self.assertEqual(kp['building'], 1889)
        self.assertEqual(kp['completedUnit'], 1897)
        self.assertEqual(kp['enableTech'], 1008)
        self.assertEqual(kp['cost'], {'Wood': 110})
        self.assertEqual(kp['buildTime'], 22)
        self.assertEqual(kp['maxWorkers'], 2)
        self.assertEqual(
            kp['herders'],
            {
                'female': {'unit': 1891, 'workRate': 0.4759, 'carry': 3, 'speed': 0.8},
                'male': {'unit': 1892, 'workRate': 0.4759, 'carry': 3, 'speed': 0.8},
            },
        )
        self.assertEqual(kp['upgradeTechs'], [1014, 1013, 1012])
        self.assertIs(kp['steadyRateClosed'], False)

    def test_tuntian_exact_and_isolated_from_muisca_guecha_2562_2564(self):
        tt = self.checked['civSupply']['tuntian']
        self.assertEqual(
            tt,
            {'civ': 'Wei', 'tech': 1061, 'effectId': 1061, 'age': 3, 'researchBuilding': 82, 'res287': 3.0, 'effectFunction': 4, 'periodSeconds': 100},
        )
        units = {u['id']: u for u in json.loads((ROOT / 'data/game/units.json').read_text('utf-8'))}
        for uid in (2562, 2564):
            self.assertNotIn('Wei', units[uid]['civs'])
        # 反例：篡改和删除 d['Tasks']['2562'] / '2564' 后 civSupply.tuntian 逐字节不变
        mutated = copy.deepcopy(self.data)
        mutated['Tasks']['2562'] = [{'Action': 151, 'Class': -1, 'Unit': -1, 'ResIn': -1, 'ResOut': 0, 'ResMul': 287, 'Value': 999.0}]
        mutated['Tasks'].pop('2564', None)
        out_text, _ = self.run_export(mutated)
        self.assertEqual(json.loads(out_text)['civSupply']['tuntian'], tt)

    def test_fail_closed_mutations_and_companion_type999_tolerance(self):
        # 缺大商站任务 -> fail-closed
        d_missing = copy.deepcopy(self.data)
        d_missing['Tasks']['1021'] = d_missing['Tasks']['1021'][:3]
        with self.assertRaises(ValueError):
            self.run_export(d_missing)

        # 大商站 NaN / 负值 -> fail-closed
        for bad_val in (float('nan'), -1.0, 0.0):
            d_bad = copy.deepcopy(self.data)
            d_bad['Tasks']['1021'][0]['Value'] = bad_val
            with self.assertRaises(ValueError):
                self.run_export(d_bad)

        # 错文明 754 / 1061 -> fail-closed
        d_wrong_civ = copy.deepcopy(self.data)
        d_wrong_civ['Techs'][754]['Civ'] = 1
        with self.assertRaises(ValueError):
            self.run_export(d_wrong_civ)

        d_wrong_wei = copy.deepcopy(self.data)
        d_wrong_wei['Techs'][1061]['Civ'] = 1
        with self.assertRaises(ValueError):
            self.run_export(d_wrong_wei)

        # Effect 939 追加 Type=999 伴随命令：main() 仍导出 effectFunction=9 且校验通过
        d_companion = copy.deepcopy(self.data)
        d_companion['Effects'][939]['EffectCommands'].append({'Type': 999, 'A': -1, 'B': -1, 'C': -1, 'D': 1})
        out_comp = json.loads(self.run_export(d_companion)[0])
        self.assertEqual(out_comp['civSupply']['fortifiedChurch']['effectFunction'], 9)
        eco_build.validate_civ_supply(out_comp['civSupply'])

        # 篡改 Tech 934 EffectID=-1：main() 不崩（兼容 test_georgians197），但 validate_civ_supply 拒收
        d_bad_934 = copy.deepcopy(self.data)
        d_bad_934['Techs'][934]['EffectID'] = -1
        out_934 = json.loads(self.run_export(d_bad_934)[0])
        self.assertIsNone(out_934['civSupply']['fortifiedChurch']['effectFunction'])
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(out_934['civSupply'])

        # 篡改 Tech 856：main() 不崩（兼容 test_gurjaras197），但 validate_civ_supply 拒收
        d_bad_856 = copy.deepcopy(self.data)
        d_bad_856['Effects'][871]['EffectCommands'] = [{'Type': 999, 'A': -1, 'B': -1, 'C': -1, 'D': 1}]
        out_856 = json.loads(self.run_export(d_bad_856)[0])
        self.assertIsNone(out_856['civSupply']['gurjaraMill']['res254'])
        with self.assertRaises(ValueError):
            eco_build.validate_civ_supply(out_856['civSupply'])

    def test_dat_source_cache_version_and_task_units(self):
        self.assertIn('dat.v29.%s.json', Path(dat_source.__file__).read_text('utf-8'))
        for uid in ('1021', '1806', '1891', '1892'):
            self.assertIn(uid, self.data['Tasks'])


if __name__ == '__main__':
    unittest.main()
