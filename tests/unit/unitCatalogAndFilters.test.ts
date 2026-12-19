import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { DAT } from '../../src/domain/datEffects';
import { buildFamilies, collapse } from '../../src/domain/family';
import { formatHp } from '../../src/domain/hpFormat';
import { civStatus } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { unitAgeChanges } from '../../src/domain/unitAgeChanges';
import { filterUnitFamilies, type UnitFilters, unitMatches } from '../../src/domain/unitFilters';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { unitRoles } from '../../src/domain/unitRoles';
import { uniqueCivs, upgradeLine } from '../../src/domain/units';
import { wallAgeChange } from '../../src/features/buildings/components/WallAgeChanges';
import { computeUnitFormAnchorScrollDelta, type UnitFormAnchorMeasurement } from '../../src/features/units/unitFormAnchor';
import { CORE_CATALOG, TREES } from './helpers/coreContext';

const units = CORE.units;
const byId = CORE.unitById;
const families = buildFamilies(units, byId);
const filters = (overrides: Partial<UnitFilters> = {}): UnitFilters => ({ query: '', type: '', age: '', dlc: '', ...overrides });
const select = (overrides: Partial<UnitFilters>) => filterUnitFamilies(units, families, filters(overrides));

describe('单位筛选、兵种角色、同名标签、升级路线与目录时代', () => {
  it('筛选命中实际形态、文明/兵种/时代/DLC 同记录满足与 163 系列无回归', () => {
    expect(select({})).toEqual(collapse(units, families));
    expect(select({})).toHaveLength(163);
    expect(select({ query: '近卫军', age: '4' })).toEqual([{ u: byId[761] }]);
    for (const q of ['精锐近卫军', 'ELITE HUSKARL']) expect(select({ query: q })).toEqual([{ u: byId[761] }]);
    expect(select({ query: '近卫军', age: '3' })).toEqual([{ u: byId[759], elite: byId[761] }]);
    expect(select({ query: '精锐近卫军', age: '3' })).toEqual([]);
    expect(select({ query: '炮舰', type: 'Unit' })).toEqual([{ u: byId[420], elite: byId[691] }]);
    expect(select({ query: '炮舰', type: 'UnitUpgrade' })).toEqual([{ u: byId[691] }]);

    expect([unitMatches(byId[74]!, filters({ dlc: '0' })), unitMatches(byId[74]!, filters({ dlc: 'none' })), unitMatches({ ...byId[74]!, dlc: null }, filters({ dlc: 'none' }))]).toEqual([true, false, true]);
    expect(select({ civ: 'Franks', role: 'cavalry', query: 'Knight', type: 'Unit', age: '3', dlc: '0' })).toEqual([{ u: byId[38] }]);
    expect([select({ civ: 'Aztecs', role: 'cavalry', query: 'Knight' }), select({ civ: 'Turks', query: 'Skirmisher', age: '3' })]).toEqual([[], []]);
    expect(select({ civ: 'Turks', query: 'Skirmisher' })).toEqual([{ u: byId[7] }]);
    expect(select({ civ: 'Franks', query: 'Skirmisher', age: '2' })).toEqual([{ u: byId[7], elite: byId[6] }]);
    expect([select({ civ: 'Dravidians', query: 'Battle Elephant' }), select({ civ: 'Mongols', query: 'Cannon Galleon' })]).toEqual([[{ u: byId[1132] }], [{ u: byId[420] }]]);
    expect([select({ civ: 'Bengalis', query: '战车' }).map(({ u }) => u.id), select({ civ: 'Shu', query: '战车' }).map(({ u }) => u.id)]).toEqual([[1759], [1962]]);

    // 不可跨普通/精锐/同名记录拼接
    const list: Unit[] = [{ ...byId[759]!, civs: ['Goths'], cls: [1], dlc: 0 }, { ...byId[761]!, civs: ['Franks'], cls: [8], dlc: 1 }, { ...byId[41]!, civs: ['Franks'], cls: [1] }];
    const f = buildFamilies(list, Object.fromEntries(list.map((u) => [u.id, u])));
    expect(filterUnitFamilies(list, f, filters({ civ: 'Goths', role: 'cavalry' }))).toEqual([]);
    expect(filterUnitFamilies(list, f, filters({ age: '4', dlc: '0' }))).toEqual([]);
    expect(filterUnitFamilies(list, f, filters({ civ: 'Franks', role: 'cavalry' }))).toEqual([{ u: list[1] }]);

    const kList: Unit[] = [byId[1231]!, byId[1233]!, { ...byId[1260]!, civs: ['Franks'], type: 'UnitUpgrade' }];
    const kf = buildFamilies(kList, Object.fromEntries(kList.map((u) => [u.id, u])));
    expect(filterUnitFamilies(kList, kf, filters({ civ: 'Franks', role: 'cavalry' }))).toEqual([{ u: kList[2] }]);
    expect(filterUnitFamilies(kList, kf, filters({ query: '精锐钦察', type: 'UnitUpgrade' }))).toEqual([{ u: kList[2] }]);

    for (const ov of [{ civ: 'Mongols', role: 'cavalry' }, { civ: 'Franks', role: 'archer', age: '3' }, { civ: 'Dravidians', role: 'siege', dlc: '8' }, { civ: 'Armenians', role: 'monk', type: 'UniqueUnit' }] as const) {
      const res = select(ov);
      expect(res.length > 0 && res.every(({ u }) => unitMatches(u, filters(ov)))).toBe(true);
    }
  });

  it('兵种护甲交叉归类、全库同名选项唯一、升级路线分叉、目录时代与形态切换锚定', () => {
    for (const [id, roles] of [
      [11, ['cavalry', 'archer']], [1007, ['cavalry', 'archer']], [873, ['cavalry', 'archer']],
      [1744, ['cavalry', 'siege']], [1962, ['cavalry', 'siege']], [1811, ['infantry', 'monk']],
      [775, ['cavalry', 'monk']], [46, ['archer']], [13, ['ship']], [831, ['ship']],
      [83, ['other']], [440, ['other']], [1263, ['cavalry']],
    ] as const) {
      expect(unitRoles(byId[id]!), `u${id}`).toEqual([...roles]);
    }
    expect(unitRoles({ ...byId[11]!, cls: [28] })).toEqual(['cavalry', 'archer']);
    expect(unitRoles({ ...byId[38]!, cls: [], atks: [['攻城武器', 999]] })).toEqual(['other']);
    for (const u of units) {
      const r = unitRoles(u);
      expect(r.length > 0 && (!r.includes('other') || r.length === 1)).toBe(true);
    }

    // 同名标签与全目录下拉唯一
    expect(unitOptionLabel(CORE_CATALOG, byId[759]!, [byId[759]!, byId[41]!])).toContain('兵营');
    expect(unitOptionLabel(CORE_CATALOG, byId[41]!, [byId[759]!, byId[41]!])).toContain('城堡');
    expect([unitOptionLabel(CORE_CATALOG, byId[1962]!, [byId[1962]!, byId[1759]!]), unitOptionLabel(CORE_CATALOG, byId[1759]!, [byId[1962]!, byId[1759]!]), unitOptionLabel(CORE_CATALOG, byId[36]!, [byId[36]!])]).toEqual([
      '战车（攻城武器厂）', '战车（城堡）', '手推炮',
    ]);
    expect([unitOptionLabel(CORE_CATALOG, byId[1233]!, units), unitOptionLabel(CORE_CATALOG, byId[1260]!, units)]).toEqual(['精锐钦察', '精锐钦察（库曼雇佣兵）']);
    const allLabels = units.map((u) => unitOptionLabel(CORE_CATALOG, u, units));
    expect([civs.length, new Set(allLabels).size, allLabels.filter((l) => /\d/.test(l))]).toEqual([56, units.length, []]);

    // 升级路线分叉 & 独特文明 & 升级单位时代
    const lineIds = (id: number, civ?: string) => {
      const st = civ ? civStatus(TREES, civ) : null;
      return upgradeLine(byId[id]!, units, byId, st ? (x) => st['u' + x] === 1 : undefined).map((u) => u.id);
    };
    expect([lineIds(38), lineIds(38, 'Persians'), lineIds(77, 'Romans').includes(1793), lineIds(546, 'Poles').at(-1), lineIds(529, 'Chinese').at(-1)]).toEqual([
      [38, 283, 569], [38, 283, 1813], true, 1707, 1302,
    ]);
    expect([uniqueCivs(byId[1813]!, TREES), uniqueCivs(byId[1793]!, TREES), uniqueCivs(byId[569]!, TREES)]).toEqual([['Persians'], ['Romans'], []]);
    expect([byId[359]!.age, byId[567]!.age, byId[473]!.age, byId[77]!.age, byId[358]!.age, byId[2627]!.age]).toEqual([4, 4, 4, 3, 3, 3]);

    // 形态切换视口锚定
    const m = (p: Partial<UnitFormAnchorMeasurement>): UnitFormAnchorMeasurement => ({
      beforeTop: 240, afterSwitchTop: 240, safeTop: 120, viewportHeight: 800, activeControlTop: 250, activeControlBottom: 300, compareBoundary: 500, ...p,
    });
    expect([
      computeUnitFormAnchorScrollDelta(m({ afterSwitchTop: 298, activeControlTop: 308, activeControlBottom: 358 })),
      computeUnitFormAnchorScrollDelta(m({ afterSwitchTop: 182, activeControlTop: 192, activeControlBottom: 242 })),
      computeUnitFormAnchorScrollDelta(m({ beforeTop: 100, afterSwitchTop: 158, activeControlTop: 168, activeControlBottom: 218 })),
      computeUnitFormAnchorScrollDelta(m({ compareBoundary: 900 })),
      computeUnitFormAnchorScrollDelta(m({ activeControlBottom: 850 })),
      computeUnitFormAnchorScrollDelta(m({ compareBoundary: 950 })),
    ]).toEqual([58, -58, 38, 112, 62, 120]);
  });

  it('局部自动时代投影：侦察骑兵三代推演、四类墙门倍率与非自动/损坏输入防御', () => {
    const scout = byId[448]!;
    const res = unitAgeChanges(scout);
    expect(res?.state).toBe('ready');
    if (res?.state === 'ready') {
      expect([res.earliestAge, res.upgradeStages.map((s) => s.age)]).toEqual([1, [2, 3, 4]]);
      const f = Object.fromEntries(res.upgradeStages[0]!.rows.map((r) => [r.key, r]));
      expect([f.atk?.before, f.atk?.after, f.los?.before, f.los?.after, res.upgradeStages[1]!.rows[0]?.after, res.upgradeStages[2]!.rows[0]?.after]).toEqual([3, 5, 4, 6, 8, 10]);
      expect(f.spd?.after).toBeCloseTo(1.55);
    }
    for (const [id, before, after, age, mul] of [[72, 150, 250, 2, 1.66667], [792, 240, 400, 2, 1.66667], [117, 1080, 1800, 3, 1.666667], [487, 1650, 2750, 3, 1.666667]] as const) {
      const ch = wallAgeChange(CORE.buildingById[id]!);
      expect(ch).toMatchObject({ state: 'ready', before, age, multiplier: mul });
      if (ch?.state === 'ready') expect(formatHp(ch.after)).toBe(formatHp(after));
    }
    const src = structuredClone(DAT.generic);
    src.find((e) => e.tech === 20)!.rules.find((r) => r.t.includes(448))!.fx.find((f) => f.s === 'atk')!.v = 9;
    const mod = unitAgeChanges({ ...scout, atk: 8 }, undefined, { generic: src });
    expect(mod?.state === 'ready' && mod.upgradeStages[0]!.rows.find((r) => r.key === 'atk')?.after).toBe(17);

    for (const kind of ['missing', 'research', 'any', 'type'] as const) {
      const s = structuredClone(DAT.generic).filter((e) => e.tech === 20);
      if (kind === 'missing') s.length = 0;
      if (kind === 'research') s[0]!.req = ['Fletching'];
      if (kind === 'any') s[0]!.any = true;
      if (kind === 'type') s[0]!.rules.find((r) => r.t.includes(448))!.b = 1;
      expect(unitAgeChanges(scout, undefined, { generic: s })).toBeNull();
    }
    expect([unitAgeChanges({ ...scout, spd: Number.NaN }), wallAgeChange({ ...CORE.buildingById[72]!, hp: Number.NaN }), wallAgeChange(CORE.buildingById[72]!, []), unitAgeChanges(byId[38]!), wallAgeChange(CORE.buildingById[70]!)]).toEqual([
      { state: 'pending' }, { state: 'pending' }, { state: 'pending' }, null, null,
    ]);
  });
});
