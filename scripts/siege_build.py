#!/usr/bin/env python3
"""Issue 1064 / 1489 / 1629 / 1873: bounded direct-hit evidence, not a general combat simulator.

Only the audited file can grant coverage. Complete absent classes use the
target's *actual* base armour; an uncollected table never grants coverage.
Run with --check to reproduce data/game/siege.json from the pinned sources.
"""
import argparse
import hashlib
import json
import subprocess
import urllib.request

from dat_source import CACHE, DAT, ROOT, GENIEUTILS, _venv_python, fetch_dat, load, markers_of, pins

OUT = ROOT / 'data/game/siege.json'
AUDITED_DAT = 'd0aefd92428e2215d6f4d9b1d544901e6f171e19183f9e0b88218de5153a337f'
TT_SHA = 'e21b3d22d5101257a62fc6298377314852f929c12b0c997a9e986919658fd460'
GUIDE_COMMIT = '5d8cdd0e269b20c7084bfff8793c35b50a4b5d6f'
GUIDE_SHA = '8d03cb7b4f3de5e3bdc64acb5b110f376fc2f86b833c8b44db58a6ec8c63e7c8'
GUIDE_URL = ('https://raw.githubusercontent.com/Divy1211/AoE2DE_UGC_Guide/'
             + GUIDE_COMMIT + '/docs/general/damage_calculation.md')

UNIT_ID = 36
HOWITZER_UNIT_ID = 1709
HOWITZER_CIV = 'Bohemians'
HOWITZER_CIVS = (HOWITZER_CIV,)
HOWITZER_UPGRADE_TECH_ID = 787
HOWITZER_UNIQUE_TECH_ID = 784
ATTACKER_TECH_ID = 377
ARMOR_TECH_BUILDING_IDS = (82, 235, 109, 79, 234, 236)
WALL_GATE_BUILDING_IDS = (117, 155, 487)
BUILDING_IDS = (*ARMOR_TECH_BUILDING_IDS, *WALL_GATE_BUILDING_IDS)
ARMOR_TECH_IDS = (50, 51)
ARMOR_TECH_CLASSES = (3, 52)
WALL_GATE_CLASSES = (27, 39)
BUILDING_CLASSES = (*ARMOR_TECH_CLASSES, *WALL_GATE_CLASSES)
ARMOR_TECH_EXPECTED_ADDS = ((4, 1), (3, 1), (11, 3))
ATTR_CMD_TYPES = (0, 4, 5, 10, 14, 15, 201, 202)

CANNON_CIVS = (
    'Berbers', 'Bohemians', 'Burgundians', 'Burmese', 'Byzantines',
    'Dravidians', 'Ethiopians', 'Franks', 'Goths', 'Gurjaras',
    'Hindustanis', 'Italians', 'Jurchens', 'Koreans', 'Lithuanians',
    'Malay', 'Malians', 'Persians', 'Poles', 'Portuguese',
    'Saracens', 'Spanish', 'Teutons', 'Turks', 'Vietnamese',
)
CANNON_SE_CIVS = (
    'Berbers', 'Bohemians', 'Burmese', 'Ethiopians', 'Franks',
    'Hindustanis', 'Jurchens', 'Koreans', 'Malay', 'Poles',
    'Portuguese', 'Saracens', 'Teutons', 'Vietnamese',
)
CANNON_NO_SE_CIVS = (
    'Burgundians', 'Byzantines', 'Dravidians', 'Goths', 'Gurjaras',
    'Italians', 'Lithuanians', 'Malians', 'Persians', 'Spanish',
    'Turks',
)
ROR_CIVS = frozenset({
    'Assyrians', 'Babylonians', 'Carthaginians', 'Choson', 'Egyptians',
    'Greeks', 'Hittites', 'Minoans', 'Palmyrans', 'Phoenicians',
    'Shang', 'Sumerians', 'Yamato', 'Lac Viet',
})
DAT_CIV_NAMES = {'Britons': 'British', 'Byzantines': 'Byzantine', 'Franks': 'French', 'Mayans': 'Mayan'}
RAW_CIVS = ('Gaia', 'British', *(DAT_CIV_NAMES.get(c, c) for c in CANNON_CIVS))
NEUTRAL_ATTACKER_MODIFIERS = {
    'bonusResistance': 0, 'reflection': 0, 'blastDamage': 1,
    'accuracy': 100, 'projectiles': 1, 'maxProjectiles': 1,
    'secondaryProjectile': -1, 'specialAbility': 0, 'chargeType': 0,
    'chargeEvent': 0, 'rear': 0, 'flank': 1,
}

CLASSES = {3: '穿刺', 4: '近战', 11: '所有建筑', 13: '石质防御',
           16: '船只', 20: '攻城武器', 37: '重型攻城武器'}

# Known Genie empty-slot command present in Chemistry (47) in DE 188329.
CHEMISTRY_EMPTY_SLOT = {'Type': 4, 'A': -1, 'B': -1, 'C': 9, 'D': 1025.0}

# Exact audited non-damage/non-reload commands hitting unit 36 / class 13 per civ.
# Each entry is (Type, A, B, C, expected_D, tol).
EXPECTED_NON_COMBAT_AUTO = {
    'Dravidians': (876, [(5, -1, 13, 104, 2.0 / 3.0, 1e-5)]),
    'Hindustanis': (520, [(4, 36, -1, 8, 1025.0, 1e-9), (4, 36, -1, 8, 769.0, 1e-9)]),
    'Italians': (500, [(5, 36, -1, 100, 0.8, 1e-6)]),
    'Jurchens': (1009, [(5, -1, 13, 119, 0.5, 1e-9)]),
    'Portuguese': (559, [(5, -1, 13, 105, 0.8, 1e-6)]),
    'Turks': (301, [(5, 36, -1, 0, 1.25, 1e-9)]),
}
EXPECTED_TEAM_COMMANDS = {
    'Jurchens': [(4, 36, -1, 1, 2.0, 1e-9)],
    'Turks': [(5, 36, -1, 101, 0.8, 1e-6)],
}

# A dedicated extraction preserves raw Units for Gaia, British, all 25 cannon civs
# (36/1709 + 9 buildings) and all remaining non-RoR civs (9 buildings for defender class-13 audit).
# Cache identity includes this program, RAW_CIVS, ROR_CIVS and file hash.
DUMP = r'''
import json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1])
full_ids=[36,1709,82,235,109,79,234,236,117,155,487]
bldg_ids=[82,235,109,79,234,236,117,155,487]
want=set(json.loads(sys.argv[3]))
ror=set(json.loads(sys.argv[4]))
def rec(u):
    t=u.type_50; c=u.creatable
    return {'hp':u.hit_points,'class':u.class_,
            'attacks':[[a.class_,a.amount] for a in t.attacks],
            'armors':[[a.class_,a.amount] for a in t.armours],
            'baseArmor':t.base_armor,'reload':t.reload_time,
            'modifiers':{'bonusResistance':t.bonus_damage_resistance,
                         'reflection':t.damage_reflection,'blastDamage':t.blast_damage,
                         'accuracy':t.accuracy_percent,'projectiles':c.total_projectiles,
                         'maxProjectiles':c.max_total_projectiles,
                         'secondaryProjectile':c.secondary_projectile_unit,
                         'specialAbility':c.special_ability,'chargeType':c.charge_type,
                         'chargeEvent':c.charge_event,'rear':c.rear_attack_modifier,
                         'flank':c.flank_attack_modifier}}
out={}
for n,c in enumerate(d.civs):
    if n in [0,1] or c.name in want:
        out[c.name]={str(i):rec(c.units[i]) for i in full_ids}
    elif c.name not in ror:
        out[c.name]={str(i):rec(c.units[i]) for i in bldg_ids}
json.dump(out,open(sys.argv[2],'w'))
'''


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256_json(obj):
    raw = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')
    return hashlib.sha256(raw).hexdigest()


def checked_bytes(url, name, sha):
    path = CACHE / name
    if not path.exists():
        path.write_bytes(urllib.request.urlopen(url).read())
    content = path.read_bytes()
    require(hashlib.sha256(content).hexdigest() == sha, 'Unreviewed source: ' + url)
    return content


def raw_data(path):
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    require(sha == AUDITED_DAT, 'A different .dat requires a new coverage audit')
    civ_arg = json.dumps(list(RAW_CIVS))
    ror_arg = json.dumps(sorted(ROR_CIVS))
    prog_sig = hashlib.sha256((DUMP + civ_arg + ror_arg).encode()).hexdigest()[:12]
    dest = CACHE / ('siege.%s.%s.json' % (sha[:12], prog_sig))
    if not dest.exists():
        subprocess.check_call([str(_venv_python()), '-c', DUMP, str(path), str(dest), civ_arg, ror_arg])
    return json.loads(dest.read_text())


def effect_record(d, tid):
    t = d['Techs'][tid]
    return {'tech': tid, 'effect': t['EffectID'], 'name': t['Name'],
            'requires': t['RequiredTechs'], 'location': t['ResearchLocation'],
            'commands': d['Effects'][t['EffectID']]['EffectCommands'] if t['EffectID'] >= 0 else []}


def applicable(command, uid, unit_class):
    return command['A'] == uid or (command['A'] == -1 and command['B'] == unit_class)


def applicable_or_wildcard(command, uid, unit_class):
    return applicable(command, uid, unit_class) or (
        command['Type'] in (0, 4, 5, 10, 14, 15) and command['A'] == -1 and command['B'] == -1
    )


def command_matches(cmd, spec):
    ctype, a, b, c, expected_d, tol = spec
    return (cmd['Type'] == ctype and cmd['A'] == a and cmd['B'] == b
            and cmd['C'] == c and abs(cmd['D'] - expected_d) <= tol)


def match_command_set(cmds, specs):
    if len(cmds) != len(specs):
        return False
    used = set()
    for spec in specs:
        idx = next((i for i, cmd in enumerate(cmds) if i not in used and command_matches(cmd, spec)), None)
        if idx is None:
            return False
        used.add(idx)
    return True


def decode_class_value(val):
    iv = int(round(val))
    require(iv >= 0 and abs(val - float(iv)) < 1e-9, 'Malformed class-packed command value')
    return iv >> 8, iv & 0xFF


def audit_armor_techs(d, base):
    armor_techs = {}
    armor_audit = []
    for bid in ARMOR_TECH_BUILDING_IDS:
        bobj = base[str(bid)]
        require(bobj['class'] in ARMOR_TECH_CLASSES, 'Unexpected armor-tech building class: %s' % bid)
        explicit_classes = {cls for cls, _ in bobj['armors']}
        require({3, 4, 11} <= explicit_classes, 'Armor-tech building missing explicit armor classes 3/4/11: %s' % bid)
    for bid in WALL_GATE_BUILDING_IDS:
        require(base[str(bid)]['class'] in WALL_GATE_CLASSES, 'Unexpected wall/gate building class: %s' % bid)

    for tid in ARMOR_TECH_IDS:
        rec = effect_record(d, tid)
        cmds = rec['commands']
        require(rec['name'] == ('Masonry' if tid == 50 else 'Architecture'), 'Unexpected armor tech name: %s' % tid)
        require(not any(c['Type'] in (0, 4, 5, 10, 14, 15) and c['A'] == -1 and c['B'] == -1 for c in cmds),
                'Armor tech %s contains unreviewed wildcard command' % tid)
        for cls in WALL_GATE_CLASSES:
            require(not any(c['A'] == -1 and c['B'] == cls for c in cmds),
                    'Armor tech %s unexpectedly targets wall/gate class %s' % (tid, cls))
        for bid in BUILDING_IDS:
            direct = [c for c in cmds if c['A'] == bid]
            if bid == 82:
                require(all(c['Type'] in (201, 202) for c in direct),
                        'Armor tech %s has non-variant direct command on castle 82' % tid)
            else:
                require(not direct, 'Armor tech %s has direct command on building %s' % (tid, bid))
        for cls in ARMOR_TECH_CLASSES:
            cls_cmds = [c for c in cmds if c['A'] == -1 and c['B'] == cls]
            hp_cmds = [c for c in cls_cmds if c['Type'] == 5 and c['C'] == 0]
            arm_cmds = [c for c in cls_cmds if c['Type'] == 4 and c['C'] == 8]
            require(len(hp_cmds) == 1 and len(arm_cmds) == 3 and len(cls_cmds) == 4,
                    'Unreviewed armor tech %s command set for class %s' % (tid, cls))
            require(abs(hp_cmds[0]['D'] - 1.1) < 1e-6, 'Unexpected armor tech %s HP multiplier' % tid)
            decoded = tuple(decode_class_value(c['D']) for c in arm_cmds)
            require(set(decoded) == set(ARMOR_TECH_EXPECTED_ADDS),
                    'Unexpected armor tech %s armor deltas for class %s' % (tid, cls))
        armor_techs[str(tid)] = {
            'name': rec['name'],
            'classes': list(ARMOR_TECH_CLASSES),
            'hpMul': 1.1,
            'armorAdd': [[c, v] for c, v in ARMOR_TECH_EXPECTED_ADDS],
            'verified': True,
        }
        armor_audit.append({
            'tech': rec['tech'],
            'effect': rec['effect'],
            'name': rec['name'],
            'requires': rec['requires'],
            'location': rec['location'],
            'matchedClasses': list(ARMOR_TECH_CLASSES),
            'commandsSha256': sha256_json(cmds),
        })
    return armor_techs, armor_audit


def applicable_or_attr_wildcard(command, uid, unit_class):
    return applicable(command, uid, unit_class) or (
        command['Type'] in ATTR_CMD_TYPES and command['A'] == -1 and command['B'] == -1
    )


def hits_audited_building(command):
    return (
        command['A'] in BUILDING_IDS
        or (command['A'] == -1 and command['B'] in BUILDING_CLASSES)
        or (command['Type'] in ATTR_CMD_TYPES and command['A'] == -1 and command['B'] == -1)
    )


def audit_attacker_techs(d, attacker, tt):
    require(set(CANNON_SE_CIVS).isdisjoint(CANNON_NO_SE_CIVS), 'Cannon SE civ groups overlap')
    require(tuple(sorted((*CANNON_SE_CIVS, *CANNON_NO_SE_CIVS))) == CANNON_CIVS, 'Cannon SE civ partition mismatch')
    tt_se_civs = tuple(sorted(c for c in CANNON_CIVS if ATTACKER_TECH_ID in tt['civs'][c].get('Tech', [])))
    require(tt_se_civs == CANNON_SE_CIVS, 'Siege Engineers civ set mismatch with aoe2techtree')

    require(d['Techs'][ATTACKER_TECH_ID]['Civ'] == -1, 'Siege Engineers tech Civ must be universal (-1)')
    rec = effect_record(d, ATTACKER_TECH_ID)
    require(rec['name'] == 'Siege Engineers', 'Unexpected Siege Engineers tech name')
    require(rec['effect'] >= 0 and rec['location'] == 209 and rec['requires'] == [103, 978, -1, -1, -1, -1],
            'Unexpected Siege Engineers tech metadata')
    cmds = rec['commands']
    rel = [c for c in cmds if applicable_or_attr_wildcard(c, UNIT_ID, attacker['class'])]
    expected_specs = [
        (5, -1, attacker['class'], 9, float((11 << 8) | 120), 1e-9),
        (4, -1, attacker['class'], 12, 1.0, 1e-9),
        (4, -1, attacker['class'], 23, 1.0, 1e-9),
        (4, -1, attacker['class'], 1, 1.0, 1e-9),
    ]
    require(match_command_set(rel, expected_specs), 'Unreviewed Siege Engineers (377) command set for unit 36 / class 13')
    atk_cmd = next(c for c in rel if c['Type'] == 5 and c['C'] == 9)
    atk_cls, atk_pct = decode_class_value(atk_cmd['D'])
    require((atk_cls, atk_pct) == (11, 120), 'Unexpected Siege Engineers building attack multiplier')
    attacker_techs = {
        str(ATTACKER_TECH_ID): {
            'name': rec['name'],
            'attackMul': [[atk_cls, atk_pct / 100.0]],
            'nonCombatAdds': [[1, 1], [12, 1], [23, 1]],
            'verified': True,
        },
    }
    attacker_audit = [{
        'tech': rec['tech'],
        'effect': rec['effect'],
        'name': rec['name'],
        'requires': rec['requires'],
        'location': rec['location'],
        'matchedClass': attacker['class'],
        'civsWithTech': list(CANNON_SE_CIVS),
        'civsWithoutTech': list(CANNON_NO_SE_CIVS),
        'commandsSha256': sha256_json(cmds),
    }]
    return attacker_techs, attacker_audit


def audit_age_auto_buildings(d):
    # Tech 71: Walls HP castle age (117 Stone Wall & 487 Stone Gate x5/3 at Castle Age).
    require(d['Techs'][71]['Civ'] == -1, 'Tech 71 Civ must be universal (-1)')
    rec71 = effect_record(d, 71)
    require(rec71['name'] == 'Walls HP castle age' and rec71['effect'] >= 0
            and rec71['location'] == -1 and rec71['requires'] == [102, -1, -1, -1, -1, -1],
            'Unexpected Tech 71 metadata')
    rel71 = [c for c in rec71['commands'] if hits_audited_building(c)]
    require(match_command_set(rel71, [
        (5, 117, -1, 0, 5.0 / 3.0, 1e-6),
        (5, 487, -1, 0, 5.0 / 3.0, 1e-6),
    ]), 'Unreviewed Tech 71 age-auto building commands')

    # Tech 102: Castle Age (legacy .dat Name is 'Feudal Age'; 79 Watch Tower x1.2 at Castle Age).
    require(d['Techs'][102]['Civ'] == -1, 'Tech 102 Civ must be universal (-1)')
    rec102 = effect_record(d, 102)
    require(rec102['name'] == 'Feudal Age' and rec102['effect'] >= 0 and rec102['requires'][:2] == [101, 660],
            'Unexpected Tech 102 metadata')
    rel102_attr = [c for c in rec102['commands'] if c['Type'] in ATTR_CMD_TYPES and hits_audited_building(c)]
    require(match_command_set(rel102_attr, [(5, 79, -1, 0, 1.2, 1e-6)]),
            'Unreviewed Tech 102 age-auto building attribute commands')
    rel102_other = [c for c in rec102['commands'] if c['Type'] not in ATTR_CMD_TYPES and hits_audited_building(c)]
    require(match_command_set(rel102_other, [(3, 109, 141, -1, 0.0, 1e-9)]),
            'Unreviewed Tech 102 non-attribute building commands')

    # Tech 101 (Feudal Age, .dat Name 'Middle Age') and Tech 103 (Imperial Age): zero attr hits on audited buildings.
    for tid, exp_name, exp_tc_target in ((101, 'Middle Age', 71), (103, 'Imperial Age', 142)):
        require(d['Techs'][tid]['Civ'] == -1, 'Tech %s Civ must be universal (-1)' % tid)
        rec = effect_record(d, tid)
        require(rec['name'] == exp_name and rec['effect'] >= 0, 'Unexpected Tech %s metadata' % tid)
        attr_hits = [c for c in rec['commands'] if c['Type'] in ATTR_CMD_TYPES and hits_audited_building(c)]
        require(not attr_hits, 'Unreviewed Tech %s age-auto building attribute commands' % tid)
        other_hits = [c for c in rec['commands'] if c['Type'] not in ATTR_CMD_TYPES and hits_audited_building(c)]
        require(all(command_matches(c, (3, 109, exp_tc_target, -1, 0.0, 1e-9)) for c in other_hits),
                'Unreviewed Tech %s non-attribute building commands' % tid)

    # All other universal automatic age-triggered techs (RequiredTechs subset of {101, 102, 103, 104}).
    for tid, t in enumerate(d['Techs']):
        if tid == 71 or t['Civ'] != -1 or t['ResearchLocation'] not in (-1, 0) or t['EffectID'] < 0:
            continue
        reqs = [r for r in t['RequiredTechs'] if r >= 0]
        if not reqs or not (set(reqs) <= {101, 102, 103, 104}):
            continue
        cmds = d['Effects'][t['EffectID']]['EffectCommands']
        attr_hits = [c for c in cmds if c['Type'] in ATTR_CMD_TYPES and hits_audited_building(c)]
        if tid == 707:
            require(match_command_set(attr_hits, [(4, 82, -1, 26, 5.0, 1e-9)]),
                    'Unreviewed Tech 707 age-auto building attribute commands')
        else:
            require(not attr_hits, 'Unreviewed universal automatic age tech %s affects audited buildings' % tid)

    wall_hp_mul = round(5.0 / 3.0, 6)
    age_auto_buildings = {
        '79': {'age': 3, 'hpMul': 1.2, 'tech': 102, 'verified': True},
        '117': {'age': 3, 'hpMul': wall_hp_mul, 'tech': 71, 'verified': True},
        '487': {'age': 3, 'hpMul': wall_hp_mul, 'tech': 71, 'verified': True},
    }
    age_auto_audit = [
        {
            'tech': rec71['tech'],
            'effect': rec71['effect'],
            'name': rec71['name'],
            'age': 3,
            'requires': rec71['requires'],
            'location': rec71['location'],
            'matchedBuildings': [117, 487],
            'hpMul': wall_hp_mul,
            'ignoredUpgradeCommands': [],
            'commandsSha256': sha256_json(rec71['commands']),
        },
        {
            'tech': rec102['tech'],
            'effect': rec102['effect'],
            'name': rec102['name'],
            'age': 3,
            'requires': rec102['requires'],
            'location': rec102['location'],
            'matchedBuildings': [79],
            'hpMul': 1.2,
            'ignoredUpgradeCommands': rel102_other,
            'commandsSha256': sha256_json(rec102['commands']),
        },
    ]
    return age_auto_buildings, age_auto_audit


def audit_civs(d, attacker):
    dat_civ_by_name = {c['Name']: (i, c) for i, c in enumerate(d['Civs'])}
    civ_modifiers = {}
    civ_audits = {}
    expected_attack_classes = [cls for cls, _ in attacker['attacks']]

    for name in CANNON_CIVS:
        dname = DAT_CIV_NAMES.get(name, name)
        require(dname in dat_civ_by_name, 'Missing .dat civ: ' + dname)
        cid, civ = dat_civ_by_name[dname]
        autos = [effect_record(d, i) for i, t in enumerate(d['Techs'])
                 if t['Civ'] == cid and t['ResearchLocation'] in (-1, 0)]
        tree = d['Effects'][civ['TechTreeID']]
        team = d['Effects'][civ['TeamBonusID']]

        rel_auto_techs = []
        for t in autos:
            rel = [c for c in t['commands'] if applicable_or_wildcard(c, UNIT_ID, attacker['class'])]
            if rel:
                rel_auto_techs.append({**t, 'commands': rel})
        rel_tree = [c for c in tree['EffectCommands'] if applicable_or_wildcard(c, UNIT_ID, attacker['class'])]
        rel_team = [c for c in team['EffectCommands'] if applicable_or_wildcard(c, UNIT_ID, attacker['class'])]

        combat_effect = 'none'
        if name == 'Burgundians':
            require(len(rel_auto_techs) == 1 and rel_auto_techs[0]['tech'] == 769
                    and rel_auto_techs[0]['requires'] == [-1, -1, -1, -1, -1, -1],
                    'Unreviewed Burgundians automatic cannon effect')
            b_cmds = rel_auto_techs[0]['commands']
            require(len(b_cmds) == len(expected_attack_classes), 'Burgundians attack class count mismatch')
            mul_by_class = {}
            for c in b_cmds:
                require(c['Type'] == 5 and c['A'] == UNIT_ID and c['B'] == -1 and c['C'] == 9,
                        'Unreviewed Burgundians automatic cannon effect')
                cls, pct = decode_class_value(c['D'])
                require(pct == 125 and cls not in mul_by_class, 'Unreviewed Burgundians attack multiplier')
                mul_by_class[cls] = pct / 100.0
            require(set(mul_by_class.keys()) == set(expected_attack_classes),
                    'Burgundians attack multiplier classes do not match cannon attacks')
            require(not rel_tree, 'Unreviewed Burgundians tree cannon effect')
            require(not rel_team, 'Unreviewed Burgundians team cannon effect')
            civ_modifiers[name] = {
                'attackMul': [[cls, mul_by_class[cls]] for cls in expected_attack_classes],
                'reloadMul': 1,
                'source': 'Tech 769 (C-Bonus, Gunpowder units +25% attack)',
            }
            combat_effect = 'attackMul'
        elif name == 'Spanish':
            require(not rel_auto_techs, 'Unreviewed Spanish automatic cannon effect')
            require(match_command_set(rel_tree, [(5, UNIT_ID, -1, 10, 0.85, 1e-6)]),
                    'Unreviewed Spanish tree cannon effect')
            require(not rel_team, 'Unreviewed Spanish team cannon effect')
            civ_modifiers[name] = {
                'attackMul': [],
                'reloadMul': 0.85,
                'source': 'Effect %d (TechTreeID: unit 36 reload x0.85)' % civ['TechTreeID'],
            }
            combat_effect = 'reloadMul'
        else:
            if name in EXPECTED_NON_COMBAT_AUTO:
                exp_tid, exp_specs = EXPECTED_NON_COMBAT_AUTO[name]
                require(len(rel_auto_techs) == 1 and rel_auto_techs[0]['tech'] == exp_tid
                        and match_command_set(rel_auto_techs[0]['commands'], exp_specs),
                        'Unreviewed %s automatic cannon effect' % name)
            else:
                require(not rel_auto_techs, 'Unreviewed %s automatic cannon effect' % name)
            require(not rel_tree, 'Unreviewed %s tree cannon effect' % name)
            exp_team = EXPECTED_TEAM_COMMANDS.get(name, [])
            require(match_command_set(rel_team, exp_team),
                    'Unreviewed %s team damage/reload effect' % name)

        civ_audits[name] = {
            'id': cid,
            'datName': dname,
            'combatEffect': combat_effect,
            'relevantAutoTechs': rel_auto_techs,
            'relevantTreeCommands': rel_tree,
            'relevantTeamCommands': rel_team,
            'commandsSha256': sha256_json({'autos': autos, 'tree': tree, 'team': team}),
        }

    return civ_modifiers, civ_audits


def audit_howitzer(d, base, tt, chemistry):
    tt_civs = tuple(sorted(c for c, entry in tt['civs'].items() if HOWITZER_UNIT_ID in entry.get('Unit', [])))
    require(tt_civs == HOWITZER_CIVS, 'Trainable howitzer civ set mismatch with aoe2techtree')
    require(ATTACKER_TECH_ID in tt['civs'][HOWITZER_CIV].get('Tech', []), 'Bohemians must have Siege Engineers (377)')

    key = str(HOWITZER_UNIT_ID)
    require(key in base, 'Missing raw howitzer (1709) record')
    howitzer = base[key]
    require(howitzer['class'] == 13, 'Unexpected howitzer unit class')
    require(set(c for c, _ in howitzer['attacks']) <= CLASSES.keys(), 'Unknown howitzer attack class')
    require(howitzer['modifiers'] == NEUTRAL_ATTACKER_MODIFIERS, 'Unreviewed howitzer modifier')

    other = tt['data']['Unit'][key]
    require(howitzer['hp'] == other['HP'] and howitzer['reload'] == other['ReloadTime'], 'Howitzer tech tree scalar mismatch')
    for field, tt_key in [('attacks', 'Attacks'), ('armors', 'Armours')]:
        require(howitzer[field] == [[v['Class'], v['Amount']] for v in other[tt_key]], 'Howitzer tech tree class mismatch')
    require(len(howitzer['armors']) > 0 and howitzer['baseArmor'] == 10000, 'Missing raw howitzer armor table or unexpected baseArmor')

    dat_civ_by_name = {c['Name']: (i, c) for i, c in enumerate(d['Civs'])}
    dname = DAT_CIV_NAMES.get(HOWITZER_CIV, HOWITZER_CIV)
    require(dname in dat_civ_by_name, 'Missing .dat civ: ' + dname)
    cid, civ = dat_civ_by_name[dname]
    autos = [effect_record(d, i) for i, t in enumerate(d['Techs'])
             if t['Civ'] == cid and t['ResearchLocation'] in (-1, 0)]
    tree = d['Effects'][civ['TechTreeID']]
    team = d['Effects'][civ['TeamBonusID']]

    rel_auto_techs = []
    for t in autos:
        rel = [c for c in t['commands'] if applicable_or_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
        if rel:
            rel_auto_techs.append({**t, 'commands': rel})
    rel_tree = [c for c in tree['EffectCommands'] if applicable_or_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
    rel_team = [c for c in team['EffectCommands'] if applicable_or_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
    require(not rel_auto_techs, 'Unreviewed Bohemians automatic howitzer effect')
    require(not rel_tree, 'Unreviewed Bohemians tree howitzer effect')
    require(not rel_team, 'Unreviewed Bohemians team howitzer effect')

    rec_up = effect_record(d, HOWITZER_UPGRADE_TECH_ID)
    require(rec_up['name'] == 'Houfnice' and rec_up['effect'] >= 0, 'Unexpected Houfnice upgrade tech metadata')
    up_attr_rel = [c for c in rec_up['commands']
                   if c['Type'] in ATTR_CMD_TYPES and applicable_or_attr_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
    require(not up_attr_rel, 'Unreviewed Houfnice (787) attribute command on unit 1709 / class 13')

    rec_ut = effect_record(d, HOWITZER_UNIQUE_TECH_ID)
    require(rec_ut['name'] == 'Wagenburg Tactics' and rec_ut['effect'] >= 0, 'Unexpected Wagenburg Tactics metadata')
    ut_rel = [c for c in rec_ut['commands'] if applicable_or_attr_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
    require(match_command_set(ut_rel, [(5, HOWITZER_UNIT_ID, -1, 5, 1.1, 1e-6)]),
            'Unreviewed Wagenburg Tactics (784) command set for unit 1709 / class 13')

    require(not any(applicable(c, HOWITZER_UNIT_ID, howitzer['class']) for c in chemistry['commands']),
            'Chemistry affects howitzer combat')

    rec_se = effect_record(d, ATTACKER_TECH_ID)
    se_rel = [c for c in rec_se['commands'] if applicable_or_attr_wildcard(c, HOWITZER_UNIT_ID, howitzer['class'])]
    expected_se = [
        (5, -1, howitzer['class'], 9, float((11 << 8) | 120), 1e-9),
        (4, -1, howitzer['class'], 12, 1.0, 1e-9),
        (4, -1, howitzer['class'], 23, 1.0, 1e-9),
        (4, -1, howitzer['class'], 1, 1.0, 1e-9),
    ]
    require(match_command_set(se_rel, expected_se), 'Unreviewed Siege Engineers (377) command set for unit 1709 / class 13')

    return howitzer, {
        'unit': HOWITZER_UNIT_ID,
        'civs': list(HOWITZER_CIVS),
        'civId': cid,
        'datName': dname,
        'relevantAutoTechs': rel_auto_techs,
        'relevantTreeCommands': rel_tree,
        'relevantTeamCommands': rel_team,
        'upgradeTech': {
            'tech': rec_up['tech'],
            'effect': rec_up['effect'],
            'name': rec_up['name'],
            'requires': rec_up['requires'],
            'location': rec_up['location'],
            'relevantAttrCommands': [],
            'commandsSha256': sha256_json(rec_up['commands']),
        },
        'uniqueTech': {
            'tech': rec_ut['tech'],
            'effect': rec_ut['effect'],
            'name': rec_ut['name'],
            'requires': rec_ut['requires'],
            'location': rec_ut['location'],
            'relevantCommands': ut_rel,
            'commandsSha256': sha256_json(rec_ut['commands']),
        },
        'chemistryRelevantCommands': [],
        'siegeEngineersVerified': True,
        'commandsSha256': sha256_json({'autos': autos, 'tree': tree, 'team': team}),
    }


def audit_defender_class13_invariant(d, raw, tt, base):
    non_ror_civs = [c['Name'] for c in d['Civs'] if c['Name'] not in ROR_CIVS]
    require(len(non_ror_civs) == len(set(non_ror_civs)), 'Duplicate non-RoR civ name in .dat')
    require('Gaia' in non_ror_civs and 'British' in non_ror_civs, 'Missing Gaia or British in non-RoR .dat civs')
    playable_dat_civs = sorted({DAT_CIV_NAMES.get(c, c) for c in tt['civs'].keys()})
    require(len(playable_dat_civs) == len(tt['civs']) and len(playable_dat_civs) == 56,
            'Playable defender civ count mismatch with aoe2techtree')
    require(set(playable_dat_civs) <= set(non_ror_civs), 'Playable defender civ missing from .dat')
    require(set(non_ror_civs) <= set(raw.keys()), 'Missing raw defender building extraction')

    for dname in non_ror_civs:
        for bid in BUILDING_IDS:
            bkey = str(bid)
            require(bkey in raw[dname], 'Missing raw building %s for defender civ %s' % (bid, dname))
            require(raw[dname][bkey] == base[bkey],
                    'Defender raw building combat override requires review: %s building %s' % (dname, bid))

    for eff_id, eff in enumerate(d['Effects']):
        for cmd in eff['EffectCommands']:
            if cmd['Type'] not in ATTR_CMD_TYPES or not hits_audited_building(cmd):
                continue
            require(cmd['C'] != 7, 'Effect %s modifies audited building baseArmor (C=7)' % eff_id)
            if cmd['C'] == 8:
                cls, _ = decode_class_value(cmd['D'])
                require(cls != 13, 'Effect %s modifies audited building class 13 armor' % eff_id)

    return {
        'auditedDefenderCivs': non_ror_civs,
        'auditedDefenderCivCount': len(non_ror_civs),
        'playableDefenderCivCount': len(playable_dat_civs),
        'effectHits': 0,
        'rawBuildingsEqual': True,
    }


def generate(d, raw, tt, actual_sha, guide_sha):
    require(actual_sha == AUDITED_DAT and guide_sha == GUIDE_SHA, 'Unaudited sources')
    require(d['Version'] == 'VER 8.9', 'Unreviewed .dat format')

    # Verify trainable civ set matches pinned aoe2techtree data.
    tt_civs = sorted(c for c, entry in tt['civs'].items() if UNIT_ID in entry.get('Unit', []))
    require(tuple(tt_civs) == CANNON_CIVS, 'Trainable cannon civ set mismatch with aoe2techtree')

    # Verify Gaia, British and all 25 cannon civs share identical raw unit/building combat records.
    require('British' in raw and set(RAW_CIVS) <= set(raw.keys()), 'Missing raw civ extraction')
    base = raw['British']
    for rname in RAW_CIVS:
        require(raw[rname] == base, 'Raw civilizational combat override requires review: ' + rname)

    attacker = base[str(UNIT_ID)]
    require(set(c for c, _ in attacker['attacks']) <= CLASSES.keys(), 'Unknown attack class')
    mods = attacker['modifiers']
    require(mods == NEUTRAL_ATTACKER_MODIFIERS, 'Unreviewed cannon modifier')

    for uid in (UNIT_ID, *BUILDING_IDS):
        obj = base[str(uid)]
        other = tt['data']['Unit' if uid == UNIT_ID else 'Building'][str(uid)]
        require(obj['hp'] == other['HP'] and obj['reload'] == other['ReloadTime'], 'Tech tree scalar mismatch')
        for field, key in [('attacks', 'Attacks'), ('armors', 'Armours')]:
            require(obj[field] == [[v['Class'], v['Amount']] for v in other[key]], 'Tech tree class mismatch')
        require(len(obj['armors']) > 0 and obj['baseArmor'] == 10000, 'Missing raw armor table or unexpected baseArmor')
        require(obj['modifiers']['bonusResistance'] == 0 and obj['modifiers']['reflection'] == 0,
                'Defender resistance/reflection requires review')

    civ_modifiers, civ_audits = audit_civs(d, attacker)

    chemistry = effect_record(d, 47)
    require(not any(applicable(c, UNIT_ID, attacker['class']) for c in chemistry['commands']),
            'Chemistry affects cannon combat')
    chem_wildcards = [c for c in chemistry['commands']
                      if c['Type'] in (0, 4, 5, 10, 14, 15) and c['A'] == -1 and c['B'] == -1]
    require(all(c == CHEMISTRY_EMPTY_SLOT for c in chem_wildcards),
            'Chemistry contains unreviewed wildcard command')

    armor_techs, armor_audit = audit_armor_techs(d, base)
    attacker_techs, attacker_audit = audit_attacker_techs(d, attacker, tt)
    age_auto_buildings, age_auto_audit = audit_age_auto_buildings(d)
    howitzer, howitzer_audit = audit_howitzer(d, base, tt, chemistry)
    defender_class13_audit = audit_defender_class13_invariant(d, raw, tt, base)

    civs_with_se = ['', *CANNON_SE_CIVS]
    civs_without_se = list(CANNON_NO_SE_CIVS)
    armor_combos = [[], [50], [51], [50, 51]]
    coverage = []
    for bid in BUILDING_IDS:
        armors = armor_combos if bid in ARMOR_TECH_BUILDING_IDS else [[]]
        coverage.append({
            'unit': UNIT_ID,
            'building': bid,
            'civs': list(civs_with_se),
            'armors': [list(a) for a in armors],
            'attackerTechs': [[], [ATTACKER_TECH_ID]],
            'status': 'verified',
        })
        coverage.append({
            'unit': UNIT_ID,
            'building': bid,
            'civs': list(civs_without_se),
            'armors': [list(a) for a in armors],
            'attackerTechs': [[]],
            'status': 'verified',
        })
    for bid in BUILDING_IDS:
        armors = armor_combos if bid in ARMOR_TECH_BUILDING_IDS else [[]]
        coverage.append({
            'unit': HOWITZER_UNIT_ID,
            'building': bid,
            'civs': ['', HOWITZER_CIV],
            'armors': [list(a) for a in armors],
            'attackerTechs': [[], [ATTACKER_TECH_ID]],
            'status': 'verified',
        })

    return {
        'schemaVersion': 4,
        'meta': {'generatedBy': 'scripts/siege_build.py', 'patch': DAT['patch'],
                 'dat': {'repo': DAT['repo'], 'commit': DAT['commit'], 'path': DAT['path'],
                         'sha256': actual_sha, 'version': d['Version'], 'markers': markers_of(d), 'parser': GENIEUTILS},
                 'techtree': {**{k: pins()['sources']['aoe2techtree'][k] for k in ['repo', 'commit']},
                              'path': 'data/data.json', 'sha256': TT_SHA, 'matches': True},
                 'mechanics': {'url': GUIDE_URL, 'sha256': guide_sha,
                               'section': '3.3 steps 2-4: explicit armor or target base armor; sum; minimum 1',
                               'limitation': 'Guide warns it omits modern modifiers. Only its class/base-armor rule is used; neutral direct-hit modifiers are audited separately.'},
                 'model': 'flat terrain; full-health ordinary building; direct intended hit; one projectile; first volley t=0; audited passive civ bonuses for 36/1709, optional attacker Siege Engineers (377), building age-auto HP rules (Tech 71/102), defender Masonry/Architecture and audited class-13/baseArmor invariance across all 63 non-RoR civs for buildingSim-sourced defender hp/ma/pa/barm/bdr/regenPerMin; no other optional attacker techs, team bonuses, garrison, movement, flight, repairs or counterattack',
                 'engineVerifiedInPinnedBuild': False,
                 'fields': ['Civs[Gaia/British + 25 cannon civs].Units[36/1709/82/235/109/79/234/236/117/155/487].hit_points',
                            'Civs[all 63 non-RoR civs].Units[82/235/109/79/234/236/117/155/487] (class 13 & baseArmor invariance)',
                            'Unit.type_50.attacks/armours/base_armor/reload_time',
                            'Unit.type_50.bonus_damage_resistance/damage_reflection/blast_damage/accuracy_percent',
                            'Unit.creatable.total_projectiles/max_total_projectiles/secondary_projectile_unit/special_ability/charge_type/charge_event/rear_attack_modifier/flank_attack_modifier',
                            'Techs[25 cannon civs automatic/47/50/51/71/101/102/103/377/784/787], Effects[all effects class-13/baseArmor scan + 25 cannon civs tech_tree_id/team_bonus_id]']},
        'classes': {str(k): v for k, v in CLASSES.items()},
        'attackers': {
            str(UNIT_ID): {**attacker, 'id': UNIT_ID, 'attacksComplete': True, 'armorsComplete': True, 'modifiersVerified': True},
            str(HOWITZER_UNIT_ID): {**howitzer, 'id': HOWITZER_UNIT_ID, 'attacksComplete': True, 'armorsComplete': True, 'modifiersVerified': True},
        },
        'buildings': {str(uid): {**base[str(uid)], 'attacksComplete': True, 'armorsComplete': True, 'modifiersVerified': True} for uid in BUILDING_IDS},
        'civModifiers': civ_modifiers,
        'armorTechs': armor_techs,
        'attackerTechs': attacker_techs,
        'ageAutoBuildings': age_auto_buildings,
        'defenderClass13Invariant': True,
        'coverage': coverage,
        'audit': {
            'rawCivsCompared': list(RAW_CIVS),
            'rawCombatEqual': True,
            'civs': civ_audits,
            'howitzer': howitzer_audit,
            'defenderClass13': defender_class13_audit,
            'chemistry': {
                'tech': chemistry['tech'],
                'effect': chemistry['effect'],
                'name': chemistry['name'],
                'relevantCommands': [],
                'commandsSha256': sha256_json(chemistry['commands']),
            },
            'armorTechs': armor_audit,
            'armorTechCoverage': 'Granted for Masonry (50) and Architecture (51) on audited Class 3/52 buildings (82, 235, 109, 79, 234, 236); excluded for wall/gate buildings (117, 155, 487).',
            'attackerTechs': attacker_audit,
            'ageAutoBuildings': age_auto_audit,
            'ageAutoCoverage': 'Audited universal building age-auto HP multipliers inside the 9-building set: Tech 71 (117, 487 at age 3 x1.666667) and Tech 102 (79 at age 3 x1.2); other 6 buildings keep base HP across ages 1-4.',
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    path = fetch_dat()
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    d = load()
    raw = raw_data(path)
    pin = pins()['sources']['aoe2techtree']
    tt_url = 'https://raw.githubusercontent.com/%s/%s/data/data.json' % (pin['repo'], pin['commit'])
    tt = json.loads(checked_bytes(tt_url, 'siege-techtree.%s.json' % pin['commit'][:12], TT_SHA))
    guide = checked_bytes(GUIDE_URL, 'siege-mechanics.%s.txt' % GUIDE_COMMIT[:12], GUIDE_SHA)
    data = generate(d, raw, tt, actual, hashlib.sha256(guide).hexdigest())
    text = json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + '\n'
    if args.check:
        require(OUT.exists() and OUT.read_text() == text, 'siege.json differs; run scripts/siege_build.py')
    else:
        OUT.write_text(text)
    print('siege %s; actual dat SHA-256 %s; Version %s; markers %s' % (
        'reproducible' if args.check else 'generated', actual, d['Version'], markers_of(d)))


if __name__ == '__main__':
    main()
