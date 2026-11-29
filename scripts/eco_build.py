#!/usr/bin/env python3
"""从固定版本 .dat 导出开局/经济模拟所需数据 → data/game/eco.json，并与 aoe2techtree 对账 → data/reports/eco-data.json（排版：docs/reports/ECO-DATA.md）

导出：
- 单位训练时间/训练地点/费用；建筑建造时间/费用；科技研究时间/地点/费用（含时代升级）
- 村民各任务采集/工作速率（每秒，.dat 原始 work_rate，不含往返行走）、携带量、移速；渔船
- 通用经济科技（城镇中心/磨坊/伐木场/采矿场/市场/船坞）的效果
- 各文明经济相关效果（文明科技树、加成科技、团队加成）：采集速率、携带量、移速、费用、训练/研究时间、资源
用法：python3 scripts/eco_build.py"""
import json, math, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dat_source import DAT, derive_train_count, load  # noqa: E402
from effects_build import CIV_DAT  # noqa: E402
from res_names import RES_ZH as RES_LABEL  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
REPORT = 'data/reports/eco-data.json'
REPORT_VIEW = 'docs/reports/ECO-DATA.md'
RES = {0: 'Food', 1: 'Wood', 2: 'Stone', 3: 'Gold'}
# 村民任务单位（男/女）→ 任务名
TASKS = {'build': (118, 212), 'sheep': (592, 590), 'hunt': (122, 216), 'berries': (120, 354), 'farm': (259, 214),
         'fish': (56, 57), 'wood': (123, 218), 'gold': (579, 581), 'stone': (124, 220)}
TASK_OF = {u: k for k, v in TASKS.items() for u in v}
GATHER_TARGETS = {'villager', 'class:4'} | {'task:' + k for k in TASKS}
GATHER_ATTRS = {'workRate', 'carry', 'speed'}
VIL = (83, 293)
ATTR = {5: 'speed', 13: 'workRate', 14: 'carry', 100: 'cost', 101: 'trainTime', 103: 'foodCost', 104: 'woodCost', 105: 'goldCost', 106: 'stoneCost'}
OP = {0: 'set', 4: 'add', 5: 'mul'}
# 效果 101/103（科技费用/时间）的 C 字段：0 = 设为，1 = 加，2 = 乘，-1 = 加（#355）。未知模式仍按设为。
TECH_OP = {0: 'set', 1: 'add', 2: 'mul', -1: 'add'}
ECO_BLDG = {109: 'Town Center', 68: 'Mill', 562: 'Lumber Camp', 584: 'Mining Camp', 84: 'Market', 45: 'Dock'}
AGE_TECHS = {101: 'Feudal Age', 102: 'Castle Age', 103: 'Imperial Age'}
ARMENIAN_CONTEXT_TECHS = (949, 957, 958, 960, 961, 962, 963, 964, 965, 966)
GEORGIAN_CONTEXT_TECHS = (925, 926, 934)
SLAVIC_CONTEXT_TECHS = (510, 511, 721)
KHMER_CONTEXT_TECHS = (638, 654, 657, 672)
JURCHEN_CONTEXT_TECHS = (993, 995)
CHINESE_CONTEXT_TECHS = (226, 302, 304, 350, 351, 352, 425)
MAPUCHE_CONTEXT_TECHS = (1381, 1382, 1405, 1406, 1407)
GURJARA_CONTEXT_TECHS = (856, 857)
POLES_CONTEXT_TECHS = (793, 794, 795, 796, 805)
ROMAN_CONTEXT_TECHS = (887, 892)
KHMER_PREREQUISITE_TECHS = (216, 659, 660, 661, 666, 667, 668, 25, 147, 148)


def raw_tech_context(d, tech):
    """Keep complete commands for reviewed canonical technology families, including unknown companions."""
    row = d['Techs'][tech]
    return {'tech': tech, 'civ': row['Civ'], 'effectId': row['EffectID'],
            'requiredCount': row['RequiredTechCount'], 'requires': [tid for tid in row['RequiredTechs'] if tid >= 0],
            'researchLocation': row['ResearchLocation'], 'researchAt': row['ResearchAt'],
            'researchTime': row['ResearchTime'], 'cost': row['Cost'], 'commands': eff(d, row['EffectID'])}


def armenian_infrastructure(d, civ):
    """Independent of removable bonus rows: removing958 must retain the paid cart replacement."""
    dc = d['Civs'][civ]
    unit = d['Civs'][1]['Units'][1808]
    return {'civId': civ, 'treeId': dc['TechTreeID'], 'treeCommands': eff(d, dc['TechTreeID']),
            'enable': raw_tech_context(d, 940), 'buildingTech': raw_tech_context(d, 933),
            'cart': {'unit': 1808, 'type': unit['Type'], 'class': unit['Class'],
                     'buildTech': d['BuildTech'].get('1808', -1), 'trainAt': unit['TrainAt'],
                     'trainTime': unit['TrainTime'], 'cost': unit['Cost']},
            'researchSites': {str(tid): d['Techs'][tid]['ResearchAt'] for tid in (14, 22, 199, 202, 203, 55, 182, 278, 221, 279)}}



def georgian_infrastructure(d, civ):
    """Paid replacement and completion/category source, independent of removable starting tech925."""
    dc = d['Civs'][civ]
    unit = d['Civs'][1]['Units'][1808]
    return {'civId': civ, 'treeId': dc['TechTreeID'], 'treeCommands': eff(d, dc['TechTreeID']),
            'enable': raw_tech_context(d, 932), 'buildingTech': raw_tech_context(d, 933),
            'cart': {'unit': 1808, 'type': unit['Type'], 'class': unit['Class'],
                     'buildTech': d['BuildTech'].get('1808', -1), 'trainAt': unit['TrainAt'],
                     'trainTime': unit['TrainTime'], 'cost': unit['Cost']},
            'researchSites': {str(tid): d['Techs'][tid]['ResearchAt'] for tid in (14, 22, 199, 202, 203, 55, 182, 278, 221, 279)}}


def mapuche_infrastructure(d, civ):
    """Settlement source survives removal of the independent forager bonus."""
    from mapuche_source197 import load_physical
    physical = load_physical()
    dc = d['Civs'][civ]
    return {'civId': civ, 'treeId': dc['TechTreeID'], 'treeCommands': eff(d, dc['TechTreeID']),
            'enable': raw_tech_context(d, 1353), 'buildingTech': raw_tech_context(d, 1357),
            'settlements': physical['settlements'],
            'researchSites': {str(tid): d['Techs'][tid]['ResearchAt'] for tid in (14, 22, 199, 202, 203)},
            'farmTech': raw_tech_context(d, 216), 'marketRequirement': raw_tech_context(d, 666),
            'ageRequirement': raw_tech_context(d, 659), 'startingScout': physical['startingScout'],
            'baseTrain93': physical['baseTrain93']}


def slavic_farm(d, civ):
    """Physical supply exists independently of the removable Slavic farm-bonus row."""
    units = d['Civs'][1]['Units']
    return {'civId': civ, 'farms': [
        {'unit': uid, 'type': units[uid]['Type'], 'class': units[uid]['Class'],
         'workRate': round(units[uid]['WorkRate'], 4), 'capacity': units[uid]['Capacity']}
        for uid in (50, 1187)]}


def poles_infrastructure(d, civ):
    """Paid Folwarks and prerequisites remain independent of removable income rows."""
    from final_civs_source197 import load_physical
    physical = load_physical()['Poles']
    dc = d['Civs'][civ]
    return {'civId': civ, 'treeId': dc['TechTreeID'], 'treeCommands': eff(d, dc['TechTreeID']),
            'enable': raw_tech_context(d, 793),
            'upgrades': [raw_tech_context(d, tid) for tid in (794, 795, 796)],
            'buildingTech': raw_tech_context(d, 110), 'folwarks': physical['folwarks'],
            'researchSites': {str(tid): d['Techs'][tid]['ResearchAt'] for tid in (14, 22, 199, 202, 203)},
            'farmTech': raw_tech_context(d, 216), 'marketRequirement': raw_tech_context(d, 666),
            'ageRequirement': raw_tech_context(d, 659), 'ageNode': raw_tech_context(d, 120)}


def roman_farm():
    """Read actual Roman farm supply rather than infer it from a class multiplier."""
    from final_civs_source197 import load_physical
    physical = load_physical()['Romans']
    return {'civId': physical['civId'], 'farms': physical['farms']}


def cost(c):
    """全部资源费用（含 flag=0 项，例如城镇中心的 100 石：.dat 中 flag=0，但游戏内实际收取）。"""
    return {RES[x[0]]: x[1] for x in c if x[0] in RES and x[1]}


def norm(c):
    return {k: v for k, v in (c or {}).items() if v}


def decode(cmds, techs):
    out = []
    for c in cmds:
        t, a, b, cc, dv = c['Type'], c['A'], c['B'], c['C'], c['D']
        if t in OP and cc in ATTR:
            tgt = ('task:' + TASK_OF[a]) if a in TASK_OF else ('villager' if a in VIL else ('unit:%d' % a if a >= 0 else 'class:%d' % b))
            x = {'kind': 'attr', 'target': tgt, 'attr': ATTR[cc], 'op': OP[t], 'v': round(dv, 6)}
            if x not in out: out.append(x)  # 男/女任务单位为同值副本，合并
        elif t in (1, 6):
            x = {'kind': 'res', 'res': a, 'label': RES_LABEL.get(a), 'v': round(dv, 6)}
            if t == 6:
                x['op'] = 'mul'
            elif cc >= 0:
                # Type=1 的 C 是依赖/来源资源；-1 或缺失才是无依赖 sentinel，0 是合法资源 ID。
                x.update({'op': 'dep-add' if b == 1 else 'dep-set', 'depRes': cc, 'resMode': b})
            else:
                x['op'] = 'add' if b == 1 else 'set'
            out.append(x)
        elif t == 101 and 0 <= a < len(techs):
            out.append({'kind': 'techCost', 'tech': a, 'techName': techs[a]['Name'], 'res': RES.get(b, b), 'op': TECH_OP.get(cc, 'set'), 'v': dv})
        elif t == 103 and 0 <= a < len(techs):
            out.append({'kind': 'techTime', 'tech': a, 'techName': techs[a]['Name'], 'op': TECH_OP.get(cc, 'set'), 'v': dv})
    return out


def eff(d, eid):
    return d['Effects'][eid]['EffectCommands'] if 0 <= eid < len(d['Effects']) else []


def extract_disabled_gather_techs(commands, gather_eco_tech_ids, civ_name):
    """Fail-closed extraction of disabled gather ecoTech IDs from a civ TechTreeID command list."""
    disabled = set()
    for cmd in commands:
        if cmd['Type'] == 102:
            dv = cmd['D']
            if isinstance(dv, bool) or not isinstance(dv, (int, float)) or not math.isfinite(dv) or abs(dv - round(dv)) >= 1e-6:
                raise ValueError('文明 %s TechTreeID 禁用科技命令 D 值无效：%r' % (civ_name, dv))
            tid = int(round(dv))
            if tid in gather_eco_tech_ids:
                disabled.add(tid)
    return disabled


def split_tree_effects(effects):
    """固定 .dat 用研究时间设为 0 标记自动免费科技；仅免某种资源仍是费用修正（#393）。"""
    free_ids = {x['tech'] for x in effects if x['kind'] == 'techTime' and x['op'] == 'set' and x['v'] == 0}
    tree = [x for x in effects if not (x.get('tech') in free_ids and x['kind'] in ('techCost', 'techTime')
                                      and x['op'] == 'set' and x['v'] == 0)]
    free = sorted({x['techName'] for x in effects if x.get('tech') in free_ids})
    return tree, free


def _fishing_task_multiplier(tasks, predicate, label):
    """Extract a single finite non-negative task multiplier from Fishing Ship tasks (fail-closed)."""
    matches = [t for t in tasks if predicate(t)]
    if len(matches) != 1:
        raise ValueError('渔船任务 %s 期望唯一匹配 1 条，实际匹配 %d 条' % (label, len(matches)))
    v = matches[0].get('Value')
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or v < 0:
        raise ValueError('渔船任务 %s 倍率无效：%r' % (label, v))
    return round(float(v), 6)


def report_view(out, report):
    """把 eco.json 的村民原始值和对账记录（data/reports/eco-data.json）排成给人看的 Markdown。"""
    md = ['# 经济/开局数据导出与对账', '', '由 `scripts/eco_build.py` 从 %s（%s）生成 `data/game/eco.json`；对账记录在 `%s`，本页是它的排版。' % (report['source'], report['patch'], REPORT), '',
          '## 村民（.dat 原始值）', '', '| 任务 | 任务单位 | work_rate（/秒） | 携带量 |', '| --- | --- | --- | --- |']
    for k, v in out['villager']['tasks'].items(): md.append('| %s | %d | %s | %s |' % (k, v['unit'], v['workRate'], v['carry']))
    md += ['', '村民：训练 %ss，%s，移速 %s，基础携带 %s。渔船：work_rate %s，深海倍率 %s，养鱼场倍率 %s，携带 %s。' % (
        out['villager']['trainTime'], out['villager']['cost'], out['villager']['speed'], out['villager']['carry'],
        out['fishingShip']['workRate'], out['fishingShip']['deepFishMultiplier'], out['fishingShip']['fishTrapMultiplier'], out['fishingShip']['carry'],
    ),
           '', '猎物/家畜食物：' + '，'.join('%s（unit %d）%s' % (k, v['unit'], v['food']) for k, v in out['animals'].items()) + '。',
           '', '> work_rate 是纯采集速率；实际每分钟收入还取决于往返距离、放下资源时间等，模拟时需另建模型。', '',
           '## 与 aoe2techtree 对账（训练/建造/研究时间、费用）', '']
    compared, real, miss = report['compared'], report['differences'], report['missingInDat']
    md.append('共比较 单位 %d / 建筑 %d / 科技 %d；差异 %d 项：' % (compared['units'], compared['buildings'], compared['techs'], len(real)))
    md += ['', '| 类型 | ID | 名称 | 字段 | aoe2techtree | .dat |', '| --- | --- | --- | --- | --- | --- |']
    md += ['| %s | %s | %s | %s | %s | %s |' % (x['kind'], x['id'], x['name'], x['field'], x['techtree'], x['dat']) for x in real] or ['| — | | | | | |']
    if miss: md += ['', '.dat 中不存在的 ID：' + '、'.join('%s %s' % (x['id'], x['name']) for x in miss)]
    return '\n'.join(md) + '\n'


def main():
    d = load(); U = d['Civs'][1]['Units']; T = d['Techs']
    units = json.load(open(ROOT / 'data/game/units.json')); techs = json.load(open(ROOT / 'data/game/techs.json'))
    blds = json.load(open(ROOT / 'data/game/buildings.json')); civs = json.load(open(ROOT / 'data/game/civs.json'))
    fx = json.load(open(ROOT / 'data/game/effects.json'))
    out = {'meta': {'generated_by': 'scripts/eco_build.py', 'source': '%s@%s %s' % (DAT['repo'], DAT['commit'][:7], DAT['path']), 'patch': DAT['patch'],
                    'units': '训练时间为秒（不含文明/科技加成）', 'tasks': '采集速率为 .dat work_rate（资源/秒，纯采集，不含往返行走与放下资源）'},
           'units': {}, 'buildings': {}, 'techs': {}}
    diffs = []

    def put(kind, i, en, time_key, ref_time, ref_cost, ref_building=None):
        u = U[i] if i < len(U) else None
        if not u: diffs.append((kind, i, en, '.dat 中不存在', '', '')); return
        rec = {'en': en, time_key: u['TrainTime'], 'at': [x[0] for x in u['TrainAt']], 'cost': cost(u['Cost'])}
        if kind in ('units', 'buildings'): rec['class'] = u['Class']  # #42/#197：按类别的单位/建筑费用
        if kind == 'units':
            train_count = derive_train_count(u, i)
            if train_count > 1: rec['trainCount'] = train_count
        if len({x[1] for x in u['TrainAt']}) > 1: rec['timeAt'] = {str(x[0]): x[1] for x in u['TrainAt']}
        out[kind][str(i)] = rec
        expected_time = rec.get('timeAt', {}).get(str(ref_building), rec[time_key]) if ref_building is not None else rec[time_key]
        if ref_time is not None and ref_time != expected_time: diffs.append((kind, i, en, time_key, ref_time, expected_time))
        if ref_cost is not None and norm(ref_cost) != rec['cost']: diffs.append((kind, i, en, 'cost', ref_cost, rec['cost']))

    for x in units: put('units', x['id'], x['en'], 'trainTime', x.get('tt'), x.get('cost'), x.get('b'))
    if '83' not in out['units']: put('units', 83, 'Villager', 'trainTime', None, None)
    for x in blds: put('buildings', x['id'], x['en'], 'buildTime', x.get('bt'), x.get('cost'))
    for b in (50, 70, 68, 562, 584, 45, 109, 12, 87, 101, 49, 103, 84):
        if str(b) not in out['buildings']: put('buildings', b, U[b]['Name'], 'buildTime', None, None)
    tech_ids = {x['id']: x for x in techs}
    for i in sorted(set(tech_ids) | set(AGE_TECHS)):
        t = T[i]; x = tech_ids.get(i)
        rec = {'en': x['en'] if x else AGE_TECHS[i], 'researchTime': t['ResearchTime'], 'at': t['ResearchLocation'], 'cost': cost(t['Cost'])}
        out['techs'][str(i)] = rec
        if x and x.get('rt') is not None and x['rt'] != rec['researchTime']: diffs.append(('techs', i, rec['en'], 'researchTime', x['rt'], rec['researchTime']))
        if x and x.get('cost') is not None and norm(x['cost']) != rec['cost']: diffs.append(('techs', i, rec['en'], 'cost', x['cost'], rec['cost']))

    # 村民
    def task_rec(uid):
        u = U[uid]; return {'unit': uid, 'workRate': round(u['WorkRate'], 4), 'carry': u['Capacity'], 'speed': round(u['Speed'], 4)}
    out['villager'] = {'unit': 83, 'trainTime': U[83]['TrainTime'], 'cost': cost(U[83]['Cost']), 'speed': round(U[83]['Speed'], 4),
                       'carry': U[83]['Capacity'], 'hp': U[83]['HP'], 'tasks': {k: task_rec(v[0]) for k, v in TASKS.items()},
                       'female': {k: task_rec(v[1]) for k, v in TASKS.items()}}
    # #42 哥特：猎物/家畜所含食物（unit 资源储量 type 0），猎物倍率 res 268 的基数从这里读，不写死
    G = d['Civs'][0]['Units']; out['animals'] = {k: {'unit': uid, 'en': G[uid]['Name'], 'food': G[uid]['Food']} for k, uid in (('boar', 48), ('deer', 65), ('sheep', 594))}
    # #1700：固定 DAT 玩家初始资源与农田/养鱼场 storage 证据。count 是当前 pinned-data 指纹，不是永久 schema 不变量。
    regular = [c for c in d['Civs'] if c.get('Name') != 'Gaia' and c.get('Resources')]
    def resvals(rid):
        return {c['Resources'][rid] for c in regular if len(c.get('Resources') or []) > rid}
    def baseline(rid):
        vals = resvals(rid)
        return next(iter(vals)) if len(vals) == 1 else None
    out['resourceBaseline'] = {
        'farmFoodResource36': baseline(36), 'farmFoodDependencyResource69': baseline(69), 'fishTrapFoodResource88': baseline(88),
        'consistentNonGaiaCivs': len(regular),
        'consistent': {'36': len(resvals(36)) == 1, '69': len(resvals(69)) == 1, '88': len(resvals(88)) == 1},
    }
    def storage_evidence(uid):
        rows = []
        for c in regular[:2]:
            units = c.get('Units') or []
            if uid < len(units) and units[uid]:
                rows = units[uid].get('ResourceStorages') or []
                break
        return [{'unitId': uid, 'resourceType': x[0], 'amount': x[1], 'flag': x[2]} for x in rows]
    out['resourceStorageEvidence'] = {'farm': storage_evidence(50), 'fishTrap': storage_evidence(199)}
    out['fishingShip'] = task_rec(13) | {'trainTime': U[13]['TrainTime'], 'cost': cost(U[13]['Cost'])}
    fishing_tasks = d['Tasks']['13']
    # Deep-sea fish (class 5) and fish trap (unit 199, ResOut 0) gather tasks (action 5); retain normalized multipliers from pinned .dat.
    out['fishingShip']['deepFishMultiplier'] = _fishing_task_multiplier(
        fishing_tasks, lambda t: t.get('Action') == 5 and t.get('Class') == 5, 'deepFishMultiplier',
    )
    out['fishingShip']['fishTrapMultiplier'] = _fishing_task_multiplier(
        fishing_tasks, lambda t: t.get('Action') == 5 and t.get('Unit') == 199 and t.get('ResOut') == 0, 'fishTrapMultiplier',
    )
    memo = {}

    def age_of(i, depth=0):
        """科技最早可用时代：沿 RequiredTechs 递归，遇到时代科技 101/102/103 → 2/3/4。"""
        if i in memo: return memo[i]
        if depth > 20: return 1
        r = [x for x in T[i]['RequiredTechs'] if x >= 0]
        a = max([{101: 2, 102: 3, 103: 4}.get(x) or age_of(x, depth + 1) for x in r] or [1])
        if i in AGE_TECHS: a = max(a, {101: 2, 102: 3, 103: 4}[i])
        memo[i] = a; return a
    # 通用经济科技
    dat_civ = {c['Name']: k for k, c in enumerate(d['Civs'])}
    civ_en = {k: c['en'] for c in civs for k in [dat_civ.get(c['en'], dat_civ.get({v: kk for kk, v in CIV_DAT.items()}.get(c['en'])))] if k is not None}
    bldg_en = {b['id']: b['en'] for b in blds}
    out['ecoTechs'] = {}
    out['civEcoTechs'] = {}
    for i, t in enumerate(T):
        at = [ECO_BLDG[l] for l, _ in t['ResearchAt'] if l in ECO_BLDG]
        if t['Civ'] == -1 and at and (i in tech_ids or i in AGE_TECHS):
            out['ecoTechs'][str(i)] = {'name': t['Name'], 'en': tech_ids[i]['en'] if i in tech_ids else AGE_TECHS[i], 'at': at[0],
                                       'researchTime': next(x for l, x in t['ResearchAt'] if l in ECO_BLDG), 'cost': cost(t['Cost']), 'age': age_of(i),
                                       'effects': decode(eff(d, t['EffectID']), T)}
        elif t['Civ'] >= 0 and t['Civ'] in civ_en and i in tech_ids and t['ResearchAt']:
            ef = decode(eff(d, t['EffectID']), T)
            if any(e['kind'] == 'attr' and e['attr'] in GATHER_ATTRS and e['target'] in GATHER_TARGETS for e in ef):
                loc, rt = t['ResearchAt'][0]
                at_name = bldg_en.get(loc) or ECO_BLDG.get(loc)
                if not at_name:
                    raise ValueError('文明专属采集科技 %d 研究建筑 %d 未找到英文名' % (i, loc))
                out['civEcoTechs'][str(i)] = {
                    'civ': civ_en[t['Civ']],
                    'name': t['Name'],
                    'en': tech_ids[i]['en'],
                    'at': at_name,
                    'researchTime': rt,
                    'cost': cost(t['Cost']),
                    'age': age_of(i),
                    'effects': ef,
                }
    # 通用采集经济科技禁用清单（#1486：来自固定 .dat 各文明 TechTreeID Type=102，单独置顶避免改动 ecoTechs 破坏 #486 审计指纹）
    gather_eco_tech_ids = {
        int(tid)
        for tid, rec in out['ecoTechs'].items()
        if any(e['kind'] == 'attr' and e['attr'] in GATHER_ATTRS and e['target'] in GATHER_TARGETS for e in rec['effects'])
    }
    eco_tech_disabled = {str(tid): [] for tid in sorted(gather_eco_tech_ids)}
    # 文明经济效果
    out['civEco'] = {}
    for c in civs:
        e = fx['civs'].get(c['en'], {}); k = dat_civ.get(c['en'], dat_civ.get({v: kk for kk, v in CIV_DAT.items()}.get(c['en'])))
        if k is None: continue
        dc = d['Civs'][k]; rows = []
        raw_tree_cmds = eff(d, dc['TechTreeID'])
        for tid in sorted(extract_disabled_gather_techs(raw_tree_cmds, gather_eco_tech_ids, c['en'])):
            eco_tech_disabled[str(tid)].append(c['en'])
        tree, free = split_tree_effects(decode(raw_tree_cmds, T))
        if tree or c['en'] in ('Slavs', 'Khmer', 'Romans'):
            row = {'source': 'tree', 'name': 'Tech tree', 'age': 1, 'effects': tree}
            if c['en'] == 'Slavs':
                row['slavicTree'] = {'civId': k, 'treeId': dc['TechTreeID'], 'commands': eff(d, dc['TechTreeID'])}
            if c['en'] == 'Khmer':
                row['khmerTree'] = {'civId': k, 'treeId': dc['TechTreeID'], 'commands': eff(d, dc['TechTreeID'])}
            if c['en'] == 'Romans':
                row['romanTree'] = {'civId': k, 'treeId': dc['TechTreeID'], 'commands': eff(d, dc['TechTreeID'])}
            rows.append(row)
        if free: rows.append({'source': 'tree', 'name': 'Free techs', 'age': 1, 'effects': [{'kind': 'freeTech', 'techName': n} for n in free]})
        # 加成科技：本文明专属、无研究地点（引擎自动生效），与 effects_build 相同的选取规则，但不过滤「站内无对应单位」的经济效果
        for i, t in enumerate(T):
            armenian_context = c['en'] == 'Armenians' and i in ARMENIAN_CONTEXT_TECHS
            georgian_context = c['en'] == 'Georgians' and i in GEORGIAN_CONTEXT_TECHS
            slavic_context = c['en'] == 'Slavs' and i in SLAVIC_CONTEXT_TECHS
            khmer_context = c['en'] == 'Khmer' and i in KHMER_CONTEXT_TECHS
            jurchen_context = c['en'] == 'Jurchens' and i in JURCHEN_CONTEXT_TECHS
            chinese_context = c['en'] == 'Chinese' and i in CHINESE_CONTEXT_TECHS
            mapuche_context = c['en'] == 'Mapuche' and i in MAPUCHE_CONTEXT_TECHS
            gurjara_context = c['en'] == 'Gurjaras' and i in GURJARA_CONTEXT_TECHS
            poles_context = c['en'] == 'Poles' and i in POLES_CONTEXT_TECHS
            roman_context = c['en'] == 'Romans' and i in ROMAN_CONTEXT_TECHS
            if not (armenian_context or georgian_context or slavic_context or khmer_context or jurchen_context or chinese_context or mapuche_context or gurjara_context or poles_context or roman_context) and (t['Civ'] != k or t['ResearchLocation'] > 0 or t['EffectID'] < 0 or '+ BL' in t['Name']): continue
            ef = decode(eff(d, t['EffectID']), T)
            if ef or armenian_context or georgian_context or slavic_context or khmer_context or jurchen_context or chinese_context or mapuche_context or gurjara_context or poles_context or roman_context:
                row = {'source': 'bonus', 'tech': i, 'name': t['Name'], 'age': age_of(i), 'requires': [x for x in t['RequiredTechs'] if x >= 0], 'effects': ef}
                # #197: retain the COMPLETE raw context for this reviewed Wei family only.
                # Unknown/extra commands must reach the closed runtime guard, never disappear in decode().
                if c['en'] == 'Wei' and 1039 <= i <= 1054:
                    row['spawn'] = {'effectId': t['EffectID'], 'requiredCount': t['RequiredTechCount'],
                                    'researchLocation': t['ResearchLocation'], 'researchAt': t['ResearchAt'],
                                    'researchTime': t['ResearchTime'], 'cost': t['Cost'],
                                    'commands': eff(d, t['EffectID'])}
                # Bengali cap0 age rewards use a separate reviewed family; keep raw companions intact.
                if c['en'] == 'Bengalis' and i in (847, 848, 849, 873):
                    row['ageSpawn'] = {'effectId': t['EffectID'], 'requiredCount': t['RequiredTechCount'],
                                       'researchLocation': t['ResearchLocation'], 'researchAt': t['ResearchAt'],
                                       'researchTime': t['ResearchTime'], 'cost': t['Cost'],
                                       'commands': eff(d, t['EffectID'])}
                if c['en'] == 'Armenians' and i in ARMENIAN_CONTEXT_TECHS:
                    row['armenianTech'] = raw_tech_context(d, i)
                if georgian_context:
                    row['georgianTech'] = raw_tech_context(d, i)
                if slavic_context:
                    row['slavicTech'] = raw_tech_context(d, i)
                    if i == 721:
                        row['source'] = 'team'
                if khmer_context:
                    row['khmerTech'] = raw_tech_context(d, i)
                if jurchen_context:
                    row['jurchenTech'] = raw_tech_context(d, i)
                if chinese_context:
                    row['chineseTech'] = raw_tech_context(d, i)
                if mapuche_context:
                    row['mapucheTech'] = raw_tech_context(d, i)
                if gurjara_context:
                    row['gurjaraTech'] = raw_tech_context(d, i)
                if poles_context:
                    row['polesTech'] = raw_tech_context(d, i)
                if roman_context:
                    row['romanTech'] = raw_tech_context(d, i)
                rows.append(row)
        team = decode(eff(d, dc['TeamBonusID']), T)
        if team or c['en'] in ('Khmer', 'Romans'):
            row = {'source': 'team', 'name': 'Team bonus', 'age': 1, 'effects': team}
            if c['en'] == 'Khmer':
                row['khmerTeam'] = {'civId': k, 'teamId': dc['TeamBonusID'], 'commands': eff(d, dc['TeamBonusID'])}
            if c['en'] == 'Romans':
                row['romanTeam'] = {'civId': k, 'teamId': dc['TeamBonusID'], 'commands': eff(d, dc['TeamBonusID'])}
            rows.append(row)
        out['civEco'][c['en']] = rows
        if c['en'] == 'Armenians':
            out['armenianInfrastructure'] = armenian_infrastructure(d, k)
        if c['en'] == 'Georgians':
            out['georgianInfrastructure'] = georgian_infrastructure(d, k)
        if c['en'] == 'Mapuche':
            out['mapucheInfrastructure'] = mapuche_infrastructure(d, k)
        if c['en'] == 'Slavs':
            out['slavicFarm'] = slavic_farm(d, k)
        if c['en'] == 'Poles':
            out['polesInfrastructure'] = poles_infrastructure(d, k)
        if c['en'] == 'Romans':
            out['romanFarm'] = roman_farm()
        if c['en'] == 'Khmer':
            out['khmerFarm'] = slavic_farm(d, k)
            out['khmerPrerequisites'] = {'civId': k, 'nodes': {str(tid): raw_tech_context(d, tid) for tid in KHMER_PREREQUISITE_TECHS}}
    out['ecoTechDisabledCivs'] = {
        tid: sorted(names) for tid, names in sorted(eco_tech_disabled.items(), key=lambda kv: int(kv[0]))
    }
    # 升级时代的前置建筑（#3 根因 3）：时代科技 101/102/103 的非时代前置（Shadow Node+ 659/660/661）按 .dat 展开成条件树。
    # 叶子：建成时触发该科技的建筑（Building.tech_id，dat_source BuildTech）；或本文明专属、无前置的科技（如高棉 638，自动满足）。
    # 节点：{n: 需满足的子项个数, of: [...]}；叶子：{b: [建筑 id], zh: 名称} / {civ: [文明]}；无法在开局中满足的叶子（由效果触发的 Port built 等）略去。
    BT = {}
    for u, tid in d.get('BuildTech', {}).items(): BT.setdefault(tid, []).append(int(u))
    BZH = {b['id']: b['zh'] for b in json.load(open(ROOT / 'data/game/buildings.json'))}
    def req(i, depth=0):
        t = T[i]; kids = [r for r in t['RequiredTechs'] if r >= 0]
        if i in BT:
            ids = sorted(BT[i]); zh = next((BZH[b] for b in ids if b in BZH), t['Name'])
            return {'b': ids, 'zh': zh}
        if not kids:
            if t['RequiredTechCount'] == 0 and t['Civ'] >= 0 and t['Civ'] in civ_en: return {'civ': [civ_en[t['Civ']]]}
            return None
        of = [x for x in (req(r, depth + 1) for r in kids) if x]
        n = t['RequiredTechCount']
        if not of or len(of) < n: return None
        return {'n': n, 'of': of}
    out['ageReq'] = {}
    for i, a in ((101, 2), (102, 3), (103, 4)):
        pre = [r for r in T[i]['RequiredTechs'] if r >= 0 and r not in (101, 102, 103, 104)]
        out['ageReq'][str(a)] = {'tech': i, 'req': req(pre[0]) if pre else None}
    # 键序排序：与 units.json 的排序解耦，输出确定
    (ROOT / 'data/game/eco.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':'), sort_keys=True))

    real = [x for x in diffs if x[3] != '.dat 中不存在']
    report = {
        'generatedBy': 'scripts/eco_build.py', 'source': out['meta']['source'], 'patch': DAT['patch'],
        'compared': {'units': len(units), 'buildings': len(blds), 'techs': len(techs)},
        'differences': [{'kind': x[0], 'id': x[1], 'name': x[2], 'field': x[3], 'techtree': x[4], 'dat': x[5]} for x in real],
        'missingInDat': [{'kind': x[0], 'id': x[1], 'name': x[2]} for x in diffs if x[3] == '.dat 中不存在'],
    }
    (ROOT / REPORT).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    (ROOT / REPORT_VIEW).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / REPORT_VIEW).write_text(report_view(out, report))
    print('eco.json units %d buildings %d techs %d ecoTechs %d civs %d；对账差异 %d' % (len(out['units']), len(out['buildings']), len(out['techs']), len(out['ecoTechs']), len(out['civEco']), len(real)))
    for x in real: print('  diff', x)


if __name__ == '__main__':
    main()
