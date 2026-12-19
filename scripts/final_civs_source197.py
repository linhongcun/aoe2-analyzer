#!/usr/bin/env python3
"""Bounded fixed-DAT physical evidence for the final civilizations."""
from dat_source import DAT, ROOT, load
from py_build_common import parse_check_flag, run_dat_dump, run_source197_cli

OUTPUT = ROOT / 'data/evidence/final-civs197-source-physical.json'
DUMP = r'''
import dataclasses,json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]); base=d.civs[1]
def population(u):
    return next(dataclasses.asdict(x) for x in u.creatable.resource_costs if x.type==4)
def folwark(civ,uid):
    u=civ.units[uid]
    return {'unit':uid,'type':u.type,'class':u.class_,'buildTech':u.building.tech_id,
            'trainAt':[[x.unit_id,x.train_time] for x in u.creatable.train_locations],
            'trainTime':u.creatable.train_locations[0].train_time,
            'cost':[[x.type,x.amount,x.flag] for x in u.creatable.resource_costs if x.type>=0],
            'workRate':u.bird.work_rate,
            'populationSource':next(dataclasses.asdict(x) for x in u.resource_storages if x.type==4)}
def farm(civ,uid):
    u=civ.units[uid]
    return {'unit':uid,'type':u.type,'class':u.class_,
            'workRate':round(u.bird.work_rate,4),'capacity':u.resource_capacity}
result={'version':d.version,'engineVerifiedInPinnedBuild':False}
for name in ('Poles','Romans'):
    cid,civ=next((i,c) for i,c in enumerate(d.civs) if c.name==name)
    scout=int(civ.resources[263])
    row={'civId':cid,'treeId':civ.tech_tree_id,'teamId':civ.team_bonus_id,
         'resourceDifferencesFromBase':[{'resource':i,'base':a,name:b}
             for i,(a,b) in enumerate(zip(base.resources,civ.resources)) if a!=b],
         'stockResourceSlots':[{'resource':i,'base':base.resources[i],name:civ.resources[i]}
             for i in (0,1,2,3,91,92,93,94)],
         'startingScout':{'resource':263,'unit':scout,'populationSource':population(civ.units[scout])},
         'villagerPopulation':[{'unit':uid,'populationSource':population(civ.units[uid])} for uid in (83,293)],
         'farms':[farm(civ,uid) for uid in (50,1187)],
         'currentEconomicActorsIdenticalToBase':[
             {'unit':uid,'identical':civ.units[uid]==base.units[uid]}
             for uid in (13,50,1187,83,293,118,212,259,214)]}
    if name=='Poles':
        row['folwarks']=[folwark(civ,uid) for uid in (1734,1711,1720)]
        row['mill']=folwark(civ,68)
        row['farmFoodResources']=[{'resource':rid,'value':civ.resources[rid]} for rid in (36,69,237,238,239)]
    result[name]=row
print(json.dumps(result,ensure_ascii=False,sort_keys=True))
'''


def load_physical():
    return run_dat_dump(DUMP, 'final-civs197-physical', key_len=16, use_stdout=True)


def build():
    from eco_build import poles_infrastructure, roman_farm
    data = load()
    return {
        'schema': 'final-civs197-physical/1',
        'generator': 'scripts/final_civs_source197.py',
        'source': {key: DAT[key] for key in ('repo', 'commit', 'path', 'sha256')},
        'physical': load_physical(),
        'polesInfrastructure': poles_infrastructure(data, 38),
        'romanFarm': roman_farm(),
    }


def main():
    run_source197_cli(OUTPUT, build(), label='Final-civilization physical source report', check=parse_check_flag())


if __name__ == '__main__':
    main()
