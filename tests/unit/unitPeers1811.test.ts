import { describe, expect, it } from 'vitest';
import { buildFamilies } from '../../src/domain/family';
import { unitHasNormalAttack } from '../../src/domain/duelFighter';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import {
  buildPeerDuelSpec,
  buildPeerManualDuelHref,
  isExcludedPeerUnit,
  resolveDefaultPeerPkCandidate,
  resolveUnitPeers,
  unitPeerArchetypeOf,
  type PeerColumn,
  type PeerComparisonResult,
} from '../../src/domain/unitPeers';
import { DUPLICATE_TO_CANONICAL, SERIES_BASE_ARCHETYPE } from '../../src/domain/unitPeersCatalog';
import { buildPeerMetricRows, safeAtks } from '../../src/domain/unitPeersMetrics';
import type { Unit } from '../../src/domain/types';
import { units } from './helpers';

const byId = Object.fromEntries(units.map((u) => [u.id, u])) as Record<number, Unit>;
const fam = buildFamilies(units, byId);
const options = { unitById: byId, fam };
const formIds = [1252, 1253, 1738, 1740, 1980];

function entity(id: number): Unit {
  return resolveUnitOrForm(units, byId, id)?.unit ?? byId[id]!;
}
function peers(id: number): PeerComparisonResult {
  const result = resolveUnitPeers(entity(id), units, options);
  expect(result, `unit ${id}`).not.toBeNull();
  return result!;
}
function routableEntities() {
  const entities = [...units];
  const seenForms = new Set<number>();
  for (const owner of units) {
    if (owner.form && !seenForms.has(owner.form.id)) {
      seenForms.add(owner.form.id);
      entities.push(entity(owner.form.id));
    }
  }
  return { entities, seenForms };
}
function legacySeriesRootId(unitId: number): number {
  const initial = byId[DUPLICATE_TO_CANONICAL[unitId] ?? unitId] ?? byId[unitId];
  if (!initial) return unitId;
  let current: Unit = initial;
  for (let step = 0; step < 10; step++) {
    let nextId: number | null = null;
    if (current.from_ !== null && byId[current.from_]) nextId = DUPLICATE_TO_CANONICAL[current.from_] ?? current.from_;
    else if (fam.baseOf[current.id]) nextId = DUPLICATE_TO_CANONICAL[fam.baseOf[current.id]!.id] ?? fam.baseOf[current.id]!.id;
    if (nextId === null || nextId === current.id) break;
    const nextUnit: Unit | undefined = byId[nextId];
    if (!nextUnit) break;
    current = nextUnit;
  }
  return current.id;
}
function legacyOwnerArchetype(unit: Unit) {
  const resolved = resolveUnitOrForm(units, byId, unit.id);
  if (!resolved || isExcludedPeerUnit(resolved.owner.id)) return null;
  return SERIES_BASE_ARCHETYPE[legacySeriesRootId(resolved.owner.id)] ?? null;
}
function defaultPk(id: number) {
  const result = peers(id);
  const candidates = result.columns
    .slice(1)
    .filter((column) => unitHasNormalAttack({ atks: safeAtks(column.unit) }) && buildPeerDuelSpec(result.columns[0]!, column, byId));
  const selected = resolveDefaultPeerPkCandidate(candidates, result.isMultiform);
  expect(selected, `default opponent ${id}`).toBeDefined();
  const spec = buildPeerDuelSpec(result.columns[0]!, selected!, byId);
  expect(spec, `default duel spec ${id}`).not.toBeNull();
  return { result, candidates, selected: selected!, spec: spec! };
}
const idsOf = (result: PeerComparisonResult) => result.columns.map((column) => column.id);
const row = (result: PeerComparisonResult, key: string) => {
  const found = result.rows.find((item) => item.key === key);
  expect(found, key).toBeDefined();
  return found!;
};
const cellText = (result: PeerComparisonResult, key: string, index = 0) => {
  const cell = row(result, key).cells[index]!;
  return `${cell.text}${cell.sub ? `/${cell.sub}` : ''}`;
};
const changedKeys = (result: PeerComparisonResult) => result.rows.filter((item) => item.cells[1]?.changed).map((item) => item.key);

describe('Issue 1811 同类对照全库闭合', () => {
  it('253 个可路由实体中 247 个入围，226 个四列、21 个三列，6 个显式排除', () => {
    const { entities, seenForms } = routableEntities();
    expect(entities).toHaveLength(253);
    expect([...seenForms].sort((a, b) => a - b)).toEqual(formIds);
    const included: PeerComparisonResult[] = [];
    const excluded: number[] = [];
    for (const unit of entities) {
      const result = resolveUnitPeers(unit, units, options);
      if (result) included.push(result);
      else excluded.push(unit.id);
    }
    expect(excluded.sort((a, b) => a - b)).toEqual([13, 17, 83, 128, 545, 1105]);
    for (const id of [13, 17, 83, 128, 545, 1105]) expect(isExcludedPeerUnit(id)).toBe(true);
    expect(isExcludedPeerUnit(8)).toBe(false);
    expect(unitPeerArchetypeOf(entity(8), units, options)).toBe('rng_foot_archer');
    expect(unitPeerArchetypeOf(entity(83), units, options)).toBeNull();
    expect(included).toHaveLength(247);
    expect(included.filter((result) => result.columns.length === 4)).toHaveLength(226);
    expect(included.filter((result) => result.columns.length === 3)).toHaveLength(21);
    for (const result of included) {
      expect(result.columns.length).toBeGreaterThanOrEqual(3);
      expect(result.columns.length).toBeLessThanOrEqual(4);
      const ids = idsOf(result);
      const ens = result.columns.map((column) => column.unit.en);
      expect(new Set(ids).size, `duplicate ids ${ids}`).toBe(ids.length);
      expect(new Set(ens).size, `duplicate names ${ens}`).toBe(ens.length);
      expect(ids.slice(1), `self reference ${ids}`).not.toContain(ids[0]);
      for (const column of result.columns.slice(1)) expect(resolveUnitOrForm(units, byId, column.id), `missing ${column.id}`).toBeDefined();
    }
  });

  it('unitPeerArchetypeOf 全 253 实体仅四个跨兵种子形态脱离父桶', () => {
    const { entities } = routableEntities();
    expect(entities).toHaveLength(253);
    const changed = entities
      .filter((unit) => unitPeerArchetypeOf(unit, units, options) !== legacyOwnerArchetype(unit))
      .map((unit) => unit.id)
      .sort((a, b) => a - b);
    expect(changed).toEqual([1252, 1253, 1738, 1740]);
    expect(unitPeerArchetypeOf(entity(1738), units, options)).toBe('cav_heavy_main');
    expect(unitPeerArchetypeOf(entity(1740), units, options)).toBe('cav_heavy_main');
    expect(unitPeerArchetypeOf(entity(1252), units, options)).toBe('inf_swordsman');
    expect(unitPeerArchetypeOf(entity(1253), units, options)).toBe('inf_swordsman');
    expect(unitPeerArchetypeOf(entity(1980), units, options)).toBe('sg_anti_mass');
  });

  it('代表桶锁定精确列与跨代标杆，黑暗民兵天然三列且不跨桶', () => {
    expect(idsOf(peers(8))).toEqual([8, 24, 530, 73]);
    expect(idsOf(peers(530))).toEqual([530, 492, 559, 765]);
    expect(idsOf(peers(74))).toEqual([74, 75, 2550]);
    expect(idsOf(peers(93))).toEqual([93, 358, 75, 1699]);
    expect(idsOf(peers(46))).toEqual([46, 5, 771, 1911]);
    expect(idsOf(peers(771))).toEqual([771, 5, 46, 1911]);
    expect(idsOf(peers(1699))).toEqual([1699, 93, 75, 358]);
    expect(idsOf(peers(185))).toEqual([185, 6, 24, 5]);
    expect(idsOf(peers(1660))).toEqual([1660, 77, 1659, 25]);
    expect(peers(46).columns[1]?.crossAgeWarning).toBe(true);
    expect(peers(1660).columns[1]?.crossAgeWarning).toBe(true);
    expect(peers(1660).columns[3]?.crossAgeWarning).toBe(true);
    expect(peers(185).columns[3]?.crossAgeWarning).toBe(true);
  });

  it('12 组同英文重复 ID 继承本体参照且主列保留自身目录记录', () => {
    const pairs: [number, number][] = [
      [759, 41],
      [761, 555],
      [886, 755],
      [887, 757],
      [1254, 1225],
      [1255, 1227],
      [1658, 1660],
      [1661, 1659],
      [1786, 93],
      [1787, 358],
      [1788, 359],
      [1260, 1233],
    ];
    for (const [duplicate, canonical] of pairs) {
      expect(idsOf(peers(duplicate)).slice(1)).toEqual(idsOf(peers(canonical)).slice(1));
      expect(peers(duplicate).columns[0]?.unit.id).toBe(duplicate);
      expect(idsOf(peers(duplicate))).not.toContain(canonical);
    }
    expect(peers(1786).columns[0]?.unit.type).toBe('Unit');
    expect(peers(1786).columns[0]?.unit.civs).toEqual(['Sicilians']);
    expect(peers(1260).freeSummonUnitId).toBe(1260);
    expect(cellText(peers(1260), 'cost')).toBe('免费召唤（无训练价）');
    expect(cellText(peers(1233), 'cost')).toBe('60 木 35 金');
  });

  it('中文重名异英文按 ID 独立归桶，不误并同名组', () => {
    expect(peers(1759).archetype).toBe('rng_tank_mounted');
    expect(peers(1962).archetype).toBe('sg_anti_mass');
    expect(peers(1750).archetype).toBe('nv_hulk_heavy');
    expect(peers(1948).archetype).toBe('nv_siege');
    expect(idsOf(peers(1750))).toEqual([1750, 832, 2628, 442]);
    expect(idsOf(peers(1948))).toEqual([1948, 691, 1795, 2633]);
  });
});

describe('Issue 1811 多形态与指标行', () => {
  it('五组 12 路由固定四列、生态位、模板与变化格全部精确锁定', () => {
    const matrix = [
      [1738, 'cav_heavy_main', 'melee', [1738, 1759, 38, 1944], ['attack', 'mechanics']],
      [1740, 'cav_heavy_main', 'melee', [1740, 1761, 569, 1946], ['attack', 'mechanics']],
      [1252, 'inf_swordsman', 'melee', [1252, 1225, 77, 1701], ['hp', 'speed', 'mechanics']],
      [1253, 'inf_swordsman', 'melee', [1253, 1227, 567, 1793], ['hp', 'attack', 'speed', 'mechanics']],
      [1980, 'sg_anti_mass', 'siege', [1980, 1962, 279, 1704], ['attack', 'special']],
      [1759, 'rng_tank_mounted', 'ranged', [1759, 1738, 39, 873], ['attack', 'range', 'accuracy']],
      [1761, 'rng_tank_mounted', 'ranged', [1761, 1740, 474, 875], ['attack', 'range', 'accuracy']],
      [1225, 'cav_heavy_main', 'melee', [1225, 1252, 38, 1234], ['hp', 'speed', 'mechanics']],
      [1254, 'cav_heavy_main', 'melee', [1254, 1252, 38, 1234], ['hp', 'speed', 'mechanics']],
      [1227, 'cav_heavy_main', 'melee', [1227, 1253, 569, 1236], ['hp', 'attack', 'speed', 'mechanics']],
      [1255, 'cav_heavy_main', 'melee', [1255, 1253, 569, 1236], ['hp', 'attack', 'speed', 'mechanics']],
      [1962, 'sg_anti_mass', 'siege', [1962, 1980, 279, 1704], ['attack', 'special']],
    ] as const;
    for (const [id, archetype, template, ids, keys] of matrix) {
      const result = peers(id);
      expect(result.archetype, `${id} archetype`).toBe(archetype);
      expect(result.template, `${id} template`).toBe(template);
      expect(idsOf(result), `${id} columns`).toEqual(ids);
      expect(result.columns.map((column) => column.role), `${id} roles`).toEqual(['current', 'form', 'anchor', 'peer']);
      expect(changedKeys(result), `${id} changed`).toEqual(keys);
      expect(row(result, 'cost').cells[1]?.changed, `${id} cost changed`).toBe(false);
    }
    for (const id of [1759, 1761, 1225, 1227, 1962]) expect(row(peers(id), 'cost').cells[1]?.sub).toBe('归属原单位');
    for (const id of [1738, 1740, 1252, 1253, 1980]) expect(row(peers(id), 'cost').cells[0]?.sub).toBe('归属原单位');
    expect(cellText(peers(1225), 'mechanics', 1)).toBe('对标准建筑 +4');
    expect(cellText(peers(1962), 'attack', 1)).toBe('穿刺 8 ×9/掩护散射');
    expect(row(peers(1980), 'special').cells.map((c) => c.text)).toEqual(['', '直线穿透', '直线穿透', '']);
    expect(row(peers(1962), 'special').cells.map((c) => c.text)).toEqual(['直线穿透', '', '直线穿透', '']);
  });

  it('1738 与 1740 混合攻击行完整表达类型、远程副注、机制变化且无空射程行', () => {
    const expected = [
      [1738, ['近战 10', '穿刺 5', '近战 10', '近战 11'], '射程 4 · 命中 80%', '对长矛兵 +1'],
      [1740, ['近战 12', '穿刺 6', '近战 14', '近战 12'], '射程 4 · 命中 90%', '对长矛兵 +2'],
    ] as const;
    for (const [id, values, sub, bonus] of expected) {
      const result = peers(id);
      const attack = row(result, 'attack');
      expect(attack.label, `${id} attack label`).toBe('攻击力');
      expect(attack.cells.map((cell) => cell.text), `${id} attack values`).toEqual(values);
      expect(attack.cells[1]?.sub, `${id} ranged sub`).toBe(sub);
      expect(attack.cells[1]?.changed, `${id} ranged changed`).toBe(true);
      expect(attack.cells[1]?.parts[0], `${id} ranged first part`).toMatchObject({ text: values[1], num: true, nowrap: true });
      for (const cell of attack.cells) expect(cell.text, `${id} typed attack`).toMatch(/^(近战|穿刺) \d/);
      expect(result.rows.some((item) => item.key === 'range' || item.key === 'accuracy'), `${id} empty rows`).toBe(false);
      expect(row(result, 'mechanics').cells[0]?.text, `${id} blast`).toBe('溅射 0.5');
      expect(row(result, 'mechanics').cells[1]?.text, `${id} bonus`).toBe(bonus);
      expect(row(result, 'mechanics').cells[1]?.changed, `${id} bonus changed`).toBe(true);
    }
  });

  it('同攻击数值不同伤害类型的差异签名仍然区分并触发变化', () => {
    const melee = { ...entity(1738), atk: 8 };
    const ranged = { ...entity(1759), atk: 8 };
    const rows = buildPeerMetricRows(
      'cav_heavy_main',
      'melee',
      [
        { unit: melee, owner: melee, isSubform: false },
        { unit: ranged, owner: ranged, isSubform: false },
      ],
      true,
    );
    const attack = rows.find((item) => item.key === 'attack');
    expect(attack?.cells.map((cell) => cell.text)).toEqual(['近战 8', '穿刺 8']);
    expect(attack?.cells[0]?.diffSignature).not.toBe(attack?.cells[1]?.diffSignature);
    expect(attack?.cells[1]?.diffSignature).toContain('穿刺');
    expect(attack?.cells[1]?.diffSignature).toContain('r4:a80');
    expect(attack?.cells[1]?.changed).toBe(true);
  });

  it('纯近战表与骆驼线零误伤，攻击行保持裸数字无副注', () => {
    const expected = [
      [38, ['10', '12', '11', '13']],
      [77, ['9', '12', '4', '10']],
      [1225, ['12', '12', '10', '13']],
      [1227, ['14', '13', '14', '16']],
      [1252, ['12', '12', '9', '8']],
      [1253, ['13', '14', '14', '12']],
      [329, ['6', '10', '7', '8']],
      [330, ['7', '12', '8', '10']],
      [207, ['8', '14', '7', '10']],
    ] as const;
    for (const [id, values] of expected) {
      const attack = row(peers(id), 'attack');
      expect(attack.label, `${id} label`).toBe('近战攻击');
      expect(attack.cells.map((cell) => cell.text), `${id} values`).toEqual(values);
      for (const cell of attack.cells) {
        expect(cell.sub, `${id} sub`).toBeUndefined();
        expect(cell.text, `${id} bare`).toMatch(/^\d+(?:\.\d+)?$/);
      }
    }
  });

  it('8 个主副弹丸与 14 个等伤多弹丸严格区分', () => {
    const secondary = [73, 559, 1231, 1233, 1260, 1704, 1706, 1750];
    for (const id of secondary) {
      const text = cellText(peers(id), 'attack');
      expect(text, `${id}`).toContain('含副弹丸，共');
      expect(text).not.toContain('×');
    }
    const equal = [1001, 1003, 1904, 1907, 1962, 1980, 250, 533, 831, 832, 1795, 2626, 2627, 2628];
    for (const id of equal) {
      const text = cellText(peers(id), 'attack');
      expect(text, `${id}`).toContain('×');
      expect(text).not.toContain('含副弹丸');
    }
    expect(cellText(peers(1750), 'attack')).toBe('穿刺 10/含副弹丸，共 5 支');
    expect(cellText(peers(1962), 'attack')).toBe('穿刺 8 ×5');
  });

  it('特殊诚实口径：近战投掷、成对造价、自爆、宗教、掷弹兵与驻军白名单', () => {
    expect(cellText(peers(282), 'attack')).toContain('近战 ');
    expect(cellText(peers(2708), 'attack')).toContain('近战 ');
    expect(cellText(peers(2579), 'cost')).toBe('40 木 45 金/每对 2 只');
    expect(cellText(peers(440), 'interval')).toBe('一次性自爆');
    expect(cellText(peers(1104), 'interval')).toBe('一次性自爆');
    expect(cellText(peers(125), 'attack-range')).toBe('射程 9/无普通攻击');
    expect(cellText(peers(775), 'attack-range')).toBe('射程 7/无普通攻击');
    expect(cellText(peers(1811), 'attack-range')).toBe('近战 11/射程 0');
    expect(cellText(peers(125), 'ability')).toBe('步行招降、治疗、可收集圣物');
    expect(cellText(peers(775), 'ability')).toBe('骑乘招降、治疗、可收集圣物；高移速短射程');
    expect(cellText(peers(1811), 'ability')).toBe('近战步兵、治疗、可收集圣物；不可招降');
    expect(cellText(peers(1911), 'accuracy')).toBe('0%/散射/溅射');
    expect(peers(331).trebuchetFootnote).toBe(true);
    expect(cellText(peers(1258), 'special')).toContain('驻军 6');
    expect(peers(1755).rows.some((item) => item.cells.some((cell) => cell.text.includes('驻军')))).toBe(false);
    expect(cellText(peers(1252), 'mechanics', 0)).toBe('对标准建筑 +4');
    expect(cellText(peers(1252), 'mechanics', 0)).not.toContain('骑乘减伤');
  });

  it('safeAtks 清洗受损攻击类别后不抛错', () => {
    expect(safeAtks({ atks: [null, ['近战', 3], ['bad'], ['穿刺', Number.NaN]] as unknown as [string, number][] })).toEqual([['近战', 3]]);
    const damaged = { ...entity(8), atks: [null] as unknown as [string, number][] };
    expect(() => resolveUnitPeers(damaged, units, options)).not.toThrow();
  });
});

describe('Issue 1811 单位 PK 带入规格', () => {
  const specOf = (id: number, column = 1, civ?: string) => {
    const result = peers(id);
    return buildPeerDuelSpec(result.columns[0]!, result.columns[column]!, byId, civ);
  };
  it('12 个多形态路由默认选中同龄标杆并精确生成 URL', () => {
    const expected = [
      [1738, 38, '/duel?a=1738.Bengalis.3.c&b=38.Armenians.3.c&m=r&bud=3000'],
      [1740, 569, '/duel?a=1740.Bengalis.4.f&b=569.Burgundians.4.f&m=r&bud=3000'],
      [1252, 77, '/duel?a=1252.Bulgarians.3.c&b=77.Bulgarians.3.c&m=r&bud=3000'],
      [1253, 567, '/duel?a=1253.Bulgarians.4.f&b=567.Armenians.4.f&m=r&bud=3000'],
      [1980, 279, '/duel?a=1980.Shu.3.c&b=279.Armenians.3.c&m=r&bud=3000'],
      [1759, 39, '/duel?a=1759.Bengalis.3.c&b=39.Armenians.3.c&m=r&bud=3000'],
      [1761, 474, '/duel?a=1761.Bengalis.4.f&b=474.Berbers.4.f&m=r&bud=3000'],
      [1225, 38, '/duel?a=1225.Bulgarians.3.c&b=38.Bulgarians.3.c&m=r&bud=3000'],
      [1254, 38, '/duel?a=1254.Bulgarians.3.c&b=38.Bulgarians.3.c&m=r&bud=3000'],
      [1227, 569, '/duel?a=1227.Bulgarians.4.f&b=569.Burgundians.4.f&m=r&bud=3000'],
      [1255, 569, '/duel?a=1255.Bulgarians.4.f&b=569.Burgundians.4.f&m=r&bud=3000'],
      [1962, 279, '/duel?a=1962.Shu.3.c&b=279.Armenians.3.c&m=r&bud=3000'],
    ] as const;
    for (const [id, anchorId, href] of expected) {
      const { result, candidates, selected, spec } = defaultPk(id);
      expect(result.isMultiform, `${id} multiform`).toBe(true);
      expect(candidates.map((column) => column.role), `${id} roles`).toEqual(['form', 'anchor', 'peer']);
      expect(selected.id, `${id} selected`).toBe(anchorId);
      expect(selected.role, `${id} selected role`).toBe('anchor');
      expect(spec.href, `${id} href`).toBe(href);
    }
  });

  it('10 个非多形态 anchor 非首项单位保持首项默认零回归，缺标杆时回退非姊妹', () => {
    const expected = [
      [751, 2588],
      [2588, 751],
      [753, 2552],
      [2552, 753],
      [752, 2554],
      [2554, 752],
      [1813, 569],
      [1946, 283],
      [440, 1263],
      [1750, 832],
    ] as const;
    for (const [id, firstId] of expected) {
      const { result, candidates, selected } = defaultPk(id);
      expect(result.isMultiform, `${id} multiform`).toBe(false);
      expect(candidates[0]?.role, `${id} first role`).not.toBe('anchor');
      expect(candidates.some((column) => column.role === 'anchor'), `${id} anchor exists`).toBe(true);
      expect(selected.id, `${id} selected`).toBe(firstId);
      expect(selected.id, `${id} first`).toBe(candidates[0]?.id);
    }
    const formOnly = { id: 1, role: 'form' } as PeerColumn;
    const peerOnly = { id: 2, role: 'peer' } as PeerColumn;
    expect(resolveDefaultPeerPkCandidate([formOnly, peerOnly], true)?.id).toBe(2);
    expect(resolveDefaultPeerPkCandidate([formOnly, peerOnly], false)?.id).toBe(1);
  });

  it('验收 URL 精确生成', () => {
    expect(specOf(8, 1, 'Britons')?.href).toBe('/duel?a=8.Britons.3.c&b=24.Britons.3.c&m=r&bud=3000');
    expect(specOf(530, 1, 'Britons')?.href).toBe('/duel?a=530.Britons.4.f&b=492.Britons.4.f&m=r&bud=3000');
    expect(specOf(1759, 1, 'Bengalis')?.href).toBe('/duel?a=1759.Bengalis.3.c&b=1738.Bengalis.3.c&m=r&bud=3000');
    expect(specOf(1252, 1, 'Bulgarians')?.href).toBe('/duel?a=1252.Bulgarians.3.c&b=1225.Bulgarians.3.c&m=r&bud=3000');
    expect(specOf(440, 1)?.href).toBe('/duel?a=440.Armenians.4.f&b=1263.Tatars.4.f&m=1');
    expect(specOf(1260, 1)?.href).toBe('/duel?a=1233.Cumans.4.f&b=474.Cumans.4.f&m=r&bud=3000');
    expect(specOf(1260, 1)?.replacedFreeSummon).toBe(true);
    expect(buildPeerManualDuelHref(peers(1811).columns[0]!, 'Armenians')).toBe('/duel?a=1811.Armenians.3.c');
  });
  it('火药跨代锚定、宗教排除与长矛时代保护', () => {
    expect(specOf(46, 1)?.href).toBe('/duel?a=46.Turks.4.f&b=5.Turks.4.f&m=r&bud=3000');
    expect(specOf(46, 2)?.href).toBe('/duel?a=46.Turks.3.c&b=771.Spanish.3.c&m=r&bud=3000');
    expect(specOf(125, 1)).toBeNull();
    expect(specOf(775, 1)).toBeNull();
    const r93 = peers(93);
    const spearman = buildPeerDuelSpec(r93.columns[0]!, r93.columns[2]!, byId, 'Japanese');
    expect(spearman?.href).toContain('93.Japanese.2.c');
  });
});

describe('Issue 1811 翼骑兵辨名承接', () => {
  const reason = '通用单位 Hussar 的官方名就叫「翼骑兵」，和波兰翼骑兵只差两个字';
  it('441 与 1707 双向提示逐字保留且互相列为直接替换', () => {
    expect(peers(441).confusableNotice).toMatchObject({ otherId: 1707, title: '别和 波兰翼骑兵（Winged Hussar）混淆', reason, ctaLabel: '查看波兰翼骑兵详情' });
    expect(peers(1707).confusableNotice).toMatchObject({ otherId: 441, title: '别和 翼骑兵（Hussar）混淆', reason, ctaLabel: '查看翼骑兵详情' });
    expect(idsOf(peers(441))).toEqual([441, 1707, 871, 1753]);
    expect(idsOf(peers(1707))).toEqual([1707, 441, 871, 1753]);
  });
  it('其余重名或相近单位不产生辨名提示', () => {
    for (const id of [239, 1132, 1750, 1948, 1759, 1962]) expect(peers(id).confusableNotice).toBeNull();
  });
});
