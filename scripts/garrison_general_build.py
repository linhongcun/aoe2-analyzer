#!/usr/bin/env python3
"""#224: derive general building-garrison inputs from the pinned DE .dat.

The older #218 export is deliberately independent. No game client is run here.
python3 scripts/garrison_general_build.py [--check]
"""
import argparse
import hashlib
import json
import math
import re
import subprocess
import urllib.request
from pathlib import Path

from dat_source import CACHE, DAT, ROOT, load, pins
from effects_build import CIV_DAT
from py_build_common import make_ssl_context, parse_check_flag, read_json, run_dat_dump, write_or_check_json

OUT = ROOT / 'data/game/garrison_general.json'
HOSTS = ROOT / 'data/game/garrison_hosts.json'
TECHS = ROOT / 'data/game/garrison_techs.json'
ATTRS = {2: 'capacity', 9: 'attack', 10: 'reload', 16: 'projectile', 30: 'garrisonType',
         54: 'trait', 63: 'combatAbility', 65: 'secondaryProjectile', 102: 'total',
         107: 'max', 130: 'firepower', 163: 'sizeClass'}

DUMP = r'''
import json,sys
from genieutils.datfile import DatFile
d=DatFile.parse(sys.argv[1]); manifest=json.load(open(sys.argv[2]))
def base(i):return d.civs[1].units[i] or d.civs[0].units[i]
ids=set(manifest['ids'])
ids.update(i for i,u in enumerate(d.civs[1].units) if u and u.class_==58)
building_ids=set(manifest['buildings']); aliases={i:{i} for i in building_ids}
forms={i:[i,i,i,i] for i in building_ids}
for age,eid in ((2,101),(3,102),(4,103)):
    for original in building_ids:
        forms[original][age-1]=forms[original][age-2]
        for command in d.effects[eid].effect_commands:
            if command.type==3 and command.a in aliases[original]:
                target=command.b
                if target>=0 and d.civs[1].units[target] and d.civs[1].units[target].building:
                    aliases[original].add(target);forms[original][age-1]=target;ids.add(target)
while True:
    extra={p for i in ids for u in [base(i)] if u
           for p in [u.type_50.projectile_unit_id if u.type_50 else -1,
                     u.creatable.secondary_projectile_unit if u.creatable else -1,
                     u.creatable.charge_projectile_unit if u.creatable else -1]
           if 0<=p<len(d.civs[1].units) and base(p)}
    if extra<=ids:break
    ids.update(extra)
def rec(u):
    if not u:return None
    t=u.type_50;c=u.creatable;b=u.building
    attack=lambda cls:next((a.amount for a in t.attacks if a.class_==cls),0) if t else 0
    return {'id':u.id,'type':u.type,'class':u.class_,'name':u.name,'languageId':u.language_dll_name,
            'attack':attack(3),'meleeAttack':attack(4),'reload':t.reload_time if t else 0,
            'capacity':u.garrison_capacity,'firepower':t.garrison_firepower if t else 0,
            'total':c.total_projectiles if c else 0,'max':c.max_total_projectiles if c else 0,
            'projectile':t.projectile_unit_id if t else -1,
            'secondaryProjectile':c.secondary_projectile_unit if c else -1,
            'garrisonType':b.garrison_type if b else 0,
            'sizeClass':u.dead_fish.old_size_class if u.dead_fish else 0,
            'trait':u.trait,'combatAbility':t.break_off_combat if t else 0,
            'chargeType':c.charge_type if c else 0,'chargeEvent':c.charge_event if c else 0,
            'chargeProjectile':c.charge_projectile_unit if c else -1,
            'maxCharge':c.max_charge if c else 0,'rechargeRate':c.recharge_rate if c else 0,
            'specialAbility':c.special_ability if c else 0,'minRange':t.min_range if t else 0,
            'resourceCapacity':u.resource_capacity,
            'food':next((s.amount for s in u.resource_storages if s.type==0 and s.amount>0),0),
            'garrisonTasks':[{'classId':x.class_id,'unitId':x.unit_id} for x in (u.bird.tasks if u.bird else []) if x.action_type==3],
            'specialTasks':[{'action':x.action_type,'classId':x.class_id,'unitId':x.unit_id,'value':x.work_value_1} for x in (u.bird.tasks if u.bird else []) if x.action_type in (132,136)],
            'trainLocations':[{'unitId':x.unit_id,'time':x.train_time} for x in (c.train_locations if c else []) if x.unit_id>=0]}
json.dump({'units':{str(i):rec(base(i)) for i in sorted(ids)},
           'civs':{c.name:{str(i):rec(c.units[i] or base(i)) for i in sorted(ids)} for c in d.civs[1:]},
           'startingScoutIds':{c.name:c.resources[263] for c in d.civs[1:]},
           'forms':forms,'aliases':{str(k):sorted(v) for k,v in aliases.items()}},open(sys.argv[3],'w'))
'''


def raw_data():
    buildings = read_json(ROOT / 'data/game/buildings.json')
    units = read_json(ROOT / 'data/game/units.json')
    manifest = {'ids': sorted({u['id'] for u in units + buildings} | {285, 286, 293, 434}),
                'buildings': [b['id'] for b in buildings]}
    return run_dat_dump(DUMP, 'garrison-general', manifest=manifest, key_len=12, hash_dat_bytes=True)


def strings(locale):
    pin = pins()['sources']['aoe2techtree']
    path = CACHE / ('garrison-labels.%s.%s.json' % (pin['commit'][:7], locale))
    if not path.exists():
        url = 'https://raw.githubusercontent.com/%s/%s/%slocales/%s/strings.json' % (
            pin['repo'], pin['commit'], pin['path'], locale)
        path.write_bytes(urllib.request.urlopen(url, context=make_ssl_context()).read())
    return json.loads(path.read_text())


CANCEL_MUL_EPS = 1e-4


def _prune_cancelling_muls(effects):
    """Issue 1593: within a single rule, drop contiguous pure-mul runs (>=2 ops)
    on the same (unit, stat) whose product cancels to ~1 (|prod - 1| < 1e-4).

    Scope: operates strictly inside one decoded rule's effects list—never merges
    across separate rules, never spans across interleaved set/add operations on
    the same (unit, stat), and leaves single mul ops or non-1 products intact.
    """
    by_key = {}
    for idx, effect in enumerate(effects):
        by_key.setdefault((effect['unit'], effect['stat']), []).append(idx)
    drop = set()
    for indices in by_key.values():
        run = []
        for idx in indices:
            if effects[idx]['op'] == 'mul':
                run.append(idx)
            else:
                if len(run) >= 2:
                    prod = math.prod(effects[r]['value'] for r in run)
                    if math.isfinite(prod) and abs(prod - 1.0) < CANCEL_MUL_EPS:
                        drop.update(run)
                run = []
        if len(run) >= 2:
            prod = math.prod(effects[r]['value'] for r in run)
            if math.isfinite(prod) and abs(prod - 1.0) < CANCEL_MUL_EPS:
                drop.update(run)
    return [effect for idx, effect in enumerate(effects) if idx not in drop] if drop else effects


def decode(commands, units, canonical=None):
    """Expand raw unit/class targets and keep encoded attack classes separate."""
    canonical = canonical or {}
    result, occurrences, emitted = [], {}, {}
    for command in commands:
        typ, attr = command['Type'], command['C']
        if typ not in (0, 4, 5) or attr not in ATTRS:
            continue
        value = command['D']
        if attr == 9:
            if int(abs(value)) // 256 != 3:
                continue
            value = (-1 if value < 0 else 1) * (abs(value) % 256)
            if typ == 5:
                value /= 100
        targets = [int(key) for key, unit in units.items() if unit and
                   (command['A'] == int(key) or (command['A'] == -1 and command['B'] == unit['class']))]
        seen = set()
        for target in targets:
            actual = canonical.get(target, target)
            signature = (actual, ATTRS[attr], typ, value)
            if signature in seen:
                continue
            seen.add(signature)
            # Genie lists the same stat change separately for each age alias.
            # Those are alternative building forms, not cumulative changes to
            # the one canonical building used by the calculator. Retain the
            # maximum multiplicity of any original unit target, so two actual
            # repeated commands on 109 still apply twice. A class command and
            # an explicit-unit command remain separate additive operations.
            scope = ('class', command['B']) if command['A'] == -1 else ('units', actual)
            group = (scope, signature)
            source = (group, command['A'])
            occurrences[source] = occurrences.get(source, 0) + 1
            if occurrences[source] <= emitted.get(group, 0):
                continue
            emitted[group] = occurrences[source]
            result.append({'unit': actual, 'stat': ATTRS[attr],
                           'op': {0: 'set', 4: 'add', 5: 'mul'}[typ], 'value': value})
    return _prune_cancelling_muls(result)


def training_changes(commands, units):
    """Attribute 158 selects the train-location slot changed by attribute 42."""
    slots, result = {}, []
    for command in commands:
        if command['Type'] != 0 or command['C'] not in (42, 158):
            continue
        targets = [int(key) for key, unit in units.items() if unit and
                   (command['A'] == int(key) or (command['A'] == -1 and command['B'] == unit['class']))]
        for target in targets:
            if command['C'] == 158:
                slots[target] = int(command['D'])
            else:
                result.append({'unit': target, 'slot': slots.get(target, 0), 'location': int(command['D'])})
    return result


def extra_label(unit):
    """Translate raw names omitted by the technology-tree locale subset."""
    name = unit['name']
    labels = {'RELIC': ('Relic', '圣物'), 'RMONK': ('Monk carrying relic', '持圣物的僧侣'),
              'KINGX': ('King', '国王'), 'SHEEP': ('Sheep', '绵羊'),
              'TURKY': ('Turkey', '火鸡'), 'GOAT': ('Goat', '山羊'),
              'BUFFALO': ('Water Buffalo', '水牛'), 'GOOSE': ('Goose', '鹅'),
              'PIG': ('Pig', '猪'), 'CAPYBARA': ('Capybara', '水豚')}
    if name in labels:
        return labels[name]
    if unit['class'] == 58:
        if name.startswith('LLAMA'):
            return ('Llama', '羊驼')
        if name.startswith('Cow'):
            return ('Cow', '牛')
        if name.startswith('CHICKEN'):
            return ('Chicken', '鸡')
    return (name, name)


DARK_AGE_TECH_ID = 104


def is_starting_civ_bonus(tech):
    """Return True iff tech is an uncosted automatic civ bonus active at Dark Age start."""
    if tech['ResearchLocation'] >= 1 or tech['EffectID'] < 0:
        return False
    if any(resource[1] > 0 for resource in tech.get('Cost') or ()):
        return False
    need = tech['RequiredTechCount']
    if need < 0:
        return False
    if need == 0:
        return True
    req = [r for r in tech['RequiredTechs'] if r >= 0]
    return len({r for r in req if r == DARK_AGE_TECH_ID}) >= need


def derive_civ_free_and_disabled(d, techs, dat_civ, civ_index, relevant):
    """Derive civ free and disabled tech IDs without letting auto-bonus Type=102 pollute disabled."""
    tree_commands = d['Effects'][dat_civ['TechTreeID']]['EffectCommands']
    disabled = sorted(int(c['D']) for c in tree_commands if c['Type'] == 102)
    disabled_set = set(disabled)
    free_commands = list(tree_commands)
    for i, t in enumerate(techs):
        if t['Civ'] == civ_index and i not in disabled_set and is_starting_civ_bonus(t) and t['EffectID'] < len(d['Effects']):
            free_commands.extend(d['Effects'][t['EffectID']]['EffectCommands'])
    free = sorted(
        tid for tid in relevant
        if any(c['Type'] == 103 and c['A'] == tid and c['C'] == 0 and c['D'] == 0 for c in free_commands)
        and all(
            any(c['Type'] == 101 and c['A'] == tid and c['B'] in (resource[0], -1) and c['C'] == 0 and c['D'] == 0 for c in free_commands)
            for resource in techs[tid]['Cost'] if resource[1] > 0
        )
    )
    return free, disabled


def generate(d, raw):
    buildings = json.loads((ROOT / 'data/game/buildings.json').read_text())
    roster = json.loads((ROOT / 'data/game/units.json').read_text())
    civs = json.loads((ROOT / 'data/game/civs.json').read_text())
    catalog = json.loads((ROOT / 'data/game/techs.json').read_text())
    by_id = {x['id']: x for x in roster + buildings}
    units = raw['units']
    names = {CIV_DAT.get(c['Name'], c['Name']): (i, c) for i, c in enumerate(d['Civs'])}
    canonical = {alias: int(key) for key, values in raw['aliases'].items() for alias in values}
    techs = d['Techs']

    def effects(eid):
        return decode(d['Effects'][eid]['EffectCommands'], units, canonical) if eid >= 0 else []

    def rule(tid):
        tech = techs[tid]
        commands = d['Effects'][tech['EffectID']]['EffectCommands'] if tech['EffectID'] >= 0 else []
        return {'id': tid, 'requires': [i for i in tech['RequiredTechs'] if i >= 0],
                'count': tech['RequiredTechCount'], 'effects': effects(tech['EffectID']),
                'trainingLocations': training_changes(commands, units)}

    research = {str(t['id']): rule(t['id']) for t in catalog}
    en, zh = strings('en'), strings('zh')
    for key, unit in units.items():
        if not unit:
            raise ValueError('Missing catalog or projectile unit: ' + key)
        source = by_id.get(canonical.get(int(key), int(key)), by_id.get(83) if int(key) == 293 else None)
        clean = lambda s: re.sub(r'<[^>]*>', '', s).strip()
        extra_en, extra_zh = extra_label(unit)
        unit['en'] = source['en'] if source else clean(en.get(str(unit['languageId']), extra_en))
        unit['zh'] = source['zh'] if source else clean(zh.get(str(unit['languageId']), extra_zh))
        unit['secondaryAttack'] = units.get(str(unit['secondaryProjectile']), {}).get('attack', 0)
        unit['catalog'] = {'en': unit['en'], 'zh': unit['zh'],
                           'age': source['age'] if source else 1,
                           'pic': source.get('pic') if source else None,
                           'civs': source.get('civs', []) if source else []}

    upgrade_techs, unlock_techs = {}, {}
    for tid, tech in enumerate(techs):
        if tech['ResearchLocation'] < 1 or tech['EffectID'] < 0:
            continue
        for command in d['Effects'][tech['EffectID']]['EffectCommands']:
            target = command['B'] if command['Type'] == 3 else command['A'] if command['Type'] == 2 and command['B'] == 1 else -1
            if str(target) not in units:
                continue
            collection = upgrade_techs if command['Type'] == 3 else unlock_techs
            collection.setdefault(str(target), []).append(tid)

    result = {'meta': {'generatedBy': 'scripts/garrison_general_build.py', 'patch': DAT['patch'],
                       'repo': DAT['repo'], 'commit': DAT['commit'], 'sha256': DAT['sha256'],
                       'labelsCommit': pins()['sources']['aoe2techtree']['commit'],
                       'engineVerifiedInPinnedBuild': False},
              'units': units, 'rosterIds': sorted({u['id'] for u in roster} | {293}),
              'herdableIds': sorted(int(k) for k, u in units.items() if u['class'] == 58),
              'specialOccupantIds': [286, 434, 1808], 'relicIds': [285],
              'unitUpgradeTechs': {key: sorted(set(value)) for key, value in upgrade_techs.items()},
              'unitUnlockTechs': {key: sorted(set(value)) for key, value in unlock_techs.items()},
              'buildings': {}, 'techs': research,
              'ageRules': {str(i): rule(i) for i in (101, 102, 103)},
              # Empty marker effects still satisfy later n-of prerequisites.
              'conditional': [rule(i) for i, t in enumerate(techs) if t['Civ'] == -1 and t['ResearchLocation'] < 1],
              'civs': {}}
    for building in buildings:
        bid = building['id']
        if units[str(bid)]['type'] != 80:
            continue
        predecessors = set(raw['aliases'][str(bid)])
        changed = True
        while changed:
            previous = len(predecessors)
            for effect in d['Effects']:
                for command in effect['EffectCommands']:
                    if command['Type'] == 3 and command['B'] in predecessors and str(command['A']) in units and units[str(command['A'])]['type'] == 80:
                        predecessors.add(command['A'])
            changed = len(predecessors) != previous
        result['buildings'][str(bid)] = {'eraForms': raw['forms'][str(bid)],
                                         'aliases': raw['aliases'][str(bid)],
                                         'predecessors': sorted(predecessors),
                                         'produces': building['units'], 'civs': building['civs']}
    stats = set(ATTRS.values()) | {'meleeAttack', 'secondaryAttack', 'chargeType', 'chargeEvent',
                                 'chargeProjectile', 'maxCharge', 'rechargeRate', 'specialAbility',
                                 'garrisonTasks', 'trainLocations', 'resourceCapacity', 'food'}
    for civ in civs:
        index, dat_civ = names[civ['en']]
        automatic = [{'id': -1, 'requires': [], 'count': 0, 'effects': effects(dat_civ['TechTreeID'])}]
        automatic += [rule(i) for i, t in enumerate(techs) if t['Civ'] == index and t['ResearchLocation'] < 1]
        automatic.append({'id': -2, 'requires': [], 'count': 0, 'effects': effects(dat_civ['TeamBonusID'])})
        relevant = {int(k) for k in research}
        free, disabled = derive_civ_free_and_disabled(d, techs, dat_civ, index, relevant)
        override = {}
        for key, value in raw['civs'][dat_civ['Name']].items():
            if not value:
                raise ValueError('Missing civilization base: %s unit %s' % (civ['en'], key))
            changes = {stat: value[stat] for stat in stats if stat in value and value[stat] != units[key][stat]}
            if changes:
                override[key] = changes
        starting_scout = raw['startingScoutIds'][dat_civ['Name']]
        if not isinstance(starting_scout, (int, float)) or not float(starting_scout).is_integer() or int(starting_scout) < 0 or str(int(starting_scout)) not in units:
            raise ValueError('Invalid or unexported starting scout: %s %r' % (civ['en'], starting_scout))
        result['civs'][civ['en']] = {'automatic': automatic, 'free': free,
                                    'startingScoutId': int(starting_scout),
                                    'disabled': disabled,
                                    'baseOverrides': override}

    # Include potential hosts enabled by civilization rules, not only base
    # capacity. Training leave-ins are a separate channel from natural entry.
    hosts = set()
    for key, building in result['buildings'].items():
        unit = units[key]
        if unit['capacity'] > 0 or building['produces']:
            hosts.add(int(key))
        if any(effect['unit'] == int(key) and effect['stat'] == 'capacity' and effect['value'] > 0
               for civ in result['civs'].values() for auto in civ['automatic'] for effect in auto['effects']):
            hosts.add(int(key))
    # Export only fields read by the application. Keep source-only records in
    # the parser cache; numeric mechanics and all hidden rule dependencies stay.
    for unit in result['units'].values():
        for field in ('name', 'languageId', 'minRange', 'resourceCapacity'):
            unit.pop(field, None)
        for field in ('en', 'zh'):
            unit['catalog'].pop(field, None)
    for building in result['buildings'].values():
        building.pop('civs', None)
    result.pop('unitUnlockTechs', None)
    return result, sorted(hosts)


HOST_NUMERIC_STATS = {'attack', 'reload', 'capacity', 'total', 'max', 'projectile', 'secondaryProjectile', 'garrisonType'}
OCC_POWER_STATS = {'attack', 'reload', 'firepower', 'total', 'secondaryProjectile'}


def _garrison_unit_mask(unit):
    size_class = unit.get('sizeClass', 0)
    if size_class != 0:
        return (1 << (size_class - 1)) if 1 <= size_class <= 7 else None
    cls = unit.get('class')
    if cls in (4, 59):
        return 1
    if cls in (0, 6, 44):
        return 2
    if cls in (12, 23, 36, 47):
        return 4
    if cls in (18, 43):
        return 8
    if cls == 58:
        return 16
    if cls in (2, 20, 21, 22):
        return 64
    if cls in (13, 51, 54, 55):
        return 32
    return None


def _is_noop_effect(effect):
    return (effect['op'] == 'mul' and effect['value'] == 1) or (effect['op'] == 'add' and effect['value'] == 0)


def numeric_effect_techs(data, hosts):
    """Derive tech IDs whose fixed garrison rules alter host or occupant numeric garrison outputs."""
    units = data['units']
    host_set = set(hosts)
    host_forms = set(host_set)
    for key, binfo in data['buildings'].items():
        if int(key) in host_set:
            host_forms.update(binfo.get('eraForms', []))
            host_forms.update(binfo.get('aliases', []))

    shooting_hosts = [units[str(h)] for h in host_set if str(h) in units and units[str(h)]['attack'] > 0 and units[str(h)]['reload'] > 0]
    shooting_aliases = {h: set(data['buildings'][str(h)]['aliases']) for h in host_set if str(h) in data['buildings']}
    shooting_produces = {uid for h in host_set if str(h) in units and units[str(h)]['attack'] > 0 and units[str(h)]['reload'] > 0
                         for uid in data['buildings'].get(str(h), {}).get('produces', [])}

    def can_occupy_shooting(uid):
        if uid in shooting_produces:
            return True
        u = units.get(str(uid))
        if not u:
            return False
        mask = _garrison_unit_mask(u)
        if mask is None:
            return False
        for b in shooting_hosts:
            if (b['garrisonType'] & mask) == 0:
                continue
            aliases = shooting_aliases.get(b['id'], {b['id']})
            if any((t['unitId'] >= 0 and t['unitId'] in aliases) or
                   (t['unitId'] < 0 and (t['classId'] == b['class'] or (t['classId'] == 3 and b['class'] == 52)))
                   for t in u.get('garrisonTasks', [])):
                return True
        return False

    def has_nonzero_firepower(uid):
        u = units.get(str(uid))
        if not u:
            return False
        if u.get('firepower', 0) != 0:
            return True
        return any(civ.get('baseOverrides', {}).get(str(uid), {}).get('firepower', 0) != 0
                   for civ in data['civs'].values())

    roster = set(data['rosterIds'])
    power_occupants = {uid for uid in roster if can_occupy_shooting(uid) and has_nonzero_firepower(uid)}
    sec_proj_owners = host_forms | power_occupants
    sec_projectiles = set()
    for uid in sec_proj_owners:
        u = units.get(str(uid))
        if u and u.get('secondaryProjectile', -1) >= 0:
            sec_projectiles.add(u['secondaryProjectile'])
    for civ in data['civs'].values():
        for uid_s, ov in civ.get('baseOverrides', {}).items():
            if int(uid_s) in sec_proj_owners and ov.get('secondaryProjectile', -1) >= 0:
                sec_projectiles.add(ov['secondaryProjectile'])
    for rule in list(data['techs'].values()) + list(data['ageRules'].values()) + data['conditional']:
        for e in rule.get('effects', []):
            if e['unit'] in sec_proj_owners and e['stat'] == 'secondaryProjectile' and e['value'] >= 0:
                sec_projectiles.add(int(e['value']))

    matched = set()
    for table in (data['ageRules'], data['techs']):
        for tid_s, rule in table.items():
            for e in rule.get('effects', []):
                if _is_noop_effect(e):
                    continue
                uid, stat = e['unit'], e['stat']
                if uid in host_forms and stat in HOST_NUMERIC_STATS:
                    matched.add(int(tid_s))
                    break
                if uid in sec_projectiles and stat == 'attack':
                    matched.add(int(tid_s))
                    break
                if uid in roster and stat in OCC_POWER_STATS and can_occupy_shooting(uid) and (
                        uid in power_occupants or (stat == 'firepower' and e['value'] != 0)):
                    matched.add(int(tid_s))
                    break
    return sorted(matched)


def tech_data(data, hosts):
    """The construction calculator and tech-detail consumption classifier need eligibility and numeric rule index, not occupants."""
    return {'meta': data['meta'], 'techs': {key: True for key in data['techs']},
            'numericEffectTechs': numeric_effect_techs(data, hosts),
            'unitUpgradeTechs': data['unitUpgradeTechs'],
            'civs': {name: {field: civ[field] for field in ('free', 'disabled')}
                     for name, civ in data['civs'].items()}}


UNIT_ZERO_DEFAULTS = (
    'attack', 'meleeAttack', 'reload', 'capacity', 'firepower', 'total', 'max',
    'secondaryAttack', 'garrisonType', 'sizeClass', 'trait', 'combatAbility',
    'chargeType', 'chargeEvent', 'maxCharge', 'rechargeRate', 'specialAbility', 'food',
)
UNIT_NEG1_DEFAULTS = ('projectile', 'secondaryProjectile', 'chargeProjectile')
UNIT_LIST_DEFAULTS = ('garrisonTasks', 'specialTasks', 'trainLocations')
UNIT_SCALAR_DEFAULTS = {**{k: 0 for k in UNIT_ZERO_DEFAULTS}, **{k: -1 for k in UNIT_NEG1_DEFAULTS}}


def _slim_rule(rule, *, omit_id=False):
    out = {}
    for field, value in rule.items():
        if omit_id and field == 'id':
            continue
        if field == 'requires' and value == []:
            continue
        if field == 'count' and value == 0:
            continue
        if field == 'effects' and value == []:
            continue
        if field == 'trainingLocations' and value == []:
            continue
        out[field] = value
    return out


def _hydrate_rule(rule, key_id=None):
    rid = rule.get('id', key_id)
    out = {
        'id': rid,
        'requires': list(rule.get('requires', ())),
        'count': rule.get('count', 0),
        'effects': list(rule.get('effects', ())),
    }
    if 'trainingLocations' in rule:
        out['trainingLocations'] = list(rule['trainingLocations'])
    elif rid is not None and rid >= 0:
        out['trainingLocations'] = []
    return out


def hydrate_general_data(data):
    """Restore omitted sparse defaults and keyed IDs on garrison_general.json."""
    result = dict(data)
    if 'units' in data:
        units = {}
        for key, unit in data['units'].items():
            full = {'id': unit.get('id', int(key))}
            for field in ('class', 'type', 'en', 'zh'):
                if field in unit:
                    full[field] = unit[field]
            for field, default in UNIT_SCALAR_DEFAULTS.items():
                full[field] = unit.get(field, default)
            if 'catalog' in unit:
                full['catalog'] = unit['catalog']
            for field in UNIT_LIST_DEFAULTS:
                full[field] = list(unit.get(field, ()))
            units[key] = full
        result['units'] = units
    if 'buildings' in data:
        result['buildings'] = {
            key: {**b, 'produces': list(b.get('produces', ()))}
            for key, b in data['buildings'].items()
        }
    if 'techs' in data:
        result['techs'] = {key: _hydrate_rule(rule, int(key)) for key, rule in data['techs'].items()}
    if 'ageRules' in data:
        result['ageRules'] = {key: _hydrate_rule(rule, int(key)) for key, rule in data['ageRules'].items()}
    if 'conditional' in data:
        result['conditional'] = [_hydrate_rule(rule) for rule in data['conditional']]
    if 'civs' in data:
        result['civs'] = {
            name: {
                'automatic': [_hydrate_rule(rule) for rule in civ['automatic']],
                'free': list(civ.get('free', ())),
                'startingScoutId': civ['startingScoutId'],
                'disabled': list(civ['disabled']),
                'baseOverrides': dict(civ.get('baseOverrides', {})),
            }
            for name, civ in data['civs'].items()
        }
    return result


def general_data(data):
    """Omit catalog fallbacks, upgrade indexes, redundant keyed IDs, and sparse defaults."""
    catalog = {str(unit['id']): {field: unit.get(field) for field in ('age', 'pic', 'civs')}
               for name in ('units', 'buildings')
               for unit in json.loads((ROOT / ('data/game/%s.json' % name)).read_text())}
    result = {key: value for key, value in data.items() if key != 'unitUpgradeTechs'}
    result['units'] = {}
    for key, unit in data['units'].items():
        fallback = unit.get('catalog')
        redundant = fallback == catalog.get(key) or fallback == {'age': 1, 'pic': None, 'civs': []}
        slim_unit = {}
        for field, value in unit.items():
            if field == 'id' and value == int(key):
                continue
            if field == 'catalog' and redundant:
                continue
            if field in UNIT_SCALAR_DEFAULTS and value == UNIT_SCALAR_DEFAULTS[field]:
                continue
            if field in UNIT_LIST_DEFAULTS and value == []:
                continue
            slim_unit[field] = value
        result['units'][key] = slim_unit
    if 'buildings' in data:
        result['buildings'] = {
            key: {field: value for field, value in b.items() if not (field == 'produces' and value == [])}
            for key, b in data['buildings'].items()
        }
    if 'techs' in data:
        result['techs'] = {
            key: _slim_rule(rule, omit_id=(rule.get('id') == int(key)))
            for key, rule in data['techs'].items()
        }
    if 'ageRules' in data:
        result['ageRules'] = {
            key: _slim_rule(rule, omit_id=(rule.get('id') == int(key)))
            for key, rule in data['ageRules'].items()
        }
    if 'conditional' in data:
        result['conditional'] = [_slim_rule(rule) for rule in data['conditional']]
    if 'civs' in data:
        civs = {}
        for name, civ in data['civs'].items():
            slim_civ = {'automatic': [_slim_rule(rule) for rule in civ['automatic']]}
            if civ.get('free'):
                slim_civ['free'] = civ['free']
            if 'startingScoutId' in civ:
                slim_civ['startingScoutId'] = civ['startingScoutId']
            slim_civ['disabled'] = civ['disabled']
            if civ.get('baseOverrides'):
                slim_civ['baseOverrides'] = civ['baseOverrides']
            civs[name] = slim_civ
        result['civs'] = civs
    return result


def main():
    check = parse_check_flag(__doc__)
    data, hosts = generate(load(), raw_data())
    for path, value in ((OUT, general_data(data)), (HOSTS, hosts), (TECHS, tech_data(data, hosts))):
        write_or_check_json(
            path,
            value,
            check=check,
            compact=True,
            stale_message='%s differs from pinned .dat; rerun scripts/garrison_general_build.py' % path.name,
        )
    print('garrison general data %s from pinned .dat: %d units, %d hosts' % (
        'reproducible' if check else 'generated', len(data['units']), len(hosts)))


if __name__ == '__main__':
    main()
