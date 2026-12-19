#!/usr/bin/env python3
"""Reproducible ordinary-villager construction inputs from pinned .dat.

python3 scripts/construction_build.py [--check]
"""
import json

from dat_source import DAT, ROOT, load
from effects_build import CIV_DAT, TEAM_TECHS
from py_build_common import parse_check_flag, read_json, run_dat_dump, write_or_check_json

OUT = ROOT / 'data/game/construction.json'
DUMP = r'''
import json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]); catalog=json.load(open(sys.argv[2])); forms={}
for bid in catalog:
    current=621 if bid==109 else bid; seq=[current]
    for eid in (101,102,103):
        for cmd in d.effects[eid].effect_commands:
            if cmd.type==3 and cmd.a in seq:current=cmd.b
        seq.append(current)
    forms[bid]=seq
ids={i for seq in forms.values() for i in seq}|{118,212}
def rec(u):
    return {'class':u.class_,'time':u.creatable.train_locations[0].train_time if u.creatable and u.creatable.train_locations else 0,
            'at':[x.unit_id for x in u.creatable.train_locations] if u.creatable else [],
            'rate':u.bird.work_rate if u.bird else 0}
json.dump({'forms':forms,'units':{c.name:{str(i):rec(c.units[i] or d.civs[1].units[i]) for i in sorted(ids)} for c in d.civs[1:]}},open(sys.argv[3],'w'))
'''


def raw_units(buildings):
    return run_dat_dump(DUMP, 'construction', manifest=buildings, key_len=12)


def build(d, units):
    buildings = read_json(ROOT / 'data/game/buildings.json')
    civs = read_json(ROOT / 'data/game/civs.json')
    catalog_techs = {t['id'] for t in read_json(ROOT / 'data/game/techs.json')}
    relevant_ids = {int(i) for objects in units['units'].values() for i in objects}
    classes = {r['class'] for objects in units['units'].values() for r in objects.values()}

    def commands(eid):
        if eid < 0:
            return []
        return [dict(c, index=i) for i, c in enumerate(d['Effects'][eid]['EffectCommands'])
                if c['Type'] in (0, 4, 5, 10, 14, 15) and c['C'] in (13, 101)
                and (c['A'] in relevant_ids or c['A'] == -1 and c['B'] in classes)]

    def rule(i):
        t = d['Techs'][i]
        return {'id': i, 'name': t['Name'], 'effect': t['EffectID'], 'requires': [x for x in t['RequiredTechs'] if x >= 0],
                'count': t['RequiredTechCount'], 'commands': commands(t['EffectID'])}

    research = {str(i): rule(i) for i in sorted(catalog_techs) if commands(d['Techs'][i]['EffectID'])}
    out = {'meta': {'generatedBy': 'scripts/construction_build.py', 'patch': DAT['patch'], 'sha256': DAT['sha256'],
                    'source': '%s@%s/%s' % (DAT['repo'], DAT['commit'], DAT['path']), 'engineVerifiedInPinnedBuild': False},
           'buildings': {}, 'research': research, 'civs': {}}
    for b in buildings:
        forms = units['forms'][str(b['id'])]
        supported = all(118 in objects[str(form)]['at'] for objects in units['units'].values() for form in forms)
        out['buildings'][str(b['id'])] = {
            'forms': forms, 'supported': supported,
            'reason': '渔栅由渔船建造，本工具仅支持普通村民。' if not supported and b['id'] == 199 else
            ('原始施工地点未确认普通村民，本组合暂停。' if not supported else ''),
        }
    for c in civs:
        name = next((n for n in units['units'] if CIV_DAT.get(n, n) == c['en']), None)
        if name is None:
            raise ValueError('Missing civilization ' + c['en'])
        dc = next(x for x in d['Civs'] if x['Name'] == name)
        team_hidden = {i for ids in TEAM_TECHS.values() for i in ids}
        eligible = {i for i, t in enumerate(d['Techs']) if t['Civ'] in (-1, d['Civs'].index(dc)) and t['ResearchLocation'] <= 0
                    and (i not in team_hidden or i in TEAM_TECHS.get(c['en'], []))}
        roots = {i for i in eligible if commands(d['Techs'][i]['EffectID'])}
        pending = list(roots)
        while pending:
            i = pending.pop()
            for p in d['Techs'][i]['RequiredTechs']:
                if p >= 0 and p in eligible and p not in roots:
                    roots.add(p)
                    pending.append(p)
        out['civs'][c['en']] = {'units': units['units'][name], 'tree': commands(dc['TechTreeID']),
                                'team': commands(dc['TeamBonusID']), 'automatic': [rule(i) for i in sorted(roots)]}
    return out


def compact(data):
    """Intern identical inputs without dropping any calculation/provenance field."""
    result = dict(data, civs={})
    for field, pool in (('units', 'unitSets'), ('automatic', 'automaticSets')):
        result[pool] = []
        keys = {}
        for name, civ in data['civs'].items():
            key = json.dumps(civ[field], sort_keys=True, separators=(',', ':'))
            if key not in keys:
                keys[key] = len(result[pool])
                result[pool].append(civ[field])
            result['civs'].setdefault(name, dict(civ))[field] = keys[key]
    return result


def expand(data):
    """The source regressions inspect the exact same expanded inputs as the UI."""
    return {k: v for k, v in data.items() if k not in ('unitSets', 'automaticSets')} | {
        'civs': {name: dict(civ, units=data['unitSets'][civ['units']], automatic=data['automaticSets'][civ['automatic']])
                 for name, civ in data['civs'].items()}}


def main():
    check = parse_check_flag()
    buildings = [b['id'] for b in read_json(ROOT / 'data/game/buildings.json')]
    write_or_check_json(
        OUT,
        compact(build(load(), raw_units(buildings))),
        check=check,
        stale_message='construction.json is not reproducible',
        compact=True,
        sort_keys=True,
    )
    print('construction.json reproducible: 38 buildings / 56 civilizations' if check else f'generated {OUT}')


if __name__ == '__main__':
    main()
