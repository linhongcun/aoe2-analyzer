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
        cls.data = json.loads((ROOT / 'data/game/garrison_general.json').read_text())
        cls.hosts = json.loads((ROOT / 'data/game/garrison_hosts.json').read_text())
        cls.techs = json.loads((ROOT / 'data/game/garrison_techs.json').read_text())
        cls.catalog = {str(unit['id']): unit for name in ('units', 'buildings')
                       for unit in json.loads((ROOT / ('data/game/%s.json' % name)).read_text())}

    def test_general_export_removes_only_recoverable_copies_without_mutating_tech_input(self):
        source = {field: self.catalog['4'][field] for field in ('age', 'pic', 'civs')}
        building = {field: self.catalog['109'][field] for field in ('age', 'pic', 'civs')}
        placeholder = {'age': 1, 'pic': None, 'civs': []}
        cases = [('4', source, False), ('109', building, False), ('999999', placeholder, False),
                 ('999999', source, True)]
        cases += [('4', {**source, field: value}, True)
                  for field, value in [('age', source['age'] + 1), ('pic', 'different'), ('civs', [])]]
        for key, fallback, retained in cases:
            with self.subTest(key=key, catalog=fallback):
                data = {'units': {key: {'id': int(key), 'catalog': fallback}},
                        'unitUpgradeTechs': {'24': [100]}}
                original = deepcopy(data)
                exported = module.general_data(data)
                self.assertEqual('catalog' in exported['units'][key], retained)
                if retained:
                    self.assertEqual(exported['units'][key]['catalog'], fallback)
                self.assertNotIn('unitUpgradeTechs', exported)
                self.assertEqual(data, original)

    def test_generated_general_keeps_only_nonredundant_catalogs_and_no_upgrade_index(self):
        self.assertNotIn('unitUpgradeTechs', self.data)
        for key, unit in self.data['units'].items():
            if 'catalog' in unit:
                self.assertNotEqual(unit['catalog'], {'age': 1, 'pic': None, 'civs': []})
                if key in self.catalog:
                    self.assertNotEqual(unit['catalog'], {field: self.catalog[key][field]
                                                         for field in ('age', 'pic', 'civs')})

    def test_attack_multiplier_decodes_class_and_percentage(self):
        commands = [{'Type': 5, 'A': 4, 'B': -1, 'C': 9, 'D': 858}]
        self.assertEqual(module.decode(commands, self.data['units']),
                         [{'unit': 4, 'stat': 'attack', 'op': 'mul', 'value': 0.9}])

    def test_melee_attack_does_not_become_pierce_contribution(self):
        commands = [{'Type': 4, 'A': 74, 'B': -1, 'C': 9, 'D': 1025}]
        self.assertEqual(module.decode(commands, self.data['units']), [])

    def test_aliases_deduplicate_each_class_command(self):
        units = {'45': {'class': 3}, '133': {'class': 3}}
        commands = [{'Type': 4, 'A': -1, 'B': 3, 'C': 2, 'D': 5}]
        self.assertEqual(module.decode(commands, units, {133: 45}),
                         [{'unit': 45, 'stat': 'capacity', 'op': 'add', 'value': 5}])

    def test_explicit_age_alias_commands_do_not_multiply_one_bonus(self):
        units = {str(i): {'class': 3} for i in (109, 71, 141, 142)}
        commands = [{'Type': 4, 'A': i, 'B': -1, 'C': 2, 'D': 10} for i in (109, 71, 141, 142)]
        self.assertEqual(module.decode(commands, units, {71: 109, 141: 109, 142: 109}),
                         [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 10}])

    def test_intentionally_repeated_original_target_and_class_bonus_remain(self):
        units = {'109': {'class': 3}, '71': {'class': 3}}
        original = {'Type': 4, 'A': 109, 'B': -1, 'C': 2, 'D': 5}
        commands = [original, {'Type': 4, 'A': 71, 'B': -1, 'C': 2, 'D': 5}, original,
                    {'Type': 4, 'A': -1, 'B': 3, 'C': 2, 'D': 5}]
        effects = module.decode(commands, units, {71: 109})
        self.assertEqual(effects, [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 5}] * 3)

    def test_potential_hosts_include_civ_enabled_zero_capacity_buildings(self):
        self.assertTrue({68, 70, 2556}.issubset(self.hosts))
        self.assertEqual(self.data['units']['70']['capacity'], 0)
        self.assertIn({'unit': 70, 'stat': 'garrisonType', 'op': 'set', 'value': 1},
                      next(r for r in self.data['civs']['Khmer']['automatic'] if r['id'] == 657)['effects'])
        self.assertIn({'unit': 68, 'stat': 'garrisonType', 'op': 'set', 'value': 16},
                      next(r for r in self.data['civs']['Gurjaras']['automatic'] if r['id'] == 856)['effects'])
        self.assertIn({'unit': 2556, 'stat': 'capacity', 'op': 'add', 'value': 5},
                      next(r for r in self.data['civs']['Tupi']['automatic'] if r['id'] == 1395)['effects'])

    def test_mobile_carriers_are_not_building_hosts(self):
        self.assertFalse({545, 1105, 1258, 1808}.intersection(self.hosts))
        # Mule carts retain the building structure despite being mobile.
        self.assertEqual((self.data['units']['1808']['type'], self.data['units']['1808']['sizeClass']), (80, 4))

    def test_fishing_ship_uses_current_bird_garrison_tasks(self):
        self.assertEqual(self.data['units']['13']['garrisonTasks'], [{'classId': 3, 'unitId': -1}])
        for unit in (17, 21, 539, 545, 1750, 2633):
            self.assertEqual(self.data['units'][str(unit)]['garrisonTasks'], [])

    def test_dock_uses_four_age_forms(self):
        self.assertEqual(self.data['buildings']['45']['eraForms'], [45, 133, 47, 51])
        self.assertEqual([self.data['units'][str(i)]['max'] for i in (45, 133, 47, 51)], [1, 4, 5, 6])

    def test_donjon_age_changes_are_not_lost_to_research_catalog_filtering(self):
        self.assertEqual(self.data['units']['1665']['attack'], 0)
        for tid, maximum in ((101, 5), (102, 3), (103, 4)):
            effects = self.data['ageRules'][str(tid)]['effects']
            self.assertIn({'unit': 1665, 'stat': 'total', 'op': 'add', 'value': 1}, effects)
            self.assertIn({'unit': 1665, 'stat': 'max', 'op': 'add', 'value': maximum}, effects)

    def test_bombard_capacity_modifier_belongs_to_teuton_automatic_bonus(self):
        bonus = next(r for r in self.data['civs']['Teutons']['automatic'] if r['id'] == 353)
        self.assertIn({'unit': 236, 'stat': 'capacity', 'op': 'add', 'value': 5}, bonus['effects'])
        self.assertIn({'unit': 236, 'stat': 'max', 'op': 'add', 'value': 4}, bonus['effects'])
        self.assertFalse(any(e['unit'] == 236 and e['stat'] == 'max' for e in self.data['techs']['11']['effects']))
        town_bonus = next(r for r in self.data['civs']['Teutons']['automatic'] if r['id'] == 336)
        self.assertEqual([e for e in town_bonus['effects'] if e['unit'] == 109 and e['stat'] == 'capacity'],
                         [{'unit': 109, 'stat': 'capacity', 'op': 'add', 'value': 10}])
        self.assertEqual([e for e in self.data['techs']['576']['effects'] if e['unit'] == 109 and e['stat'] == 'total'],
                         [{'unit': 109, 'stat': 'total', 'op': 'add', 'value': 8}])

    def test_size_class_exceptions_do_not_follow_legacy_object_group(self):
        self.assertEqual((self.data['units']['1811']['class'], self.data['units']['1811']['sizeClass']), (6, 4))
        self.assertEqual((self.data['units']['775']['class'], self.data['units']['775']['sizeClass']), (18, 3))
        self.assertEqual(self.data['units']['1263']['sizeClass'], 3)

    def test_multishot_inputs_keep_secondary_attack_and_bulk_flags(self):
        self.assertEqual(self.data['units']['73']['secondaryProjectile'], 510)
        self.assertEqual(self.data['units']['510']['attack'], 3)
        self.assertEqual(self.data['units']['1231']['combatAbility'] & 16, 16)
        self.assertEqual(self.data['units']['1952']['max'], 6)
        self.assertEqual(self.data['units']['1968']['chargeType'], 6)
        self.assertEqual(self.data['units']['1968']['maxCharge'], 20)

    def test_hidden_markers_and_n_of_church_dependencies_are_preserved(self):
        rules = {r['id']: r for r in self.data['conditional']}
        self.assertEqual((rules[943]['requires'], rules[943]['count']), ([199, 930, 941], 2))
        self.assertIn(930, {r['id'] for r in self.data['civs']['Georgians']['automatic']})
        self.assertIn(941, {r['id'] for r in self.data['civs']['Armenians']['automatic']})

    def test_extra_train_location_uses_selected_slot(self):
        self.assertEqual(self.data['techs']['16']['trainingLocations'],
                         [{'unit': 41, 'slot': 1, 'location': 12}, {'unit': 555, 'slot': 1, 'location': 12}])
        self.assertEqual(self.techs['unitUpgradeTechs']['24'], [100])
        self.assertEqual(self.techs['unitUpgradeTechs']['234'], [140])

    def test_numeric_effect_techs_index_matches_garrison_numeric_rules_only(self):
        indexed = set(self.techs['numericEffectTechs'])
        self.assertEqual(self.techs['numericEffectTechs'], sorted(indexed))
        # 时代规则 101-103、副弹丸 64、建筑多箭 484/576、驻军火力多箭 485/1069 均改变驻军数值
        self.assertTrue({64, 101, 102, 103, 484, 485, 576, 1069}.issubset(indexed))
        # 纯训练地点解锁（16/483/755）、零火力单位（623 重弩战象）与仅改主弹丸 ID（1080）不计入
        self.assertEqual({16, 483, 623, 755, 1080}.intersection(indexed), set())

    def test_relic_deposit_and_transformed_monastery_stay_separate(self):
        tasks = self.data['units']['286']['specialTasks']
        self.assertTrue(any(t['action'] == 136 and t['unitId'] == 104 for t in tasks))
        self.assertEqual(self.data['relicIds'], [285])
        self.assertIn(104, self.data['buildings']['1806']['predecessors'])
        self.assertIn(45, self.data['buildings']['1189']['predecessors'])

    def test_extra_occupants_have_chinese_labels(self):
        for unit in (285, 286, 434, *self.data['herdableIds']):
            self.assertRegex(self.data['units'][str(unit)]['zh'], '[\u4e00-\u9fff]')

    def test_all_civilizations_and_source_pin_are_explicit(self):
        civs = json.loads((ROOT / 'data/game/civs.json').read_text())
        self.assertEqual(set(self.data['civs']), {c['en'] for c in civs})
        self.assertEqual(self.data['meta']['sha256'], module.DAT['sha256'])
        self.assertFalse(self.data['meta']['engineVerifiedInPinnedBuild'])
        self.assertIn(47, self.data['civs']['Turks']['free'])

    def test_starting_scout_ids_come_from_current_civilization_resources(self):
        exceptional = {'Aztecs': 751, 'Mayans': 751, 'Incas': 2550, 'Mapuche': 2550,
                       'Muisca': 2550, 'Tupi': 2550, 'Gurjaras': 1755}
        for civ, record in self.data['civs'].items():
            with self.subTest(civ=civ):
                self.assertIs(type(record['startingScoutId']), int)
                self.assertEqual(record['startingScoutId'], exceptional.get(civ, 448))
                self.assertIn(str(record['startingScoutId']), self.data['units'])
        # Starting units may exist before their normal training age. Exporting
        # the starting rule must not rewrite the normal unit catalog age.
        self.assertEqual(self.data['units']['751'].get('catalog', self.catalog['751'])['age'], 2)

    def test_auto_civ_bonus_free_techs_exact_5_civs_12_items_and_zero_disabled_drift(self):
        # Issue 1535: exact 15 civs / 37 free techs across all 56 civs (5 civs +12 items, 51 others unchanged).
        expected_free = {
            'Bohemians': [55, 182, 278, 279],
            'Burmese': [202, 203, 221],
            'Byzantines': [8, 280],
            'Franks': [12, 13, 14],
            'Koreans': [63, 64, 140, 211, 212, 219],
            'Magyars': [67, 68, 75],
            'Malay': [74, 76, 77],
            'Muisca': [15, 48],
            'Slavs': [602, 875],
            'Tatars': [436, 437],
            'Teutons': [441],
            'Turks': [47],
            'Vietnamese': [315],
            'Vikings': [213, 249],
            'Wu': [374, 375],
        }
        self.assertEqual(len(self.data['civs']), 56)
        self.assertEqual(set(self.data['civs']), set(self.techs['civs']))
        for civ, record in self.data['civs'].items():
            with self.subTest(civ=civ):
                self.assertEqual(record['free'], expected_free.get(civ, []))
                self.assertEqual(self.techs['civs'][civ]['free'], record['free'])
                self.assertEqual(self.techs['civs'][civ]['disabled'], record['disabled'])
        self.assertEqual(sum(len(r['free']) for r in self.data['civs'].values()), 37)
        # Auto-bonus internal mutual-exclusion Type=102 commands must never pollute disabled.
        self.assertEqual(len(self.data['civs']['Huns']['disabled']), 37)
        self.assertNotIn(238, self.data['civs']['Huns']['disabled'])
        self.assertEqual(len(self.data['civs']['Mongols']['disabled']), 29)
        self.assertTrue({286, 287, 288, 388}.isdisjoint(self.data['civs']['Mongols']['disabled']))
        self.assertEqual(len(self.data['civs']['Wei']['disabled']), 33)
        self.assertTrue({1056, 1057, 1058, 1059}.isdisjoint(self.data['civs']['Wei']['disabled']))

    def test_is_starting_civ_bonus_and_derive_civ_free_and_disabled_synthetic(self):
        # Positive & negative boundary matrix for is_starting_civ_bonus (Issue 1535).
        mk_tech = lambda **kw: {
            'Civ': 1, 'ResearchLocation': -1, 'EffectID': 1, 'Cost': [],
            'RequiredTechs': [-1, -1, -1, -1, -1, -1], 'RequiredTechCount': 0, **kw,
        }
        self.assertTrue(module.is_starting_civ_bonus(mk_tech()))
        self.assertTrue(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[104, -1], RequiredTechCount=1)))
        self.assertTrue(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[0, -1], RequiredTechCount=0)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[104, 104], RequiredTechCount=2)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechCount=-1)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(EffectID=-1)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(ResearchLocation=82)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(Cost=[[7, 1, 1]])))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[103], RequiredTechCount=1)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[307], RequiredTechCount=1)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[104, 107], RequiredTechCount=2)))
        self.assertFalse(module.is_starting_civ_bonus(mk_tech(RequiredTechs=[], RequiredTechCount=1)))

        def zero_cmds(tid, resources=(0, 3)):
            return [{'Type': 101, 'A': tid, 'B': r, 'C': 0, 'D': 0} for r in resources] + [
                {'Type': 103, 'A': tid, 'B': -1, 'C': 0, 'D': 0}
            ]

        # Synthetic .dat slice testing tree/auto separation, EffectID bounds, disabled auto, conditional & partial zeroing.
        effects = [
            {'EffectCommands': [{'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 2}, *zero_cmds(10)]},  # 0: TechTreeID
            {'EffectCommands': [*zero_cmds(11), {'Type': 102, 'A': -1, 'B': -1, 'C': -1, 'D': 99}]},  # 1: Dark 104 bonus + Type 102
            {'EffectCommands': zero_cmds(12)},  # 2: disabled auto tech (id=2)
            {'EffectCommands': zero_cmds(13)},  # 3: Imperial age-gated (req=[103])
            {'EffectCommands': zero_cmds(14)},  # 4: costed auto tech
            {'EffectCommands': [{'Type': 101, 'A': 15, 'B': 2, 'C': 0, 'D': 0}, {'Type': 103, 'A': 15, 'B': -1, 'C': 0, 'D': 0}]},  # 5: partial zero
            {'EffectCommands': [{'Type': 101, 'A': 16, 'B': 0, 'C': 0, 'D': 0}]},  # 6: missing Type=103
        ]
        techs = [
            mk_tech(EffectID=1, RequiredTechs=[104, -1], RequiredTechCount=1),  # 0: valid Dark 104 bonus -> 11 free, Type=102=99 ignored
            mk_tech(EffectID=999),  # 1: out-of-bounds EffectID -> safely skipped
            mk_tech(EffectID=2),  # 2: disabled by TechTreeID -> 12 excluded
            mk_tech(EffectID=3, RequiredTechs=[103], RequiredTechCount=1),  # 3: age-gated -> 13 excluded
            mk_tech(EffectID=4, Cost=[[0, 1, 1]]),  # 4: costed -> 14 excluded
            mk_tech(EffectID=5),  # 5: partial resource zero -> 15 excluded
            mk_tech(EffectID=6),  # 6: missing time zero -> 16 excluded
            mk_tech(Civ=2, EffectID=2),  # 7: other civ -> excluded
            mk_tech(),  # 8: filler
            mk_tech(),  # 9: filler
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]),  # 10: free via TechTreeID
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]),  # 11: free via Dark 104 bonus
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]),  # 12: via disabled auto
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]),  # 13: via age-gated auto
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1], [3, 50, 1]]),  # 14: via costed auto
            mk_tech(ResearchLocation=82, Cost=[[0, 200, 1], [2, 100, 1]]),  # 15: partial zero (Teutons 322 shape)
            mk_tech(ResearchLocation=82, Cost=[[0, 100, 1]]),  # 16: missing Type=103
        ]
        free, disabled = module.derive_civ_free_and_disabled(
            {'Effects': effects}, techs, {'TechTreeID': 0}, 1, {10, 11, 12, 13, 14, 15, 16},
        )
        self.assertEqual(free, [10, 11])
        self.assertEqual(disabled, [2])
        self.assertNotIn(99, disabled)

    def test_decode_prunes_cancelling_mul_runs_and_preserves_non_unit_or_interleaved_ops(self):
        units = {
            '6': {'class': 0},
            '7': {'class': 0},
            '474': {'class': 36},
            '73': {'class': 0},
            '100': {'class': 0},
            '101': {'class': 0},
            '102': {'class': 0},
        }
        # Same-rule near-1 cancelling pure mul runs (both +6.98e-8 and -4.37e-7 drift), interleaved with other units.
        commands = [
            {'Type': 5, 'A': -1, 'B': 0, 'C': 10, 'D': 0.8500000238418579},
            {'Type': 5, 'A': -1, 'B': 36, 'C': 10, 'D': 0.8500000238418579},
            {'Type': 5, 'A': 6, 'B': -1, 'C': 10, 'D': 1.1764706373214722},
            {'Type': 5, 'A': 7, 'B': -1, 'C': 10, 'D': 1.1764700412750244},
            {'Type': 5, 'A': 474, 'B': -1, 'C': 10, 'D': 1.058823585510254},
            {'Type': 5, 'A': 73, 'B': -1, 'C': 10, 'D': 0.9411764740943909},
            # Interleaved add breaks mul run -> must keep all 3 ops for unit 100.
            {'Type': 4, 'A': 100, 'B': -1, 'C': 10, 'D': 0.5},
            {'Type': 5, 'A': 100, 'B': -1, 'C': 10, 'D': 1.1764706373214722},
            # Interleaved set breaks mul run -> must keep all 3 ops for unit 101.
            {'Type': 0, 'A': 101, 'B': -1, 'C': 10, 'D': 2.0},
            {'Type': 5, 'A': 101, 'B': -1, 'C': 10, 'D': 1.1764706373214722},
            # Single mul left untouched for unit 102 (class 0 gave 0.85; test single ~1 mul separately below).
        ]
        decoded = module.decode(commands, units)
        by_unit = {}
        for effect in decoded:
            by_unit.setdefault(effect['unit'], []).append((effect['op'], effect['value']))
        self.assertNotIn(6, by_unit)
        self.assertNotIn(7, by_unit)
        self.assertEqual(by_unit[474], [('mul', 0.8500000238418579), ('mul', 1.058823585510254)])
        self.assertEqual(by_unit[73], [('mul', 0.8500000238418579), ('mul', 0.9411764740943909)])
        self.assertEqual(by_unit[100], [('mul', 0.8500000238418579), ('add', 0.5), ('mul', 1.1764706373214722)])
        self.assertEqual(by_unit[101], [('mul', 0.8500000238418579), ('set', 2.0), ('mul', 1.1764706373214722)])
        self.assertEqual(by_unit[102], [('mul', 0.8500000238418579)])
        # Single near-1 mul and outside-threshold multi-mul (>= 1e-4) remain untouched.
        single_and_outside = module.decode([
            {'Type': 5, 'A': 6, 'B': -1, 'C': 10, 'D': 1.0},
            {'Type': 5, 'A': 7, 'B': -1, 'C': 10, 'D': 1.0002},
            {'Type': 5, 'A': 7, 'B': -1, 'C': 10, 'D': 1.0},
        ], units)
        self.assertEqual(single_and_outside, [
            {'unit': 6, 'stat': 'reload', 'op': 'mul', 'value': 1.0},
            {'unit': 7, 'stat': 'reload', 'op': 'mul', 'value': 1.0002},
            {'unit': 7, 'stat': 'reload', 'op': 'mul', 'value': 1.0},
        ])

    def test_generated_thumb_ring_437_drops_only_8_cancelling_units_and_keeps_non_1_muls(self):
        effects = self.data['techs']['437']['effects']
        reload_by_unit = {}
        for effect in effects:
            if effect['stat'] == 'reload':
                reload_by_unit.setdefault(effect['unit'], []).append((effect['op'], effect['value']))
        for uid in (6, 7, 185, 1010, 1012, 1155, 2562, 2564):
            self.assertNotIn(uid, reload_by_unit, f'tech 437 should drop cancelling reload mul for unit {uid}')
        for uid in (39, 73, 474, 559, 827, 829, 2700, 2701):
            self.assertEqual(len(reload_by_unit[uid]), 2, f'tech 437 should preserve non-1 reload muls for unit {uid}')


if __name__ == '__main__':
    unittest.main()
