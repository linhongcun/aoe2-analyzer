#!/usr/bin/env python3
"""Bounded current-DAT Mapuche settlement and training-location evidence."""
from dat_source import DAT, ROOT, load
from py_build_common import parse_check_flag, run_dat_dump, run_source197_cli

OUTPUT = ROOT / 'data/evidence/mapuche197-source-physical.json'
DUMP = r'''
import dataclasses,json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]); civ_id,civ=next((i,c) for i,c in enumerate(d.civs) if c.name=='Mapuche')
def settlement(uid):
    u=civ.units[uid]
    return {'unit':uid,'type':u.type,'class':u.class_,
            'trainAt':[[x.unit_id,x.train_time] for x in u.creatable.train_locations],
            'trainTime':u.creatable.train_locations[0].train_time,
            'cost':[[x.type,x.amount,x.flag] for x in u.creatable.resource_costs if x.type>=0],
            'workRate':u.bird.work_rate,
            'populationSource':dataclasses.asdict(u.resource_storages[0])}
scout=int(civ.resources[263]); u=civ.units[scout]
print(json.dumps({'civId':civ_id,'treeId':civ.tech_tree_id,
    'settlements':[settlement(uid) for uid in (2556,2558,2560)],
    'startingScout':{'resource':263,'unit':scout,
                     'populationSource':next(dataclasses.asdict(x) for x in u.creatable.resource_costs if x.type==4)},
    'baseTrain93':{'unit':93,'trainAt':[[x.unit_id,x.train_time] for x in civ.units[93].creatable.train_locations],
                   'trainTime':civ.units[93].creatable.train_locations[0].train_time},
    'foragerDropSites':{str(uid):civ.units[uid].bird.drop_sites for uid in (120,354)},
    'engineVerifiedInPinnedBuild':False}, ensure_ascii=False,sort_keys=True))
'''


def load_physical():
    return run_dat_dump(DUMP, 'mapuche197-physical', key_len=16, use_stdout=True)


def build():
    from eco_build import mapuche_infrastructure
    data = load()
    return {
        'schema': 'mapuche197-physical/1',
        'generator': 'scripts/mapuche_source197.py',
        'source': {key: DAT[key] for key in ('repo', 'commit', 'path', 'sha256')},
        'physical': load_physical(),
        'infrastructure': mapuche_infrastructure(data, 58),
    }


def main():
    run_source197_cli(OUTPUT, build(), label='Mapuche physical source report', check=parse_check_flag())


if __name__ == '__main__':
    main()
