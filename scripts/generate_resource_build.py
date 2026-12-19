#!/usr/bin/env python3
"""Export action 151 (generate resource) task parameters from pinned .dat.

用法：python3 scripts/generate_resource_build.py [--check]
"""
from dat_source import DAT, ROOT
from effects_build import CIV_DAT
from py_build_common import parse_check_flag, run_dat_dump, write_or_check_json

OUT = ROOT / 'data/game/generate_resource.json'
UNIT_IDS = (82, 1228, 1230, 2418, 2562, 2564, 2703, 2704)
RES_IDS = (213, 287, 297, 521)
EXPECT_MODS = {
    (297, 'Varangians', 'mul', True),
    (287, 'Wei', 'set', False),
    (521, 'Spartans', 'set', False),
}
DUMP = r'''
import json, sys
from genieutils.datfile import DatFile
d = DatFile.parse(sys.argv[1])
ids = [82, 1228, 1230, 2418, 2562, 2564, 2703, 2704]
res_ids = [213, 287, 297, 521]
def task(t):
    if t.action_type != 151:
        return None
    return {'class': t.class_id, 'resOut': t.resource_out, 'resMul': t.resource_multiplier, 'value': t.work_value_1}
units = {}
base = d.civs[1]
for i in ids:
    u = base.units[i]
    rows = [task(t) for t in (u.bird.tasks if u and u.bird else [])]
    units[str(i)] = {'name': u.name if u else None, 'tasks': [r for r in rows if r]}
civs = [{'name': c.name, 'res': {str(i): c.resources[i] for i in res_ids}} for c in d.civs]
effects = []
for ei, e in enumerate(d.effects):
    for ci, cmd in enumerate(e.effect_commands):
        if cmd.a in res_ids:
            effects.append({'effect': ei, 'name': e.name, 'i': ci, 'type': cmd.type, 'A': cmd.a, 'B': cmd.b, 'C': cmd.c, 'D': cmd.d})
techs = []
eids = {h['effect'] for h in effects}
for ti, t in enumerate(d.techs):
    if t.effect_id in eids:
        techs.append({'id': ti, 'name': t.name, 'civ': t.civ, 'effect': t.effect_id,
                      'locs': [r.location_id for r in t.research_locations]})
json.dump({'units': units, 'civs': civs, 'effects': effects, 'techs': techs, 'civNames': [c.name for c in d.civs]}, open(sys.argv[2], 'w'))
'''


def r6(x):
    y = round(float(x), 6)
    return int(y) if y == int(y) else y


def raw_data():
    return run_dat_dump(DUMP, 'generate-resource', key_len=16)


def generate(raw):
    bases = {}
    for rid in RES_IDS:
        uniq = {r6(c['res'][str(rid)]) for c in raw['civs']}
        if len(uniq) != 1:
            raise SystemExit('资源 %d 的文明起始值不一致：%s' % (rid, sorted(uniq)[:6]))
        bases[rid] = uniq.pop()
    by_effect = {}
    for e in raw['effects']:
        if not (e['type'] < 50 and e['type'] % 10 in (1, 6)):
            continue
        if e['type'] not in (1, 6):
            raise SystemExit('资源 %d 出现未处理的效果类型 %s（%s）' % (e['A'], e['type'], e['name']))
        by_effect.setdefault(e['effect'], []).append(e)
    mods = []
    for t in raw['techs']:
        civ_i = t['civ']
        if civ_i < 0 or civ_i >= len(raw['civNames']):
            raise SystemExit('科技 %s 的文明下标无效' % t['id'])
        civ = CIV_DAT.get(raw['civNames'][civ_i], raw['civNames'][civ_i])
        auto = not any(x >= 0 for x in t['locs'])
        for e in by_effect.get(t['effect'], []):
            op = 'mul' if e['type'] == 6 else ('add' if e['B'] == 1 else 'set')
            mods.append({'res': e['A'], 'civ': civ, 'op': op, 'auto': auto, 'tech': t['id'], 'v': r6(e['D'])})
    got = {(m['res'], m['civ'], m['op'], m['auto']) for m in mods}
    if got != EXPECT_MODS:
        raise SystemExit('产生资源的改动和本补丁核对结果不一致：%r' % (got,))
    if any(m['op'] != 'mul' and m['auto'] for m in mods):
        raise SystemExit('自动生效的产金改动只应为乘法')
    units = {}
    for uid in UNIT_IDS:
        rows = raw['units'][str(uid)]['tasks']
        if not rows:
            raise SystemExit('单位 %d 没有 action 151' % uid)
        sigs = {(r['resOut'], r['resMul'], r6(r['value'])) for r in rows}
        if len(sigs) != 1:
            raise SystemExit('单位 %d 的产生资源任务数值不一致：%r' % (uid, sigs))
        res_out, res_mul, value = sigs.pop()
        if res_mul not in RES_IDS:
            raise SystemExit('单位 %d 的 ResMul %d 不在本批资源里' % (uid, res_mul))
        units[str(uid)] = {'action': 151, 'resOut': res_out, 'resMul': res_mul, 'value': value, 'classes': sorted({r['class'] for r in rows})}
    resources = {str(rid): {'base': bases[rid], 'autoMul': {m['civ']: m['v'] for m in mods if m['res'] == rid and m['auto'] and m['op'] == 'mul'}} for rid in RES_IDS}
    return {
        'meta': {
            'generatedBy': 'scripts/generate_resource_build.py',
            'patch': DAT['patch'], 'repo': DAT['repo'], 'commit': DAT['commit'], 'path': DAT['path'], 'sha256': DAT['sha256'],
            'formula': 'gold = engagementUnitSeconds * Task.work_value_1 * (resourceBase * autoMul)',
            'formulaNote': '交战单位·秒 × 任务 work_value_1 × 资源 ResMul。资源 297 起始值为 50；瓦兰吉人再乘约 ×1.3333。不按攻击次数。',
            'sources': [
                'https://ugc.aoe2.rocks/general/resources/resources/',
                'https://www.reddit.com/r/aoe2/comments/1wpq9yi/reasoning_for_the_weird_numbers_behind_the/',
            ],
            'engineVerifiedInPinnedBuild': False,
            'rounding': '6 d.p.',
        },
        'units': units,
        'resources': resources,
        'modifiers': sorted(mods, key=lambda m: (m['res'], m['tech'])),
    }


def main():
    check = parse_check_flag(__doc__)
    write_or_check_json(
        OUT,
        generate(raw_data()),
        check=check,
        compact=True,
        stale_message='generate_resource.json 与固定 .dat 不一致；请重跑 scripts/generate_resource_build.py',
    )
    print('generate-resource %s' % ('reproducible' if check else 'generated'))


if __name__ == '__main__':
    main()
