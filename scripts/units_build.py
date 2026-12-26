import glob
import io
import json
import math
import os
import re
import sys
import urllib.request
from collections import Counter

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from attack_classes import ATTACK_CLASS_NAMES as CL  # noqa: E402
from catalog_description import clean_description  # noqa: E402
from projectile_scope import normalize_positive_ratio  # noqa: E402
from secondary_projectile import collect_extra_proj_unit_ids, derive_secondary_projectile  # noqa: E402
from unit_types import unit_type  # noqa: E402


def attack_pairs(records):
    """保留显式 0 攻击类别并按类别保序去重：非零优先，双非零抛 ValueError。"""
    out = []
    index_by_name = {}
    for record in records:
        name = CL.get(record['Class'], '类别%d' % record['Class'])
        amount = record['Amount']
        if name not in index_by_name:
            index_by_name[name] = len(out)
            out.append([name, amount])
            continue
        idx = index_by_name[name]
        prev = out[idx][1]
        if prev != 0 and amount != 0:
            raise ValueError(f'Duplicate non-zero attack class {name!r}: {prev}, {amount}')
        if prev == 0 and amount != 0:
            out[idx][1] = amount
    return out


def combat_stats(row):
    def pairs(records, accept):
        return [[CL.get(a['Class'], '类别%d' % a['Class']), a['Amount']] for a in records if accept(a)]

    stats = dict(
        hp=row['HP'],
        atk=row['Attack'],
        ma=row['MeleeArmor'],
        pa=row['PierceArmor'],
        rng=row['Range'],
        minr=row['MinRange'],
        spd=row['Speed'],
        los=row['LineOfSight'],
        rof=row['ReloadTime'],
        acc=row['AccuracyPercent'],
        blast=row['BlastWidth'],
        atks=attack_pairs(row['Attacks']),
        arms=pairs(row['Armours'], lambda a: a['Amount'] or a['Class'] in (3, 4)),
        armc=pairs(row['Armours'], lambda a: a['Class'] not in (3, 4)),
        cls=sorted(a['Class'] for a in row['Armours']),
    )
    for key, field, types in [
        ('attackDelaySeconds', 'AttackDelaySeconds', (int, float)),
        ('frameDelay', 'FrameDelay', (int,)),
        ('garrisonCapacity', 'GarrisonCapacity', (int,)),
    ]:
        value = row.get(field)
        if type(value) in types and 0 <= value < math.inf:
            stats[key] = value
    return stats


def derive_unmodeled_dat_fields(source_unit, dat_units):
    """#1367 / #1919：从固定 DAT 派生主投射物穿透、可选自定义穿透倍率、命中特效枚举与特殊战斗任务标记（fail-closed 直接键访问）。"""
    out = {}
    projectiles = source_unit['Projectiles']
    p1 = projectiles[0] if projectiles else -1
    if type(p1) is int and 0 <= p1 < len(dat_units) and dat_units[p1] is not None:
        proj = dat_units[p1]
        hit_mode = proj['ProjectileHitMode']
        if type(hit_mode) is not int:
            raise ValueError(f'Invalid ProjectileHitMode for projectile {p1}: {hit_mode!r}')
        vanish_mode = proj['ProjectileVanishMode']
        if type(vanish_mode) is not int:
            raise ValueError(f'Invalid ProjectileVanishMode for projectile {p1}: {vanish_mode!r}')
        smart_mode = proj['ProjectileSmartMode']
        if type(smart_mode) is not int:
            raise ValueError(f'Invalid ProjectileSmartMode for projectile {p1}: {smart_mode!r}')
        if hit_mode == 1 and vanish_mode > 0 and (vanish_mode & 1) != 0:
            out['projectilePassThrough'] = True
            if smart_mode > 0 and (smart_mode & 2) != 0:
                out['projectilePassThroughRatio'] = normalize_positive_ratio(
                    proj['FriendlyFireDamage'],
                    context=f'FriendlyFireDamage for projectile {p1}',
                )

    tasks = source_unit['CombatTasks']
    if not isinstance(tasks, list):
        raise ValueError(f'Invalid CombatTasks: {tasks!r}')

    hit_kinds = set()
    for task in tasks:
        action = task['action']
        attr = task['attr']
        v1 = task['v1']
        v2 = task['v2']
        if action == 157:
            attr_int = round(attr)
            if abs(attr - attr_int) < 1e-6 and v2 > 0 and v1 < 0:
                if attr_int == 109:
                    hit_kinds.add('dot')
                elif attr_int == 5:
                    hit_kinds.add('slow')
                elif attr_int == 10:
                    hit_kinds.add('attack-speed')
                else:
                    hit_kinds.add('unknown')
            else:
                hit_kinds.add('unknown')
        elif action == 160:
            if abs(attr - 9) < 1e-6 and v1 > 0 and v2 > 0:
                out['damagedTargetBonus'] = True
        elif action == 158:
            if v1 > 0 and v2 < 0:
                out['lowHpTransform'] = True

    if len(hit_kinds) == 1:
        only = next(iter(hit_kinds))
        if only != 'unknown':
            out['onHitEffect'] = only
    return out


def derive_on_hit_and_damaged_params(source_unit):
    """issue 2046：从固定 DAT CombatTasks 提取命中特效精确参数（onHitParams）与伤员增伤参数（damagedTargetParams）。"""
    tasks = source_unit['CombatTasks']
    if not isinstance(tasks, list):
        raise ValueError(f'Invalid CombatTasks: {tasks!r}')
    out = {}
    hit_params = []
    for task in tasks:
        action = task['action']
        attr = task['attr']
        v1 = task['v1']
        v2 = task['v2']
        if action == 157:
            attr_int = round(attr)
            if abs(attr - attr_int) < 1e-6 and v2 > 0 and v1 < 0:
                if attr_int == 109:
                    hit_params.append({'kind': 'dot', 'dps': _norm_dat_float(-v1 / 60.0), 'duration': _norm_dat_float(v2)})
                elif attr_int == 5:
                    hit_params.append({'kind': 'slow', 'speedMult': _norm_dat_float(1.0 + v1), 'duration': _norm_dat_float(v2)})
                elif attr_int == 10 and abs(task.get('range', 0.0)) < 1e-6:
                    hit_params.append({'kind': 'attack-speed', 'rofDelta': _norm_dat_float(v1), 'duration': _norm_dat_float(v2)})
                else:
                    hit_params.append(None)
            else:
                hit_params.append(None)
        elif action == 160:
            if abs(attr - 9) < 1e-6 and v1 > 0 and v2 > 0:
                out['damagedTargetParams'] = {
                    'attackStep': _norm_dat_float(v1),
                    'missingHpStep': _norm_dat_float(v2),
                }
    if len(hit_params) == 1 and hit_params[0] is not None:
        out['onHitParams'] = hit_params[0]
    return out


def derive_low_hp_transform_detail(unit_id, source_unit, dat_units):
    """issue 2046：从固定 DAT Task 158 双向阈值任务派生低血形态差值（fail-closed）。"""
    tasks = source_unit['CombatTasks']
    if not isinstance(tasks, list):
        raise ValueError(f'Invalid CombatTasks for unit {unit_id}: {tasks!r}')
    down_tasks = [t for t in tasks if t['action'] == 158 and t['v1'] > 0 and t['v2'] < 0]
    if not down_tasks:
        return None
    if len(down_tasks) != 1:
        raise ValueError(f'Multiple low-hp transform tasks for unit {unit_id}: {down_tasks!r}')
    task = down_tasks[0]
    target_id = int(round(task['v1']))
    threshold = _norm_dat_float(abs(task['v2']))
    if target_id < 0 or target_id >= len(dat_units) or dat_units[target_id] is None:
        raise ValueError(f'Missing low-hp transform target {target_id} for unit {unit_id}')
    target = dat_units[target_id]
    rev_ok = any(
        rt['action'] == 158
        and int(round(rt['v1'])) == unit_id
        and abs(rt['v2'] - abs(task['v2'])) < 1e-6
        for rt in target['CombatTasks']
    )
    if not rev_ok:
        raise ValueError(f'Missing symmetric reverse Task 158 on target {target_id} for unit {unit_id}')

    def _cls_amount(pairs, cls_id):
        for cid, amt in pairs:
            if cid == cls_id:
                return amt
        return 0

    return {
        'targetUid': target_id,
        'threshold': threshold,
        'meleeAttackDelta': _cls_amount(target['Attacks'], 4) - _cls_amount(source_unit['Attacks'], 4),
        'pierceArmorDelta': _cls_amount(target['Armours'], 3) - _cls_amount(source_unit['Armours'], 3),
        'meleeArmorDelta': _cls_amount(target['Armours'], 4) - _cls_amount(source_unit['Armours'], 4),
        'speedDelta': _norm_dat_float(target['Speed'] - source_unit['Speed']),
        'rofDelta': _norm_dat_float(target['Reload'] - source_unit['Reload']),
    }


def derive_death_heal_detail(source_unit, dat_units):
    """issue 2046：从固定 DAT BloodUnitID 血迹单位派生阵亡回血圈精确参数（fail-closed）。"""
    if not derive_death_heal_aura(source_unit, dat_units):
        return None
    blood_id = source_unit['BloodUnitID']
    blood = dat_units[blood_id]
    hp = blood['HP']
    regen = blood['RegenRate']
    if isinstance(hp, bool) or not isinstance(hp, (int, float)) or not math.isfinite(hp) or hp <= 0:
        raise ValueError(f'Invalid BloodUnit {blood_id} HP: {hp!r}')
    if isinstance(regen, bool) or not isinstance(regen, (int, float)) or not math.isfinite(regen) or regen >= 0:
        raise ValueError(f'Invalid BloodUnit {blood_id} RegenRate: {regen!r}')
    aura_tasks = [
        t for t in blood['AuraTasks']
        if abs(t['attr'] - 109) < 1e-6 and t['dip'] == 4 and t['v1'] > 0 and t['range'] > 0
    ]
    if not aura_tasks:
        raise ValueError(f'Missing heal AuraTasks on BloodUnit {blood_id}')
    sigs = {(_norm_dat_float(t['v1']), _norm_dat_float(t['v2']), _norm_dat_float(t['range'])) for t in aura_tasks}
    if len(sigs) != 1:
        raise ValueError(f'Inconsistent heal AuraTasks on BloodUnit {blood_id}: {sigs!r}')
    v1_norm, v2_norm, rng_norm = next(iter(sigs))
    target_units = sorted({t['unit'] for t in aura_tasks if type(t['unit']) is int and t['unit'] >= 0})
    if not target_units:
        raise ValueError(f'Empty targetUnits on BloodUnit {blood_id}')
    return {
        'range': rng_norm,
        'duration': _norm_dat_float(hp / (-regen / 60.0)),
        'healPerSec': _norm_dat_float(v1_norm / 60.0),
        'nonStacking': bool(v2_norm > 0),
        'targetUnits': target_units,
    }


_SHIP_DAT_CLASSES = frozenset((2, 20, 21, 22))


def _decode_c9_attack(d_val, context):
    if isinstance(d_val, bool) or not isinstance(d_val, (int, float)) or not math.isfinite(d_val) or d_val < 0 or abs(d_val - round(d_val)) >= 1e-6:
        raise ValueError(f'Invalid C=9 attack D={d_val!r} for {context}')
    d_int = int(round(d_val))
    cls_id = d_int // 256
    delta = d_int % 256
    if cls_id not in CL:
        raise ValueError(f'Unknown C=9 attack class {cls_id!r} for {context}')
    return cls_id, delta


def _parse_proj_attacks(proj, pid):
    order = []
    by_cls = {}
    for pair in proj['Attacks']:
        cls_id, amount = pair
        if cls_id not in CL:
            raise ValueError(f'Unknown attack class {cls_id!r} on charge projectile {pid}')
        if cls_id not in by_cls:
            order.append(cls_id)
            by_cls[cls_id] = amount
        else:
            prev = by_cls[cls_id]
            if prev != 0 and amount != 0:
                raise ValueError(f'Duplicate non-zero attack class {cls_id} on charge projectile {pid}')
            if prev == 0 and amount != 0:
                by_cls[cls_id] = amount
    return order, by_cls


def _apply_upgrade_c9(order, by_cls, cmds, pid, context):
    for c in cmds:
        if c['Type'] in (0, 4) and c['A'] == pid and c['C'] == 9:
            cls_id, delta = _decode_c9_attack(c['D'], context)
            if cls_id not in by_cls:
                order.append(cls_id)
                by_cls[cls_id] = delta
            elif c['Type'] == 4:
                by_cls[cls_id] += delta
            else:
                by_cls[cls_id] = delta


def derive_ranged_charge_projectile(unit_id, source_unit, dat_units, dat_effects, dat_techs, unit_upgrades, catalog_tech_ids=None):
    """issue 2046：从固定 DAT 零硬编码派生陆战充能远程弹丸元数据（含精锐升级合成与目录科技 C=9 增益）。"""
    if source_unit['Class'] in _SHIP_DAT_CLASSES:
        return None
    ct = source_unit['ChargeType']
    ctgt = source_unit['ChargeTarget']
    land_mask_ok = ctgt == 0 or (ctgt & 0xbf) != 0
    chg_pid = -1
    count = 1
    sec_pid = -1
    granted_by_tech_id = None

    if ct in (6, 7) and land_mask_ok:
        chg_pid = source_unit['ChargeProjectile']
        if type(chg_pid) is not int or chg_pid < 0 or chg_pid >= len(dat_units) or dat_units[chg_pid] is None:
            raise ValueError(f'Missing ChargeProjectile {chg_pid!r} for land ranged charge unit {unit_id}')
        mtp = source_unit.get('MaxTotalProjectiles', 0)
        count = int(mtp) if type(mtp) in (int, float) and mtp > 1 else 1
        p1 = (source_unit.get('Projectiles') or [-1, -1])[1]
        if type(p1) is int and p1 >= 0 and count > 1 and p1 != chg_pid:
            sec_pid = p1
    elif catalog_tech_ids and land_mask_ok:
        for tid in sorted(catalog_tech_ids):
            if tid < 0 or tid >= len(dat_techs):
                continue
            eid = dat_techs[tid]['EffectID']
            if eid < 0 or eid >= len(dat_effects):
                continue
            cmds = dat_effects[eid]['EffectCommands']
            has_ranged_ct = any(
                c['Type'] == 0 and c['A'] == unit_id and c['C'] == 62 and int(round(c['D'])) in (6, 7)
                for c in cmds
            )
            c125 = [c for c in cmds if c['Type'] == 0 and c['A'] == unit_id and c['C'] == 125 and c['D'] >= 0]
            if has_ranged_ct and c125:
                chg_pid = int(round(c125[-1]['D']))
                granted_by_tech_id = tid
                count = 1
                break
        if chg_pid < 0:
            return None
    else:
        return None

    if chg_pid >= len(dat_units) or dat_units[chg_pid] is None:
        raise ValueError(f'Invalid charge projectile {chg_pid} for unit {unit_id}')
    proj = dat_units[chg_pid]
    spd = proj['Speed']
    if isinstance(spd, bool) or not isinstance(spd, (int, float)) or not math.isfinite(spd) or spd <= 0:
        raise ValueError(f'Invalid Speed {spd!r} on charge projectile {chg_pid} for unit {unit_id}')
    disp = proj.get('AccuracyDispersion')
    disp_norm = _norm_dat_float(disp) if type(disp) in (int, float) and math.isfinite(disp) and disp >= 0 else 0

    order, by_cls = _parse_proj_attacks(proj, chg_pid)
    sec_order, sec_by_cls = ([], {})
    sec_proj = None
    if sec_pid >= 0:
        if sec_pid >= len(dat_units) or dat_units[sec_pid] is None:
            raise ValueError(f'Invalid secondary charge projectile {sec_pid} for unit {unit_id}')
        sec_proj = dat_units[sec_pid]
        sec_order, sec_by_cls = _parse_proj_attacks(sec_proj, sec_pid)

    # 精锐升级弹丸加成合成（如 982 精锐火矛、1074 精锐火焰弓）
    upgrade_tid = None
    g = (unit_upgrades or {}).get(str(unit_id))
    if g and isinstance(g.get('ID'), int):
        upgrade_tid = g['ID']
        if 0 <= upgrade_tid < len(dat_techs):
            up_eid = dat_techs[upgrade_tid]['EffectID']
            if 0 <= up_eid < len(dat_effects):
                up_cmds = dat_effects[up_eid]['EffectCommands']
                _apply_upgrade_c9(order, by_cls, up_cmds, chg_pid, f'unit {unit_id} upgrade {upgrade_tid} proj {chg_pid}')
                if sec_pid >= 0:
                    _apply_upgrade_c9(sec_order, sec_by_cls, up_cmds, sec_pid, f'unit {unit_id} upgrade {upgrade_tid} proj {sec_pid}')

    attacks = [[CL[cid], by_cls[cid]] for cid in order]
    smart_mode = proj.get('ProjectileSmartMode', 0)
    if type(smart_mode) is not int or smart_mode < 0:
        raise ValueError(f'Invalid ProjectileSmartMode {smart_mode!r} on charge projectile {chg_pid}')

    out = {
        'projId': chg_pid,
        'speed': _norm_dat_float(spd),
        'dispersion': disp_norm,
        'count': count,
        'attacks': attacks,
    }
    if smart_mode > 0:
        out['smartMode'] = smart_mode
    if not attacks or (smart_mode & 8) != 0:
        out['inheritsUnitAttack'] = True
    if (proj['CombatAbility'] & 1) != 0:
        out['rawIgnoreArmor'] = True

    slow_tasks = [
        t for t in proj['CombatTasks']
        if t['action'] == 157 and abs(t['attr'] - 5) < 1e-6 and t['v1'] < 0 and t['v2'] > 0
    ]
    if slow_tasks:
        st = slow_tasks[0]
        out['onHitSlow'] = {
            'speedMult': _norm_dat_float(1.0 + st['v1']),
            'duration': _norm_dat_float(st['v2']),
        }

    if sec_proj is not None:
        sec_spd = sec_proj['Speed']
        sec_disp = sec_proj.get('AccuracyDispersion')
        out['secondary'] = {
            'projId': sec_pid,
            'count': count - 1,
            'speed': _norm_dat_float(sec_spd),
            'dispersion': _norm_dat_float(sec_disp) if type(sec_disp) in (int, float) and math.isfinite(sec_disp) and sec_disp >= 0 else 0,
            'attacks': [[CL[cid], sec_by_cls[cid]] for cid in sec_order],
        }

    if catalog_tech_ids:
        tech_mods = []
        for tid in sorted(catalog_tech_ids):
            if tid == upgrade_tid or tid < 0 or tid >= len(dat_techs):
                continue
            eid = dat_techs[tid]['EffectID']
            if eid < 0 or eid >= len(dat_effects):
                continue
            cmds = dat_effects[eid]['EffectCommands']
            p_order, p_deltas = [], {}
            s_order, s_deltas = [], {}
            for c in cmds:
                if c['Type'] in (0, 4) and c['C'] == 9:
                    if c['A'] == chg_pid:
                        cid, delta = _decode_c9_attack(c['D'], f'tech {tid} proj {chg_pid}')
                        if cid not in p_deltas:
                            p_order.append(cid)
                            p_deltas[cid] = delta
                        else:
                            p_deltas[cid] += delta
                    elif sec_pid >= 0 and c['A'] == sec_pid:
                        cid, delta = _decode_c9_attack(c['D'], f'tech {tid} sec proj {sec_pid}')
                        if cid not in s_deltas:
                            s_order.append(cid)
                            s_deltas[cid] = delta
                        else:
                            s_deltas[cid] += delta
            if p_order:
                mod = {
                    'techId': tid,
                    'attacks': [[CL[cid], p_deltas[cid]] for cid in p_order],
                }
                if s_order:
                    if s_deltas != p_deltas:
                        raise ValueError(f'Tech {tid} modifies secondary charge proj {sec_pid} differently from primary {chg_pid}: {s_deltas!r} vs {p_deltas!r}')
                    mod['applyToSecondary'] = True
                tech_mods.append(mod)
            elif s_order:
                raise ValueError(f'Tech {tid} modifies secondary charge proj {sec_pid} without primary {chg_pid}')
        if tech_mods:
            out['techMods'] = tech_mods

    if granted_by_tech_id is not None:
        out['grantedByTechId'] = granted_by_tech_id
    return out


def derive_death_heal_aura(source_unit, dat_units):
    """#1403：从固定 DAT 派生阵亡回血光环标记（BloodUnitID 指向 CombatAbility & 32 实体，fail-closed）。"""
    blood_id = source_unit['BloodUnitID']
    if type(blood_id) is not int:
        raise ValueError(f'Invalid BloodUnitID: {blood_id!r}')
    if blood_id < 0:
        return False
    if blood_id >= len(dat_units) or dat_units[blood_id] is None:
        raise ValueError(f'Missing BloodUnitID target {blood_id} in dat_units')
    target_ca = dat_units[blood_id]['CombatAbility']
    if type(target_ca) is not int or target_ca < 0:
        raise ValueError(f'Invalid CombatAbility for BloodUnitID target {blood_id}: {target_ca!r}')
    return bool(target_ca & 32)


def derive_inherent_regen(source_unit):
    """#1446：从固定 DAT 派生单位固有每分钟生命回复速率（RegenRate，fail-closed；按 6 位小数规范化后再判正）。"""
    val = source_unit['RegenRate']
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val) or val < 0:
        raise ValueError(f'Invalid RegenRate: {val!r}')
    rounded = round(float(val), 6)
    norm = int(rounded) if rounded.is_integer() else rounded
    return norm if norm > 0 else None


def derive_charge_target(source_unit):
    """#1522：从固定 DAT 派生单位充能目标位掩码（ChargeTarget，fail-closed；非零整数含 -1 与正整数掩码均导出，不限 chargeType > 0）。"""
    val = source_unit['ChargeTarget']
    if type(val) is not int:
        raise ValueError(f'Invalid ChargeTarget: {val!r}')
    return val if val != 0 else None


def _norm_dat_float(val, digits=6):
    rounded = round(float(val), digits)
    return int(rounded) if rounded.is_integer() else rounded


def derive_population_space(source_unit, unit_id=None):
    """从固定 DAT resource_storages[type=4] 派生基础人口空间（负值转正，1 稀疏省略，fail-closed）。"""
    if not isinstance(source_unit, dict) or 'PopSpace' not in source_unit:
        raise ValueError(f'Missing PopSpace for unit {unit_id}: {source_unit!r}')
    val = source_unit['PopSpace']
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val) or val >= 0:
        raise ValueError(f'Invalid PopSpace for unit {unit_id}: {val!r}')
    pos = _norm_dat_float(-float(val))
    return None if abs(pos - 1.0) < 1e-6 else pos


def derive_train_limit(unit_id, source_unit, dat_effects, dat_techs):
    """从固定 DAT Type=0/C=126 命令派生同场训练上限，并与 hero_mode 最低位双向校验。"""
    if not isinstance(source_unit, dict) or 'HeroMode' not in source_unit:
        raise ValueError(f'Missing HeroMode for unit {unit_id}: {source_unit!r}')
    hero_mode = source_unit['HeroMode']
    if type(hero_mode) is not int or hero_mode < 0:
        raise ValueError(f'Invalid HeroMode for unit {unit_id}: {hero_mode!r}')
    if not isinstance(dat_effects, list) or not isinstance(dat_techs, list):
        raise ValueError('Invalid dat effects/techs input')

    effect_ids = []
    seen_effect_ids = set()
    for tech_index, tech in enumerate(dat_techs):
        if not isinstance(tech, dict) or 'EffectID' not in tech:
            raise ValueError(f'Missing EffectID for tech {tech_index}')
        effect_id = tech['EffectID']
        if type(effect_id) is not int:
            raise ValueError(f'Invalid EffectID for tech {tech_index}: {effect_id!r}')
        if 0 <= effect_id < len(dat_effects) and effect_id not in seen_effect_ids:
            seen_effect_ids.add(effect_id)
            effect_ids.append(effect_id)

    limits = []
    for effect_id in effect_ids:
        effect = dat_effects[effect_id]
        if not isinstance(effect, dict) or not isinstance(effect.get('EffectCommands'), list):
            raise ValueError(f'Invalid effect {effect_id}')
        for command in effect['EffectCommands']:
            if not isinstance(command, dict):
                raise ValueError(f'Invalid effect command in effect {effect_id}: {command!r}')
            if command.get('Type') == 0 and command.get('A') == unit_id and command.get('C') == 126:
                raw_limit = command.get('D')
                if (
                    isinstance(raw_limit, bool)
                    or not isinstance(raw_limit, (int, float))
                    or not math.isfinite(raw_limit)
                    or raw_limit <= 0
                    or abs(raw_limit - round(raw_limit)) >= 1e-6
                ):
                    raise ValueError(f'Invalid train limit D for unit {unit_id}: {raw_limit!r}')
                limits.append(int(round(raw_limit)))
    distinct = sorted(set(limits))
    if len(distinct) > 1:
        raise ValueError(f'Conflicting train limits for unit {unit_id}: {distinct!r}')
    hero_bit = (hero_mode & 1) != 0
    if distinct and not hero_bit:
        raise ValueError(f'Train limit without hero bit for unit {unit_id}: HeroMode={hero_mode!r}')
    if hero_bit and not distinct:
        raise ValueError(f'Hero bit without train limit for unit {unit_id}: HeroMode={hero_mode!r}')
    return distinct[0] if distinct else None


def derive_dat_class(source_unit, unit_id=None):
    """issue 2045：从固定 DAT 派生单位 Class（u.class_，fail-closed 非负整数）。"""
    if not isinstance(source_unit, dict) or 'Class' not in source_unit:
        raise ValueError(f'Missing Class for unit {unit_id}: {source_unit!r}')
    val = source_unit['Class']
    if type(val) is not int or val < 0:
        raise ValueError(f'Invalid Class for unit {unit_id}: {val!r}')
    return val


def derive_aura_tasks(source_unit, unit_id=None):
    """issue 2045：从固定 DAT 派生 Task 155 光环/编队任务（严守 (CombatAbility & 96) != 0 且 target_diplomacy == 1，按 (mode, attr, v1, v2, range) 聚合，排除 clf 拆分）。"""
    if not isinstance(source_unit, dict) or 'CombatAbility' not in source_unit or 'AuraTasks' not in source_unit:
        raise ValueError(f'Missing CombatAbility/AuraTasks for unit {unit_id}: {source_unit!r}')
    ca = source_unit['CombatAbility']
    if type(ca) is not int or ca < 0:
        raise ValueError(f'Invalid CombatAbility for unit {unit_id}: {ca!r}')
    tasks = source_unit['AuraTasks']
    if not isinstance(tasks, list):
        raise ValueError(f'Invalid AuraTasks for unit {unit_id}: {tasks!r}')
    if (ca & 96) == 0:
        return None
    mode = 'formation' if (ca & 64) != 0 else 'aura'
    groups = {}
    for task in tasks:
        if not isinstance(task, dict):
            raise ValueError(f'Invalid AuraTask entry for unit {unit_id}: {task!r}')
        for key in ('cls', 'unit', 'attr', 'v1', 'v2', 'range', 'dip'):
            if key not in task:
                raise ValueError(f'Missing {key!r} in AuraTask for unit {unit_id}: {task!r}')
        dip = task['dip']
        if type(dip) is not int:
            raise ValueError(f'Invalid AuraTask dip for unit {unit_id}: {task!r}')
        if dip != 1:
            continue
        cls_id, tgt_unit = task['cls'], task['unit']
        if type(cls_id) is not int or type(tgt_unit) is not int:
            raise ValueError(f'Invalid AuraTask target for unit {unit_id}: {task!r}')
        if cls_id < 0 and tgt_unit < 0:
            raise ValueError(f'AuraTask missing both class and unit target for unit {unit_id}: {task!r}')
        attr, v1, v2, rng = task['attr'], task['v1'], task['v2'], task['range']
        for label, num in (('attr', attr), ('v1', v1), ('v2', v2), ('range', rng)):
            if isinstance(num, bool) or not isinstance(num, (int, float)) or not math.isfinite(num):
                raise ValueError(f'Invalid AuraTask {label} for unit {unit_id}: {task!r}')
        attr_int = int(round(attr))
        if attr_int < 0 or abs(attr - attr_int) >= 1e-6:
            raise ValueError(f'Non-integer AuraTask attr for unit {unit_id}: {task!r}')
        if rng <= 0:
            raise ValueError(f'Non-positive AuraTask range for unit {unit_id}: {task!r}')
        v1_norm = _norm_dat_float(v1, 7)
        v2_norm = _norm_dat_float(v2, 6)
        rng_norm = _norm_dat_float(rng, 6)
        gkey = (mode, attr_int, v1_norm, v2_norm, rng_norm)
        bucket = groups.setdefault(gkey, {'units': set(), 'classes': set()})
        if tgt_unit >= 0:
            bucket['units'].add(tgt_unit)
        if cls_id >= 0:
            bucket['classes'].add(cls_id)
    if not groups:
        return None
    out = []
    for (g_mode, attr_int, v1_norm, v2_norm, rng_norm), bucket in sorted(groups.items()):
        rec = {'mode': g_mode, 'attr': attr_int, 'v1': v1_norm, 'v2': v2_norm, 'range': rng_norm}
        if bucket['units']:
            rec['targetUnits'] = sorted(bucket['units'])
        if bucket['classes']:
            rec['targetClasses'] = sorted(bucket['classes'])
        out.append(rec)
    return out


def derive_outline_radii(source_unit):
    """issue 2015：从固定 DAT 派生单位轮廓半径（OutlineSizeX/Y，fail-closed；规范化 6 位小数）。"""
    ox, oy = source_unit['OutlineSizeX'], source_unit['OutlineSizeY']
    for label, v in (('OutlineSizeX', ox), ('OutlineSizeY', oy)):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
            raise ValueError(f'Invalid {label}: {v!r}')
    nx, ny = _norm_dat_float(ox), _norm_dat_float(oy)
    if nx > 0 and ny > 0:
        return (nx, ny)
    return None


def derive_projectile_speed(source_unit, dat_units):
    """issue 2015：从固定 DAT 派生主投射物移速（Projectiles[0].Speed，无直接弹丸时单步追溯 Transform，fail-closed）。"""
    projectiles = source_unit['Projectiles']
    if not isinstance(projectiles, list):
        raise ValueError(f'Invalid Projectiles: {projectiles!r}')
    p0 = projectiles[0] if projectiles else -1
    if isinstance(p0, bool) or not isinstance(p0, int):
        raise ValueError(f'Invalid primary projectile id: {p0!r}')
    if p0 < 0:
        tr = source_unit.get('Transform', -1)
        if isinstance(tr, bool) or not isinstance(tr, int):
            raise ValueError(f'Invalid Transform unit id: {tr!r}')
        if tr >= 0:
            if tr >= len(dat_units) or dat_units[tr] is None:
                raise ValueError(f'Missing Transform target {tr} in dat_units')
            tr_projs = dat_units[tr]['Projectiles']
            if not isinstance(tr_projs, list):
                raise ValueError(f'Invalid Transform target {tr} Projectiles: {tr_projs!r}')
            p0 = tr_projs[0] if tr_projs else -1
            if isinstance(p0, bool) or not isinstance(p0, int):
                raise ValueError(f'Invalid Transform target {tr} primary projectile id: {p0!r}')
    if p0 < 0:
        return None
    if p0 >= len(dat_units) or dat_units[p0] is None:
        raise ValueError(f'Missing primary projectile {p0} in dat_units')
    spd = dat_units[p0]['Speed']
    if isinstance(spd, bool) or not isinstance(spd, (int, float)) or not math.isfinite(spd) or spd < 0:
        raise ValueError(f'Invalid Speed for projectile {p0}: {spd!r}')
    norm = _norm_dat_float(spd)
    return norm if norm > 0 else None


def enrich_form_dat_fields(form_dat, dat_units):
    """Issue 1456：复用主单位同口径的固定 DAT 派生逻辑，为 .form 子形态补齐 8 项属性字段。"""
    if not form_dat:
        return {}
    out = {}
    dispersion = form_dat.get('AccuracyDispersion')
    if type(dispersion) in (int, float) and 0 <= dispersion < math.inf:
        out['accuracyDispersion'] = dispersion
    radii = (form_dat.get('CollisionSizeX'), form_dat.get('CollisionSizeY'))
    if all(type(radius) in (int, float) and 0 < radius < math.inf for radius in radii):
        out['collisionRadiusX'], out['collisionRadiusY'] = radii
    outline = derive_outline_radii(form_dat)
    if outline is not None:
        out['outlineRadiusX'], out['outlineRadiusY'] = outline
    proj_spd = derive_projectile_speed(form_dat, dat_units)
    if proj_spd is not None:
        out['projectileSpeed'] = proj_spd
    for field in ('BlastDamage', 'BlastAttackLevel', 'FriendlyFireDamage'):
        if field in form_dat:
            out[field[0].lower() + field[1:]] = form_dat[field]
    tp = form_dat.get('TotalProjectiles', 0)
    sec = (form_dat.get('Projectiles') or [-1, -1])[1]
    if type(tp) in (int, float) and math.isfinite(tp) and tp > 1:
        sec_unit = dat_units[sec] if 0 <= sec < len(dat_units) else None
        has_sec_damage = sec >= 0 and sec_unit is not None and any(a[1] > 0 for a in (sec_unit.get('Attacks') or []))
        if sec < 0 or has_sec_damage:
            out['totalProjectiles'] = int(round(tp))
            if has_sec_damage:
                out['hasSecondaryProjectile'] = True
    unmodeled = derive_unmodeled_dat_fields(form_dat, dat_units)
    if unmodeled.get('projectilePassThrough'):
        out['projectilePassThrough'] = True
        if 'projectilePassThroughRatio' in unmodeled:
            out['projectilePassThroughRatio'] = unmodeled['projectilePassThroughRatio']
    return out


def resolve_building_train_time(source_unit, building_id, fallback_tt=None):
    """#1403：按目录主训练建筑匹配 .dat TrainAt 槽位时间；未命中槽位时回退 .dat TrainTime，仅当 .dat 缺有效值时回退 fallback_tt。"""
    train_at = source_unit.get('TrainAt') or []
    for slot in train_at:
        if isinstance(slot, list) and len(slot) >= 2 and slot[0] == building_id:
            t = slot[1]
            if type(t) in (int, float) and math.isfinite(t) and t > 0:
                return t
    dat_tt = source_unit.get('TrainTime')
    if type(dat_tt) in (int, float) and math.isfinite(dat_tt) and dat_tt > 0:
        return dat_tt
    return fallback_tt


def main():
    cache_dir = os.environ['AOE_CACHE'] + '/'
    with open(cache_dir + 'data.json', encoding='utf-8') as f:
        d = json.load(f)
    with open(cache_dir + 'en.json', encoding='utf-8') as f:
        e = json.load(f)
    with open(cache_dir + 'zh.json', encoding='utf-8') as f:
        z = json.load(f)
    U = d['data']['Unit']
    civn = {v['internal_name'].upper(): k for k, v in d['civs'].items()}
    civn['HINDUSTANIS'] = 'Hindustanis'

    BN = {}
    units = {}
    monk_buildings = {}
    for tree_path in sorted(glob.glob(cache_dir + 'trees/*.json')):
        civ = civn[os.path.basename(tree_path)[:-5]]
        with open(tree_path, encoding='utf-8') as f:
            t = json.load(f)
        for b in t['buildings']:
            BN[b['building_id']] = (re.sub(r'<br>\s*', '', z.get(str(b['name_string_id']), b['name'])), b['name'])
        for x in t['units_techs']:
            if x['use_type'] != 'Unit':
                continue
            i = x['node_id']
            u = U.get(str(i))
            if not u:
                continue
            if i not in units:
                hz = clean_description(z.get(str(u['LanguageNameId'] + 21000)), ('生产', '建造', '创建'))
                units[i] = dict(
                    id=i,
                    en=x['name'],
                    zh=re.sub(r'<br>\s*', '', z.get(str(x['name_string_id']), x['name'])),
                    type=unit_type(i, x['node_type']),
                    age=x['age_id'],
                    b=x['building_id'],
                    pic=x['picture_index'],
                    from_=x['link_id'] if x['link_node_type'] in ('Unit', 'UniqueUnit', 'RegionalUnit', 'UnitUpgrade') else None,
                    cost=u['Cost'],
                    tt=u['TrainTime'],
                    **combat_stats(u),
                    desc=hz,
                    civs=[],
                )
                # Keep catalog charge data separate from the non-trainable alternate form records.
                for field in ('ChargeType', 'ChargeEvent', 'MaxCharge', 'RechargeRate', 'RechargeDuration'):
                    if field in u:
                        units[i][field[0].lower() + field[1:]] = u[field]
            if civ == 'Bengalis' and i in (1759, 1761):
                key = str(x['help_string_id'] - 79000)
                if not e[key].strip() or not z[key].strip():
                    raise ValueError(f'Missing bilingual Ratha help for {i}: {key}')
                units[i]['desc'] = clean_description(z[key], ('生产', '建造', '创建'))
            if x['node_status'] != 'NotAvailable':
                if civ not in units[i]['civs']:
                    units[i]['civs'].append(civ)
                if i == 125:
                    monk_buildings[civ] = x['building_id']
    if monk_buildings:
        # #1230: pick the widest available same-ID training location. The DAT
        # first slot omits the Fortified Church substitution in two civs.
        counts = Counter(monk_buildings.values())
        units[125]['b'] = min(counts, key=lambda building: (-counts[building], building))
    UU = d['data']['unit_upgrades']
    # #38 双射程：aoe2techtree 只给对单位射程；对建筑射程差值取自固定 .dat（蓄力远程 ChargeType，Range − DisplayedRange）
    from dat_source import derive_train_count as _derive_train_count, load as _dat_load

    _DAT = _dat_load()
    _DU = _DAT['Civs'][1]['Units']
    _DE = _DAT['Effects']
    _EXTRA_PROJ_IDS = collect_extra_proj_unit_ids(_DE, _DU, units.keys())
    # #11 时代校正：aoe2techtree 的 age_id 对升级单位不可靠（长剑士/长戟兵/冠军剑士等低一个时代）。
    # 取 .dat 中该单位升级科技（unit_upgrades[id].ID）前置链里的最高时代科技：101 封建=2，102 城堡=3，103 帝王=4。
    _AGE_TECH = {101: 2, 102: 3, 103: 4}
    _DT = _DAT['Techs']
    _CATALOG_TECH_IDS = {int(k) for k in (d['data'].get('Tech') or {}).keys() if str(k).isdigit()}

    def techAge(t, seen=()):
        if t in _AGE_TECH:
            return _AGE_TECH[t]
        if t < 0 or t >= len(_DT) or t in seen:
            return 1
        return max([techAge(r, seen + (t,)) for r in _DT[t]['RequiredTechs'] if r >= 0] + [1])

    def rngBd(i):
        x = _DU[i] if i < len(_DU) else None
        if not x or not x.get('ChargeType') or not x.get('DisplayedRange'):
            return 0
        v = round(x['Range'] - x['DisplayedRange'], 2)
        return int(v) if float(v).is_integer() else v

    for u in units.values():
        dat_unit = _DU[u['id']] if u['id'] < len(_DU) else None
        displayed = dat_unit.get('DisplayedReloadTime') if dat_unit else None
        interval = u['rof']
        if (
            type(displayed) in (int, float)
            and math.isfinite(displayed)
            and type(interval) in (int, float)
            and math.isfinite(interval)
            and abs(interval - displayed) > 1e-5
        ):
            u['displayedReloadTime'] = displayed
        dispersion = dat_unit.get('AccuracyDispersion') if dat_unit else None
        if type(dispersion) in (int, float) and 0 <= dispersion < math.inf:
            u['accuracyDispersion'] = dispersion
        if dat_unit:
            radii = (dat_unit.get('CollisionSizeX'), dat_unit.get('CollisionSizeY'))
            if all(type(radius) in (int, float) and 0 < radius < math.inf for radius in radii):
                u['collisionRadiusX'], u['collisionRadiusY'] = radii
            outline = derive_outline_radii(dat_unit)
            if outline is not None:
                u['outlineRadiusX'], u['outlineRadiusY'] = outline
            proj_spd = derive_projectile_speed(dat_unit, _DU)
            if proj_spd is not None:
                u['projectileSpeed'] = proj_spd
        g = UU.get(str(u['id']))
        u['up'] = [g['Cost'], g['ResearchTime']] if g else None
        if g:
            a = techAge(g['ID'])
            if a > u['age']:
                print('age fix', u['id'], u['en'], u['age'], '->', a)
                u['age'] = a
            assert u['age'] >= a, (u['id'], u['en'], u['age'], a)  # 升级单位时代不得低于升级科技时代
        u['bz'] = BN.get(u['b'], ('?', '?'))[0]
        u['ben'] = BN.get(u['b'], ('?', '?'))[1]
        if u['from_'] not in units:
            u['from_'] = None
        source_unit = _DU[u['id']] if u['id'] < len(_DU) else None
        combat_ability = source_unit.get('CombatAbility') if source_unit else None
        if type(combat_ability) is not int or combat_ability < 0:
            raise ValueError(f"Missing or invalid CombatAbility for unit {u['id']}: {combat_ability!r}")
        u['combatAbility'] = combat_ability
        u['datClass'] = derive_dat_class(source_unit, u['id'])
        aura_tasks = derive_aura_tasks(source_unit, u['id'])
        if aura_tasks is not None:
            u['auraTasks'] = aura_tasks
        if source_unit:
            for field in ('BlastDamage', 'BlastAttackLevel', 'FriendlyFireDamage'):
                if field in source_unit:
                    u[field[0].lower() + field[1:]] = source_unit[field]
            tp = source_unit.get('TotalProjectiles', 0)
            mtp = source_unit.get('MaxTotalProjectiles', 0)
            sec = (source_unit.get('Projectiles') or [-1, -1])[1]
            if type(tp) in (int, float) and math.isfinite(tp) and tp > 1:
                sec_unit = _DU[sec] if 0 <= sec < len(_DU) else None
                has_sec_damage = sec >= 0 and sec_unit is not None and any(a[1] > 0 for a in (sec_unit.get('Attacks') or []))
                if sec < 0 or has_sec_damage:
                    u['totalProjectiles'] = int(round(tp))
                    if has_sec_damage:
                        u['hasSecondaryProjectile'] = True
            sec_proj = derive_secondary_projectile(
                u['id'], source_unit, _DU, _DE, _EXTRA_PROJ_IDS,
                has_secondary_projectile=bool(u.get('hasSecondaryProjectile')),
            )
            if sec_proj is not None:
                u['secondaryProjectile'] = sec_proj
            if (
                u.get('chargeType') in (6, 7)
                and type(mtp) in (int, float)
                and mtp > 1
                and not (type(tp) in (int, float) and tp > 1)
            ):
                u['chargeMultiProjectiles'] = True
            charge_target = derive_charge_target(source_unit)
            if charge_target is not None:
                u['chargeTarget'] = charge_target
            u.update(derive_unmodeled_dat_fields(source_unit, _DU))
            u.update(derive_on_hit_and_damaged_params(source_unit))
            low_hp_detail = derive_low_hp_transform_detail(u['id'], source_unit, _DU)
            if low_hp_detail is not None:
                u['lowHpTransformDetail'] = low_hp_detail
            if derive_death_heal_aura(source_unit, _DU):
                u['deathHealAura'] = True
            death_heal_detail = derive_death_heal_detail(source_unit, _DU)
            if death_heal_detail is not None:
                u['deathHealDetail'] = death_heal_detail
            rc_proj = derive_ranged_charge_projectile(
                u['id'], source_unit, _DU, _DE, _DT, UU, _CATALOG_TECH_IDS,
            )
            if rc_proj is not None:
                u['rangedChargeProjectile'] = rc_proj
            regen_rate = derive_inherent_regen(source_unit)
            if regen_rate is not None:
                u['regenRate'] = regen_rate
            u['tt'] = resolve_building_train_time(source_unit, u['b'], u['tt'])
            train_count = _derive_train_count(source_unit, u['id'])
            if train_count > 1:
                u['trainCount'] = train_count
            population_space = derive_population_space(source_unit, u['id'])
            if population_space is not None:
                u['populationSpace'] = population_space
            train_limit = derive_train_limit(u['id'], source_unit, _DE, _DT)
            if train_limit is not None:
                u['trainLimit'] = train_limit
        dd = rngBd(u['id'])
        if dd:  # 插在 rng 之后，保持字段顺序
            it = list(u.items())
            it.insert([k for k, _ in it].index('rng') + 1, ('rngBd', dd))
            u.clear()
            u.update(it)
    # Seven verified non-trainable forms have detail pages (including Castle and Krepost Konniks).
    for owner, target, kind, zh_suffix, en_suffix in [
        (1759, 1738, 'weapon', '近战', 'Melee'),
        (1761, 1740, 'weapon', '近战', 'Melee'),
        (1962, 1980, 'barrage', '掩护', 'Barrage'),
        (1225, 1252, 'dismount', '下马', 'Dismounted'),
        (1227, 1253, 'dismount', '下马', 'Dismounted'),
        (1254, 1252, 'dismount', '下马', 'Dismounted'),
        (1255, 1253, 'dismount', '下马', 'Dismounted'),
    ]:
        source, alternate = U[str(owner)], U[str(target)]
        if target in units:
            raise ValueError(f'Form {target} unexpectedly has a training node')
        if kind == 'dismount':
            valid = _DU[owner]['BloodUnitID'] == target
        else:
            valid = (
                source['Trait'] & 8
                and alternate['Trait'] & 8
                and source['TraitPiece'] == target
                and alternate['TraitPiece'] == owner
            )
        if not valid:
            raise ValueError(f'Form relation changed: {owner} to {target}')
        form_dat = _DU[target] if target < len(_DU) else None
        form_ca = form_dat.get('CombatAbility') if form_dat else None
        if type(form_ca) is not int or form_ca < 0:
            raise ValueError(f'Missing or invalid CombatAbility for form {target}: {form_ca!r}')
        entry = units[owner]
        entry['form'] = dict(
            id=target,
            kind=kind,
            en=f"{entry['en']} ({en_suffix})",
            zh=f"{entry['zh']}（{zh_suffix}）",
            **combat_stats(alternate),
            combatAbility=form_ca,
            datClass=derive_dat_class(form_dat, target),
            **enrich_form_dat_fields(form_dat, _DU),
        )

    # Only the Bengali elephant bonus (technology 846, effect 865) is in scope.
    from unit_conversion import add_conversion_data

    add_conversion_data(units, _DAT)

    # images
    os.makedirs('public/img/units', exist_ok=True)
    miss = []
    for u in units.values():
        p = f"public/img/units/{u['pic']}.webp"
        if os.path.exists(p):
            continue
        from PIL import Image

        try:
            raw = urllib.request.urlopen(
                f"https://raw.githubusercontent.com/SiegeEngineers/aoe2techtree/{os.environ.get('AOE_TT_REF', 'master')}/img/Unit/{u['pic']}.png"
            ).read()
            im = Image.open(io.BytesIO(raw)).convert('RGBA')
            im.thumbnail((64, 64))
            im.save(p, 'WEBP', quality=85)
        except Exception:
            miss.append(u['en'])
    L = sorted(units.values(), key=lambda u: (u['type'] != 'UniqueUnit', u['b'], u['age'], u['id']))
    with open('data/game/units.json', 'w', encoding='utf-8') as f:
        json.dump(L, f, ensure_ascii=False)
    print(len(L), 'unique', sum(u['type'] == 'UniqueUnit' for u in L), 'missing img', miss)


if __name__ == '__main__':
    main()
