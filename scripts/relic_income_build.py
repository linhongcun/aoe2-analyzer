#!/usr/bin/env python3
"""Reproducible relic parameters from pinned .dat, separate engine semantics.
No game client is executed. .dat/cache are never published. Run with --check in CI.
"""
import math

from dat_source import DAT, ROOT
from effects_build import CIV_DAT
from py_build_common import parse_check_flag, read_json, run_dat_dump, write_or_check_json

OUT = ROOT / 'data/game/relic_income.json'
RESOURCE_IDS = {'Gold': 191, 'Food': 225, 'Wood': 264, 'Stone': 265}
SEMANTICS = {
    'resources': 'https://github.com/Divy1211/AoE2DE_UGC_Guide/blob/3dab81b6e8d4e416b8b44eb0b7cb928ef561ae0d/docs/general/resources/resources.md',
    'effectTypes': 'https://github.com/Tapsa/AGE/blob/0bd1b417ca6d77aa0b8a2e84a37f2d5f178944de/AGE_Frame/Lists.cpp',
}
DUMP = r'''
import dataclasses,json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]);rec=dataclasses.asdict
resources=(7,191,225,264,265)
def command(c):return {'Type':c.type,'A':c.a,'B':c.b,'C':c.c,'D':c.d}
def unit(cid,uid):
 u=d.civs[cid].units[uid]
 return None if not u else {'id':uid,'name':u.name,'class':u.class_,'workRate':u.bird.work_rate if u.bird else None,'tasks':[rec(t) for t in (u.bird.tasks if u.bird else [])],'buildingTech':u.building.tech_id if u.building else None}
def carrier_unit(cid,uid):
 u=d.civs[cid].units[uid]
 tasks=u.bird.tasks if u and u.bird else []
 actions=sorted({t.action_type for t in tasks})
 t132=[{'unitId':t.unit_id,'workValue1':t.work_value_1,'classId':t.class_id} for t in tasks if t.action_type==132]
 t136=[{'unitId':t.unit_id,'workValue1':t.work_value_1,'classId':t.class_id} for t in tasks if t.action_type==136]
 cost={str(c.type):c.amount for c in (u.creatable.resource_costs if u.creatable else []) if c.type in (0,1,2,3) and c.amount>0}
 trains=[tl.unit_id for tl in (u.creatable.train_locations if u.creatable else [])]
 train_time=u.creatable.train_locations[0].train_time if u.creatable and u.creatable.train_locations else 0
 arm={str(a.class_):a.amount for a in (u.type_50.armours if u.type_50 else [])}
 atk={str(a.class_):a.amount for a in (u.type_50.attacks if u.type_50 else [])}
 return {'id':uid,'name':u.name,'class':u.class_,'hp':u.hit_points,'speed':u.speed,'range':u.type_50.max_range if u.type_50 else 0,'armours':arm,'attacks':atk,'cost':cost,'trainTime':train_time,'trainLocationIds':trains,'actions':actions,'pickupTasks':t132,'depositTasks':t136}
refs=[];taskCount=0;generateCount=0
for cid,c in enumerate(d.civs):
 for uid,u in enumerate(c.units):
  for ix,t in enumerate(u.bird.tasks if u and u.bird else []):
   taskCount+=1;generateCount+=t.action_type==151
   if any(getattr(t,k) in resources[1:] for k in ('resource_in','resource_out','resource_multiplier')):refs.append([cid,uid,ix,rec(t)])
headerRefs=[];headerCount=0
for uid,h in enumerate(d.unit_headers):
 for ix,t in enumerate(h.task_list or []):
  headerCount+=1
  if any(getattr(t,k) in resources[1:] for k in ('resource_in','resource_out','resource_multiplier')):headerRefs.append([uid,ix,rec(t)])
resourceCommands=[{'effectId':eid,'index':ix,'command':command(c)} for eid,e in enumerate(d.effects) for ix,c in enumerate(e.effect_commands) if c.type<50 and c.type%10 in (1,6) and c.a in resources]
carrier_ids=(125,286,775,2557,1811,1831)
speed_techs_by_eff={}
for tid,t in enumerate(d.techs):
 if t.effect_id>=0:speed_techs_by_eff.setdefault(t.effect_id,[]).append(tid)
speedCommands=[{'effectId':eid,'index':ix,'name':e.name,'command':command(c),'techIds':speed_techs_by_eff.get(eid,[])} for eid,e in enumerate(d.effects) for ix,c in enumerate(e.effect_commands) if c.c==5 and c.type in (0,4,5) and (c.a in carrier_ids or c.b in (18,43))]
rawCarriers={'monk':{'empty':carrier_unit(1,125),'carrying':carrier_unit(1,286)},'missionary':{'empty':carrier_unit(14,775),'carrying':carrier_unit(14,2557)},'warriorPriest':{'empty':carrier_unit(44,1811),'carrying':carrier_unit(44,1831)}}
eids=(464,488,562,783,736,737,738,739,941,951,952)
tids=(21,506,699,700,701,702,930,941,949,957)
out={'civs':[{'id':cid,'name':c.name,'teamBonusId':c.team_bonus_id,'resources':{str(i):c.resources[i] for i in resources}} for cid,c in enumerate(d.civs)],
 'effects':{str(i):{'id':i,'name':d.effects[i].name,'commands':[command(c) for c in d.effects[i].effect_commands]} for i in eids},
 'techs':{str(i):{'id':i,'name':d.techs[i].name,'civ':d.techs[i].civ,'effectId':d.techs[i].effect_id,'requires':[j for j in d.techs[i].required_techs if j>=0],'requiredCount':d.techs[i].required_tech_count,'costs':[rec(c) for c in d.techs[i].resource_costs if c.type>=0],'researchLocations':[rec(r) for r in d.techs[i].research_locations],'repeatable':d.techs[i].repeatable} for i in tids},
 'rawCarriers':rawCarriers,'carryingSpeedEffectAudit':speedCommands,
 'audit':{'civCount':len(d.civs),'techCount':len(d.techs),'effectCount':len(d.effects),'unitTaskCount':taskCount,'headerTaskCount':headerCount,'generateResourceTaskCount':generateCount,'resourceTaskReferences':refs,'headerResourceTaskReferences':headerRefs,'resourceCommands':resourceCommands,'gaiaRelics':{str(i):unit(0,i) for i,u in enumerate(d.civs[0].units) if u and u.class_==42},'monasteries':{str(i):unit(1,i) for i in (30,31,32,104,1806)},'armenianHelper':unit(44,1118)}}
json.dump(out,open(sys.argv[2],'w'),sort_keys=True)
'''

DAT_RES_KEY = {'0': 'Food', '1': 'Wood', '2': 'Stone', '3': 'Gold'}
CARRIER_SPECS = (
    ('monk', 125, 286, None, [231, 252, 230, 492]),
    ('missionary', 775, 2557, 'Spanish', [39, 435, 81, 82, 80, 231, 252, 230, 492]),
    ('warriorPriest', 1811, 1831, 'Armenians', [215, 252, 921]),
)
CARRIER_SPEED_EFFECT_TECHS = {
    'monk': [(252, 241), (510, 566)],
    'missionary': [(39, 39), (252, 241)],
    'warriorPriest': [(215, 204), (252, 241)],
}


def tree_lit_units(trees_civ):
    return {cell[3] for block in (trees_civ or []) for cell in (block[3] if len(block) > 3 else []) if cell[2] == 'u' and cell[4] == 1}


def build_carriers(raw, civs, trees):
    """Build relic carrier parameters strictly from civ.units[id].bird.tasks (never unit_headers)."""
    raw_carriers = raw['rawCarriers']
    speed_audit = raw['carryingSpeedEffectAudit']
    speed_by_eff = {}
    for row in speed_audit:
        speed_by_eff.setdefault(row['effectId'], []).append(row)
    trees_map = trees.get('t', {})
    civ_names = [c['en'] for c in civs]
    out = {}
    for key, empty_id, carrying_id, owner_civ, affecting_tech_ids in CARRIER_SPECS:
        pair = raw_carriers[key]
        emp, car = pair['empty'], pair['carrying']
        assert emp['id'] == empty_id and car['id'] == carrying_id, f'Carrier id mismatch for {key}'
        pickup = [t for t in emp['pickupTasks'] if t['unitId'] == 285 and int(round(t['workValue1'])) == carrying_id]
        assert pickup, f'Carrier {empty_id} missing bird.tasks action 132 -> 285 -> {carrying_id}'
        deposit = [t for t in car['depositTasks'] if int(round(t['workValue1'])) == empty_id]
        assert deposit, f'Carrying unit {carrying_id} missing bird.tasks action 136 -> {empty_id}'
        cost = {r: 0 for r in ('Food', 'Wood', 'Gold', 'Stone')}
        for res_key, amount in emp['cost'].items():
            cost[DAT_RES_KEY[res_key]] = amount
        assert all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in cost.values())
        eff_sites = {}
        for civ_en in civ_names:
            if owner_civ is not None and civ_en != owner_civ:
                continue
            assert empty_id in tree_lit_units(trees_map.get(civ_en)), f'{empty_id} not lit in {civ_en} tree'
            if key == 'warriorPriest':
                eff_sites[civ_en] = 1806
            elif key == 'monk' and civ_en in ('Armenians', 'Georgians'):
                eff_sites[civ_en] = 1806
            else:
                eff_sites[civ_en] = 104
        assert eff_sites, f'No effective training sites for {key}'
        if key == 'warriorPriest':
            assert eff_sites == {'Armenians': 1806}, 'warriorPriest must map strictly to 1806'
        if key == 'monk':
            assert eff_sites['Armenians'] == 1806 and eff_sites['Georgians'] == 1806
            assert sum(1 for v in eff_sites.values() if v == 104) == 54
        carrying_fx = []
        for tid, eid in CARRIER_SPEED_EFFECT_TECHS[key]:
            hits = [r for r in speed_by_eff.get(eid, []) if r['command']['A'] == carrying_id or r['command']['B'] == 43]
            assert hits, f'Missing carrying speed effect {eid} for {key} ({carrying_id})'
            for r in hits:
                cmd = r['command']
                carrying_fx.append({
                    'techId': tid, 'effectId': eid, 'targetUnitId': cmd['A'], 'targetClassId': cmd['B'],
                    'type': cmd['Type'], 'multiplier': cmd['D'], 'displayMultiplier': round(cmd['D'], 6),
                })
        out[key] = {
            'emptyId': empty_id,
            'carryingId': carrying_id,
            'civ': owner_civ,
            'cost': cost,
            'trainTime': emp['trainTime'],
            'hp': emp['hp'],
            'meleeArmor': int(emp['armours'].get('4', 0)),
            'pierceArmor': int(emp['armours'].get('3', 0)),
            'attack': int(emp['attacks'].get('4', 0)),
            'range': emp['range'],
            'emptySpeed': emp['speed'],
            'carryingSpeed': car['speed'],
            'canConvert': 104 in emp['actions'],
            'canHeal': 105 in emp['actions'],
            'canAttackEmpty': 7 in emp['actions'],
            'canAttackCarrying': 7 in car['actions'],
            'canHealCarrying': 105 in car['actions'],
            'affectingTechIds': list(affecting_tech_ids),
            'carryingSpeedEffects': carrying_fx,
            'rawTrainLocationIds': list(emp['trainLocationIds']),
            'effectiveTrainingBuildingByCiv': eff_sites,
        }
    return out


def raw_data():
    return run_dat_dump(DUMP, 'relic-income-carriers', key_len=16)


def build(raw):
    """Validate the audited execution paths; fail rather than silently omit a new modifier."""
    audit = raw['audit']
    assert not audit['resourceTaskReferences'] and not audit['headerResourceTaskReferences'], 'New relic resource task requires audit'
    paths = {(r['effectId'], r['index']) for r in audit['resourceCommands']}
    assert paths == {(464, 3), (464, 4), (464, 7), (464, 8), (488, 0), (562, 5), (783, 0)}, 'Relic effect paths changed; audit before publishing'
    base = raw['civs'][1]['resources']
    assert all(c['resources'] == base for c in raw['civs']), 'Civilization-specific base rate requires audit'
    assert set(base) == {'7', '191', '225', '264', '265'}
    assert all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in base.values())
    civs = read_json(ROOT / 'data/game/civs.json')
    trees = read_json(ROOT / 'data/game/trees.json')
    catalog = {u['id']: u for u in read_json(ROOT / 'data/game/units.json')}
    carriers = build_carriers(raw, civs, trees)
    by_name = {CIV_DAT.get(c['name'], c['name']): c for c in raw['civs']}
    assert all(c['en'] in by_name for c in civs)
    fx, techs = raw['effects'], raw['techs']

    def modifier(eid, indices, typ, res, op, civ, scope, tid=None):
        commands = [fx[str(eid)]['commands'][i] for i in indices]
        assert all(c['Type'] == typ and c['A'] in res and c['C'] == -1 and math.isfinite(c['D']) and c['D'] >= 0 for c in commands)
        assert op != 'set' or all(c['B'] != 1 for c in commands), 'Additive resource operation requires audit'
        assert len({c['D'] for c in commands}) == 1
        return {'effectId': eid, 'commandIndices': indices, 'commands': commands, 'resources': res,
                'operation': op, 'value': commands[0]['D'], 'displayValue': round(commands[0]['D'], 6), 'civ': civ, 'scope': scope, 'techId': tid}

    modifiers = {
        'aztecs': modifier(488, [0], 6, [191], 'mul', 'Aztecs', 'team'),
        'burgundians': modifier(783, [0], 1, [225], 'set', 'Burgundians', 'team'),
        'grandTrunkRoad': modifier(562, [5], 6, [191], 'mul', 'Hindustanis', 'self', 506),
        'atheism': modifier(464, [3, 4], 26, [191, 225], 'mul', 'Huns', 'enemy-or-neutral', 21),
    }
    neutral = [fx['464']['commands'][i] for i in (7, 8)]
    assert all(c['Type'] == 36 for c in neutral)
    assert [(c['A'], c['D']) for c in neutral] == [(c['A'], c['D']) for c in modifiers['atheism']['commands']]
    modifiers['atheism']['neutralCommands'] = neutral
    assert by_name['Aztecs']['teamBonusId'] == 488 and by_name['Burgundians']['teamBonusId'] == 783
    assert techs['506']['civ'] == by_name['Hindustanis']['id'] and techs['506']['effectId'] == 562
    assert techs['21']['civ'] == by_name['Huns']['id'] and techs['21']['effectId'] == 464
    thresholds = []
    targets = None
    for tid in (699, 700, 701, 702):
        t = techs[str(tid)]
        commands = fx[str(t['effectId'])]['commands']
        assert t['civ'] == by_name['Lithuanians']['id'] and t['requiredCount'] == len(t['requires'])
        assert all(c['Type'] == 4 and c['C'] == 9 and c['B'] == -1 for c in commands)
        assert len({c['D'] for c in commands}) == 1
        current = [c['A'] for c in commands]
        if targets is None:
            targets = current
        assert current == targets
        gate = [c for c in t['costs'] if c['type'] == 7]
        assert len(gate) == 1 and gate[0]['flag'] == 1 and gate[0]['amount'] == len(thresholds) + 1
        assert t['requires'] == ([104, 107] if tid == 699 else [104, tid - 1])
        thresholds.append({'count': gate[0]['amount'], 'tech': t, 'effect': fx[str(t['effectId'])]})
    assert [t['count'] for t in thresholds] == sorted({t['count'] for t in thresholds})
    encoded = thresholds[0]['effect']['commands'][0]['D']
    assert all(c['D'] == encoded for t in thresholds for c in t['effect']['commands'])
    assert int(encoded) // 256 == 4, 'Attack class changed; audit before publishing'
    available = [i for i in targets if 'Lithuanians' in catalog[i]['civs']]
    named = lambda i: {'id': i, 'zh': catalog[i]['zh'], 'en': catalog[i]['en']}
    return {
        'meta': {'generatedBy': 'scripts/relic_income_build.py', 'datSha256': DAT['sha256'], 'patch': DAT['patch'],
                 'datSource': {k: DAT[k] for k in ('repo', 'commit', 'path')}, 'engineVerifiedInPinnedBuild': False,
                 'fieldSemantics': SEMANTICS, 'semanticsChecked': '2026-10-20',
                 'semanticsEvidence': '字段时间单位及引擎操作语义；文档示例数值不用于游戏参数。',
                 'numberEvidence': '全部游戏参数来自固定.dat；数值计算直接使用EffectCommands原始float；另存displayValue仅用于文案。',
                 'rateUnit': 'resource per game minute'},
        'resourceIds': RESOURCE_IDS.copy(),
        'baseRates': {r: base[str(i)] for r, i in RESOURCE_IDS.items()},
        'civs': {c['en']: {'datCiv': by_name[c['en']]['id'], 'baseResources': by_name[c['en']]['resources']} for c in civs},
        'modifiers': modifiers,
        'lithuanians': {'countResource': 7, 'thresholds': thresholds, 'cap': max(t['count'] for t in thresholds),
                        'attackIncrement': encoded % 256, 'attackClass': int(encoded) // 256,
                        'units': [named(i) for i in available], 'extraRawTargets': [named(i) for i in targets if i not in available]},
        'armenianChain': {'techs': [techs[str(i)] for i in (949, 957, 941, 930)],
                          'effects': [fx[str(i)] for i in (951, 952, 941)], 'helper': audit['armenianHelper']},
        'carriers': carriers,
        'carryingSpeedEffectAudit': raw['carryingSpeedEffectAudit'],
        'audit': audit,
    }


def main():
    check = parse_check_flag(__doc__)
    data = build(raw_data())
    write_or_check_json(
        OUT,
        data,
        check=check,
        compact=True,
        stale_message='relic_income.json differs from pinned .dat; rerun scripts/relic_income_build.py',
    )
    print('relic income: %d civilizations, 7 audited resource commands; no game client run' % len(data['civs']))


if __name__ == '__main__':
    main()
