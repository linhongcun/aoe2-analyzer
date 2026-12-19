"""#224 fixed-data regressions, without a game client or network dependency."""
import importlib.util
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
spec = importlib.util.spec_from_file_location('garrison_general_build', ROOT / 'scripts/garrison_general_build.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class GarrisonGeneral224Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw_data = json.loads((ROOT / 'data/game/garrison_general.json').read_text())
        cls.data = module.hydrate_general_data(cls.raw_data)
        cls.hosts = json.loads((ROOT / 'data/game/garrison_hosts.json').read_text())
        cls.techs = json.loads((ROOT / 'data/game/garrison_techs.json').read_text())
        cls.catalog = {str(u['id']): u for name in ('units', 'buildings')
                       for u in json.loads((ROOT / f'data/game/{name}.json').read_text())}

    def test_general_export_and_generated_catalog_dedup(self):
        src = {f: self.catalog['4'][f] for f in ('age', 'pic', 'civs')}
        bldg = {f: self.catalog['109'][f] for f in ('age', 'pic', 'civs')}
        placeholder = {'age': 1, 'pic': None, 'civs': []}
        cases = [('4', src, False), ('109', bldg, False), ('999999', placeholder, False), ('999999', src, True),
                 *[('4', {**src, f: v}, True) for f, v in [('age', src['age'] + 1), ('pic', 'different'), ('civs', [])]]]
        for key, fallback, retained in cases:
            with self.subTest(key=key, fallback=fallback):
                data = {'units': {key: {'id': int(key), 'catalog': fallback}}, 'unitUpgradeTechs': {'24': [100]}}
                original = deepcopy(data)
                exported = module.general_data(data)
                self.assertEqual('catalog' in exported['units'][key], retained)
                if retained:
                    self.assertEqual(exported['units'][key]['catalog'], fallback)
                self.assertNotIn('unitUpgradeTechs', exported)
                self.assertEqual(data, original)

        self.assertNotIn('unitUpgradeTechs', self.data)
        for key, unit in self.data['units'].items():
            if 'catalog' in unit:
                self.assertNotEqual(unit['catalog'], placeholder)
                if key in self.catalog:
                    self.assertNotEqual(unit['catalog'], {f: self.catalog[key][f] for f in ('age', 'pic', 'civs')})

    def test_decode_attack_aliases_dedup_and_cancelling_mul_runs(self):
        c = lambda t, a, b, cc, d: {'Type': t, 'A': a, 'B': b, 'C': cc, 'D': d}
        self.assertEqual(module.decode([c(5, 4, -1, 9, 858)], self.data['units']),
                         [{'unit': 4, 'stat': 'attack', 'op': 'mul', 'value': 0.9}])
        self.assertEqual(module.decode([c(4, 74, -1, 9, 1025)], self.data['units']), [])
        self.assertEqual(module.decode([c(4, -1, 3, 2, 5)], {'45': {'class': 3}, '133': {'class': 3}}, {133: 45}),
                         [{'unit': 45, 'stat': 'capacity', 'op': 'add', 'value': 5}])
        tc_units = {str(i): {'class': 3} for i in (109, 71, 141, 142)}
        self.assertEqual(module.decode([c(4, i, -1, 2, 10) for i in (109, 71, 141, 142)], tc_units, {71: 109, 141: 109, 142: 109}),
                         [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 10}])
        orig = c(4, 109, -1, 2, 5)
        self.assertEqual(module.decode([orig, c(4, 71, -1, 2, 5), orig, c(4, -1, 3, 2, 5)],
                                       {'109': {'class': 3}, '71': {'class': 3}}, {71: 109}),
                         [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 5}] * 3)

        units = {k: {'class': 36 if k == '474' else 0} for k in ('6', '7', '474', '73', '100', '101', '102')}
        decoded = module.decode([
            c(5, -1, 0, 10, 0.8500000238418579), c(5, -1, 36, 10, 0.8500000238418579),
            c(5, 6, -1, 10, 1.1764706373214722), c(5, 7, -1, 10, 1.1764700412750244),
            c(5, 474, -1, 10, 1.058823585510254), c(5, 73, -1, 10, 0.9411764740943909),
            c(4, 100, -1, 10, 0.5), c(5, 100, -1, 10, 1.1764706373214722),
            c(0, 101, -1, 10, 2.0), c(5, 101, -1, 10, 1.1764706373214722),
        ], units)
        by_u = {}
        for e in decoded:
            by_u.setdefault(e['unit'], []).append((e['op'], e['value']))
        self.assertNotIn(6, by_u)
        self.assertNotIn(7, by_u)
        self.assertEqual(by_u[474], [('mul', 0.8500000238418579), ('mul', 1.058823585510254)])
        self.assertEqual(by_u[73], [('mul', 0.8500000238418579), ('mul', 0.9411764740943909)])
        self.assertEqual(by_u[100], [('mul', 0.8500000238418579), ('add', 0.5), ('mul', 1.1764706373214722)])
        self.assertEqual(by_u[101], [('mul', 0.8500000238418579), ('set', 2.0), ('mul', 1.1764706373214722)])
        self.assertEqual(by_u[102], [('mul', 0.8500000238418579)])
        self.assertEqual(module.decode([c(5, 6, -1, 10, 1.0), c(5, 7, -1, 10, 1.0002), c(5, 7, -1, 10, 1.0)], units), [
            {'unit': 6, 'stat': 'reload', 'op': 'mul', 'value': 1.0},
            {'unit': 7, 'stat': 'reload', 'op': 'mul', 'value': 1.0002},
            {'unit': 7, 'stat': 'reload', 'op': 'mul', 'value': 1.0},
        ])
        reload_437 = {}
        for e in self.data['techs']['437']['effects']:
            if e['stat'] == 'reload':
                reload_437.setdefault(e['unit'], []).append((e['op'], e['value']))
        for uid in (6, 7, 185, 1010, 1012, 1155, 2562, 2564):
            self.assertNotIn(uid, reload_437)
        for uid in (39, 73, 474, 559, 827, 829, 2700, 2701):
            self.assertEqual(len(reload_437[uid]), 2)

    def test_generated_hosts_units_buildings_techs_and_metadata_invariants(self):
        u, civs = self.data['units'], self.data['civs']
        auto = lambda cname, rid: next(r for r in civs[cname]['automatic'] if r['id'] == rid)['effects']
        self.assertTrue({68, 70, 2556}.issubset(self.hosts))
        self.assertFalse({545, 1105, 1258, 1808}.intersection(self.hosts))
        self.assertEqual((u['70']['capacity'], u['1808']['type'], u['1808']['sizeClass']), (0, 80, 4))
        self.assertIn({'unit': 70, 'stat': 'garrisonType', 'op': 'set', 'value': 1}, auto('Khmer', 657))
        self.assertIn({'unit': 68, 'stat': 'garrisonType', 'op': 'set', 'value': 16}, auto('Gurjaras', 856))
        self.assertIn({'unit': 2556, 'stat': 'capacity', 'op': 'add', 'value': 5}, auto('Tupi', 1395))
        self.assertEqual(u['13']['garrisonTasks'], [{'classId': 3, 'unitId': -1}])
        for uid in (17, 21, 539, 545, 1750, 2633):
            self.assertEqual(u[str(uid)]['garrisonTasks'], [])
        self.assertEqual(self.data['buildings']['45']['eraForms'], [45, 133, 47, 51])
        self.assertEqual([u[str(i)]['max'] for i in (45, 133, 47, 51)], [1, 4, 5, 6])
        self.assertEqual(u['1665']['attack'], 0)
        for tid, mx in ((101, 5), (102, 3), (103, 4)):
            fx = self.data['ageRules'][str(tid)]['effects']
            self.assertIn({'unit': 1665, 'stat': 'total', 'op': 'add', 'value': 1}, fx)
            self.assertIn({'unit': 1665, 'stat': 'max', 'op': 'add', 'value': mx}, fx)
        self.assertIn({'unit': 236, 'stat': 'capacity', 'op': 'add', 'value': 5}, auto('Teutons', 353))
        self.assertIn({'unit': 236, 'stat': 'max', 'op': 'add', 'value': 4}, auto('Teutons', 353))
        self.assertFalse(any(e['unit'] == 236 and e['stat'] == 'max' for e in self.data['techs']['11']['effects']))
        self.assertEqual([e for e in auto('Teutons', 336) if e['unit'] == 109 and e['stat'] == 'capacity'],
                         [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 10}])
        self.assertEqual([e for e in self.data['techs']['576']['effects'] if e['unit'] == 109 and e['stat'] == 'total'],
                         [{'unit': 109, 'stat': 'total', 'op': 'add', 'value': 8}])
        self.assertEqual(((u['1811']['class'], u['1811']['sizeClass']), (u['775']['class'], u['775']['sizeClass']), u['1263']['sizeClass']),
                         ((6, 4), (18, 3), 3))
        self.assertEqual((u['73']['secondaryProjectile'], u['510']['attack'], u['1231']['combatAbility'] & 16,
                          u['1952']['max'], u['1968']['chargeType'], u['1968']['maxCharge']), (510, 3, 16, 6, 6, 20))
        rules = {r['id']: r for r in self.data['conditional']}
        self.assertEqual((rules[943]['requires'], rules[943]['count']), ([199, 930, 941], 2))
        self.assertIn(930, {r['id'] for r in civs['Georgians']['automatic']})
        self.assertIn(941, {r['id'] for r in civs['Armenians']['automatic']})
        self.assertEqual(self.data['techs']['16']['trainingLocations'],
                         [{'unit': 41, 'slot': 1, 'location': 12}, {'unit': 555, 'slot': 1, 'location': 12}])
        self.assertEqual((self.techs['unitUpgradeTechs']['24'], self.techs['unitUpgradeTechs']['234']), ([100], [140]))
        indexed = set(self.techs['numericEffectTechs'])
        self.assertEqual(self.techs['numericEffectTechs'], sorted(indexed))
        self.assertTrue({64, 101, 102, 103, 484, 485, 576, 1069}.issubset(indexed))
        self.assertEqual({16, 483, 623, 755, 1080}.intersection(indexed), set())
        self.assertTrue(any(t['action'] == 136 and t['unitId'] == 104 for t in u['286']['specialTasks']))
        self.assertEqual(self.data['relicIds'], [285])
        self.assertIn(104, self.data['buildings']['1806']['predecessors'])
        self.assertIn(45, self.data['buildings']['1189']['predecessors'])
        for uid in (285, 286, 434, *self.data['herdableIds']):
            self.assertRegex(u[str(uid)]['zh'], '[\u4e00-\u9fff]')
        civ_list = json.loads((ROOT / 'data/game/civs.json').read_text())
        self.assertEqual((set(civs), self.data['meta']['sha256'], self.data['meta']['engineVerifiedInPinnedBuild']),
                         ({c['en'] for c in civ_list}, module.DAT['sha256'], False))
        self.assertIn(47, civs['Turks']['free'])

    def test_starting_scouts_and_auto_civ_bonus_free_techs_and_synthetic_boundaries(self):
        exc_scouts = {'Aztecs': 751, 'Mayans': 751, 'Incas': 2550, 'Mapuche': 2550, 'Muisca': 2550, 'Tupi': 2550, 'Gurjaras': 1755}
        exp_free = {
            'Bohemians': [55, 182, 278, 279], 'Burmese': [202, 203, 221], 'Byzantines': [8, 280],
            'Franks': [12, 13, 14], 'Koreans': [63, 64, 140, 211, 212, 219], 'Magyars': [67, 68, 75],
            'Malay': [74, 76, 77], 'Muisca': [15, 48], 'Slavs': [602, 875], 'Tatars': [436, 437],
            'Teutons': [441], 'Turks': [47], 'Vietnamese': [315], 'Vikings': [213, 249], 'Wu': [374, 375],
        }
        self.assertEqual((len(self.data['civs']), set(self.data['civs'])), (56, set(self.techs['civs'])))
        for civ, rec in self.data['civs'].items():
            with self.subTest(civ=civ):
                self.assertIs(type(rec['startingScoutId']), int)
                self.assertEqual(rec['startingScoutId'], exc_scouts.get(civ, 448))
                self.assertIn(str(rec['startingScoutId']), self.data['units'])
                self.assertEqual(rec['free'], exp_free.get(civ, []))
                self.assertEqual((self.techs['civs'][civ]['free'], self.techs['civs'][civ]['disabled']), (rec['free'], rec['disabled']))
        self.assertEqual(self.data['units']['751'].get('catalog', self.catalog['751'])['age'], 2)
        self.assertEqual(sum(len(r['free']) for r in self.data['civs'].values()), 37)
        for civ, cnt, excl in (('Huns', 37, {238}), ('Mongols', 29, {286, 287, 288, 388}), ('Wei', 33, {1056, 1057, 1058, 1059})):
            self.assertEqual(len(self.data['civs'][civ]['disabled']), cnt)
            self.assertTrue(excl.isdisjoint(self.data['civs'][civ]['disabled']))

        mk = lambda **kw: {'Civ': 1, 'ResearchLocation': -1, 'EffectID': 1, 'Cost': [], 'RequiredTechs': [-1] * 6, 'RequiredTechCount': 0, **kw}
        for kw, expected in [
            ({}, True), ({'RequiredTechs': [104, -1], 'RequiredTechCount': 1}, True), ({'RequiredTechs': [0, -1], 'RequiredTechCount': 0}, True),
            ({'RequiredTechs': [104, 104], 'RequiredTechCount': 2}, False), ({'RequiredTechCount': -1}, False), ({'EffectID': -1}, False),
            ({'ResearchLocation': 82}, False), ({'Cost': [[7, 1, 1]]}, False), ({'RequiredTechs': [103], 'RequiredTechCount': 1}, False),
            ({'RequiredTechs': [307], 'RequiredTechCount': 1}, False), ({'RequiredTechs': [104, 107], 'RequiredTechCount': 2}, False),
            ({'RequiredTechs': [], 'RequiredTechCount': 1}, False),
        ]:
            self.assertEqual(module.is_starting_civ_bonus(mk(**kw)), expected)

        z = lambda tid, rs=(0, 3): [{'Type': 101, 'A': tid, 'B': r, 'C': 0, 'D': 0} for r in rs] + [{'Type': 103, 'A': tid, 'B': -1, 'C': 0, 'D': 0}]
        effects = [
            {'EffectCommands': [{'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 2}, *z(10)]},
            {'EffectCommands': [*z(11), {'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 99}]},
            {'EffectCommands': z(12)}, {'EffectCommands': z(13)}, {'EffectCommands': z(14)},
            {'EffectCommands': [{'Type': 101, 'A': 15, 'B': 2, 'C': 0, 'D': 0}, {'Type': 103, 'A': 15, 'B': -1, 'C': 0, 'D': 0}]},
            {'EffectCommands': [{'Type': 101, 'A': 16, 'B': 0, 'C': 0, 'D': 0}]},
        ]
        techs = [
            mk(EffectID=1, RequiredTechs=[104, -1], RequiredTechCount=1), mk(EffectID=999), mk(EffectID=2),
            mk(EffectID=3, RequiredTechs=[103], RequiredTechCount=1), mk(EffectID=4, Cost=[[0, 1, 1]]),
            mk(EffectID=5), mk(EffectID=6), mk(Civ=2, EffectID=2), mk(), mk(),
            *[mk(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]) for _ in range(5)],
            mk(ResearchLocation=82, Cost=[[0, 200, 1], [2, 100, 1]]), mk(ResearchLocation=82, Cost=[[0, 100, 1]]),
        ]
        free, disabled = module.derive_civ_free_and_disabled({'Effects': effects}, techs, {'TechTreeID': 0}, 1, set(range(10, 17)))
        self.assertEqual((free, disabled), ([10, 11], [2]))
        self.assertNotIn(99, disabled)


if __name__ == '__main__':
    unittest.main()
