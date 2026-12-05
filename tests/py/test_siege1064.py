"""Bounded source audit counterexamples; no network or installed parser needed."""
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import siege_build as siege


def armor_tech_commands():
    cmds = []
    for cls in siege.ARMOR_TECH_CLASSES:
        cmds.append({'Type': 5, 'A': -1, 'B': cls, 'C': 0, 'D': 1.100000023841858})
        for acls, delta in siege.ARMOR_TECH_EXPECTED_ADDS:
            cmds.append({'Type': 4, 'A': -1, 'B': cls, 'C': 8, 'D': float((acls << 8) | delta)})
    # DE regional castle appearance variant commands on Castle 82 (must not double-stack).
    cmds.append({'Type': 202, 'A': 82, 'B': -1, 'C': 0, 'D': 1.100000023841858})
    for acls, delta in siege.ARMOR_TECH_EXPECTED_ADDS:
        cmds.append({'Type': 201, 'A': 82, 'B': -1, 'C': 8, 'D': float((acls << 8) | delta)})
    return cmds


class Siege1064(unittest.TestCase):
    def setUp(self):
        # Small reconstruction from committed evidence, independent of the
        # ignored local extraction cache. Production --check re-reads .dat.
        saved = json.loads((ROOT / 'data/game/siege.json').read_text())
        all_playable_civs = [c['en'] for c in json.loads((ROOT / 'data/game/civs.json').read_text())]
        combat = {
            '36': saved['attackers']['36'],
            '1709': saved['attackers']['1709'],
            **saved['buildings'],
        }
        base = {uid: {k: v for k, v in obj.items() if k not in
                      ['id', 'attacksComplete', 'armorsComplete', 'modifiersVerified']}
                for uid, obj in combat.items()}
        bldg_base = {str(bid): base[str(bid)] for bid in siege.BUILDING_IDS}

        audited_def_civs = saved['audit']['defenderClass13']['auditedDefenderCivs']
        self.raw = {}
        for name in audited_def_civs:
            self.raw[name] = copy.deepcopy(base if name in siege.RAW_CIVS else bldg_base)

        self.tt = {
            'civs': {
                civ: {
                    'Unit': ([36] if civ in siege.CANNON_CIVS else []) + ([1709] if civ == siege.HOWITZER_CIV else []),
                    'Tech': [377] if civ in siege.CANNON_SE_CIVS else [],
                }
                for civ in all_playable_civs
            },
            'data': {'Unit': {}, 'Building': {}},
        }
        for uid, obj in base.items():
            self.tt['data']['Unit' if uid in ('36', '1709') else 'Building'][uid] = {
                'HP': obj['hp'], 'ReloadTime': obj['reload'],
                'Attacks': [{'Class': c, 'Amount': n} for c, n in obj['attacks']],
                'Armours': [{'Class': c, 'Amount': n} for c, n in obj['armors']]}

        civ_audits = saved['audit']['civs']
        used_cids = {0: 'Gaia', 1: 'British'}
        for entry in civ_audits.values():
            used_cids[entry['id']] = entry['datName']
        remaining_names = [n for n in audited_def_civs if n not in used_cids.values()]
        max_cid = max(max(used_cids.keys()), len(audited_def_civs) - 1)
        civs = [None] * (max_cid + 1)
        for cid, dname in used_cids.items():
            civs[cid] = {'Name': dname, 'TechTreeID': 0, 'TeamBonusID': 0}
        rem_iter = iter(remaining_names)
        for idx in range(len(civs)):
            if civs[idx] is None:
                civs[idx] = {'Name': next(rem_iter), 'TechTreeID': 0, 'TeamBonusID': 0}
        for extra in rem_iter:
            civs.append({'Name': extra, 'TechTreeID': 0, 'TeamBonusID': 0})

        techs = [{'Civ': -1, 'Name': '', 'RequiredTechs': [-1] * 6, 'ResearchLocation': -1, 'EffectID': -1} for _ in range(1200)]
        effects = [{'Name': '', 'EffectCommands': []} for _ in range(1500)]
        next_effect = 1200

        for civ_name, entry in civ_audits.items():
            cid = entry['id']
            tree_id = next_effect
            team_id = next_effect + 1
            next_effect += 2
            civs[cid] = {'Name': entry['datName'], 'TechTreeID': tree_id, 'TeamBonusID': team_id}
            effects[tree_id] = {'Name': civ_name + ' Tech Tree', 'EffectCommands': copy.deepcopy(entry['relevantTreeCommands'])}
            effects[team_id] = {'Name': civ_name + ' Team Bonus', 'EffectCommands': copy.deepcopy(entry['relevantTeamCommands'])}
            for rec in entry['relevantAutoTechs']:
                techs[rec['tech']] = {
                    'Civ': cid,
                    'Name': rec['name'],
                    'RequiredTechs': copy.deepcopy(rec['requires']),
                    'ResearchLocation': rec['location'],
                    'EffectID': rec['effect'],
                }
                if rec['effect'] >= 0:
                    effects[rec['effect']] = {'Name': rec['name'], 'EffectCommands': copy.deepcopy(rec['commands'])}

        how = saved['audit']['howitzer']
        up = how['upgradeTech']
        techs[up['tech']] = {
            'Civ': how['civId'], 'Name': up['name'], 'RequiredTechs': copy.deepcopy(up['requires']),
            'ResearchLocation': up['location'], 'EffectID': up['effect'],
        }
        effects[up['effect']] = {'Name': up['name'], 'EffectCommands': [{'Type': 3, 'A': 36, 'B': 1709, 'C': -1, 'D': 0.0}]}
        ut = how['uniqueTech']
        techs[ut['tech']] = {
            'Civ': how['civId'], 'Name': ut['name'], 'RequiredTechs': copy.deepcopy(ut['requires']),
            'ResearchLocation': ut['location'], 'EffectID': ut['effect'],
        }
        effects[ut['effect']] = {'Name': ut['name'], 'EffectCommands': copy.deepcopy(ut['relevantCommands'])}

        chem = saved['audit']['chemistry']
        techs[chem['tech']] = {
            'Civ': -1, 'Name': chem['name'], 'RequiredTechs': [103, -1, -1, -1, -1, -1],
            'ResearchLocation': 209, 'EffectID': chem['effect'],
        }
        effects[chem['effect']] = {'Name': chem['name'], 'EffectCommands': [copy.deepcopy(siege.CHEMISTRY_EMPTY_SLOT)]}

        for rec in saved['audit']['armorTechs']:
            techs[rec['tech']] = {
                'Civ': -1, 'Name': rec['name'], 'RequiredTechs': copy.deepcopy(rec['requires']),
                'ResearchLocation': rec['location'], 'EffectID': rec['effect'],
            }
            effects[rec['effect']] = {'Name': rec['name'], 'EffectCommands': armor_tech_commands()}

        techs[377] = {
            'Civ': -1, 'Name': 'Siege Engineers', 'RequiredTechs': [103, 978, -1, -1, -1, -1],
            'ResearchLocation': 209, 'EffectID': 375,
        }
        effects[375] = {
            'Name': 'Siege Engineers',
            'EffectCommands': [
                {'Type': 5, 'A': -1, 'B': 13, 'C': 9, 'D': float((11 << 8) | 120)},
                {'Type': 4, 'A': -1, 'B': 13, 'C': 12, 'D': 1.0},
                {'Type': 4, 'A': -1, 'B': 13, 'C': 23, 'D': 1.0},
                {'Type': 4, 'A': -1, 'B': 13, 'C': 1, 'D': 1.0},
            ],
        }
        techs[71] = {
            'Civ': -1, 'Name': 'Walls HP castle age', 'RequiredTechs': [102, -1, -1, -1, -1, -1],
            'ResearchLocation': -1, 'EffectID': 292,
        }
        effects[292] = {
            'Name': 'Walls HP castle age',
            'EffectCommands': [
                {'Type': 5, 'A': 117, 'B': -1, 'C': 0, 'D': 1.6666666269302368},
                {'Type': 5, 'A': 487, 'B': -1, 'C': 0, 'D': 1.6666666269302368},
            ],
        }
        techs[101] = {
            'Civ': -1, 'Name': 'Middle Age', 'RequiredTechs': [659, -1, -1, -1, -1, -1],
            'ResearchLocation': 109, 'EffectID': 101,
        }
        effects[101] = {'Name': 'Middle Age', 'EffectCommands': [{'Type': 3, 'A': 109, 'B': 71, 'C': -1, 'D': 0.0}]}
        techs[102] = {
            'Civ': -1, 'Name': 'Feudal Age', 'RequiredTechs': [101, 660, -1, -1, -1, -1],
            'ResearchLocation': 109, 'EffectID': 102,
        }
        effects[102] = {
            'Name': 'Feudal Age',
            'EffectCommands': [
                {'Type': 5, 'A': 79, 'B': -1, 'C': 0, 'D': 1.2000000476837158},
                {'Type': 3, 'A': 109, 'B': 141, 'C': -1, 'D': 0.0},
            ],
        }
        techs[103] = {
            'Civ': -1, 'Name': 'Imperial Age', 'RequiredTechs': [102, 661, -1, -1, -1, -1],
            'ResearchLocation': 109, 'EffectID': 103,
        }
        effects[103] = {'Name': 'Imperial Age', 'EffectCommands': [{'Type': 3, 'A': 109, 'B': 142, 'C': -1, 'D': 0.0}]}
        techs[707] = {
            'Civ': -1, 'Name': 'Cuman Mercenaries Castle Effect', 'RequiredTechs': [103, -1, -1, -1, -1, -1],
            'ResearchLocation': -1, 'EffectID': 707,
        }
        effects[707] = {'Name': 'Cuman Mercenaries Castle Effect', 'EffectCommands': [{'Type': 4, 'A': 82, 'B': -1, 'C': 26, 'D': 5.0}]}

        self.d = {'Version': saved['meta']['dat']['version'], 'Civs': civs, 'Techs': techs, 'Effects': effects}
        self.civ_audits = civ_audits

    def generate(self):
        return siege.generate(self.d, self.raw, self.tt, siege.AUDITED_DAT, siege.GUIDE_SHA)

    def test_exact_coverage_and_zero_vs_absence_survive_generation(self):
        result = self.generate()
        self.assertEqual(result['schemaVersion'], 4)
        self.assertEqual(set(result['attackers'].keys()), {'36', '1709'})
        self.assertTrue(result['defenderClass13Invariant'])
        self.assertEqual(result['audit']['defenderClass13']['auditedDefenderCivCount'], 63)
        self.assertEqual(result['audit']['defenderClass13']['playableDefenderCivCount'], 56)
        self.assertEqual(result['audit']['defenderClass13']['effectHits'], 0)
        self.assertTrue(result['audit']['defenderClass13']['rawBuildingsEqual'])
        self.assertEqual(len(result['coverage']), 27)
        expanded = {
            (entry['unit'], entry['building'], civ, tuple(armor), tuple(at))
            for entry in result['coverage']
            for civ in entry['civs']
            for armor in entry['armors']
            for at in entry['attackerTechs']
        }
        se_civs = {'', *siege.CANNON_SE_CIVS}
        expected_36 = {
            (36, bid, civ, armor, at)
            for civ in ('', *siege.CANNON_CIVS)
            for bid in siege.BUILDING_IDS
            for armor in (((), (50,), (51,), (50, 51)) if bid in siege.ARMOR_TECH_BUILDING_IDS else ((),))
            for at in (((), (377,)) if civ in se_civs else ((),))
        }
        expected_1709 = {
            (1709, bid, civ, armor, at)
            for civ in ('', siege.HOWITZER_CIV)
            for bid in siege.BUILDING_IDS
            for armor in (((), (50,), (51,), (50, 51)) if bid in siege.ARMOR_TECH_BUILDING_IDS else ((),))
            for at in ((), (377,))
        }
        self.assertEqual(len(expected_36), 1107)
        self.assertEqual(len(expected_1709), 108)
        self.assertEqual(len(expanded), 1215)
        self.assertEqual(expanded, expected_36 | expected_1709)
        for bid in ('82', '109'):
            self.assertNotIn(13, dict(result['buildings'][bid]['armors']))
            self.assertEqual(result['buildings'][bid]['baseArmor'], 10000)
            self.assertTrue(result['buildings'][bid]['armorsComplete'])
        for bid in ('235', '79', '234', '236', '117', '155', '487'):
            self.assertEqual(dict(result['buildings'][bid]['armors'])[13], 0)
        self.assertEqual(result['civModifiers']['Burgundians']['attackMul'],
                         [[11, 1.25], [16, 1.25], [4, 1.25], [20, 1.25], [13, 1.25], [37, 1.25]])
        self.assertEqual(result['civModifiers']['Spanish']['reloadMul'], 0.85)
        self.assertEqual(set(result['armorTechs'].keys()), {'50', '51'})
        self.assertEqual(result['attackerTechs'], {
            '377': {'name': 'Siege Engineers', 'attackMul': [[11, 1.2]], 'nonCombatAdds': [[1, 1], [12, 1], [23, 1]], 'verified': True},
        })
        self.assertEqual(result['ageAutoBuildings'], {
            '79': {'age': 3, 'hpMul': 1.2, 'tech': 102, 'verified': True},
            '117': {'age': 3, 'hpMul': 1.666667, 'tech': 71, 'verified': True},
            '487': {'age': 3, 'hpMul': 1.666667, 'tech': 71, 'verified': True},
        })
        self.assertEqual(result['audit']['ageAutoBuildings'][0]['ignoredUpgradeCommands'], [])
        self.assertEqual(result['audit']['ageAutoBuildings'][1]['ignoredUpgradeCommands'],
                         [{'Type': 3, 'A': 109, 'B': 141, 'C': -1, 'D': 0.0}])
        self.assertFalse(result['meta']['engineVerifiedInPinnedBuild'])

    def test_raw_civ_override_cannot_be_hidden_by_shared_parser(self):
        for rname in ('Turks', 'Ethiopians', 'French', 'Byzantine'):
            self.setUp()
            self.raw[rname]['36']['reload'] *= 0.8
            with self.assertRaisesRegex(ValueError, 'override'):
                self.generate()

    def test_missing_raw_table_and_upstream_difference_are_not_zero(self):
        for c in self.raw.values():
            c['235']['armors'] = []
        with self.assertRaises(ValueError):
            self.generate()
        self.setUp()
        self.tt['data']['Building']['82']['Armours'].append({'Class': 13, 'Amount': 0})
        with self.assertRaisesRegex(ValueError, 'mismatch'):
            self.generate()
        self.setUp()
        self.tt['civs']['Britons']['Unit'].append(36)
        with self.assertRaisesRegex(ValueError, 'Trainable cannon civ set mismatch'):
            self.generate()

    def test_new_class_or_modifier_requires_audit(self):
        for name in siege.RAW_CIVS:
            self.raw[name]['36']['attacks'].append([999, 100])
        with self.assertRaisesRegex(ValueError, 'Unknown attack class'):
            self.generate()
        self.setUp()
        for name in siege.RAW_CIVS:
            self.raw[name]['36']['modifiers']['projectiles'] = 2
        with self.assertRaisesRegex(ValueError, 'modifier'):
            self.generate()
        self.setUp()
        for c in self.raw.values():
            c['109']['modifiers']['bonusResistance'] = 0.25
        with self.assertRaisesRegex(ValueError, 'resistance/reflection'):
            self.generate()

    def test_howitzer_1709_tampering_requires_audit(self):
        # Trainable civ set drift
        self.tt['civs']['Franks']['Unit'].append(1709)
        with self.assertRaisesRegex(ValueError, 'Trainable howitzer civ set mismatch'):
            self.generate()

        # Raw 1709 modifier drift
        self.setUp()
        for name in siege.RAW_CIVS:
            self.raw[name]['1709']['modifiers']['blastDamage'] = 2
        with self.assertRaisesRegex(ValueError, 'howitzer modifier'):
            self.generate()

        # Bohemians tech tree gaining 1709 reload command
        self.setUp()
        boh_cid = self.civ_audits['Bohemians']['id']
        boh_tree = self.d['Civs'][boh_cid]['TechTreeID']
        self.d['Effects'][boh_tree]['EffectCommands'].append({'Type': 5, 'A': 1709, 'B': -1, 'C': 10, 'D': 0.9})
        with self.assertRaisesRegex(ValueError, 'Bohemians tree howitzer effect'):
            self.generate()

        # Houfnice upgrade tech (787) adding attribute command on 1709
        self.setUp()
        eff787 = self.d['Techs'][787]['EffectID']
        self.d['Effects'][eff787]['EffectCommands'].append({'Type': 4, 'A': 1709, 'B': -1, 'C': 9, 'D': float((11 << 8) | 10)})
        with self.assertRaisesRegex(ValueError, 'Houfnice \\(787\\)'):
            self.generate()

        # Wagenburg Tactics (784) adding damage command on 1709
        self.setUp()
        eff784 = self.d['Techs'][784]['EffectID']
        self.d['Effects'][eff784]['EffectCommands'].append({'Type': 4, 'A': 1709, 'B': -1, 'C': 9, 'D': float((4 << 8) | 5)})
        with self.assertRaisesRegex(ValueError, 'Wagenburg Tactics \\(784\\)'):
            self.generate()

        # Chemistry (47) hitting 1709
        self.setUp()
        chem_eff = self.d['Techs'][47]['EffectID']
        self.d['Effects'][chem_eff]['EffectCommands'].append({'Type': 4, 'A': 1709, 'B': -1, 'C': 9, 'D': float((4 << 8) | 1)})
        with self.assertRaisesRegex(ValueError, 'Chemistry affects howitzer combat'):
            self.generate()

    def test_defender_class13_invariant_tampering_requires_audit(self):
        # Non-cannon playable civ (Chinese) altering raw building 82 baseArmor
        self.raw['Chinese']['82']['baseArmor'] = 500
        with self.assertRaisesRegex(ValueError, 'Defender raw building combat override.*Chinese'):
            self.generate()

        # Non-cannon playable civ (Chinese) adding class 13 armor on building 82
        self.setUp()
        self.raw['Chinese']['82']['armors'].append([13, 0])
        with self.assertRaisesRegex(ValueError, 'Defender raw building combat override.*Chinese'):
            self.generate()

        # Missing non-cannon playable civ from raw extraction
        self.setUp()
        del self.raw['Chinese']
        with self.assertRaisesRegex(ValueError, 'Missing raw defender building extraction'):
            self.generate()

        # Effect modifying baseArmor (C=7) on audited building 82
        self.setUp()
        self.d['Effects'][900]['EffectCommands'].append({'Type': 0, 'A': 82, 'B': -1, 'C': 7, 'D': 0.0})
        with self.assertRaisesRegex(ValueError, 'baseArmor \\(C=7\\)'):
            self.generate()

        # Effect modifying class 13 armor (C=8) on wall class 27
        self.setUp()
        self.d['Effects'][901]['EffectCommands'].append({'Type': 4, 'A': -1, 'B': 27, 'C': 8, 'D': float((13 << 8) | 5)})
        with self.assertRaisesRegex(ValueError, 'class 13 armor'):
            self.generate()

        # Effect modifying class 13 armor (C=8) via wildcard (-1, -1)
        self.setUp()
        self.d['Effects'][902]['EffectCommands'].append({'Type': 4, 'A': -1, 'B': -1, 'C': 8, 'D': float((13 << 8) | 2)})
        with self.assertRaisesRegex(ValueError, 'class 13 armor'):
            self.generate()

    def test_civ_and_chemistry_command_tampering_requires_audit(self):
        turks_eff = self.civ_audits['Turks']['relevantAutoTechs'][0]['effect']
        self.d['Effects'][turks_eff]['EffectCommands'].append({'Type': 5, 'A': 36, 'B': -1, 'C': 10, 'D': 0.8})
        with self.assertRaisesRegex(ValueError, 'Turks automatic cannon effect'):
            self.generate()

        self.setUp()
        turks_cid = self.civ_audits['Turks']['id']
        turks_team_id = self.d['Civs'][turks_cid]['TeamBonusID']
        self.d['Effects'][turks_team_id]['EffectCommands'].append({'Type': 5, 'A': 36, 'B': -1, 'C': 9, 'D': 1025})
        with self.assertRaisesRegex(ValueError, 'Turks team damage/reload'):
            self.generate()

        self.setUp()
        eth_cid = self.civ_audits['Ethiopians']['id']
        eth_tree_id = self.d['Civs'][eth_cid]['TechTreeID']
        self.d['Effects'][eth_tree_id]['EffectCommands'].append({'Type': 5, 'A': -1, 'B': -1, 'C': 10, 'D': 0.9})
        with self.assertRaisesRegex(ValueError, 'Ethiopians tree cannon effect'):
            self.generate()

        self.setUp()
        burg_eff = self.civ_audits['Burgundians']['relevantAutoTechs'][0]['effect']
        self.d['Effects'][burg_eff]['EffectCommands'][0]['D'] = float((11 << 8) | 130)
        with self.assertRaisesRegex(ValueError, 'Burgundians attack multiplier'):
            self.generate()

        self.setUp()
        spa_cid = self.civ_audits['Spanish']['id']
        spa_tree_id = self.d['Civs'][spa_cid]['TechTreeID']
        self.d['Effects'][spa_tree_id]['EffectCommands'][0]['D'] = 0.8
        with self.assertRaisesRegex(ValueError, 'Spanish tree cannon effect'):
            self.generate()

        self.setUp()
        chem_eff = self.d['Techs'][47]['EffectID']
        self.d['Effects'][chem_eff]['EffectCommands'].append({'Type': 4, 'A': 36, 'B': -1, 'C': 9, 'D': 1025.0})
        with self.assertRaisesRegex(ValueError, 'Chemistry affects cannon combat'):
            self.generate()

        self.setUp()
        chem_eff = self.d['Techs'][47]['EffectID']
        self.d['Effects'][chem_eff]['EffectCommands'].append({'Type': 5, 'A': -1, 'B': -1, 'C': 10, 'D': 0.9})
        with self.assertRaisesRegex(ValueError, 'Chemistry contains unreviewed wildcard'):
            self.generate()

    def test_armor_tech_tampering_requires_audit(self):
        self.d['Effects'][50]['EffectCommands'][0]['D'] = 1.2
        with self.assertRaisesRegex(ValueError, 'HP multiplier'):
            self.generate()

        self.setUp()
        self.d['Effects'][50]['EffectCommands'].append({'Type': 5, 'A': -1, 'B': 27, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'wall/gate class'):
            self.generate()

        self.setUp()
        self.d['Effects'][51]['EffectCommands'].append({'Type': 4, 'A': -1, 'B': 52, 'C': 8, 'D': float((13 << 8) | 1)})
        with self.assertRaisesRegex(ValueError, 'command set'):
            self.generate()

        self.setUp()
        self.d['Effects'][50]['EffectCommands'].append({'Type': 5, 'A': 82, 'B': -1, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'non-variant direct command'):
            self.generate()

        self.setUp()
        self.d['Effects'][50]['EffectCommands'].append({'Type': 5, 'A': -1, 'B': -1, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'wildcard command'):
            self.generate()

    def test_attacker_tech_377_tampering_requires_audit(self):
        self.d['Effects'][375]['EffectCommands'][0]['D'] = float((11 << 8) | 125)
        with self.assertRaisesRegex(ValueError, 'Siege Engineers'):
            self.generate()

        self.setUp()
        self.d['Effects'][375]['EffectCommands'].append({'Type': 5, 'A': -1, 'B': 13, 'C': 9, 'D': float((13 << 8) | 120)})
        with self.assertRaisesRegex(ValueError, 'Siege Engineers'):
            self.generate()

        self.setUp()
        self.d['Effects'][375]['EffectCommands'] = [c for c in self.d['Effects'][375]['EffectCommands'] if c['C'] != 23]
        with self.assertRaisesRegex(ValueError, 'Siege Engineers'):
            self.generate()

        self.setUp()
        self.d['Effects'][375]['EffectCommands'].append({'Type': 202, 'A': -1, 'B': -1, 'C': 9, 'D': float((11 << 8) | 110)})
        with self.assertRaisesRegex(ValueError, 'Siege Engineers'):
            self.generate()

        self.setUp()
        self.tt['civs']['Turks']['Tech'].append(377)
        with self.assertRaisesRegex(ValueError, 'Siege Engineers civ set mismatch'):
            self.generate()

        self.setUp()
        self.tt['civs']['Portuguese']['Tech'].remove(377)
        with self.assertRaisesRegex(ValueError, 'Siege Engineers civ set mismatch'):
            self.generate()

    def test_age_auto_building_tampering_requires_audit(self):
        self.d['Effects'][292]['EffectCommands'][0]['D'] = 1.5
        with self.assertRaisesRegex(ValueError, 'Tech 71'):
            self.generate()

        self.setUp()
        self.d['Effects'][292]['EffectCommands'].append({'Type': 5, 'A': 155, 'B': -1, 'C': 0, 'D': 1.6666666269302368})
        with self.assertRaisesRegex(ValueError, 'Tech 71'):
            self.generate()

        self.setUp()
        self.d['Effects'][102]['EffectCommands'][0]['D'] = 1.3
        with self.assertRaisesRegex(ValueError, 'Tech 102'):
            self.generate()

        self.setUp()
        self.d['Effects'][102]['EffectCommands'].append({'Type': 5, 'A': 109, 'B': -1, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'Tech 102'):
            self.generate()

        self.setUp()
        self.d['Effects'][103]['EffectCommands'].append({'Type': 5, 'A': 82, 'B': -1, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'Tech 103'):
            self.generate()

        self.setUp()
        self.d['Techs'][800] = {'Civ': -1, 'Name': 'Future Age Auto', 'RequiredTechs': [104, -1, -1, -1, -1, -1], 'ResearchLocation': -1, 'EffectID': 800}
        self.d['Effects'][800] = {'Name': 'Future Age Auto', 'EffectCommands': [{'Type': 4, 'A': 82, 'B': -1, 'C': 24, 'D': 0.25}]}
        with self.assertRaisesRegex(ValueError, 'automatic age tech 800'):
            self.generate()

        self.setUp()
        self.d['Effects'][707]['EffectCommands'].append({'Type': 5, 'A': 82, 'B': -1, 'C': 0, 'D': 1.1})
        with self.assertRaisesRegex(ValueError, 'Tech 707'):
            self.generate()

    def test_different_file_cannot_reuse_coverage_or_cached_dump(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'different.dat'
            path.write_bytes(b'not the audited game file')
            with self.assertRaisesRegex(ValueError, 'new coverage audit'):
                siege.raw_data(path)
        with self.assertRaisesRegex(ValueError, 'Unaudited sources'):
            siege.generate(self.d, self.raw, self.tt, '0' * 64, siege.GUIDE_SHA)


if __name__ == '__main__':
    unittest.main()
