import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import {
  createCustomBuildCatalog,
  CUSTOM_BUILD_PRESETS,
  reconcileDraftForCivAge,
  resolvePresetDraft,
  rulesForCustomBuild,
} from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { draftFromSavedBuild, goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { createSavedBuildsStore } from '../../src/features/builds/custom/savedBuildsStore';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { trees } from './helpers';

const plannerCtx = { core: CORE, trees, eco: ECO };
const rulesFor = rulesForCustomBuild({ core: CORE, trees });

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => map.delete(k),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('issue 1868 自定义规划编解码、目录水体过滤、收藏持久化与收藏对照', () => {
  it('AC1：孟加拉既有 v1 链接解析与重新序列化逐字节一致，不自动追加 map/tier', () => {
    const raw = 'mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1';
    const dec = decodeCustomBuildQuery(new URLSearchParams(raw), rulesFor);
    expect(dec.draft.mapId).toBeNull();
    expect(dec.draft.tier).toBe('typical');
    expect(dec.hasPlanKeys).toBe(true);
    expect(encodeCustomBuildQuery(dec.draft, { generated: true })).toBe(raw);
  });

  it('AC4：从地图页卡 4 携带 ?mode=custom&map=arena&civ=Spanish 落表单态不自动求解；显式 map/tier 正确编解码', () => {
    const dec = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&civ=Spanish'), rulesFor);
    expect(dec.hasPlanKeys).toBe(false);
    expect(dec.draft.civ).toBe('Spanish');
    expect(dec.draft.mapId).toBe('arena');
    expect(dec.draft.tier).toBe('typical');
    expect(encodeCustomBuildQuery(dec.draft, { generated: false })).toBe('mode=custom&civ=Spanish&map=arena');

    const decNear = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&tier=min&civ=Spanish'), rulesFor);
    expect(decNear.draft.tier).toBe('min');
    expect(encodeCustomBuildQuery(decNear.draft, { generated: false })).toBe('mode=custom&civ=Spanish&map=arena&tier=min');
  });

  it('AC5（R1 P2-8）：无水体竞技场 URL 首帧清理船坞海军产兵并给明确中文提示；目录同步隐藏船坞/海港及全部海军', () => {
    const dec = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&prod=83:109:1,539:45:1'), rulesFor);
    expect(dec.draft.militaryProduction).toEqual([]);
    expect(dec.draft.tcVillagers).toBe(1);
    expect(dec.notices.some((n) => n.includes('当前地图不含可建船坞水体'))).toBe(true);

    const waterCatalog = createCustomBuildCatalog({ core: CORE, trees }, 'Malay', 3, { hasWater: true });
    const arenaCatalog = createCustomBuildCatalog({ core: CORE, trees }, 'Malay', 3, { hasWater: false });
    expect(waterCatalog.units.some((u) => u.sites.includes(45) || u.sites.includes(1189))).toBe(true);
    expect(arenaCatalog.buildings.some((b) => b.buildingId === 45 || b.buildingId === 1189)).toBe(false);
    expect(arenaCatalog.units.some((u) => u.sites.includes(45) || u.sites.includes(1189) || u.unitId === 13)).toBe(false);

    const rec = reconcileDraftForCivAge(
      { core: CORE, trees },
      { ...DEFAULT_CUSTOM_BUILD_DRAFT, mapId: 'arena', tier: 'typical', militaryProduction: [{ unitId: 539, buildingId: 45, count: 1 }] },
    );
    expect(rec.draft.militaryProduction).toEqual([]);
    expect(rec.notices.some((n) => n.includes('当前地图不含可建船坞水体'))).toBe(true);
  });

  it('AC4（R1 P1-3）：resolvePresetDraft 显式继承 mapId 与 tier，不抹除竞技场环境', () => {
    const bengalisPreset = CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!;
    const arenaDraft = resolvePresetDraft({ core: CORE, trees }, bengalisPreset, 'Spanish', { mapId: 'arena', tier: 'min' });
    expect(arenaDraft.civ).toBe('Bengalis');
    expect(arenaDraft.mapId).toBe('arena');
    expect(arenaDraft.tier).toBe('min');

    const goal = goalFromDraft(arenaDraft);
    expect(goal.simParams?.siteDistances).toEqual({ gold: 10, stone: 10 });
    expect(goal.mapContext).toEqual({ mapId: 'arena', tier: 'min', hasWater: false, mineCaps: { gold: 8800, stone: 1750 } });
  });

  it('AC1/AC4（R1 P1-4）：savedBuildsStore 持久化与校验 mapEnv，旧通用收藏零损兼容并显式复位 mapId=null', () => {
    const storage = makeMemoryStorage();
    const store = createSavedBuildsStore(() => storage);
    const bengalisPreset = CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!;
    const genericDraft = resolvePresetDraft({ core: CORE, trees }, bengalisPreset, 'Bengalis');
    const arenaDraft = resolvePresetDraft({ core: CORE, trees }, bengalisPreset, 'Bengalis', { mapId: 'arena', tier: 'max' });

    const r1 = store.save({ name: '通用孟加拉', goal: goalFromDraft(genericDraft) });
    const r2 = store.save({
      name: '竞技场孟加拉',
      goal: goalFromDraft(arenaDraft),
      mapEnv: { mapId: 'arena', tier: 'max' },
    });
    expect(r1.ok && r2.ok).toBe(true);

    const readBack = store.read();
    expect(readBack.items).toHaveLength(2);
    const savedArena = readBack.items.find((x) => x.name === '竞技场孟加拉')!;
    const savedGeneric = readBack.items.find((x) => x.name === '通用孟加拉')!;
    expect(savedArena.mapEnv).toEqual({ mapId: 'arena', tier: 'max' });
    expect('mapEnv' in savedGeneric).toBe(false);

    // 还原草稿
    expect(draftFromSavedBuild(savedArena)).toMatchObject({ mapId: 'arena', tier: 'max' });
    expect(draftFromSavedBuild(savedGeneric)).toMatchObject({ mapId: null, tier: 'typical' });

    // 损坏 mapEnv 安全丢弃且保留整条收藏
    const raw = JSON.parse(storage.getItem('aoe2-custom-builds-v1')!) as { v: number; items: Record<string, unknown>[] };
    raw.items[0]!.mapEnv = { mapId: 'invalid-map', tier: 'min' };
    storage.setItem('aoe2-custom-builds-v1', JSON.stringify(raw));
    const afterCorrupt = store.read();
    expect(afterCorrupt.corruptedCount).toBe(0);
    expect(afterCorrupt.items).toHaveLength(2);
    expect('mapEnv' in afterCorrupt.items[0]!).toBe(false);
  });

  it('AC4：收藏对照在双通用保持 7 组零回归；任一侧为竞技场时顶部新增 mineCap 第 8 组并高亮地图环境差异', () => {
    const bengalisPreset = CUSTOM_BUILD_PRESETS.find((p) => p.id === 'bengalis-ratha')!;
    const genericDraft = resolvePresetDraft({ core: CORE, trees }, bengalisPreset, 'Bengalis');
    const arenaDraft = resolvePresetDraft({ core: CORE, trees }, bengalisPreset, 'Bengalis', { mapId: 'arena', tier: 'typical' });

    const genericRes = planDraft(plannerCtx, genericDraft);
    const arenaRes = planDraft(plannerCtx, arenaDraft);

    const slotGenA = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: genericRes, savedItems: [] })!;
    const slotGenB = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: genericRes, savedItems: [] })!;
    const genericReport = compareBuilds(slotGenA, slotGenB);
    expect(genericReport.groups).toHaveLength(7);
    expect(genericReport.hasConditionDiff).toBe(false);

    const slotArena = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: arenaRes, savedItems: [] })!;
    const crossReport = compareBuilds(slotArena, slotGenA);
    expect(crossReport.groups).toHaveLength(8);
    expect(crossReport.groups[0]!.id).toBe('mineCap');
    expect(crossReport.hasConditionDiff).toBe(true);
    expect(crossReport.conditionDiffs.some((d) => d.includes('地图环境（竞技场 1v1 · 典型 vs 通用标准陆图）'))).toBe(true);
    expect(crossReport.groups[0]!.rows[0]!.valueB).toBe('不适用（无墙内上限）');
  });
});
