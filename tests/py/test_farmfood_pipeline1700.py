import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent


class FarmFoodPipeline1700Test(unittest.TestCase):
    def test_type1_dependency_ast_baseline_and_storage(self):
        eco = json.load(open(ROOT / 'data/game/eco.json'))
        effects = json.load(open('data/game/effects.json'))
        horse = next(x for x in eco['ecoTechs']['14']['effects'] if x.get('res') == 36)
        self.assertEqual((horse['op'], horse['depRes'], horse['resMode'], horse['v']), ('dep-add', 69, 1, 75))
        # 非农田依赖命令兼容：牧场科技链也保留 depRes，不塌缩成普通 set/add。
        domestication = next(x for x in effects['techs']['Domestication']['eco'] if x.get('res') == 288)
        self.assertEqual((domestication['op'], domestication['depRes'], domestication['resMode']), ('dep-add', 69, 1))
        baseline = eco['resourceBaseline']
        self.assertEqual((baseline['farmFoodResource36'], baseline['farmFoodDependencyResource69'], baseline['fishTrapFoodResource88']), (175, 1, 700))
        # 62 是当前 pinned-data 指纹，不是永久 schema 不变量。
        self.assertEqual(baseline['consistentNonGaiaCivs'], 62)
        self.assertEqual(eco['resourceStorageEvidence']['fishTrap'][0], {'unitId': 199, 'resourceType': 17, 'amount': 15, 'flag': 0})
        chinese = [x for x in effects['civs']['Chinese']['team']['eco'] if 'res' in x]
        self.assertEqual([x['res'] for x in chinese], [36, 288, 69, 237])
        self.assertEqual(chinese[0]['op'], 'dep-set')
        self.assertEqual(chinese[0]['depRes'], 36)

    def test_dat_source_cache_version_and_export_fields(self):
        src = open(ROOT / 'scripts/dat_source.py').read()
        self.assertIn('dat.v30.%s.json', src)
        self.assertIn("'Resources': list(c.resources)", src)
        self.assertIn("'ResourceStorages': storages", src)


if __name__ == '__main__':
    unittest.main()
