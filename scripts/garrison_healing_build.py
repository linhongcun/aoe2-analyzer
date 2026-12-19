#!/usr/bin/env python3
"""Derive static building healing inputs from the pinned DE .dat."""
from dat_source import DAT, ROOT, load
from py_build_common import parse_check_flag, read_json, run_dat_dump, write_or_check_json

OUT = ROOT / 'data/game/garrison_healing.json'
ORGANIC_CLASSES = {0, 4, 6, 12, 18, 23, 36, 43, 44, 47, 59}
DUMP = r'''
import json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]); ids=json.load(open(sys.argv[2]))
def rec(u):
    if not u:return None
    b=u.building
    return {'hp':u.hit_points,'class':u.class_,'type':u.type,
            'healRate':b.garrison_heal_rate if b else None,
            'repairRate':b.garrison_repair_rate if b else None}
base={str(i):rec(d.civs[1].units[i] or d.civs[0].units[i]) for i in ids}
overrides={c.name:{str(i):rec(c.units[i]) for i in ids if c.units[i] and rec(c.units[i])!=base[str(i)]} for c in d.civs[1:]}
json.dump({'units':base,'overrides':overrides},open(sys.argv[3],'w'))
'''


def raw_data():
    ids = sorted(int(i) for i in read_json(ROOT / 'data/game/garrison_general.json')['units'])
    return run_dat_dump(DUMP, 'garrison-healing', manifest=ids, key_len=12, hash_dat_bytes=True)


def eligibility(unit, uid):
    if uid == 285 or unit['type'] < 70:
        return 'ineligible'
    if unit['type'] == 70 and unit['class'] in ORGANIC_CLASSES:
        return 'organic'
    return 'unverified'


def generate(d, raw):
    general = read_json(ROOT / 'data/game/garrison_general.json')
    units = raw['units']
    if any(raw['overrides'].values()):
        raise ValueError('New civilization base healing/HP override requires a model audit')
    for key, unit in units.items():
        if not unit:
            raise ValueError('Missing healing object ' + key)
        unit['eligibility'] = eligibility(unit, int(key))
    effects = {}
    for tid, tech in enumerate(d['Techs']):
        if tech['EffectID'] < 0:
            continue
        commands = []
        for c in d['Effects'][tech['EffectID']]['EffectCommands']:
            if c['Type'] not in (0, 4, 5) or c['C'] != 108:
                continue
            targets = sorted(int(k) for k, u in units.items() if c['A'] == int(k) or c['A'] == -1 and c['B'] == u['class'])
            commands.append({'units': targets, 'op': {0: 'set', 4: 'add', 5: 'mul'}[c['Type']], 'value': c['D']})
        if commands:
            effects[str(tid)] = {'requires': [i for i in tech['RequiredTechs'] if i >= 0],
                                 'count': tech['RequiredTechCount'], 'effects': commands}
    if set(effects) != {'441'}:
        raise ValueError('New healing-rate technology requires a model audit: ' + ','.join(effects))
    return {
        'meta': {
            'generatedBy': 'scripts/garrison_healing_build.py', 'patch': DAT['patch'],
            'repo': DAT['repo'], 'commit': DAT['commit'], 'sha256': DAT['sha256'],
            'engineVerifiedInPinnedBuild': False,
            'fields': ['Unit.hit_points', 'Unit.class_', 'Unit.type',
                       'Building.garrison_heal_rate', 'Building.garrison_repair_rate',
                       'EffectCommand attribute 108'],
            'eligibilityPolicy': 'organic-classes-v1; special mechanical, herdable and mobile-building cases paused',
        },
        'units': units,
        'baseOverrides': {name: dict(raw['overrides'].get(name, {})) for name in raw['overrides'] if raw['overrides'][name]},
        'rateTechs': effects,
        'organicClasses': sorted(ORGANIC_CLASSES),
        'hostIds': sorted(int(k) for k in general['buildings'] if int(k) in read_json(ROOT / 'data/game/garrison_hosts.json')),
    }


def main():
    check = parse_check_flag(__doc__)
    data = generate(load(), raw_data())
    write_or_check_json(
        OUT,
        data,
        check=check,
        compact=True,
        stale_message='garrison_healing.json differs from pinned .dat; rerun scripts/garrison_healing_build.py',
    )
    print('garrison healing data %s from pinned .dat: %d objects, %d hosts' % (
        'reproducible' if check else 'generated', len(data['units']), len(data['hostIds'])))


if __name__ == '__main__':
    main()
