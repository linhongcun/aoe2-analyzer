"""issue 2017：从固定 .dat 派生单位独立副弹丸（Projectiles[1]）速度与攻击表（fail-closed）。"""
import math

from attack_classes import ATTACK_CLASS_NAMES


def _norm_float(val):
    rounded = round(float(val), 6)
    return int(rounded) if rounded.is_integer() else rounded


def collect_extra_proj_unit_ids(dat_effects, dat_units, catalog_unit_ids):
    """直读已加载 _DAT['Effects'] 中 Type in (0, 4) && C == 107 && D > 0 推导受科技/文明赋予额外弹丸的目录单位 ID 集合。"""
    catalog_set = set(catalog_unit_ids)
    out = set()
    for eff in dat_effects:
        if not eff:
            continue
        for cmd in eff.get('EffectCommands') or ():
            if cmd.get('Type') in (0, 4) and cmd.get('C') == 107 and (cmd.get('D') or 0) > 0:
                a_id = cmd.get('A', -1)
                b_cls = cmd.get('B', -1)
                if type(a_id) is int and a_id >= 0:
                    if a_id in catalog_set:
                        out.add(a_id)
                elif type(b_cls) is int and b_cls >= 0:
                    for uid in catalog_set:
                        if 0 <= uid < len(dat_units) and dat_units[uid] is not None and dat_units[uid].get('Class') == b_cls:
                            out.add(uid)
    return out


def derive_secondary_projectile(uid, source_unit, dat_units, dat_effects, extra_proj_unit_ids, *, has_secondary_projectile=False):
    """从固定 .dat 派生单位独立副弹丸速度与攻击表；命中固有副弹丸但字段异常时 fail-closed 抛 ValueError。"""
    if not has_secondary_projectile and uid not in extra_proj_unit_ids:
        return None
    projectiles = source_unit['Projectiles']
    if not isinstance(projectiles, list) or len(projectiles) < 2:
        raise ValueError(f'Invalid Projectiles for unit {uid}: {projectiles!r}')
    p1 = projectiles[1]
    if isinstance(p1, bool) or not isinstance(p1, int):
        raise ValueError(f'Invalid secondary projectile id for unit {uid}: {p1!r}')
    if p1 < 0:
        if has_secondary_projectile:
            raise ValueError(f'Missing secondary projectile id for unit {uid} with hasSecondaryProjectile')
        return None
    if p1 >= len(dat_units) or dat_units[p1] is None:
        raise ValueError(f'Missing secondary projectile entity {p1} for unit {uid}')

    proj = dat_units[p1]
    bw = proj['BlastWidth']
    if isinstance(bw, bool) or not isinstance(bw, (int, float)) or not math.isfinite(bw) or bw < 0:
        raise ValueError(f'Invalid BlastWidth for secondary projectile {p1}: {bw!r}')
    hm = proj['ProjectileHitMode']
    if isinstance(hm, bool) or not isinstance(hm, int):
        raise ValueError(f'Invalid ProjectileHitMode for secondary projectile {p1}: {hm!r}')
    vm = proj['ProjectileVanishMode']
    if isinstance(vm, bool) or not isinstance(vm, int):
        raise ValueError(f'Invalid ProjectileVanishMode for secondary projectile {p1}: {vm!r}')
    if hm == 1 and vm not in (0, 1):
        raise ValueError(f'Unsupported ProjectileVanishMode {vm!r} for hit_mode=1 secondary projectile {p1}')
    if bw > 0 or hm not in (0, 1):
        return None
    pass_through = (hm == 1 and vm == 1)

    disp = proj.get('AccuracyDispersion', 0)
    if isinstance(disp, bool) or not isinstance(disp, (int, float)) or not math.isfinite(disp) or disp < 0:
        raise ValueError(f'Invalid AccuracyDispersion for secondary projectile {p1}: {disp!r}')
    acc_meta = {}
    if disp > 0:
        acc = proj['Accuracy']
        if isinstance(acc, bool) or not isinstance(acc, int) or acc < 0 or acc > 100:
            raise ValueError(f'Invalid Accuracy for secondary projectile {p1}: {acc!r}')
        acc_meta = {'acc': acc, 'disp': _norm_float(disp)}

    spd = proj['Speed']
    if isinstance(spd, bool) or not isinstance(spd, (int, float)) or not math.isfinite(spd) or spd <= 0:
        raise ValueError(f'Invalid Speed for secondary projectile {p1}: {spd!r}')
    norm_spd = _norm_float(spd)

    raw_atks = proj['Attacks']
    if not isinstance(raw_atks, list) or not raw_atks:
        raise ValueError(f'Empty or invalid Attacks for secondary projectile {p1}: {raw_atks!r}')

    atks_order = []
    atks_by_cls = {}
    for pair in raw_atks:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            raise ValueError(f'Invalid attack entry for secondary projectile {p1}: {pair!r}')
        cls_id, amount = pair
        if isinstance(cls_id, bool) or not isinstance(cls_id, int) or cls_id not in ATTACK_CLASS_NAMES:
            raise ValueError(f'Unknown attack class {cls_id!r} for secondary projectile {p1}')
        if isinstance(amount, bool) or not isinstance(amount, int):
            raise ValueError(f'Invalid attack amount {amount!r} for secondary projectile {p1}')
        if cls_id not in atks_by_cls:
            atks_order.append(cls_id)
            atks_by_cls[cls_id] = amount
        else:
            prev = atks_by_cls[cls_id]
            if prev != 0 and amount != 0:
                raise ValueError(f'Duplicate non-zero attack class {cls_id} on secondary projectile {p1}')
            if prev == 0 and amount != 0:
                atks_by_cls[cls_id] = amount

    # 扫描 dat_effects：同时含 Type==3 && B==uid 升级命令与 Type in (0, 4) && A==p1 && C==9 的副弹丸攻击加成（如 Effect 808 精锐胡斯派战车）
    for eff in dat_effects:
        if not eff:
            continue
        cmds = eff.get('EffectCommands') or ()
        if not any(c.get('Type') == 3 and c.get('B') == uid for c in cmds):
            continue
        for c in cmds:
            if c.get('Type') in (0, 4) and c.get('A') == p1 and c.get('C') == 9:
                d_val = c.get('D')
                if isinstance(d_val, bool) or not isinstance(d_val, (int, float)) or not math.isfinite(d_val) or d_val < 0 or abs(d_val - round(d_val)) >= 1e-6:
                    raise ValueError(f'Invalid upgrade attack D={d_val!r} for unit {uid} secondary projectile {p1}')
                d_int = int(round(d_val))
                cls_id = d_int // 256
                delta = d_int % 256
                if cls_id not in ATTACK_CLASS_NAMES:
                    raise ValueError(f'Unknown upgrade attack class {cls_id!r} for unit {uid} secondary projectile {p1}')
                if cls_id not in atks_by_cls:
                    atks_order.append(cls_id)
                    atks_by_cls[cls_id] = delta
                elif c['Type'] == 4:
                    atks_by_cls[cls_id] += delta
                else:
                    atks_by_cls[cls_id] = delta

    out = {
        'speed': norm_spd,
        'atks': [[ATTACK_CLASS_NAMES[cid], atks_by_cls[cid]] for cid in atks_order],
    }
    if pass_through:
        out['passThrough'] = True
    if acc_meta:
        out.update(acc_meta)
    return out
