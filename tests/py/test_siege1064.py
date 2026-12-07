"""Bounded source audit counterexamples; no network or installed parser needed."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import siege_build as siege


def armor_tech_commands():
    cmds = []
    for cls in siege.ARMOR_TECH_CLASSES:
        cmds.append({'Type': 5, 'A': -1, 'B': cls, 'C': 0, 'D': 1.100000023841858})
        cmds.extend({'Type': 4, 'A': -1, 'B': cls, 'C': 8, 'D': float((acls << 8) | d)} for acls, d in siege.ARMOR_TECH_EXPECTED_ADDS)
    # DE regional castle appearance variant commands on Castle 82 (must not double-stack).
    cmds.append({'Type': 202, 'A': 82, 'B': -1, 'C': 0, 'D': 1.100000023841858})
    cmds.extend({'Type': 201, 'A': 82, 'B': -1, 'C': 8, 'D': float((acls << 8) | d)} for acls, d in siege.ARMOR_TECH_EXPECTED_ADDS)
    return cmds


def _tech(cid, name, req, loc, eff):
    return {'Civ': cid, 'Name': name, 'RequiredTechs': list(req) + [-1] * (6 - len(req)), 'ResearchLocation': loc, 'EffectID': eff}


def _cmd(t, a, b, c, d):
    return {'Type': t, 'A': a, 'B': b, 'C': c, 'D': d}


class Siege1064(unittest.TestCase):
    def setUp(self):
        saved = json.loads((ROOT / 'data/game/siege.json').read_text())
        all_civs = [c['en'] for c in json.loads((ROOT / 'data/game/civs.json').read_text())]
        combat = {'36': saved['attackers']['36'], '1709': saved['attackers']['1709'], **saved['buildings']}
        base = {uid: {k: v for k, v in o.items() if k not in ('id', 'attacksComplete', 'armorsComplete', 'modifiersVerified')}
                for uid, o in combat.items()}
        bldg_base = {str(bid): base[str(bid)] for bid in siege.BUILDING_IDS}
        audited_def = saved['audit']['defenderClass13']['auditedDefenderCivs']
        self.raw = {n: copy.deepcopy(base if n in siege.RAW_CIVS else bldg_base) for n in audited_def}
        self.tt = {
            'civs': {c: {'Unit': ([36] if c in siege.CANNON_CIVS else []) + ([1709] if c == siege.HOWITZER_CIV else []),
                         'Tech': [377] if c in siege.CANNON_SE_CIVS else []} for c in all_civs},
            'data': {'Unit': {}, 'Building': {}},
        }
        for uid, obj in base.items():
            self.tt['data']['Unit' if uid in ('36', '1709') else 'Building'][uid] = {
                'HP': obj['hp'], 'ReloadTime': obj['reload'],
                'Attacks': [{'Class': c, 'Amount': n} for c, n in obj['attacks']],
                'Armours': [{'Class': c, 'Amount': n} for c, n in obj['armors']]}

        civ_audits = saved['audit']['civs']
        used_cids = {0: 'Gaia', 1: 'British', **{e['id']: e['datName'] for e in civ_audits.values()}}
        rem = iter(n for n in audited_def if n not in used_cids.values())
        civs = [{'Name': used_cids.get(i) or next(rem), 'TechTreeID': 0, 'TeamBonusID': 0}
                for i in range(max(max(used_cids), len(audited_def) - 1) + 1)]
        civs.extend({'Name': extra, 'TechTreeID': 0, 'TeamBonusID': 0} for extra in rem)

        techs = [_tech(-1, '', [], -1, -1) for _ in range(1200)]
        effects = [{'Name': '', 'EffectCommands': []} for _ in range(1500)]
        next_eff = 1200
        for cname, entry in civ_audits.items():
            cid, tid, tmid = entry['id'], next_eff, next_eff + 1
            next_eff += 2
            civs[cid] = {'Name': entry['datName'], 'TechTreeID': tid, 'TeamBonusID': tmid}
            effects[tid] = {'Name': cname + ' Tech Tree', 'EffectCommands': copy.deepcopy(entry['relevantTreeCommands'])}
            effects[tmid] = {'Name': cname + ' Team Bonus', 'EffectCommands': copy.deepcopy(entry['relevantTeamCommands'])}
            for rec in entry['relevantAutoTechs']:
                techs[rec['tech']] = _tech(cid, rec['name'], rec['requires'], rec['location'], rec['effect'])
                if rec['effect'] >= 0:
                    effects[rec['effect']] = {'Name': rec['name'], 'EffectCommands': copy.deepcopy(rec['commands'])}

        how = saved['audit']['howitzer']
        up, ut, chem = how['upgradeTech'], how['uniqueTech'], saved['audit']['chemistry']
        techs[up['tech']] = _tech(how['civId'], up['name'], up['requires'], up['location'], up['effect'])
        effects[up['effect']] = {'Name': up['name'], 'EffectCommands': [_cmd(3, 36, 1709, -1, 0.0)]}
        techs[ut['tech']] = _tech(how['civId'], ut['name'], ut['requires'], ut['location'], ut['effect'])
        effects[ut['effect']] = {'Name': ut['name'], 'EffectCommands': copy.deepcopy(ut['relevantCommands'])}
        techs[chem['tech']] = _tech(-1, chem['name'], [103], 209, chem['effect'])
        effects[chem['effect']] = {'Name': chem['name'], 'EffectCommands': [copy.deepcopy(siege.CHEMISTRY_EMPTY_SLOT)]}
        for rec in saved['audit']['armorTechs']:
            techs[rec['tech']] = _tech(-1, rec['name'], rec['requires'], rec['location'], rec['effect'])
            effects[rec['effect']] = {'Name': rec['name'], 'EffectCommands': armor_tech_commands()}

        techs[377] = _tech(-1, 'Siege Engineers', [103, 978], 209, 375)
        effects[375] = {'Name': 'Siege Engineers', 'EffectCommands': [
            _cmd(5, -1, 13, 9, float((11 << 8) | 120)), _cmd(4, -1, 13, 12, 1.0),
            _cmd(4, -1, 13, 23, 1.0), _cmd(4, -1, 13, 1, 1.0)]}
        techs[71] = _tech(-1, 'Walls HP castle age', [102], -1, 292)
        effects[292] = {'Name': 'Walls HP castle age', 'EffectCommands': [
            _cmd(5, 117, -1, 0, 1.6666666269302368), _cmd(5, 487, -1, 0, 1.6666666269302368)]}
        techs[101] = _tech(-1, 'Middle Age', [659], 109, 101)
        effects[101] = {'Name': 'Middle Age', 'EffectCommands': [_cmd(3, 109, 71, -1, 0.0)]}
        techs[102] = _tech(-1, 'Feudal Age', [101, 660], 109, 102)
        effects[102] = {'Name': 'Feudal Age', 'EffectCommands': [
            _cmd(5, 79, -1, 0, 1.2000000476837158), _cmd(3, 109, 141, -1, 0.0)]}
        techs[103] = _tech(-1, 'Imperial Age', [102, 661], 109, 103)
        effects[103] = {'Name': 'Imperial Age', 'EffectCommands': [_cmd(3, 109, 142, -1, 0.0)]}
        techs[707] = _tech(-1, 'Cuman Mercenaries Castle Effect', [103], -1, 707)
        effects[707] = {'Name': 'Cuman Mercenaries Castle Effect', 'EffectCommands': [_cmd(4, 82, -1, 26, 5.0)]}

        self.d = {'Version': saved['meta']['dat']['version'], 'Civs': civs, 'Techs': techs, 'Effects': effects}
        self.civ_audits = civ_audits

    def generate(self):
        return siege.generate(self.d, self.raw, self.tt, siege.AUDITED_DAT, siege.GUIDE_SHA)

    def _assert_tamper(self, cases):
        for label, mutate, pattern in cases:
            with self.subTest(case=label):
                self.setUp()
                mutate()
                with self.assertRaisesRegex(ValueError, pattern):
                    self.generate()

    def test_exact_coverage_and_zero_vs_absence_survive_generation(self):
        res = self.generate()
        self.assertEqual((res['schemaVersion'], set(res['attackers']), res['defenderClass13Invariant']), (4, {'36', '1709'}, True))
        d13 = res['audit']['defenderClass13']
        self.assertEqual((d13['auditedDefenderCivCount'], d13['playableDefenderCivCount'], d13['effectHits'], d13['rawBuildingsEqual']),
                         (63, 56, 0, True))
        self.assertEqual(len(res['coverage']), 27)
        expanded = {(e['unit'], e['building'], c, tuple(a), tuple(at))
                    for e in res['coverage'] for c in e['civs'] for a in e['armors'] for at in e['attackerTechs']}
        arm_sets = lambda bid: (((), (50,), (51,), (50, 51)) if bid in siege.ARMOR_TECH_BUILDING_IDS else ((),))
        se_civs = {'', *siege.CANNON_SE_CIVS}
        exp36 = {(36, b, c, a, at) for c in ('', *siege.CANNON_CIVS) for b in siege.BUILDING_IDS
                 for a in arm_sets(b) for at in (((), (377,)) if c in se_civs else ((),))}
        exp1709 = {(1709, b, c, a, at) for c in ('', siege.HOWITZER_CIV) for b in siege.BUILDING_IDS
                   for a in arm_sets(b) for at in ((), (377,))}
        self.assertEqual((len(exp36), len(exp1709), len(expanded)), (1107, 108, 1215))
        self.assertEqual(expanded, exp36 | exp1709)
        for bid in ('82', '109'):
            self.assertNotIn(13, dict(res['buildings'][bid]['armors']))
            self.assertEqual((res['buildings'][bid]['baseArmor'], res['buildings'][bid]['armorsComplete']), (10000, True))
        for bid in ('235', '79', '234', '236', '117', '155', '487'):
            self.assertEqual(dict(res['buildings'][bid]['armors'])[13], 0)
        self.assertEqual(res['civModifiers']['Burgundians']['attackMul'], [[11, 1.25], [16, 1.25], [4, 1.25], [20, 1.25], [13, 1.25], [37, 1.25]])
        self.assertEqual((res['civModifiers']['Spanish']['reloadMul'], set(res['armorTechs'])), (0.85, {'50', '51'}))
        self.assertEqual(res['attackerTechs'], {'377': {'name': 'Siege Engineers', 'attackMul': [[11, 1.2]], 'nonCombatAdds': [[1, 1], [12, 1], [23, 1]], 'verified': True}})
        self.assertEqual(res['ageAutoBuildings'], {
            '79': {'age': 3, 'hpMul': 1.2, 'tech': 102, 'verified': True},
            '117': {'age': 3, 'hpMul': 1.666667, 'tech': 71, 'verified': True},
            '487': {'age': 3, 'hpMul': 1.666667, 'tech': 71, 'verified': True},
        })
        self.assertEqual((res['audit']['ageAutoBuildings'][0]['ignoredUpgradeCommands'], res['audit']['ageAutoBuildings'][1]['ignoredUpgradeCommands']),
                         ([], [_cmd(3, 109, 141, -1, 0.0)]))
        self.assertFalse(res['meta']['engineVerifiedInPinnedBuild'])

    def test_raw_upstream_howitzer_and_defender_class13_tampering_require_audit(self):
        def eff_cmds(eid): return self.d['Effects'][eid]['EffectCommands']
        def tree_cmds(civ): return eff_cmds(self.d['Civs'][self.civ_audits[civ]['id']]['TechTreeID'])
        def set_all_raw(fn): [fn(self.raw[n]) for n in siege.RAW_CIVS]
        def set_all_def(fn): [fn(c) for c in self.raw.values()]

        cases = [
            *[(f'raw_override_{r}', lambda r=r: self.raw[r]['36'].__setitem__('reload', self.raw[r]['36']['reload'] * 0.8), 'override')
              for r in ('Turks', 'Ethiopians', 'French', 'Byzantine')],
            ('missing_armors', lambda: set_all_def(lambda c: c['235'].__setitem__('armors', [])), ''),
            ('tt_armor_mismatch', lambda: self.tt['data']['Building']['82']['Armours'].append({'Class': 13, 'Amount': 0}), 'mismatch'),
            ('tt_cannon_civ_drift', lambda: self.tt['civs']['Britons']['Unit'].append(36), 'Trainable cannon civ set mismatch'),
            ('unknown_attack_cls', lambda: set_all_raw(lambda c: c['36']['attacks'].append([999, 100])), 'Unknown attack class'),
            ('raw_36_modifier', lambda: set_all_raw(lambda c: c['36']['modifiers'].__setitem__('projectiles', 2)), 'modifier'),
            ('raw_109_resistance', lambda: set_all_def(lambda c: c['109']['modifiers'].__setitem__('bonusResistance', 0.25)), 'resistance/reflection'),
            ('howitzer_civ_drift', lambda: self.tt['civs']['Franks']['Unit'].append(1709), 'Trainable howitzer civ set mismatch'),
            ('howitzer_modifier', lambda: set_all_raw(lambda c: c['1709']['modifiers'].__setitem__('blastDamage', 2)), 'howitzer modifier'),
            ('boh_tree_1709', lambda: tree_cmds('Bohemians').append(_cmd(5, 1709, -1, 10, 0.9)), 'Bohemians tree howitzer effect'),
            ('houfnice_787', lambda: eff_cmds(self.d['Techs'][787]['EffectID']).append(_cmd(4, 1709, -1, 9, float((11 << 8) | 10))), r'Houfnice \(787\)'),
            ('wagenburg_784', lambda: eff_cmds(self.d['Techs'][784]['EffectID']).append(_cmd(4, 1709, -1, 9, float((4 << 8) | 5))), r'Wagenburg Tactics \(784\)'),
            ('chem_1709', lambda: eff_cmds(self.d['Techs'][47]['EffectID']).append(_cmd(4, 1709, -1, 9, float((4 << 8) | 1))), 'Chemistry affects howitzer combat'),
            ('def_basearmor', lambda: self.raw['Chinese']['82'].__setitem__('baseArmor', 500), 'Defender raw building combat override.*Chinese'),
            ('def_cls13_armor', lambda: self.raw['Chinese']['82']['armors'].append([13, 0]), 'Defender raw building combat override.*Chinese'),
            ('def_missing_civ', lambda: self.raw.pop('Chinese'), 'Missing raw defender building extraction'),
            ('eff_basearmor_c7', lambda: eff_cmds(900).append(_cmd(0, 82, -1, 7, 0.0)), r'baseArmor \(C=7\)'),
            ('eff_cls13_wall', lambda: eff_cmds(901).append(_cmd(4, -1, 27, 8, float((13 << 8) | 5))), 'class 13 armor'),
            ('eff_cls13_wild', lambda: eff_cmds(902).append(_cmd(4, -1, -1, 8, float((13 << 8) | 2))), 'class 13 armor'),
        ]
        self._assert_tamper(cases)

    def test_civ_chemistry_armor_attacker_and_age_auto_tampering_require_audit(self):
        def eff_cmds(eid): return self.d['Effects'][eid]['EffectCommands']
        def tree_cmds(civ): return eff_cmds(self.d['Civs'][self.civ_audits[civ]['id']]['TechTreeID'])
        def team_cmds(civ): return eff_cmds(self.d['Civs'][self.civ_audits[civ]['id']]['TeamBonusID'])
        def auto0(civ): return eff_cmds(self.civ_audits[civ]['relevantAutoTechs'][0]['effect'])
        def add_future_age():
            self.d['Techs'][800] = _tech(-1, 'Future Age Auto', [104], -1, 800)
            self.d['Effects'][800] = {'Name': 'Future Age Auto', 'EffectCommands': [_cmd(4, 82, -1, 24, 0.25)]}

        cases = [
            ('turks_auto', lambda: auto0('Turks').append(_cmd(5, 36, -1, 10, 0.8)), 'Turks automatic cannon effect'),
            ('turks_team', lambda: team_cmds('Turks').append(_cmd(5, 36, -1, 9, 1025)), 'Turks team damage/reload'),
            ('eth_tree_wild', lambda: tree_cmds('Ethiopians').append(_cmd(5, -1, -1, 10, 0.9)), 'Ethiopians tree cannon effect'),
            ('burg_mul', lambda: auto0('Burgundians')[0].__setitem__('D', float((11 << 8) | 130)), 'Burgundians attack multiplier'),
            ('spanish_reload', lambda: tree_cmds('Spanish')[0].__setitem__('D', 0.8), 'Spanish tree cannon effect'),
            ('chem_36', lambda: eff_cmds(self.d['Techs'][47]['EffectID']).append(_cmd(4, 36, -1, 9, 1025.0)), 'Chemistry affects cannon combat'),
            ('chem_wild', lambda: eff_cmds(self.d['Techs'][47]['EffectID']).append(_cmd(5, -1, -1, 10, 0.9)), 'Chemistry contains unreviewed wildcard'),
            ('armor_hp_mul', lambda: eff_cmds(50)[0].__setitem__('D', 1.2), 'HP multiplier'),
            ('armor_wall_cls', lambda: eff_cmds(50).append(_cmd(5, -1, 27, 0, 1.1)), 'wall/gate class'),
            ('armor_51_cls13', lambda: eff_cmds(51).append(_cmd(4, -1, 52, 8, float((13 << 8) | 1))), 'command set'),
            ('armor_direct_82', lambda: eff_cmds(50).append(_cmd(5, 82, -1, 0, 1.1)), 'non-variant direct command'),
            ('armor_wildcard', lambda: eff_cmds(50).append(_cmd(5, -1, -1, 0, 1.1)), 'wildcard command'),
            ('se_mul', lambda: eff_cmds(375)[0].__setitem__('D', float((11 << 8) | 125)), 'Siege Engineers'),
            ('se_cls13', lambda: eff_cmds(375).append(_cmd(5, -1, 13, 9, float((13 << 8) | 120))), 'Siege Engineers'),
            ('se_drop_c23', lambda: self.d['Effects'][375].__setitem__('EffectCommands', [c for c in eff_cmds(375) if c['C'] != 23]), 'Siege Engineers'),
            ('se_t202', lambda: eff_cmds(375).append(_cmd(202, -1, -1, 9, float((11 << 8) | 110))), 'Siege Engineers'),
            ('se_add_turks', lambda: self.tt['civs']['Turks']['Tech'].append(377), 'Siege Engineers civ set mismatch'),
            ('se_drop_port', lambda: self.tt['civs']['Portuguese']['Tech'].remove(377), 'Siege Engineers civ set mismatch'),
            ('age_71_mul', lambda: eff_cmds(292)[0].__setitem__('D', 1.5), 'Tech 71'),
            ('age_71_extra', lambda: eff_cmds(292).append(_cmd(5, 155, -1, 0, 1.6666666269302368)), 'Tech 71'),
            ('age_102_mul', lambda: eff_cmds(102)[0].__setitem__('D', 1.3), 'Tech 102'),
            ('age_102_extra', lambda: eff_cmds(102).append(_cmd(5, 109, -1, 0, 1.1)), 'Tech 102'),
            ('age_103_extra', lambda: eff_cmds(103).append(_cmd(5, 82, -1, 0, 1.1)), 'Tech 103'),
            ('age_800_auto', add_future_age, 'automatic age tech 800'),
            ('age_707_extra', lambda: eff_cmds(707).append(_cmd(5, 82, -1, 0, 1.1)), 'Tech 707'),
        ]
        self._assert_tamper(cases)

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
