# 建筑：aoe2techtree data.json（属性）+ 每文明 trees（可用性、生产/研究项目、说明 id、图标）+ 固定 .dat 物理与投射物 → data/game/buildings.json
import glob
import io
import json
import math
import os
import re
import sys
import urllib.request

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from attack_classes import ATTACK_CLASS_NAMES  # noqa: E402


def _norm_dat_float(val, label, digits=6):
    if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val):
        raise ValueError(f'Invalid {label}: {val!r}')
    rounded = round(float(val), digits)
    return int(rounded) if rounded.is_integer() else rounded


def _norm_non_negative_float(val, label, digits=6):
    norm = _norm_dat_float(val, label, digits=digits)
    if norm < 0:
        raise ValueError(f'Negative {label}: {val!r}')
    return norm


def _norm_positive_float(val, label, digits=6):
    norm = _norm_dat_float(val, label, digits=digits)
    if norm <= 0:
        raise ValueError(f'Non-positive {label}: {val!r}')
    return norm


def _projectile_attack_classes(raw_attacks, pid):
    if not isinstance(raw_attacks, list):
        raise ValueError(f'Invalid Attacks for secondary projectile {pid}: {raw_attacks!r}')
    order = []
    by_cls = {}
    for entry in raw_attacks:
        if not isinstance(entry, (list, tuple)) or len(entry) != 2:
            raise ValueError(f'Invalid attack row for secondary projectile {pid}: {entry!r}')
        class_id, amount = entry
        if type(class_id) is not int or class_id < 0:
            raise ValueError(f'Invalid attack classId {class_id!r} for secondary projectile {pid}')
        norm_amount = _norm_dat_float(amount, f'secondary projectile {pid} attack amount')
        if class_id not in by_cls:
            order.append(class_id)
            by_cls[class_id] = norm_amount
        else:
            prev = by_cls[class_id]
            if prev != 0 and norm_amount != 0:
                raise ValueError(f'Duplicate non-zero attack class {class_id} on secondary projectile {pid}: {prev}, {norm_amount}')
            if prev == 0 and norm_amount != 0:
                by_cls[class_id] = norm_amount
    rows = []
    for class_id in order:
        row = {'classId': class_id, 'amount': by_cls[class_id]}
        if class_id in ATTACK_CLASS_NAMES:
            row['label'] = ATTACK_CLASS_NAMES[class_id]
        rows.append(row)
    return rows


def derive_building_dat_fields(bid, dat_unit, dat_units):
    """Issue 2073：从固定 .dat 派生目录建筑 2D 碰撞/轮廓、精度/前摇、主副投射物与溅射基线（fail-closed，严禁 Transform 回溯与 atk/rng 过滤）。"""
    if not isinstance(dat_unit, dict):
        raise ValueError(f'Missing .dat entry for building {bid}: {dat_unit!r}')
    out = {}

    col_x = _norm_non_negative_float(dat_unit['CollisionSizeX'], f'building {bid} CollisionSizeX')
    col_y = _norm_non_negative_float(dat_unit['CollisionSizeY'], f'building {bid} CollisionSizeY')
    if (col_x > 0) != (col_y > 0):
        raise ValueError(f'Half-zero CollisionSize for building {bid}: ({col_x}, {col_y})')
    if col_x > 0 and col_y > 0:
        out['collisionRadiusX'] = col_x
        out['collisionRadiusY'] = col_y

    out_x = _norm_non_negative_float(dat_unit['OutlineSizeX'], f'building {bid} OutlineSizeX')
    out_y = _norm_non_negative_float(dat_unit['OutlineSizeY'], f'building {bid} OutlineSizeY')
    if (out_x > 0) != (out_y > 0):
        raise ValueError(f'Half-zero OutlineSize for building {bid}: ({out_x}, {out_y})')
    if out_x > 0 and out_y > 0:
        out['outlineRadiusX'] = out_x
        out['outlineRadiusY'] = out_y

    out['acc'] = _norm_non_negative_float(dat_unit['Accuracy'], f'building {bid} Accuracy')

    dispersion = dat_unit.get('AccuracyDispersion')
    if dispersion is not None:
        out['accuracyDispersion'] = _norm_non_negative_float(dispersion, f'building {bid} AccuracyDispersion')

    delay = dat_unit.get('AttackDelaySeconds')
    frame_delay = dat_unit.get('FrameDelay', 0)
    if delay is None:
        if type(frame_delay) is int and frame_delay > 0:
            raise ValueError(f'Missing AttackDelaySeconds for building {bid} with FrameDelay={frame_delay}')
    else:
        out['attackDelaySeconds'] = _norm_non_negative_float(delay, f'building {bid} AttackDelaySeconds')

    projectiles = dat_unit['Projectiles']
    if not isinstance(projectiles, list) or len(projectiles) < 2:
        raise ValueError(f'Invalid Projectiles for building {bid}: {projectiles!r}')
    p0, p1 = projectiles[0], projectiles[1]
    if type(p0) is not int:
        raise ValueError(f'Invalid primary projectile id for building {bid}: {p0!r}')
    if type(p1) is not int:
        raise ValueError(f'Invalid secondary projectile id for building {bid}: {p1!r}')

    if p0 >= 0:
        if p0 >= len(dat_units) or dat_units[p0] is None:
            raise ValueError(f'Missing primary projectile {p0} for building {bid}')
        p0_speed = _norm_positive_float(dat_units[p0]['Speed'], f'building {bid} primary projectile {p0} Speed')
        out['projectileId'] = p0
        out['projectileSpeed'] = p0_speed

    if p1 >= 0:
        if p1 >= len(dat_units) or dat_units[p1] is None:
            raise ValueError(f'Missing secondary projectile {p1} for building {bid}')
        sec_proj = dat_units[p1]
        sec_atks = _projectile_attack_classes(sec_proj['Attacks'], p1)
        if sec_atks:
            p1_speed = _norm_positive_float(sec_proj['Speed'], f'building {bid} secondary projectile {p1} Speed')
            out['secondaryProjectile'] = {
                'id': p1,
                'speed': p1_speed,
                'atks': sec_atks,
            }

    if 'BlastDamage' in dat_unit:
        out['blastDamage'] = _norm_dat_float(dat_unit['BlastDamage'], f'building {bid} BlastDamage')
    if 'BlastAttackLevel' in dat_unit:
        bal = dat_unit['BlastAttackLevel']
        if type(bal) is not int or bal < 0:
            raise ValueError(f'Invalid BlastAttackLevel for building {bid}: {bal!r}')
        out['blastAttackLevel'] = bal

    return out


def attack_classes(attacks):
    rows = []
    for entry in attacks:
        class_id = entry['Class']
        row = {'classId': class_id, 'amount': entry['Amount']}
        if class_id in ATTACK_CLASS_NAMES:
            row['label'] = ATTACK_CLASS_NAMES[class_id]
        rows.append(row)
    return rows


def armour_classes(armours):
    if not isinstance(armours, list):
        raise ValueError('building Armours must be an array')
    rows = []
    seen = set()
    for entry in armours:
        if not isinstance(entry, dict):
            raise ValueError('building Armours rows must be objects')
        class_id = entry.get('Class')
        amount = entry.get('Amount')
        if type(class_id) is not int or class_id < 0:
            raise ValueError('building Armours Class must be a non-negative integer')
        if class_id in seen:
            raise ValueError('building Armours Class IDs must be unique')
        if type(amount) not in (int, float) or not math.isfinite(amount):
            raise ValueError('building Armours Amount must be finite')
        seen.add(class_id)
        row = {'classId': class_id, 'amount': amount}
        if class_id in ATTACK_CLASS_NAMES:
            row['label'] = ATTACK_CLASS_NAMES[class_id]
        rows.append(row)
    return rows


def legacy_base_armour(armours):
    if armours is None:
        return 0
    return next((row['amount'] for row in armours if row['classId'] == 11), 0)


def clean(s):
    s = re.sub(r'<[^>]+>', '', re.sub(r'<br>\s*', '\n', s)).split('‹DEFAULT›')[0].strip()
    ls = [x.strip() for x in s.split('\n') if x.strip()]
    if ls and ('‹cost›' in ls[0]):
        ls = ls[1:]  # 去掉“建造 X（费用）”首行
    return '\n'.join(ls).replace('‹hp›', '').strip()


def main():
    T = os.environ['AOE_CACHE'] + '/'
    d = json.load(open(T + 'data.json', encoding='utf-8'))
    e = json.load(open(T + 'en.json', encoding='utf-8'))
    z = json.load(open(T + 'zh.json', encoding='utf-8'))
    civn = {v['internal_name'].upper(): k for k, v in d['civs'].items()}
    civn['HINDUSTANIS'] = 'Hindustanis'
    DB = d['data']['Building']

    info = {}
    for f in sorted(glob.glob(T + 'trees/*.json')):
        civ = civn[os.path.basename(f)[:-5]]
        t = json.load(open(f, encoding='utf-8'))
        M = {x['id']: x for x in t['units_techs']}
        ents = [(b, True) for b in t['buildings']] + [(x, False) for x in t['units_techs'] if x.get('use_type') == 'Building']
        for b, hasgrid in ents:
            bid = b['node_id']
            if str(bid) not in DB:
                continue
            o = info.setdefault(
                bid,
                dict(
                    en=b['name'],
                    nid=b['name_string_id'],
                    hid=b['help_string_id'],
                    pic=b['picture_index'],
                    age=b['age_id'],
                    civs=set(),
                    u=set(),
                    t=set(),
                ),
            )
            if b['node_status'] != 'NotAvailable':
                o['civs'].add(civ)
            if hasgrid and b['grid']:
                for row in b['grid']:
                    for k in row:
                        if not (k and k in M):
                            continue
                        cell = M[k]
                        use_type = cell.get('use_type')
                        if use_type == 'Unit':
                            o['u'].add(cell['node_id'])
                        elif use_type == 'Tech':
                            o['t'].add(cell['node_id'])
                        elif use_type == 'Building':
                            continue
                        else:
                            raise ValueError(f'unknown grid cell use_type {use_type!r} for {k} in {civ} building {bid}')

    info.pop(621, None)  # 城堡时代城镇中心变体，与 109 合并
    farm_source = {civ for civ, v in d['civs'].items() if 50 in v['Building']}
    farm_tree = info.get(50, {}).get('civs', set())
    if farm_tree != farm_source:
        raise ValueError(
            'farm availability mismatch: tree-only=%s source-only=%s'
            % (sorted(farm_tree - farm_source), sorted(farm_source - farm_tree))
        )

    L = []
    for bid, o in info.items():
        s = DB[str(bid)]
        armours = armour_classes(s['Armours']) if 'Armours' in s else None
        L.append(
            dict(
                id=bid,
                en=o['en'],
                zh=re.sub(r'<br>\s*', '', z.get(str(o['nid']), o['en'])),
                age=o['age'],
                pic=o['pic'],
                cost=s['Cost'],
                hp=s['HP'],
                ma=s['MeleeArmor'],
                pa=s['PierceArmor'],
                barm=legacy_base_armour(armours),
                bt=s['TrainTime'],
                gar=s['GarrisonCapacity'],
                atk=s['Attack'],
                rng=s['Range'],
                minr=s['MinRange'],
                rof=s['ReloadTime'],
                los=s['LineOfSight'],
                pop=(lambda m: int(m.group(1)) if m else 0)(re.search(r'[Pp]rovides\s+\+?(\d+)\s+population', e.get(str(o['hid'] - 79000), ''))),
                desc=clean(z.get(str(o['hid'] - 79000), '')),
                descEn=clean(e.get(str(o['hid'] - 79000), '')),
                civs=sorted(o['civs']),
                units=sorted(o['u']),
                techs=sorted(o['t']),
            )
        )
        if armours is not None:
            L[-1]['armours'] = armours
        if s.get('Attacks') is not None:
            L[-1]['atks'] = attack_classes(s['Attacks'])

    # P2-3: 延迟到农田双向、护甲与 grid use_type 校验全部通过后再加载固定 .dat
    from dat_source import load as load_dat

    dat_units = load_dat()['Civs'][1]['Units']
    for item in L:
        bid = item['id']
        dat_unit = dat_units[bid] if 0 <= bid < len(dat_units) else None
        item.update(derive_building_dat_fields(bid, dat_unit, dat_units))

    L.sort(key=lambda x: (x['age'], x['id']))
    json.dump(L, open('data/game/buildings.json', 'w', encoding='utf-8'), ensure_ascii=False)
    os.makedirs('public/img/buildings', exist_ok=True)
    from PIL import Image

    for b in L:
        p = f"public/img/buildings/{b['pic']}.webp"
        if not os.path.exists(p):
            im = Image.open(
                io.BytesIO(
                    urllib.request.urlopen(
                        f"https://raw.githubusercontent.com/SiegeEngineers/aoe2techtree/{os.environ.get('AOE_TT_REF', 'master')}/img/Building/{b['pic']}.png"
                    ).read()
                )
            ).convert('RGBA')
            im.thumbnail((64, 64))
            im.save(p, 'WEBP', quality=85)
    print('buildings', len(L), 'no-civ', [b['en'] for b in L if not b['civs']])


if __name__ == '__main__':
    main()
