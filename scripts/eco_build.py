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
from py_build_common import dumps_hybrid_json  # noqa: E402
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


def split_tree_effects(effects, allowed_techs=None):
    """固定 .dat 用研究时间设为 0 标记自动免费科技；仅免某种资源仍是费用修正（#393）。"""
    free_ids = {
        x['tech'] for x in effects
        if x['kind'] == 'techTime' and x['op'] == 'set' and x['v'] == 0
        and (allowed_techs is None or x['tech'] in allowed_techs)
    }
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


def _require_pos_num(v, label):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v <= 0:
        raise ValueError('%s 必须为有限正数：%r' % (label, v))
    return float(v)


def _require_pos_int(v, label):
    num = _require_pos_num(v, label)
    if abs(num - round(num)) >= 1e-6:
        raise ValueError('%s 必须为正整数：%r' % (label, v))
    return int(round(num))


def _unique_cmd(cmds, predicate, label):
    matches = [c for c in cmds if predicate(c)]
    if len(matches) != 1:
        raise ValueError('%s 期望唯一匹配 1 条命令，实际 %d 条' % (label, len(matches)))
    return matches[0]


def build_civ_supply(d, civ_en, dat_civ, age_of):
    """从固定 .dat 确定性提取 7 项文明专属供给元数据（仅写入顶层 civSupply，不触碰既有键）。"""
    U = d['Civs'][1]['Units']
    G = d['Civs'][0]['Units']
    T = d['Techs']

    # 1. 葡萄牙大商站（1021）：严格 fail-closed，绝不读取隐藏单位 1654
    port_id = dat_civ.get('Portuguese')
    if port_id is None:
        raise ValueError('未找到葡萄牙文明 ID')
    t570 = T[570]
    if t570['Civ'] != port_id or age_of(570) != 4:
        raise ValueError('Tech 570 大商站归属或时代校验失败：%r' % (t570,))
    e600_id = t570['EffectID']
    _unique_cmd(eff(d, e600_id), lambda c: c['Type'] == 2 and c['A'] == 1021 and c['B'] == 1, '大商站启用命令(Tech 570)')
    tasks_1021 = d.get('Tasks', {}).get('1021')
    if not isinstance(tasks_1021, list):
        raise ValueError('缺少单位 1021（大商站）任务投影')
    passive_tasks = [t for t in tasks_1021 if t.get('Action') == 151]
    if len(passive_tasks) != 4:
        raise ValueError('大商站 1021 期望 4 条 action 151 任务，实际 %d 条' % len(passive_tasks))
    port_res = d['Civs'][port_id]['Resources']
    feitoria_order = (('Food', 0), ('Wood', 1), ('Gold', 3), ('Stone', 2))
    feitoria_rates = {}
    feitoria_sources = []
    for res_name, res_out in feitoria_order:
        matched = [t for t in passive_tasks if t.get('ResOut') == res_out]
        if len(matched) != 1:
            raise ValueError('大商站 1021 资源 %s（ResOut=%d）期望唯一 1 条任务，实际 %d 条' % (res_name, res_out, len(matched)))
        task = matched[0]
        work_val = _require_pos_num(task.get('Value'), '大商站 %s Value' % res_name)
        res_mul = task.get('ResMul')
        if isinstance(res_mul, bool) or not isinstance(res_mul, int) or not (0 <= res_mul < len(port_res)):
            raise ValueError('大商站 %s ResMul 索引无效：%r' % (res_name, res_mul))
        civ_mul = _require_pos_num(port_res[res_mul], '大商站 %s 文明倍率 res:%d' % (res_name, res_mul))
        feitoria_rates[res_name] = round(work_val * civ_mul, 6)
        feitoria_sources.append({
            'resource': res_name,
            'resOut': res_out,
            'resMul': res_mul,
            'workValue': round(work_val, 6),
            'civMultiplier': round(civ_mul, 6),
        })
    pop_space = U[1021].get('PopSpace')
    if isinstance(pop_space, bool) or not isinstance(pop_space, (int, float)) or not math.isfinite(pop_space) or pop_space >= 0:
        raise ValueError('大商站 1021 PopSpace 无效：%r' % (pop_space,))
    feitoria_pop = _require_pos_int(abs(pop_space), '大商站 1021 人口占用')
    feitoria = {
        'civ': 'Portuguese',
        'building': 1021,
        'enableTech': 570,
        'enableEffectId': e600_id,
        'age': 4,
        'population': feitoria_pop,
        'ratesPerSecond': feitoria_rates,
        'taskSources': feitoria_sources,
    }

    # 2. 勃艮第葡萄园（754）：匹配 Type=1, A=236, B=-1, C=-1
    burg_id = dat_civ.get('Burgundians')
    if burg_id is None:
        raise ValueError('未找到勃艮第文明 ID')
    t754 = T[754]
    if t754['Civ'] != burg_id or age_of(754) != 3 or 82 not in [loc for loc, _ in t754['ResearchAt']]:
        raise ValueError('Tech 754 勃艮第葡萄园元数据校验失败：%r' % (t754,))
    e790_cmds = eff(d, t754['EffectID'])
    v_res236 = _require_pos_num(
        _unique_cmd(e790_cmds, lambda c: c['Type'] == 1 and c['A'] == 236 and c['B'] == -1 and c['C'] == -1, '葡萄园 res:236')['D'],
        '葡萄园 res:236',
    )
    v_fn = _require_pos_int(
        _unique_cmd(e790_cmds, lambda c: c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1, '葡萄园 effectFunction')['D'],
        '葡萄园 effectFunction',
    )
    vineyards = {
        'civ': 'Burgundians',
        'tech': 754,
        'effectId': t754['EffectID'],
        'age': 3,
        'researchBuilding': 82,
        'res236': round(v_res236, 6),
        'effectFunction': v_fn,
    }

    # 3. 越南纸币（629）及 3 档自动伐木联动科技（867/868/869）
    viet_id = dat_civ.get('Vietnamese')
    if viet_id is None:
        raise ValueError('未找到越南文明 ID')
    t629 = T[629]
    if t629['Civ'] != viet_id or age_of(629) != 4 or 82 not in [loc for loc, _ in t629['ResearchAt']]:
        raise ValueError('Tech 629 纸币元数据校验失败：%r' % (t629,))
    e669_cmds = eff(d, t629['EffectID'])
    pm_base = _require_pos_num(
        _unique_cmd(e669_cmds, lambda c: c['Type'] == 1 and c['A'] == 266 and c['B'] == -1 and c['C'] == -1, '纸币 res:266')['D'],
        '纸币 res:266',
    )
    pm_fn = _require_pos_int(
        _unique_cmd(e669_cmds, lambda c: c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1, '纸币 effectFunction')['D'],
        '纸币 effectFunction',
    )
    pm_auto = []
    for tid, tech in enumerate(T):
        if tech['Civ'] != viet_id or tech['ResearchLocation'] > 0 or 629 not in tech['RequiredTechs']:
            continue
        mul_cmds = [c for c in eff(d, tech['EffectID']) if c['Type'] == 6 and c['A'] == 266]
        if mul_cmds:
            pm_auto.append((tid, tech, mul_cmds))
    expected_lumber = (202, 203, 221)
    if len(pm_auto) != len(expected_lumber):
        raise ValueError('越南纸币伐木联动自动科技期望 3 项，实际 %d 项' % len(pm_auto))
    lumber_tiers = []
    for lumber_tid in expected_lumber:
        matched = [(tid, mul_cmds) for tid, tech, mul_cmds in pm_auto if lumber_tid in tech['RequiredTechs']]
        if len(matched) != 1:
            raise ValueError('纸币联动伐木科技 %d 期望唯一 1 项，实际 %d 项' % (lumber_tid, len(matched)))
        tid, mul_cmds = matched[0]
        if len(mul_cmds) != 1:
            raise ValueError('纸币联动科技 %d res:266 乘法命令期望 1 条，实际 %d 条' % (tid, len(mul_cmds)))
        lumber_tiers.append({
            'tech': tid,
            'requiresLumberTech': lumber_tid,
            'mul': round(_require_pos_num(mul_cmds[0]['D'], '纸币联动科技 %d mul' % tid), 6),
        })
    paper_money = {
        'civ': 'Vietnamese',
        'tech': 629,
        'effectId': t629['EffectID'],
        'age': 4,
        'researchBuilding': 82,
        'baseRes266': round(pm_base, 6),
        'effectFunction': pm_fn,
        'lumberTiers': lumber_tiers,
    }

    # 4. 格鲁吉亚强化教堂（1806）：经 Tech 930(Type=3 104->1806) + Tech 210(age_of=3) 推导；
    # Tech 934 / Effect 939 容忍 test_georgians197.py 的 Type=999 追加或合成篡改，严禁触碰 2275 或扩散亚美尼亚。
    geo_id = dat_civ.get('Georgians')
    if geo_id is None:
        raise ValueError('未找到格鲁吉亚文明 ID')
    t930 = T[930]
    if t930['Civ'] != geo_id:
        raise ValueError('Tech 930 强化教堂归属校验失败：%r' % (t930,))
    e941_id = t930['EffectID']
    _unique_cmd(eff(d, e941_id), lambda c: c['Type'] == 3 and c['A'] == 104 and c['B'] == 1806, '强化教堂升级命令(Tech 930)')
    t210 = T[210]
    _unique_cmd(eff(d, t210['EffectID']), lambda c: c['Type'] == 2 and c['A'] == 104 and c['B'] == 1, '修道院启用命令(Tech 210)')
    church_age = age_of(210)
    if church_age != 3:
        raise ValueError('修道院启用时代期望 3，实际 %r' % (church_age,))
    if not (0 <= 1806 < len(U) and U[1806]):
        raise ValueError('单位 1806（强化教堂）缺失')
    t934 = T[934]
    aura_eid = t934['EffectID']
    aura_matches = [c for c in eff(d, aura_eid) if c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1]
    aura_fn = None
    if len(aura_matches) == 1:
        dv = aura_matches[0]['D']
        if not isinstance(dv, bool) and isinstance(dv, (int, float)) and math.isfinite(dv) and dv > 0 and abs(dv - round(dv)) < 1e-6:
            aura_fn = int(round(dv))
    fortified_church = {
        'civ': civ_en.get(t934['Civ']),
        'building': 1806,
        'upgradeTech': 930,
        'upgradeEffectId': e941_id,
        'baseBuilding': 104,
        'baseEnableTech': 210,
        'age': church_age,
        'auraTech': 934,
        'auraEffectId': aura_eid,
        'effectFunction': aura_fn,
        'radiusTiles': 9,
        'workRateMultiplier': 1.1,
        'stacks': False,
        'appliesTo': 'landVillagers',
        'engineSemanticsNote': 'Tech 934 res:33=9 触发引擎 EffectFunction9；9 格范围、陆上村民工作率 ×1.10 且多座不叠加依据官方格鲁吉亚文明说明',
    }

    # 5. 瞿折罗磨坊驻扎牲畜（Tech 856）：容忍 test_gurjaras197.py 合成篡改；家畜储量直读 Gaia 594/705
    t856 = T[856]
    e871_id = t856['EffectID']
    e871_cmds = eff(d, e871_id)
    cap_cmds = [c for c in e871_cmds if c['Type'] == 0 and c['C'] == 2]
    mill_units = []
    cap_per_mill = None
    if cap_cmds:
        caps = {round(float(c['D']), 6) for c in cap_cmds if not isinstance(c['D'], bool) and isinstance(c['D'], (int, float)) and math.isfinite(c['D']) and c['D'] > 0}
        if len(caps) == 1 and len(cap_cmds) == sum(1 for c in cap_cmds if not isinstance(c['D'], bool) and isinstance(c['D'], (int, float)) and math.isfinite(c['D']) and c['D'] > 0):
            only_cap = next(iter(caps))
            if abs(only_cap - round(only_cap)) < 1e-6:
                mill_units = [c['A'] for c in cap_cmds]
                cap_per_mill = int(round(only_cap))
    res254_cmds = [c for c in e871_cmds if c['Type'] == 1 and c['A'] == 254 and c['B'] == 0 and c['C'] == -1]
    res254 = None
    if len(res254_cmds) == 1:
        dv = res254_cmds[0]['D']
        if not isinstance(dv, bool) and isinstance(dv, (int, float)) and math.isfinite(dv) and dv > 0:
            res254 = round(float(dv), 6)
    sheep_food = _require_pos_num(G[594]['Food'], 'Gaia 594 绵羊食物储量')
    cow_food = _require_pos_num(G[705]['Food'], 'Gaia 705 奶牛食物储量')
    gurjara_mill = {
        'civ': civ_en.get(t856['Civ']),
        'tech': 856,
        'effectId': e871_id,
        'age': age_of(856),
        'millUnits': mill_units,
        'capacityPerMill': cap_per_mill,
        'res254': res254,
        'formulaDivisor': 200,
        'globalDiminishing': True,
        'livestock': {
            'sheep': {'unit': 594, 'food': round(sheep_food, 6)},
            'cow': {'unit': 705, 'food': round(cow_food, 6)},
        },
    }

    # 6. 魏屯田（Tech 1061）：仅读 Tech 1061 / Effect 1061，绝不触碰 d['Tasks'] 或穆伊斯卡 2562/2564
    wei_id = dat_civ.get('Wei')
    if wei_id is None:
        raise ValueError('未找到魏文明 ID')
    t1061 = T[1061]
    if t1061['Civ'] != wei_id or age_of(1061) != 3 or 82 not in [loc for loc, _ in t1061['ResearchAt']]:
        raise ValueError('Tech 1061 屯田元数据校验失败：%r' % (t1061,))
    e1061_cmds = eff(d, t1061['EffectID'])
    t_res287 = _require_pos_num(
        _unique_cmd(e1061_cmds, lambda c: c['Type'] == 1 and c['A'] == 287 and c['B'] == -1 and c['C'] == -1, '屯田 res:287')['D'],
        '屯田 res:287',
    )
    t_fn = _require_pos_int(
        _unique_cmd(e1061_cmds, lambda c: c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1, '屯田 effectFunction')['D'],
        '屯田 effectFunction',
    )
    tuntian = {
        'civ': 'Wei',
        'tech': 1061,
        'effectId': t1061['EffectID'],
        'age': 3,
        'researchBuilding': 82,
        'res287': round(t_res287, 6),
        'effectFunction': t_fn,
        'periodSeconds': 100,
    }

    # 7. 契丹牧场（1889/1897/1890/1891/1892/1899/1900）：导出可核实原始元数据与储量阶梯（issue 2627），steadyRateClosed 恒为 False
    khi_id = dat_civ.get('Khitans')
    if khi_id is None:
        raise ValueError('未找到契丹文明 ID')
    t1008 = T[1008]
    if t1008['Civ'] != khi_id:
        raise ValueError('Tech 1008 牧场启用科技归属校验失败：%r' % (t1008,))
    _unique_cmd(eff(d, t1008['EffectID']), lambda c: c['Type'] == 2 and c['A'] == 1889 and c['B'] == 1, '牧场启用命令(Tech 1008)')
    for uid in (1889, 1897, 1890, 1891, 1892, 1899, 1900):
        if not (0 <= uid < len(U) and U[uid]):
            raise ValueError('契丹牧场相关单位 %d 缺失' % uid)
    for uid in (1889, 1897):
        if U[uid].get('OutlineSizeX') != 2.0 or U[uid].get('OutlineSizeY') != 2.0:
            raise ValueError('契丹牧场单位 %d 占地半宽非 2.0：%r' % (uid, (U[uid].get('OutlineSizeX'), U[uid].get('OutlineSizeY'))))
    if U[1890].get('Name') != 'Pasture Annex' or U[1890].get('Bld') != 1 or U[1890].get('OutlineSizeX') != 0.5 or U[1890].get('OutlineSizeY') != 0.5:
        raise ValueError('契丹牧场附属建筑 1890 校验失败：%r' % (U[1890],))
    footprint_tiles = _require_pos_int(U[1889]['OutlineSizeX'] * 2, '契丹牧场 1889 footprintTiles')
    if footprint_tiles != 4:
        raise ValueError('契丹牧场占地应为 4 格，实际 %d' % footprint_tiles)
    for uid in (1891, 1892):
        htasks = d.get('Tasks', {}).get(str(uid))
        if not isinstance(htasks, list):
            raise ValueError('缺少契丹牧工 %d 任务投影' % uid)
        has_pasture_gather = any(t.get('Action') == 5 and t.get('Unit') == 1897 for t in htasks)
        has_animals = all(any(t.get('Action') == 110 and t.get('Unit') == aid for t in htasks) for aid in (1899, 1900))
        if not (has_pasture_gather and has_animals):
            raise ValueError('契丹牧工 %d 缺少对牧场 1897(action 5) 或专用动物 1899/1900(action 110) 的任务' % uid)
    khi_res = d['Civs'][khi_id]['Resources']
    base_food = _require_pos_num(khi_res[288], '契丹资源 288 牧场基础储量')
    base_animals = _require_pos_int(khi_res[289], '契丹资源 289 牧场初始动物数')
    if base_food % base_animals != 0:
        raise ValueError('契丹牧场基础食物 %r 不能被初始动物数 %d 整除' % (base_food, base_animals))
    base_food_int = _require_pos_int(base_food, '契丹资源 288 牧场基础储量')
    food_per_animal = _require_pos_int(base_food_int / base_animals, '契丹牧场单只动物食物')
    upgrade_techs = [1014, 1013, 1012]
    expected_ages = [2, 3, 4]
    upgrade_steps = []
    age_food = [base_food_int]
    age_animals = [base_animals]
    for tid, exp_age in zip(upgrade_techs, expected_ages):
        t_row = T[tid]
        if t_row['Civ'] != khi_id:
            raise ValueError('契丹牧场升级科技 %d 归属校验失败：%r' % (tid, t_row))
        if age_of(tid) != exp_age:
            raise ValueError('契丹牧场升级科技 %d 时代校验失败：期望 %d 实际 %r' % (tid, exp_age, age_of(tid)))
        t_cmds = eff(d, t_row['EffectID'])
        add_food_cmd = _unique_cmd(t_cmds, lambda c: c['Type'] == 1 and c['A'] == 288 and c['B'] == 1 and c['C'] == 69, '牧场升级 %d res:288' % tid)
        add_anim_cmd = _unique_cmd(t_cmds, lambda c: c['Type'] == 1 and c['A'] == 289 and c['B'] == 1 and c['C'] == -1, '牧场升级 %d res:289' % tid)
        add_food = _require_pos_int(add_food_cmd['D'], '牧场升级 %d addFood' % tid)
        add_animals = _require_pos_int(add_anim_cmd['D'], '牧场升级 %d addAnimals' % tid)
        if add_food != add_animals * food_per_animal:
            raise ValueError('牧场升级 %d 增量不自洽：%d != %d * %d' % (tid, add_food, add_animals, food_per_animal))
        upgrade_steps.append({'tech': tid, 'age': exp_age, 'addFood': add_food, 'addAnimals': add_animals})
        age_food.append(age_food[-1] + add_food)
        age_animals.append(age_animals[-1] + add_animals)
    pasture_cost = cost(U[1889]['Cost'])
    if not pasture_cost or _require_pos_num(pasture_cost.get('Wood'), '契丹牧场 1889 木耗') <= 0:
        raise ValueError('契丹牧场 1889 造价为空或缺少正木耗')
    build_time = _require_pos_int(U[1889]['TrainTime'], '契丹牧场 1889 建造时间')
    # 固定 .dat 中 U[1897]['Garrison'] 为 0，单牧场最多 2 人同时工作来自官方牧场建筑说明
    garrison_cap = U[1897].get('Garrison') or 0
    max_workers = int(garrison_cap) if garrison_cap > 0 else 2
    def herder_rec(uid):
        u = U[uid]
        return {
            'unit': uid,
            'workRate': round(_require_pos_num(u['WorkRate'], '牧工 %d workRate' % uid), 4),
            'carry': _require_pos_int(u['Capacity'], '牧工 %d carry' % uid),
            'speed': round(_require_pos_num(u['Speed'], '牧工 %d speed' % uid), 4),
        }
    khitan_pasture = {
        'civ': 'Khitans',
        'building': 1889,
        'completedUnit': 1897,
        'annexBuilding': 1890,
        'footprintTiles': footprint_tiles,
        'enableTech': 1008,
        'cost': pasture_cost,
        'buildTime': build_time,
        'maxWorkers': max_workers,
        'baseFood': base_food_int,
        'baseAnimals': base_animals,
        'foodPerAnimal': food_per_animal,
        'ageFood': age_food,
        'ageAnimals': age_animals,
        'upgradeSteps': upgrade_steps,
        'herders': {'female': herder_rec(1891), 'male': herder_rec(1892)},
        'upgradeTechs': upgrade_techs,
        'steadyRateClosed': False,
    }

    # 8. 撒克逊资源点建成返食物与石料（Tech 1465 / Effect 1465 / Units[68, 562, 584]，issue 2636）
    sax_id = dat_civ.get('Saxons')
    if sax_id is None:
        raise ValueError('未找到撒克逊人文明 ID')
    t1465 = T[1465]
    if t1465['Civ'] != sax_id or t1465['ResearchLocation'] > 0 or age_of(1465) != 1:
        raise ValueError('Tech 1465 撒克逊资源点归属或时代校验失败：%r' % (t1465,))
    e1465_id = t1465['EffectID']
    e1465_cmds = eff(d, e1465_id)
    drop_buildings = (68, 562, 584)
    for bid in drop_buildings:
        f_cmd = _unique_cmd(
            e1465_cmds,
            lambda c, target=bid: c['Type'] == 4 and c['A'] == target and c['B'] == -1 and c['C'] == 27,
            '撒克逊资源点返食物(Tech 1465 -> %d)' % bid,
        )
        s_cmd = _unique_cmd(
            e1465_cmds,
            lambda c, target=bid: c['Type'] == 4 and c['A'] == target and c['B'] == -1 and c['C'] == 26,
            '撒克逊资源点返石料(Tech 1465 -> %d)' % bid,
        )
        if _require_pos_num(f_cmd.get('D'), 'Tech 1465 food %d' % bid) != 35 or _require_pos_num(s_cmd.get('D'), 'Tech 1465 stone %d' % bid) != 10:
            raise ValueError('Tech 1465 撒克逊资源点 %d 返还数值不符：%r / %r' % (bid, f_cmd, s_cmd))
        u_drop = U[bid]
        if cost(u_drop['Cost']) != {'Wood': 100} or u_drop['TrainTime'] != 35:
            raise ValueError('撒克逊资源点 %d 造价或建造时间不符：%r / %r' % (bid, u_drop['Cost'], u_drop['TrainTime']))
        storages = u_drop.get('ResourceStorages')
        if not isinstance(storages, list):
            raise ValueError('撒克逊资源点 %d 缺少 ResourceStorages：%r' % (bid, storages))
        by_type = {}
        for row in storages:
            if not isinstance(row, (list, tuple)) or len(row) < 3:
                raise ValueError('撒克逊资源点 %d ResourceStorages 条目非法：%r' % (bid, row))
            by_type[row[0]] = row[2]
        if by_type.get(0) != 8 or by_type.get(2) != 8:
            raise ValueError('撒克逊资源点 %d ResourceStorages flag!=8：%r' % (bid, storages))
    saxons_drop_off = {
        'age': 1,
        'buildTime': 35,
        'buildings': list(drop_buildings),
        'civ': 'Saxons',
        'cost': {'Wood': 100},
        'effectId': e1465_id,
        'grant': {'Food': 35, 'Stone': 10},
        'storageFlag': 8,
        'tech': 1465,
    }

    # 9. 撒克逊已控城镇中心/城堡徒步士兵折扣（Tech 1469/1497/1498，issue 2636）
    t1469 = T[1469]
    if t1469['Civ'] != sax_id or t1469['ResearchLocation'] > 0 or age_of(1469) != 1:
        raise ValueError('Tech 1469 撒克逊徒步士兵折扣归属或时代校验失败：%r' % (t1469,))
    e1469_id = t1469['EffectID']
    e1469_cmds = eff(d, e1469_id)
    count_buildings = (82, 109, 71, 141, 142)
    for target in count_buildings:
        _unique_cmd(
            e1469_cmds,
            lambda c, tgt=target: c['Type'] == 0 and c['A'] == tgt and c['B'] == -1 and c['C'] == 66 and c['D'] == 2716,
            '撒克逊折扣计数建筑(Tech 1469 -> %d)' % target,
        )
    for target in (890, 2718):
        _unique_cmd(
            e1469_cmds,
            lambda c, tgt=target: c['Type'] == 3 and c['A'] == tgt and c['B'] == 2717,
            '撒克逊折扣附属升级(Tech 1469 -> %d)' % target,
        )
    e1498_cmds = eff(d, T[1498]['EffectID'])
    _unique_cmd(e1498_cmds, lambda c: c['Type'] == 1 and c['A'] == 275 and c['B'] == 1 and c['D'] == 1, 'Tech 1498 counterRes +1')
    _unique_cmd(e1498_cmds, lambda c: c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1 and c['D'] == 38, 'Tech 1498 EffectFunction 38')
    e1497_cmds = eff(d, T[1497]['EffectID'])
    _unique_cmd(e1497_cmds, lambda c: c['Type'] == 1 and c['A'] == 275 and c['B'] == 1 and c['D'] == -1, 'Tech 1497 counterRes -1')
    _unique_cmd(e1497_cmds, lambda c: c['Type'] == 1 and c['A'] == 33 and c['B'] == 0 and c['C'] == -1 and c['D'] == 39, 'Tech 1497 EffectFunction 39')
    saxons_foot_discount = {
        'age': 1,
        'builtEffectFunction': 38,
        'builtTech': 1498,
        'civ': 'Saxons',
        'countBuildings': list(count_buildings),
        'counterRes': 275,
        'destroyedEffectFunction': 39,
        'destroyedTech': 1497,
        'effectId': e1469_id,
        'maxStacks': 4,
        'stacking': 'linear',
        'stepDiscount': 0.05,
        'targetClasses': [6, 0, 44],
        'tech': 1469,
    }

    return {
        'feitoria': feitoria,
        'vineyards': vineyards,
        'paperMoney': paper_money,
        'fortifiedChurch': fortified_church,
        'gurjaraMill': gurjara_mill,
        'tuntian': tuntian,
        'khitanPasture': khitan_pasture,
        'saxonsDropOff': saxons_drop_off,
        'saxonsFootDiscount': saxons_foot_discount,
    }


def build_building_pop(d, dat_civ, civ_en, blds=None):
    """从固定 .dat 确定性提取基础建筑人口上限与文明/团队自动人口增量，仅写入顶层 buildingPop。"""
    u_units = d['Civs'][1]['Units']
    techs = d['Techs']
    base_ids = (70, 82, 109, 1251, 1734, 2556)
    base = {}
    for bid in base_ids:
        if bid >= len(u_units) or u_units[bid] is None:
            raise ValueError('缺少建筑单位 %d 的 PopSpace 数据' % bid)
        base[str(bid)] = _require_pos_int(u_units[bid].get('PopSpace'), 'Units[%d].PopSpace' % bid)

    if blds is None:
        blds = json.loads((ROOT / 'data/game/buildings.json').read_text(encoding='utf-8'))
    catalog_bld_ids = {b['id'] for b in blds}
    for bid in sorted(catalog_bld_ids):
        if bid >= len(u_units) or u_units[bid] is None:
            raise ValueError('目录建筑 %d 在 .dat 中不存在' % bid)
        ps = u_units[bid].get('PopSpace') or 0
        if ps > 0 and bid not in base_ids:
            raise ValueError('检测到未登记正人口目录建筑 %d (PopSpace=%r)' % (bid, ps))

    inca_id = dat_civ.get('Incas')
    if inca_id is None:
        raise ValueError('未找到印加文明 ID')
    t495 = techs[495]
    reqs = [x for x in t495.get('RequiredTechs', []) if x >= 0]
    if t495['Civ'] != inca_id or t495['ResearchLocation'] > 0 or t495['EffectID'] < 0 or reqs:
        raise ValueError('Tech 495 印加房屋/聚落人口科技归属或前置校验失败：%r' % (t495,))
    e_id = t495['EffectID']
    e_cmds = eff(d, e_id)
    inca_buildings = {}
    for bid in (70, 2556):
        cmd = _unique_cmd(
            e_cmds,
            lambda c, target=bid: c['Type'] == 4 and c['A'] == target and c['B'] == -1 and c['C'] == 21,
            '印加人口加成(Tech 495 -> %d)' % bid,
        )
        inca_buildings[str(bid)] = _require_pos_int(cmd.get('D'), 'Tech 495 building %d D' % bid)

    tracked = {70, 2556}
    for tid, t in enumerate(techs):
        if t['Civ'] <= 0 or t['ResearchLocation'] > 0 or t['EffectID'] < 0 or '+ BL' in t['Name']:
            continue
        if tid == 495 and t['Civ'] == inca_id:
            continue
        for c in eff(d, t['EffectID']):
            if c.get('Type') in (0, 4, 5) and c.get('C') == 21 and c.get('A') in tracked:
                raise ValueError('检测到未登记的自动建筑人口科技 Tech %d (Civ %d, cmd=%r)' % (tid, t['Civ'], c))

    team = {}
    for cid, en in sorted(civ_en.items()):
        team_eid = d['Civs'][cid].get('TeamBonusID', -1)
        civ_team_pop = {}
        for c in eff(d, team_eid):
            if c.get('C') != 21:
                continue
            if c.get('Type') != 0 or c.get('B') != -1:
                raise ValueError('文明 %s 团队加成建筑人口命令类型/类别非法：%r' % (en, c))
            bid = c.get('A')
            if type(bid) is not int or bid < 0 or bid >= len(u_units) or u_units[bid] is None:
                raise ValueError('文明 %s 团队加成建筑人口目标非法：%r' % (en, c))
            base_pop = u_units[bid].get('PopSpace') or 0
            if base_pop != 0:
                raise ValueError('文明 %s 团队加成建筑 %d 基础人口非零(%r)，Set 命令不等价于增量：%r' % (en, bid, base_pop, c))
            bid_key = str(bid)
            if bid_key in civ_team_pop:
                raise ValueError('文明 %s 团队加成存在重复建筑人口目标 %d：%r' % (en, bid, c))
            civ_team_pop[bid_key] = _require_pos_int(c.get('D'), '%s TeamBonus building %d D' % (en, bid))
        if civ_team_pop:
            team[en] = civ_team_pop

    team_tech_specs = (
        (721, 'Slavs'),
        (1403, 'Tupi'),
    )
    registered_team_techs = {tid for tid, _ in team_tech_specs}
    for tid, expected_en in team_tech_specs:
        cid = dat_civ.get(expected_en)
        if cid is None:
            raise ValueError('未找到团队建筑人口文明 ID：%s' % expected_en)
        t = techs[tid]
        t_reqs = [x for x in t.get('RequiredTechs', []) if x >= 0]
        if tid == 721 and t['EffectID'] < 0 and t['Civ'] == cid and t['ResearchLocation'] <= 0 and not t_reqs:
            continue
        if t['Civ'] != cid or t['ResearchLocation'] > 0 or t['EffectID'] < 0 or t_reqs:
            raise ValueError('Tech %d (%s) 团队建筑人口科技归属或前置校验失败：%r' % (tid, expected_en, t))
        civ_team_pop = dict(team.get(expected_en, {}))
        seen_c21 = False
        for c in eff(d, t['EffectID']):
            if c.get('C') != 21:
                continue
            seen_c21 = True
            if c.get('Type') != 10:
                raise ValueError('Tech %d (%s) 团队建筑人口命令类型非法：%r' % (tid, expected_en, c))
            a, b_cls = c.get('A'), c.get('B')
            if type(a) is int and a >= 0 and b_cls == -1:
                targets = [a]
            elif a == -1 and type(b_cls) is int and b_cls >= 0:
                targets = sorted(i for i in catalog_bld_ids if u_units[i] is not None and u_units[i].get('Class') == b_cls)
                if not targets:
                    raise ValueError('Tech %d (%s) 类别 %d 与目录建筑交集为空：%r' % (tid, expected_en, b_cls, c))
            else:
                raise ValueError('Tech %d (%s) 团队建筑人口目标非法：%r' % (tid, expected_en, c))
            for bid in targets:
                if type(bid) is not int or bid < 0 or bid >= len(u_units) or u_units[bid] is None:
                    raise ValueError('Tech %d (%s) 建筑 ID 非法：%r' % (tid, expected_en, bid))
                raw_base = u_units[bid].get('PopSpace')
                base_pop = 0 if raw_base is None else raw_base
                if isinstance(base_pop, bool) or not isinstance(base_pop, (int, float)) or not math.isfinite(base_pop) or int(base_pop) != base_pop or base_pop < 0:
                    raise ValueError('Tech %d (%s) 建筑 %d 基础人口非法：%r' % (tid, expected_en, bid, raw_base))
                d_val = _require_pos_int(c.get('D'), 'Tech %d (%s) building %d D' % (tid, expected_en, bid))
                net = d_val - int(base_pop)
                if net <= 0:
                    raise ValueError('Tech %d (%s) 建筑 %d 设定人口 %d 不大于基础人口 %d' % (tid, expected_en, bid, d_val, int(base_pop)))
                bid_key = str(bid)
                if bid_key in civ_team_pop:
                    raise ValueError('Tech %d (%s) 存在重复建筑人口目标 %d：%r' % (tid, expected_en, bid, c))
                civ_team_pop[bid_key] = net
        if not seen_c21 or not civ_team_pop:
            raise ValueError('Tech %d (%s) 缺少 C=21 团队建筑人口命令' % (tid, expected_en))
        team[expected_en] = civ_team_pop

    for tid, t in enumerate(techs):
        if t['Civ'] <= 0 or t['ResearchLocation'] > 0 or t['EffectID'] < 0 or '+ BL' in t['Name']:
            continue
        if tid in registered_team_techs:
            continue
        for c in eff(d, t['EffectID']):
            if c.get('Type') in (10, 14, 15) and c.get('C') == 21:
                raise ValueError('检测到未登记的自动团队建筑人口科技 Tech %d (Civ %d, cmd=%r)' % (tid, t['Civ'], c))

    return {
        'base': base,
        'civAdd': {
            'Incas': {
                'tech': 495,
                'effectId': e_id,
                'buildings': inca_buildings,
            }
        },
        'team': team,
    }


def validate_building_pop(block):
    """CLI 与单测入口的严格 fail-closed 校验，绝不在 eco_build.main() 内部调用以兼容 #197 合成篡改测试。"""
    if not isinstance(block, dict) or set(block.keys()) != {'base', 'civAdd', 'team'}:
        raise ValueError('buildingPop 顶层键集合不符：%r' % (list(block.keys()) if isinstance(block, dict) else block,))
    base = block['base']
    expected_base = {'70', '82', '109', '1251', '1734', '2556'}
    if not isinstance(base, dict) or set(base.keys()) != expected_base:
        raise ValueError('buildingPop.base 键集合不符：%r' % (base,))
    for k, v in base.items():
        _require_pos_int(v, 'buildingPop.base.%s' % k)
    civ_add = block['civAdd']
    if not isinstance(civ_add, dict) or set(civ_add.keys()) != {'Incas'}:
        raise ValueError('buildingPop.civAdd 键集合不符：%r' % (civ_add,))
    inca = civ_add['Incas']
    if not isinstance(inca, dict) or inca.get('tech') != 495 or type(inca.get('effectId')) is not int or inca['effectId'] < 0:
        raise ValueError('buildingPop.civAdd.Incas 非法：%r' % (inca,))
    inca_b = inca.get('buildings')
    if not isinstance(inca_b, dict) or set(inca_b.keys()) != {'70', '2556'}:
        raise ValueError('buildingPop.civAdd.Incas.buildings 非法：%r' % (inca_b,))
    for k, v in inca_b.items():
        _require_pos_int(v, 'buildingPop.civAdd.Incas.buildings.%s' % k)
    team = block['team']
    expected_team = {
        'Dravidians': {'45', '47', '51', '133', '1189'},
        'Slavs': {'10', '12', '14', '20', '49', '86', '87', '101', '132', '150', '153', '498'},
        'Tupi': {'79', '82', '234', '235', '236', '1251', '1665'},
    }
    if not isinstance(team, dict) or set(team.keys()) != set(expected_team.keys()):
        raise ValueError('buildingPop.team 文明集合不符：%r' % (list(team.keys()) if isinstance(team, dict) else team,))
    for civ_name, exp_keys in expected_team.items():
        entries = team[civ_name]
        if not isinstance(entries, dict) or set(entries.keys()) != exp_keys:
            raise ValueError('buildingPop.team.%s 建筑键集合不符：%r' % (civ_name, entries))
        for k, v in entries.items():
            _require_pos_int(v, 'buildingPop.team.%s.%s' % (civ_name, k))


def validate_civ_supply(block):
    """CLI 与单测入口的严格 fail-closed 校验，绝不在 eco_build.main() 内部调用以兼容 #197 合成篡改测试。"""
    expected_keys = {
        'feitoria', 'vineyards', 'paperMoney', 'fortifiedChurch', 'gurjaraMill', 'tuntian', 'khitanPasture',
        'saxonsDropOff', 'saxonsFootDiscount',
    }
    if not isinstance(block, dict) or set(block.keys()) != expected_keys:
        raise ValueError('civSupply 顶层键集合不符：%r' % (list(block.keys()) if isinstance(block, dict) else block,))
    f = block['feitoria']
    if f.get('civ') != 'Portuguese' or f.get('building') != 1021 or f.get('enableTech') != 570 or f.get('age') != 4:
        raise ValueError('civSupply.feitoria 元数据非法：%r' % (f,))
    _require_pos_int(f.get('population'), 'civSupply.feitoria.population')
    rates = f.get('ratesPerSecond') or {}
    if set(rates.keys()) != {'Food', 'Wood', 'Gold', 'Stone'}:
        raise ValueError('civSupply.feitoria.ratesPerSecond 键不完整：%r' % (rates,))
    for k, v in rates.items():
        _require_pos_num(v, 'civSupply.feitoria.ratesPerSecond.%s' % k)
    v = block['vineyards']
    if v.get('civ') != 'Burgundians' or v.get('tech') != 754 or v.get('age') != 3 or v.get('effectFunction') != 14:
        raise ValueError('civSupply.vineyards 非法：%r' % (v,))
    _require_pos_num(v.get('res236'), 'civSupply.vineyards.res236')
    pm = block['paperMoney']
    if pm.get('civ') != 'Vietnamese' or pm.get('tech') != 629 or pm.get('age') != 4 or pm.get('effectFunction') != 15:
        raise ValueError('civSupply.paperMoney 非法：%r' % (pm,))
    _require_pos_num(pm.get('baseRes266'), 'civSupply.paperMoney.baseRes266')
    tiers = pm.get('lumberTiers') or []
    if [t.get('requiresLumberTech') for t in tiers] != [202, 203, 221]:
        raise ValueError('civSupply.paperMoney.lumberTiers 非法：%r' % (tiers,))
    for t in tiers:
        _require_pos_num(t.get('mul'), 'civSupply.paperMoney.lumberTiers.mul')
    fc = block['fortifiedChurch']
    if (
        fc.get('civ') != 'Georgians'
        or fc.get('building') != 1806
        or fc.get('upgradeTech') != 930
        or fc.get('baseBuilding') != 104
        or fc.get('baseEnableTech') != 210
        or fc.get('age') != 3
        or fc.get('auraTech') != 934
        or fc.get('effectFunction') != 9
        or fc.get('stacks') is not False
        or fc.get('appliesTo') != 'landVillagers'
    ):
        raise ValueError('civSupply.fortifiedChurch 非法：%r' % (fc,))
    _require_pos_num(fc.get('workRateMultiplier'), 'civSupply.fortifiedChurch.workRateMultiplier')
    gm = block['gurjaraMill']
    if (
        gm.get('civ') != 'Gurjaras'
        or gm.get('tech') != 856
        or gm.get('age') != 1
        or gm.get('millUnits') != [68, 129, 130, 131]
        or gm.get('capacityPerMill') != 10
        or gm.get('globalDiminishing') is not True
    ):
        raise ValueError('civSupply.gurjaraMill 非法：%r' % (gm,))
    _require_pos_num(gm.get('res254'), 'civSupply.gurjaraMill.res254')
    _require_pos_num(gm.get('formulaDivisor'), 'civSupply.gurjaraMill.formulaDivisor')
    for animal in ('sheep', 'cow'):
        _require_pos_num((gm.get('livestock') or {}).get(animal, {}).get('food'), 'civSupply.gurjaraMill.livestock.%s.food' % animal)
    tt = block['tuntian']
    if tt.get('civ') != 'Wei' or tt.get('tech') != 1061 or tt.get('age') != 3 or tt.get('effectFunction') != 4:
        raise ValueError('civSupply.tuntian 非法：%r' % (tt,))
    _require_pos_num(tt.get('res287'), 'civSupply.tuntian.res287')
    _require_pos_int(tt.get('periodSeconds'), 'civSupply.tuntian.periodSeconds')
    kp = block['khitanPasture']
    if (
        kp.get('civ') != 'Khitans'
        or kp.get('building') != 1889
        or kp.get('completedUnit') != 1897
        or kp.get('annexBuilding') != 1890
        or kp.get('footprintTiles') != 4
        or kp.get('maxWorkers') != 2
        or kp.get('steadyRateClosed') is not False
    ):
        raise ValueError('civSupply.khitanPasture 非法：%r' % (kp,))
    _require_pos_num((kp.get('cost') or {}).get('Wood'), 'civSupply.khitanPasture.cost.Wood')
    _require_pos_int(kp.get('buildTime'), 'civSupply.khitanPasture.buildTime')
    base_food = _require_pos_int(kp.get('baseFood'), 'civSupply.khitanPasture.baseFood')
    base_animals = _require_pos_int(kp.get('baseAnimals'), 'civSupply.khitanPasture.baseAnimals')
    food_per_animal = _require_pos_int(kp.get('foodPerAnimal'), 'civSupply.khitanPasture.foodPerAnimal')
    if base_food != base_animals * food_per_animal:
        raise ValueError('civSupply.khitanPasture 基础储量不自洽：%r' % (kp,))
    age_food = kp.get('ageFood')
    age_animals = kp.get('ageAnimals')
    if not isinstance(age_food, list) or len(age_food) != 4 or not isinstance(age_animals, list) or len(age_animals) != 4:
        raise ValueError('civSupply.khitanPasture ageFood/ageAnimals 长度必须为 4：%r' % (kp,))
    age_food_ints = [_require_pos_int(x, 'civSupply.khitanPasture.ageFood') for x in age_food]
    age_anim_ints = [_require_pos_int(x, 'civSupply.khitanPasture.ageAnimals') for x in age_animals]
    if age_food_ints[0] != base_food or age_anim_ints[0] != base_animals:
        raise ValueError('civSupply.khitanPasture 首项必须等于 baseFood/baseAnimals：%r' % (kp,))
    for idx in range(4):
        if age_food_ints[idx] != age_anim_ints[idx] * food_per_animal:
            raise ValueError('civSupply.khitanPasture 第 %d 时代食物与动物数不自洽：%r' % (idx, kp))
    steps = kp.get('upgradeSteps')
    if not isinstance(steps, list) or len(steps) != 3:
        raise ValueError('civSupply.khitanPasture upgradeSteps 长度必须为 3：%r' % (kp,))
    if [s.get('tech') for s in steps] != [1014, 1013, 1012] or [s.get('age') for s in steps] != [2, 3, 4]:
        raise ValueError('civSupply.khitanPasture upgradeSteps 科技/时代序列非法：%r' % (steps,))
    if kp.get('upgradeTechs') != [1014, 1013, 1012]:
        raise ValueError('civSupply.khitanPasture upgradeTechs 非法：%r' % (kp.get('upgradeTechs'),))
    acc_food, acc_anim = base_food, base_animals
    for idx, step in enumerate(steps, start=1):
        add_food = _require_pos_int(step.get('addFood'), 'civSupply.khitanPasture.upgradeSteps.addFood')
        add_anim = _require_pos_int(step.get('addAnimals'), 'civSupply.khitanPasture.upgradeSteps.addAnimals')
        if add_food != add_anim * food_per_animal:
            raise ValueError('civSupply.khitanPasture upgradeStep %d 增量不自洽：%r' % (idx, step))
        acc_food += add_food
        acc_anim += add_anim
        if age_food_ints[idx] != acc_food or age_anim_ints[idx] != acc_anim:
            raise ValueError('civSupply.khitanPasture upgradeStep %d 累积值与 ageFood/ageAnimals 不符：%r' % (idx, step))
    for sex in ('female', 'male'):
        h = (kp.get('herders') or {}).get(sex) or {}
        _require_pos_num(h.get('workRate'), 'civSupply.khitanPasture.herders.%s.workRate' % sex)
        _require_pos_int(h.get('carry'), 'civSupply.khitanPasture.herders.%s.carry' % sex)
        _require_pos_num(h.get('speed'), 'civSupply.khitanPasture.herders.%s.speed' % sex)
    sd = block['saxonsDropOff']
    if (
        sd.get('civ') != 'Saxons'
        or sd.get('tech') != 1465
        or sd.get('effectId') != 1465
        or sd.get('age') != 1
        or sd.get('buildings') != [68, 562, 584]
        or sd.get('cost') != {'Wood': 100}
        or sd.get('buildTime') != 35
        or sd.get('grant') != {'Food': 35, 'Stone': 10}
        or sd.get('storageFlag') != 8
    ):
        raise ValueError('civSupply.saxonsDropOff 非法：%r' % (sd,))
    sf = block['saxonsFootDiscount']
    if (
        sf.get('civ') != 'Saxons'
        or sf.get('tech') != 1469
        or sf.get('effectId') != 1469
        or sf.get('builtTech') != 1498
        or sf.get('destroyedTech') != 1497
        or sf.get('counterRes') != 275
        or sf.get('builtEffectFunction') != 38
        or sf.get('destroyedEffectFunction') != 39
        or sf.get('countBuildings') != [82, 109, 71, 141, 142]
        or sf.get('age') != 1
        or sf.get('stepDiscount') != 0.05
        or sf.get('maxStacks') != 4
        or sf.get('stacking') != 'linear'
        or sf.get('targetClasses') != [6, 0, 44]
    ):
        raise ValueError('civSupply.saxonsFootDiscount 非法：%r' % (sf,))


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


def unreachable_hidden_techs(techs):
    """基于 .dat 结构计算标准排位不可达的隐藏模式/起始时代科技及其依赖传播闭包。"""
    bad = {
        i for i, t in enumerate(techs)
        if t['ResearchLocation'] == -1 and (bool(t.get('Cost')) or (t.get('ResearchTime') or 0) > 0)
    }
    while True:
        added = set()
        for i, t in enumerate(techs):
            if i in bad:
                continue
            reqs = [x for x in t.get('RequiredTechs', []) if x >= 0]
            cnt = t.get('RequiredTechCount', 0)
            if reqs and cnt > 0 and any(x in bad for x in reqs) and len([x for x in reqs if x not in bad]) < cnt:
                added.add(i)
        if not added:
            break
        bad |= added
    return bad


def main():
    d = load(); U = d['Civs'][1]['Units']; T = d['Techs']
    units = json.load(open(ROOT / 'data/game/units.json')); techs = json.load(open(ROOT / 'data/game/techs.json'))
    blds = json.load(open(ROOT / 'data/game/buildings.json')); civs = json.load(open(ROOT / 'data/game/civs.json'))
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
    dat_civ = {c['Name']: k for k, c in enumerate(d['Civs'])}
    khi_id = dat_civ.get('Khitans')
    if khi_id is None:
        raise ValueError('未找到契丹文明 ID（导出 pastureAnimalsResource289 必需）')
    khi_res = d['Civs'][khi_id].get('Resources') or []
    out['resourceBaseline'] = {
        'farmFoodResource36': baseline(36), 'farmFoodDependencyResource69': baseline(69), 'fishTrapFoodResource88': baseline(88),
        'pastureFoodResource288': baseline(288),
        'pastureAnimalsResource289': _require_pos_int(khi_res[289] if len(khi_res) > 289 else None, '契丹资源 289'),
        'consistentNonGaiaCivs': len(regular),
        'consistent': {'36': len(resvals(36)) == 1, '69': len(resvals(69)) == 1, '88': len(resvals(88)) == 1, '288': len(resvals(288)) == 1},
    }
    def storage_evidence(uid):
        rows = []
        for c in regular[:2]:
            units = c.get('Units') or []
            if uid < len(units) and units[uid]:
                rows = units[uid].get('ResourceStorages') or []
                break
        return [{'unitId': uid, 'resourceType': x[0], 'amount': x[1], 'flag': x[2]} for x in rows]
    pasture_animals_ev = [storage_evidence(1899)[0], storage_evidence(1900)[0]]
    out['resourceStorageEvidence'] = {
        'farm': storage_evidence(50),
        'fishTrap': storage_evidence(199),
        'pasture': storage_evidence(1897),
        'pastureAnimals': pasture_animals_ev,
    }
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
    eco_tech_ids = {int(tid) for tid in out['ecoTechs']}
    # 文明经济效果
    unreachable = unreachable_hidden_techs(T)
    out['civEco'] = {}
    for c in civs:
        k = dat_civ.get(c['en'], dat_civ.get({v: kk for kk, v in CIV_DAT.items()}.get(c['en'])))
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
            if not (armenian_context or georgian_context or slavic_context or khmer_context or jurchen_context or chinese_context or mapuche_context or gurjara_context or poles_context or roman_context) and (t['Civ'] != k or t['ResearchLocation'] > 0 or t['EffectID'] < 0 or '+ BL' in t['Name'] or i in unreachable): continue
            ef = decode(eff(d, t['EffectID']), T)
            ef, bonus_free = split_tree_effects(ef, eco_tech_ids)
            if bonus_free:
                ef = [*ef, *({'kind': 'freeTech', 'techName': n} for n in bonus_free)]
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
                if c['en'] == 'Bengalis' and i in (847, 848, 849):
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
    out['civSupply'] = build_civ_supply(d, civ_en, dat_civ, age_of)
    out['buildingPop'] = build_building_pop(d, dat_civ, civ_en, blds)
    # 键序排序：与 units.json 的排序解耦，输出确定
    (ROOT / 'data/game/eco.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':'), sort_keys=True))

    real = [x for x in diffs if x[3] != '.dat 中不存在']
    report = {
        'generatedBy': 'scripts/eco_build.py', 'source': out['meta']['source'], 'patch': DAT['patch'],
        'compared': {'units': len(units), 'buildings': len(blds), 'techs': len(techs)},
        'differences': [{'kind': x[0], 'id': x[1], 'name': x[2], 'field': x[3], 'techtree': x[4], 'dat': x[5]} for x in real],
        'missingInDat': [{'kind': x[0], 'id': x[1], 'name': x[2]} for x in diffs if x[3] == '.dat 中不存在'],
    }
    (ROOT / REPORT).write_text(dumps_hybrid_json(report))
    (ROOT / REPORT_VIEW).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / REPORT_VIEW).write_text(report_view(out, report))
    print('eco.json units %d buildings %d techs %d ecoTechs %d civs %d；对账差异 %d' % (len(out['units']), len(out['buildings']), len(out['techs']), len(out['ecoTechs']), len(out['civEco']), len(real)))
    for x in real: print('  diff', x)
    return out


if __name__ == '__main__':
    built = main()
    validate_civ_supply(built['civSupply'])
    validate_building_pop(built['buildingPop'])
