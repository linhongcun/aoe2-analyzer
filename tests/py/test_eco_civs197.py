"""#197 文明完整原始上下文与基础设施从固定 DAT 真实导出器回归校验（归并原 10 份逐文明导出测试）。"""
import contextlib
import copy
import io
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import eco_build  # noqa: E402

UNKNOWN_CMD = {'Type': 999, 'A': -1, 'B': -1, 'C': -1, 'D': 1}
RESEARCH_SITES = (14, 22, 199, 202, 203, 55, 182, 278, 221, 279)

# (civ, field_key, tech_ids, schema_kind: 'full' | 'spawn')
CIV_TECH_SPECS = [
    ('Armenians', 'armenianTech', (949, 957, 958, 960, 961, 962, 963, 964, 965, 966), 'full'),
    ('Bengalis', 'ageSpawn', (847, 848, 849, 873), 'spawn'),
    ('Chinese', 'chineseTech', (226, 302, 304, 350, 351, 352, 425), 'full'),
    ('Georgians', 'georgianTech', (925, 926, 934), 'full'),
    ('Gurjaras', 'gurjaraTech', (856, 857), 'full'),
    ('Jurchens', 'jurchenTech', (993, 995), 'full'),
    ('Khmer', 'khmerTech', (638, 654, 657, 672), 'full'),
    ('Mapuche', 'mapucheTech', (1381, 1382, 1405, 1406, 1407), 'full'),
    ('Slavs', 'slavicTech', (510, 511, 721), 'full'),
    ('Wei', 'spawn', tuple(range(1039, 1055)), 'spawn'),
]


class EcoCivs197ExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = eco_build.load()
        cls.checked = json.loads((eco_build.ROOT / 'data/game/eco.json').read_text())
        cls.generated = cls.export(cls.data)

    @staticmethod
    def export(data):
        with tempfile.TemporaryDirectory(prefix='civs197-export-') as directory:
            root = Path(directory)
            (root / 'data/game').mkdir(parents=True)
            (root / 'data/reports').mkdir(parents=True)
            for name in ('units', 'techs', 'buildings', 'civs', 'effects'):
                shutil.copyfile(eco_build.ROOT / f'data/game/{name}.json', root / f'data/game/{name}.json')
            with patch.object(eco_build, 'ROOT', root), patch.object(eco_build, 'load', return_value=data), contextlib.redirect_stdout(io.StringIO()):
                eco_build.main()
            return json.loads((root / 'data/game/eco.json').read_text())

    @staticmethod
    def spawn_ctx(data, tid):
        t = data['Techs'][tid]
        return {
            'effectId': t['EffectID'], 'requiredCount': t['RequiredTechCount'],
            'researchLocation': t['ResearchLocation'], 'researchAt': t['ResearchAt'],
            'researchTime': t['ResearchTime'], 'cost': t['Cost'],
            'commands': data['Effects'][t['EffectID']]['EffectCommands'],
        }

    def test_export_reproduces_committed_eco_and_isolates_civ_fields(self):
        self.assertEqual(self.generated, self.checked)
        for civ, field, tids, kind in CIV_TECH_SPECS:
            with self.subTest(civ=civ):
                rows = {r.get('tech'): r for r in self.generated['civEco'][civ] if 'tech' in r}
                self.assertTrue(set(tids).issubset(rows))
                for tid in tids:
                    expected = eco_build.raw_tech_context(self.data, tid) if kind == 'full' else self.spawn_ctx(self.data, tid)
                    self.assertEqual(rows[tid].get(field), expected, f'{civ}:{tid}')
                for other_civ, other_rows in self.generated['civEco'].items():
                    if other_civ != civ:
                        self.assertFalse(any(field in r for r in other_rows), f'{field} leaked to {other_civ}')

    def test_infrastructure_and_row_structure_invariants(self):
        unit = self.data['Civs'][1]['Units'][1808]
        cart = {
            'unit': 1808, 'type': unit['Type'], 'class': unit['Class'],
            'buildTech': self.data['BuildTech']['1808'], 'trainAt': unit['TrainAt'],
            'trainTime': unit['TrainTime'], 'cost': unit['Cost'],
        }
        sites = {str(tid): self.data['Techs'][tid]['ResearchAt'] for tid in RESEARCH_SITES}
        for key, cid, tree_id, enable_tid in (
            ('armenianInfrastructure', 44, 925, 940),
            ('georgianInfrastructure', 45, 927, 932),
        ):
            with self.subTest(key=key):
                expected = {
                    'civId': cid, 'treeId': tree_id, 'treeCommands': eco_build.eff(self.data, tree_id),
                    'enable': eco_build.raw_tech_context(self.data, enable_tid),
                    'buildingTech': eco_build.raw_tech_context(self.data, 933),
                    'cart': cart, 'researchSites': sites,
                }
                self.assertEqual(self.generated.get(key), expected)
        self.assertEqual([r.get('tech') for r in self.generated['civEco']['Armenians']], [949, 957, 958, 960, 961, 962, 963, 964, 965, 966])
        self.assertEqual([r.get('tech') for r in self.generated['civEco']['Georgians']], [925, 926, 934, None])
        self.assertNotIn('georgianTech', self.generated['civEco']['Georgians'][3])

        # Farm physical fields (Khmer / Slavs) & Khmer prerequisites/tree/team & Slavs tree/team
        for key, cid in (('khmerFarm', 28), ('slavicFarm', 23)):
            expected_farm = {'civId': cid, 'farms': [
                {'unit': uid, 'type': self.data['Civs'][1]['Units'][uid]['Type'],
                 'class': self.data['Civs'][1]['Units'][uid]['Class'],
                 'workRate': round(self.data['Civs'][1]['Units'][uid]['WorkRate'], 4),
                 'capacity': self.data['Civs'][1]['Units'][uid]['Capacity']} for uid in (50, 1187)]}
            self.assertEqual(self.generated.get(key), expected_farm)

        khmer_nodes = (216, 659, 660, 661, 666, 667, 668, 25, 147, 148)
        self.assertEqual(self.generated.get('khmerPrerequisites'), {'civId': 28, 'nodes': {str(i): eco_build.raw_tech_context(self.data, i) for i in khmer_nodes}})
        khmer_rows = self.generated['civEco']['Khmer']
        ktree = [r for r in khmer_rows if 'khmerTree' in r]
        kteam = [r for r in khmer_rows if 'khmerTeam' in r]
        self.assertEqual(len(ktree), 1)
        self.assertEqual(len(kteam), 1)
        self.assertEqual((len(ktree[0]['khmerTree']['commands']), len(kteam[0]['khmerTeam']['commands'])), (24, 6))
        self.assertEqual((ktree[0]['effects'], kteam[0]['effects']), ([], []))

        slav_rows = self.generated['civEco']['Slavs']
        stree = [r for r in slav_rows if 'slavicTree' in r]
        self.assertEqual(len(stree), 1)
        self.assertEqual(len(stree[0]['slavicTree']['commands']), 34)
        self.assertEqual([r.get('tech') for r in slav_rows], [None, None, 510, 511, 721])
        self.assertEqual((slav_rows[-1]['source'], slav_rows[-1]['effects'], len(slav_rows[-1]['slavicTech']['commands'])), ('team', [], 12))

        # Empty-decode canonical rows & command counts
        by_tech = lambda civ: {r['tech']: r for r in self.generated['civEco'][civ] if 'tech' in r}
        self.assertEqual((by_tech('Chinese')[425]['effects'], len(by_tech('Chinese')[425]['chineseTech']['commands'])), ([], 13))
        self.assertEqual([c for c in by_tech('Chinese')[425]['chineseTech']['commands'] if c['C'] == 21],
                         [dict(Type=0, A=uid, B=-1, C=21, D=15) for uid in (109, 71, 141, 142, 444)])
        self.assertEqual((len(by_tech('Gurjaras')[856]['gurjaraTech']['commands']), len(by_tech('Gurjaras')[857]['gurjaraTech']['commands'])), (9, 2))
        self.assertEqual(by_tech('Gurjaras')[857]['requires'], [639, 307])
        self.assertEqual((len(by_tech('Jurchens')[993]['jurchenTech']['commands']), len(by_tech('Jurchens')[995]['jurchenTech']['commands'])), (1, 31))
        self.assertEqual((by_tech('Mapuche')[1382]['effects'], len(by_tech('Mapuche')[1382]['mapucheTech']['commands'])), ([], 31))

    def test_physical_evidence_files_match_pinned_dat(self):
        sha = eco_build.DAT['sha256']
        cn = json.loads((eco_build.ROOT / 'data/evidence/chinese197-source-physical.json').read_text())
        self.assertEqual((cn['source']['sha256'], cn['engineVerifiedInPinnedBuild']), (sha, False))
        for label in ('base', 'Chinese'):
            for tc in cn['townCenters'][label]:
                self.assertEqual(tc['resourceStorages'][0], dict(type=4, amount=5, flag=4))
        cn_types = {r['tech']: r['raw']['type'] for r in cn['researchTypes']}
        self.assertEqual([cn_types[i] for i in (101, 102, 103)], [2, 2, 2])
        self.assertEqual([cn_types[i] for i in (14, 22, 199, 202, 203, 408)], [0] * 6)

        gj = json.loads((eco_build.ROOT / 'data/evidence/gurjaras197-source-physical.json').read_text())
        self.assertEqual((gj['source']['sha256'], gj['engineVerifiedInPinnedBuild']), (sha, False))
        self.assertEqual(gj['civ'], dict(id=42, name='Gurjaras', treeId=842, teamId=843))
        self.assertEqual({r['resource'] for r in gj['resourceDifferencesFromBase']}, {73, 263})
        self.assertEqual((gj['extraForageBush']['unit'], gj['startingScout']['unit']), (1549, 1755))

        mp = json.loads((eco_build.ROOT / 'data/evidence/mapuche197-source-physical.json').read_text())
        self.assertEqual((mp['source']['sha256'], mp['physical']['engineVerifiedInPinnedBuild']), (sha, False))
        self.assertEqual(mp['infrastructure'], self.generated['mapucheInfrastructure'])
        self.assertEqual(mp['infrastructure']['startingScout'], dict(resource=263, unit=2550, populationSource=dict(type=4, amount=1, flag=0)))

    def test_unknown_commands_and_tampered_headers_survive_export_for_fail_closed_refusal(self):
        # Single batched mutation covering companion retention, unknown-only retention, tampered headers & dynamic cache reads
        data = copy.deepcopy(self.data)
        # Companion append on Wei / Bengalis / Armenians enable / Georgians enable / Mapuche enable / Slavs tree
        for eid in (1039, 866, 944, 956, 937, data['Techs'][1353]['EffectID'], 7):
            data['Effects'][eid]['EffectCommands'].append(UNKNOWN_CMD)
        # Unknown-only replacement on Chinese / Gurjaras / Jurchens / Khmer / Mapuche / Slavs techs
        for tid in (226, 425, 856, 857, 993, 995, 654, 657, 1381, 1382, 510, 511):
            data['Effects'][data['Techs'][tid]['EffectID']]['EffectCommands'] = [UNKNOWN_CMD]
        # Tampered civ / location / effectId headers & mutated farm cache
        data['Techs'][958]['Civ'] = 45
        data['Techs'][961]['EffectID'] = -1
        data['Techs'][925]['Civ'] = 44
        data['Techs'][934]['EffectID'] = -1
        data['Techs'][721]['EffectID'] = -1
        data['Techs'][425].update(Civ=7, ResearchLocation=209, ResearchAt=[[209, 1]], Cost=[[1, 5, 1]])
        data['Civs'][28]['TechTreeID'] = -1
        data['Civs'][1]['Units'][50].update({'Type': 70, 'Class': 4, 'WorkRate': .43333333, 'Capacity': 16})
        data['Techs'][659]['RequiredTechCount'] = 2

        out = self.export(data)
        by_tech = lambda civ: {r['tech']: r for r in out['civEco'][civ] if 'tech' in r}

        # Companions preserved
        self.assertEqual(out['armenianInfrastructure']['enable']['commands'][-1], UNKNOWN_CMD)
        self.assertEqual(out['georgianInfrastructure']['enable']['commands'][-1], UNKNOWN_CMD)
        self.assertEqual(out['mapucheInfrastructure']['enable']['commands'][-1], UNKNOWN_CMD)
        for tid in range(1039, 1055):
            self.assertEqual(by_tech('Wei')[tid]['spawn']['commands'][-1], UNKNOWN_CMD)
        for tid in (847, 848, 849, 873):
            self.assertEqual(by_tech('Bengalis')[tid]['ageSpawn']['commands'][-1], UNKNOWN_CMD)
        self.assertEqual([r for r in out['civEco']['Slavs'] if 'slavicTree' in r][0]['slavicTree']['commands'][-1], UNKNOWN_CMD)

        # Unknown-only & tampered headers stay visible with empty decode instead of disappearing
        for civ, field, tid in (
            ('Chinese', 'chineseTech', 425), ('Gurjaras', 'gurjaraTech', 856), ('Jurchens', 'jurchenTech', 993),
            ('Khmer', 'khmerTech', 654), ('Mapuche', 'mapucheTech', 1382), ('Slavs', 'slavicTech', 510),
        ):
            with self.subTest(unknown_only=f'{civ}:{tid}'):
                row = by_tech(civ)[tid]
                self.assertEqual(row['effects'], [])
                self.assertEqual(row[field], eco_build.raw_tech_context(data, tid))

        self.assertEqual((by_tech('Armenians')[958]['armenianTech']['civ'], by_tech('Armenians')[961]['armenianTech']['effectId']), (45, -1))
        self.assertEqual((by_tech('Georgians')[925]['georgianTech']['civ'], by_tech('Georgians')[934]['georgianTech']['effectId']), (44, -1))
        self.assertEqual((by_tech('Slavs')[721]['source'], by_tech('Slavs')[721]['slavicTech']['effectId'], by_tech('Slavs')[721]['effects']), ('team', -1, []))
        self.assertEqual([r for r in out['civEco']['Khmer'] if 'khmerTree' in r][0]['khmerTree'], {'civId': 28, 'treeId': -1, 'commands': []})
        self.assertEqual(out['khmerFarm']['farms'][0], {'unit': 50, 'type': 70, 'class': 4, 'workRate': .4333, 'capacity': 16})
        self.assertEqual(out['slavicFarm']['farms'][0], {'unit': 50, 'type': 70, 'class': 4, 'workRate': .4333, 'capacity': 16})
        self.assertEqual(out['khmerPrerequisites']['nodes']['659'], eco_build.raw_tech_context(data, 659))


if __name__ == '__main__':
    unittest.main()
