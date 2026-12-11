"""从固定 .dat 原始效果命令推导弹丸引导/剧毒/直线穿透/追踪与弹速科技的作用单位集合与穿透倍率（#1328 / #1403 / #1446 / #1509 / #1919）。

供 scripts/army_research_build.py 与 scripts/effects_build.py 共享，保证三处入口
（科技模拟器、单位/混编 PK、阵容新增费用）使用完全同一套无硬编码推导逻辑。
"""
import math


def transform_closure(dat_units, catalog_ids=None):
    """基于双向 Transform 链接构造形态闭包；返回 {uid: set(形态 ID)}。"""
    transforms = {}
    for uid, unit in enumerate(dat_units):
        if unit is not None and unit['Transform'] >= 0:
            other = unit['Transform']
            transforms.setdefault(uid, set()).add(other)
            transforms.setdefault(other, set()).add(uid)

    def forms(uid):
        seen, todo = set(), [uid]
        while todo:
            current = todo.pop()
            if current in seen:
                continue
            seen.add(current)
            todo.extend(transforms.get(current, set()) - seen)
        return seen

    target_ids = (uid for uid, unit in enumerate(dat_units) if unit is not None) if catalog_ids is None else catalog_ids
    return {uid: forms(uid) for uid in target_ids}


def is_regular_cooldown_charge(dat_unit):
    """常规周期冷却蓄力谓词（与 src/features/units/components/UnitCharge.tsx:31-32 同源，零单位 ID 硬编码）。

    直接下标读取 ChargeEvent 与 RechargeRate，若解析缓存陈旧缺字段则 fail-closed 抛出 KeyError。
    """
    return dat_unit['ChargeEvent'] >= 0 and dat_unit['RechargeRate'] < 1000


def guided_projectile_ids(commands, attrs=(19,)):
    """从原始 EffectCommands 字典列表提取命中指定弹丸属性的弹丸单位 ID 集合。

    显式契约：commands 必须是原始 .dat EffectCommands 字典列表（如 d['Effects'][eid]['EffectCommands']），
    不得传入 effects_build.py 的 a_cmds() 五元组；若遇到非字典项或按类生效命令（A < 0），立即 fail-closed 报错。
    """
    attr_set = set(attrs)
    out = set()
    for c in commands:
        if not isinstance(c, dict):
            raise TypeError(f'guided_projectile_ids expects raw EffectCommands dict items, got {type(c).__name__}')
        if c['Type'] in (0, 4, 5) and c['C'] in attr_set:
            if c['A'] < 0:
                raise ValueError(f'guided_projectile_ids encountered class-scoped projectile command: {c!r}')
            out.add(c['A'])
    return out


def normalize_positive_ratio(raw, *, context='pass-through ratio'):
    """校验有限正数倍率并去除 float32 尾噪（6 位小数规范化，整数值存 int，非正/非有限/bool 抛 ValueError）。"""
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw):
        raise ValueError(f'Invalid {context}: {raw!r}')
    rounded = round(float(raw), 6)
    if rounded <= 0:
        raise ValueError(f'Non-positive {context}: {raw!r}')
    return int(rounded) if rounded.is_integer() else rounded


def _is_custom_pass_through_proj(proj, pid):
    """校验投射物是否具备自定义倍率直线穿透属性（HM=1、VM&1、SM&2、FF>0；字段异常 fail-closed）。"""
    hm = proj['ProjectileHitMode']
    if type(hm) is not int:
        raise ValueError(f'Invalid ProjectileHitMode for projectile {pid}: {hm!r}')
    vm = proj['ProjectileVanishMode']
    if type(vm) is not int:
        raise ValueError(f'Invalid ProjectileVanishMode for projectile {pid}: {vm!r}')
    sm = proj['ProjectileSmartMode']
    if type(sm) is not int:
        raise ValueError(f'Invalid ProjectileSmartMode for projectile {pid}: {sm!r}')
    ff = proj.get('FriendlyFireDamage', 0.0)
    if isinstance(ff, bool) or not isinstance(ff, (int, float)) or not math.isfinite(ff):
        raise ValueError(f'Invalid FriendlyFireDamage for projectile {pid}: {ff!r}')
    return hm == 1 and vm > 0 and (vm & 1) != 0 and sm > 0 and (sm & 2) != 0 and round(float(ff), 6) > 0


def pass_through_projectile_scope(commands, dat_units=None):
    """从原始 EffectCommands 字典列表提取科技赋予直线穿透的弹丸 ID 集合与唯一规范化倍率（Issue 1446 / Issue 1919 / Issue 2073）。

    显式契约（严格 fail-closed）：
    - commands 必须是原始 .dat EffectCommands 字典列表（遇非字典立即抛 TypeError）；
    - 先校验每条命令的 Type 与 C 均为严格 int（否则抛 ValueError）；
    - 当传入 dat_units 时，优先处理 Type=3（Upgrade Unit）投射物→投射物升级命令（位于 C 过滤之前）：
      - A/B 须为有效非负 int 且指向 dat_units 中存在的实体（越界/缺失/负值 fail-closed 抛 ValueError）；
      - 当源/目标均为 Type==60 投射物、目标满足自定义穿透（HM=1、VM&1、SM&2、FF>0）且源投射物原本不具备该属性时，
        收录源投射物 A 及规范化后的目标 FriendlyFireDamage 倍率；
    - 其余处理属性修改命令 Type in (0, 4, 5, 10, 14, 15) 且 C in (19, 67, 68, 119)：
      - 目标 A 必须为严格 int 且 A >= 0（拒收按类 A < 0，保留对目录外 1009 Type=5 A=-1 C=119 的 fail-closed 拦截）；
      - C=67（HitMode）：仅接受 Type=0 与有限整数值 D，按命令顺序覆写；
      - C=68（VanishMode）：仅接受 Type=0 与有限整数值 D，按命令顺序覆写；
      - C=19（SmartMode）：接受 Type in (0, 4) 与有限整数值 D（兼容 93 弹道学 / 573 火绳枪 Type=0 与 902/1379 Type=4），
        Type=0 置位、Type=4 累加，与 bit 0 追踪严格隔离；
      - C=119（PassThroughDamage / FriendlyFireDamage）：仅接受 Type=0 与有限非 bool 数值 D，按命令顺序覆写（允许 D=0.0 清除前序正值）；
    - 若同一科技命中多颗弹丸且规范化后的穿透倍率不一致，必须 fail-closed 抛 ValueError；
    - 返回 (matched_pids, ratio)；无命中弹丸时返回 (set(), None)。
    """
    hit_mode = {}
    vanish_mode = {}
    smart_mode = {}
    pass_dmg = {}
    upgraded = {}
    for c in commands:
        if not isinstance(c, dict):
            raise TypeError(f'pass_through_projectile_scope expects raw EffectCommands dict items, got {type(c).__name__}')
        t = c['Type']
        if type(t) is not int:
            raise ValueError(f'pass_through_projectile_scope encountered non-int command type {t!r}: {c!r}')
        attr = c['C']
        if type(attr) is not int:
            raise ValueError(f'pass_through_projectile_scope encountered non-int command attribute {attr!r}: {c!r}')
        if dat_units is not None and t == 3:
            a = c['A']
            b = c['B']
            if type(a) is not int or a < 0 or type(b) is not int or b < 0:
                raise ValueError(f'pass_through_projectile_scope encountered invalid Type=3 target: {c!r}')
            if a >= len(dat_units) or dat_units[a] is None or b >= len(dat_units) or dat_units[b] is None:
                raise ValueError(f'pass_through_projectile_scope encountered missing Type=3 entity ({a} -> {b}): {c!r}')
            src_proj = dat_units[a]
            dst_proj = dat_units[b]
            if src_proj['Type'] == 60 and dst_proj['Type'] == 60:
                if _is_custom_pass_through_proj(dst_proj, b) and not _is_custom_pass_through_proj(src_proj, a):
                    ratio = normalize_positive_ratio(
                        dst_proj['FriendlyFireDamage'],
                        context=f'Type=3 pass-through ratio for projectile {a}->{b}',
                    )
                    if a in upgraded and upgraded[a] != ratio:
                        raise ValueError(
                            f'pass_through_projectile_scope encountered conflicting Type=3 ratios for projectile {a}: {upgraded[a]!r} vs {ratio!r}'
                        )
                    upgraded[a] = ratio
            continue
        if attr not in (19, 67, 68, 119):
            continue
        if t not in (0, 4, 5, 10, 14, 15):
            continue
        if attr == 19:
            if t not in (0, 4):
                raise ValueError(f'pass_through_projectile_scope encountered unsupported C=19 command type {t!r}: {c!r}')
        elif t != 0:
            raise ValueError(f'pass_through_projectile_scope encountered unsupported command type {t!r}: {c!r}')
        a = c['A']
        if type(a) is not int or a < 0:
            raise ValueError(f'pass_through_projectile_scope encountered invalid/class-scoped projectile target: {c!r}')
        d = c['D']
        if isinstance(d, bool) or not isinstance(d, (int, float)) or not math.isfinite(d):
            raise ValueError(f'pass_through_projectile_scope encountered non-finite command value: {c!r}')
        if attr in (19, 67, 68):
            if abs(d - round(d)) >= 1e-6:
                raise ValueError(f'pass_through_projectile_scope encountered non-integer mode value for C={attr}: {c!r}')
            iv = int(round(d))
            if attr == 67:
                hit_mode[a] = iv
            elif attr == 68:
                vanish_mode[a] = iv
            else:
                smart_mode[a] = iv if t == 0 else smart_mode.get(a, 0) + iv
        else:
            pass_dmg[a] = float(d)

    matched = {}
    for pid, hm in hit_mode.items():
        vm = vanish_mode.get(pid, 0)
        sm = smart_mode.get(pid, 0)
        raw_ratio = pass_dmg.get(pid, 0.0)
        if hm == 1 and vm > 0 and (vm & 1) != 0 and sm > 0 and (sm & 2) != 0 and round(raw_ratio, 6) > 0:
            matched[pid] = normalize_positive_ratio(raw_ratio, context=f'C=119 pass-through ratio for projectile {pid}')
    for pid, ratio in upgraded.items():
        if pid in matched and matched[pid] != ratio:
            raise ValueError(
                f'pass_through_projectile_scope encountered conflicting C=119 and Type=3 ratios for projectile {pid}: {matched[pid]!r} vs {ratio!r}'
            )
        matched[pid] = ratio
    if not matched:
        return set(), None
    ratios = set(matched.values())
    if len(ratios) > 1:
        raise ValueError(f'pass_through_projectile_scope encountered inconsistent pass-through ratios across projectiles: {matched!r}')
    return set(matched.keys()), next(iter(ratios))


def _parse_guidance_commands(commands, dat_units):
    """内部 fail-closed 解析器：返回 (tracking_pids, speed_deltas_by_pid)。"""
    smart_mode = {}
    proj_speed = {}
    for c in commands:
        if not isinstance(c, dict):
            raise TypeError(f'guidance_projectile_scopes expects raw EffectCommands dict items, got {type(c).__name__}')
        t = c['Type']
        if type(t) is not int:
            raise ValueError(f'guidance_projectile_scopes encountered non-int command type {t!r}: {c!r}')
        attr = c['C']
        if type(attr) is not int:
            raise ValueError(f'guidance_projectile_scopes encountered non-int command attribute {attr!r}: {c!r}')
        if attr not in (19, 5):
            continue
        if t not in (0, 4, 5, 10, 14, 15):
            continue
        if attr == 19:
            if t not in (0, 4):
                raise ValueError(f'guidance_projectile_scopes encountered unsupported C=19 command type {t!r}: {c!r}')
            a = c['A']
            if type(a) is not int or a < 0:
                raise ValueError(f'guidance_projectile_scopes encountered invalid/class-scoped C=19 target: {c!r}')
            d = c['D']
            if isinstance(d, bool) or not isinstance(d, (int, float)) or not math.isfinite(d) or abs(d - round(d)) >= 1e-6:
                raise ValueError(f'guidance_projectile_scopes encountered invalid C=19 value: {c!r}')
            iv = int(round(d))
            if t == 0:
                smart_mode[a] = iv
            else:
                smart_mode[a] = smart_mode.get(a, 0) + iv
        else:
            a = c['A']
            if type(a) is not int:
                raise ValueError(f'guidance_projectile_scopes encountered non-int C=5 target A={a!r}: {c!r}')
            if a < 0:
                b = c['B']
                if type(b) is not int:
                    raise ValueError(f'guidance_projectile_scopes encountered non-int C=5 class B={b!r}: {c!r}')
                if b == 11:
                    raise ValueError(f'guidance_projectile_scopes encountered class-scoped projectile C=5 command: {c!r}')
                continue
            if a >= len(dat_units) or dat_units[a] is None:
                raise ValueError(f'guidance_projectile_scopes encountered missing unit {a} in C=5 command: {c!r}')
            du = dat_units[a]
            if du['Type'] != 60:
                continue
            if t not in (0, 4, 5):
                raise ValueError(f'guidance_projectile_scopes encountered unsupported projectile C=5 command type {t!r}: {c!r}')
            d = c['D']
            if isinstance(d, bool) or not isinstance(d, (int, float)) or not math.isfinite(d):
                raise ValueError(f'guidance_projectile_scopes encountered non-finite projectile C=5 value: {c!r}')
            base_spd = du['Speed']
            if isinstance(base_spd, bool) or not isinstance(base_spd, (int, float)) or not math.isfinite(base_spd):
                raise ValueError(f'guidance_projectile_scopes encountered invalid projectile base Speed for unit {a}: {base_spd!r}')
            cur = proj_speed.get(a, float(base_spd))
            if t == 0:
                proj_speed[a] = float(d)
            elif t == 4:
                proj_speed[a] = cur + float(d)
            else:
                proj_speed[a] = cur * float(d)
    tracking_pids = {pid for pid, val in smart_mode.items() if val > 0 and (val & 1) == 1}
    speed_deltas = {}
    for pid, spd in proj_speed.items():
        delta = spd - float(dat_units[pid]['Speed'])
        if delta > 1e-6:
            speed_deltas[pid] = normalize_positive_ratio(delta, context=f'projectile {pid} C=5 speed delta')
    return tracking_pids, speed_deltas


def guidance_projectile_scopes(commands, dat_units):
    """从原始 EffectCommands 提取投射物追踪（C=19 bit 0）与弹速提升（Type==60 投射物 C=5 净正增量）弹丸 ID 集合（#1509）。

    保持原 2 元组返回签名 (tracking_pids, speed_pids) 以兼容全部既有调用方。
    """
    tracking_pids, speed_deltas = _parse_guidance_commands(commands, dat_units)
    return tracking_pids, set(speed_deltas.keys())


def guidance_projectile_speed_deltas(commands, dat_units):
    """issue 2046：从原始 EffectCommands 提取 Type==60 投射物 C=5 净正弹速增量映射 {proj_id: norm_delta}（fail-closed）。"""
    _, speed_deltas = _parse_guidance_commands(commands, dat_units)
    return speed_deltas


def split_projectile_units(dat_units, forms_by_uid, catalog_units, guided_pids):
    """划分弹丸命中的全部目录单位与「仅常规冷却蓄力弹丸命中」子集。

    直接下标读取 Projectiles 与 ChargeProjectile，缺字段 fail-closed。
    返回升序去重后的 (all_ids, charge_only_ids)，且恒满足 charge_only_ids ⊆ all_ids。
    """
    all_ids = set()
    charge_only_ids = set()
    for item in catalog_units:
        uid = item['id'] if isinstance(item, dict) else item
        fs = forms_by_uid[uid]
        normal_hit = any(p in guided_pids for f in fs for p in dat_units[f]['Projectiles'] if p >= 0)
        hit_charge_forms = [
            f
            for f in fs
            if dat_units[f]['ChargeProjectile'] >= 0 and dat_units[f]['ChargeProjectile'] in guided_pids
        ]
        charge_hit = bool(hit_charge_forms)
        if normal_hit or charge_hit:
            all_ids.add(uid)
            if charge_hit and not normal_hit and all(is_regular_cooldown_charge(dat_units[f]) for f in hit_charge_forms):
                charge_only_ids.add(uid)
    return sorted(all_ids), sorted(charge_only_ids)
