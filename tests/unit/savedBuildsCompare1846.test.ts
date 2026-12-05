import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { buildOrders } from '../../src/data/buildOrders';
import { MODEL_VERSION, simulateBuild } from '../../src/domain/buildSim';
import { validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
} from '../../src/features/builds/custom/customBuildCodec';
import { reconcileDraftForCivAge, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import {
  createSavedBuildsStore,
  isSavedBuildVersionMismatch,
  SAVED_BUILD_MODEL_VERSION,
  SAVED_BUILDS_MAX,
  SAVED_BUILDS_STORAGE_KEY,
} from '../../src/features/builds/custom/savedBuildsStore';
import { trees } from './helpers';

function makeMockStorage(initial: Record<string, string> = {}, opts: { throwOnGet?: boolean; throwOnSet?: boolean } = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem(k: string) {
      if (opts.throwOnGet) throw new DOMException('Blocked', 'SecurityError');
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      if (opts.throwOnSet) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

const sampleGoal = (civ = 'Bengalis', targetAge: 2 | 3 | 4 = 3): CustomBuildGoal => ({
  schemaVersion: 1,
  civ,
  targetAge,
  milestoneBuildings: [{ buildingId: 82, count: 1 }],
  steadyProduction: [
    { unitId: 83, buildingId: 109, count: 1 },
    { unitId: 1759, buildingId: 82, count: 1 },
  ],
  techs: { loom: 'dark', ecoTechs: [202] },
  mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0 },
  simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
  overrides: {},
});

const ctx = { core: CORE, trees, eco: ECO };

describe('issue 1846 本地收藏持久化、双方案 7 组对照与 URL 扩展编解码', () => {
  it('模型版本常量同步；保存/载入/改名/复制独立隔离/删除、20 套上限、空名拦截与同名冲突二选一', () => {
    expect(SAVED_BUILD_MODEL_VERSION).toBe(MODEL_VERSION);
    const backing = makeMockStorage();
    const store = createSavedBuildsStore(() => backing);

    // 空名拦截
    const blank = store.save({ name: '   ', goal: sampleGoal() });
    expect(blank.ok).toBe(false);
    if (!blank.ok) expect(blank.reason).toBe('invalid_name');

    // 保存 A 并验证跨实例刷新保留
    const a = store.save({ name: '孟加拉 纯采石稳健版', goal: sampleGoal('Bengalis', 3) });
    expect(a.ok).toBe(true);
    const reloaded = createSavedBuildsStore(() => backing).read();
    expect(reloaded.items.length).toBe(1);
    expect(reloaded.items[0]!.name).toBe('孟加拉 纯采石稳健版');

    // 同名冲突默认 ask（非静默覆盖），返回 suggestedName = "(2)"
    const dupAsk = store.save({ name: '孟加拉 纯采石稳健版', goal: sampleGoal('Saracens', 3) }, { onDuplicate: 'ask' });
    expect(dupAsk.ok).toBe(false);
    if (!dupAsk.ok && dupAsk.reason === 'duplicate_name') {
      expect(dupAsk.suggestedName).toBe('孟加拉 纯采石稳健版 (2)');
    }

    // 选另存为 (2)
    const dupRename = store.save({ name: '孟加拉 纯采石稳健版', goal: sampleGoal('Saracens', 3) }, { onDuplicate: 'rename' });
    expect(dupRename.ok).toBe(true);
    if (dupRename.ok) expect(dupRename.item.name).toBe('孟加拉 纯采石稳健版 (2)');

    // 选覆盖原方案保留原 id
    const aId = a.ok ? a.item.id : '';
    const dupOver = store.save({ name: '孟加拉 纯采石稳健版', goal: sampleGoal('Franks', 3) }, { onDuplicate: 'overwrite' });
    expect(dupOver.ok).toBe(true);
    if (dupOver.ok) {
      expect(dupOver.overwritten).toBe(true);
      expect(dupOver.item.id).toBe(aId);
      expect(dupOver.item.goal.civ).toBe('Franks');
    }

    // 复制独立深拷贝：修改副本对象不影响原条
    const copyRes = store.duplicate(aId);
    expect(copyRes.ok).toBe(true);
    if (copyRes.ok) {
      expect(copyRes.item.name).toBe('孟加拉 纯采石稳健版 副本');
      copyRes.item.goal.civ = 'Turks';
      const orig = store.read().items.find((x) => x.id === aId)!;
      expect(orig.goal.civ).toBe('Franks');
    }

    // 改名与删除
    const ren = store.rename(aId, '法兰克 新名称');
    expect(ren.ok).toBe(true);
    expect(store.read().items.find((x) => x.id === aId)?.name).toBe('法兰克 新名称');
    const del = store.remove(aId);
    expect(del.items.some((x) => x.id === aId)).toBe(false);

    // 20 套上限拦截
    const capBacking = makeMockStorage();
    const capStore = createSavedBuildsStore(() => capBacking);
    for (let i = 1; i <= SAVED_BUILDS_MAX; i++) {
      expect(capStore.save({ name: `方案 ${i}`, goal: sampleGoal() }).ok).toBe(true);
    }
    const over20 = capStore.save({ name: '方案 21', goal: sampleGoal() });
    expect(over20.ok).toBe(false);
    if (!over20.ok) expect(over20.reason).toBe('limit_reached');
  });

  it('单条坏 JSON 隔离保留好条目、禁用/超额回退内存态与版本升级重算标记', () => {
    const goodItem = {
      id: 'good-1',
      name: '完好方案',
      goal: sampleGoal('Bengalis', 3),
      simParams: { walkTiles: 4, autoHouses: true },
      savedAt: 1000,
      updatedAt: 1000,
      savedModelVersion: 'm1-old',
      savedDataPatch: 'DE 170000',
    };
    const mixedBacking = makeMockStorage({
      [SAVED_BUILDS_STORAGE_KEY]: JSON.stringify({
        v: 1,
        items: [goodItem, { id: 'bad-1', name: '', goal: null }, 'corrupted-string', { id: 'bad-2', name: 'x', goal: { civ: 'Franks', targetAge: 9 } }],
      }),
    });
    const mixedStore = createSavedBuildsStore(() => mixedBacking);
    const readRes = mixedStore.read();
    expect(readRes.items.length).toBe(1);
    expect(readRes.items[0]!.id).toBe('good-1');
    expect(readRes.corruptedCount).toBe(3);
    expect(isSavedBuildVersionMismatch(readRes.items[0]!, MODEL_VERSION, 'DE 188329')).toBe(true);

    // SecurityError / QuotaExceededError 自动回退内存态且当页仍可读写
    const blockedStore = createSavedBuildsStore(() => makeMockStorage({}, { throwOnGet: true, throwOnSet: true }));
    expect(blockedStore.read().memoryFallback).toBe(true);
    const savedMem = blockedStore.save({ name: '内存临时方案', goal: sampleGoal() });
    expect(savedMem.ok).toBe(true);
    if (savedMem.ok) expect(savedMem.memoryFallback).toBe(true);
    expect(blockedStore.read().items.length).toBe(1);
    expect(blockedStore.isMemoryFallback()).toBe(true);

    const quotaStore = createSavedBuildsStore(() => makeMockStorage({}, { throwOnSet: true }));
    const qSave = quotaStore.save({ name: '超配额方案', goal: sampleGoal() });
    expect(qSave.ok).toBe(true);
    if (qSave.ok) expect(qSave.memoryFallback).toBe(true);
  });

  it('双方案 7 组指标对照：B - A 中文方向、交换对称、单侧未达与自定义 vs 社区模板第 7 组分民不硬减', () => {
    const sarDraft = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
    sarDraft.civ = 'Saracens';
    sarDraft.targetAge = 3;
    sarDraft.buildings = [{ buildingId: 101, count: 2 }];
    sarDraft.militaryProduction = [{ unitId: 38, buildingId: 101, count: 2 }];
    sarDraft.market = { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 };
    const sarResult = planDraft(ctx, sarDraft);
    expect(sarResult.status).toBe('feasible');

    const slotA = resolveCompareSlot({
      ctx,
      source: { kind: 'current' },
      currentResult: sarResult,
      currentLabel: '萨拉森卖石直城',
      savedItems: [],
    })!;
    const slotB = resolveCompareSlot({
      ctx,
      source: { kind: 'template', boId: 'fast-castle-knights', civ: 'Saracens' },
      currentResult: null,
      savedItems: [],
    })!;
    expect(slotA).not.toBeNull();
    expect(slotB).not.toBeNull();
    // 社区模板使用 includeAgeClickPop 后必须获得精确点城堡人口
    expect(slotB.clickPops.castle?.villagers).toBeGreaterThan(20);

    // P1-1 回归：第 6 组库存与第 7 组模板分民必须取到达时代步骤（startAt >= reachAt），绝不误取 ageUp 点时代前步骤
    const customCastleReach = sarResult.timeline!.ageUps.find((x) => x.age === 'castle')!.reachAt;
    const customStepIdx = slotA.stockAtTarget!.stepNumber - 1;
    expect(sarResult.timeline!.steps[customStepIdx]!.startAt).toBeGreaterThanOrEqual(customCastleReach - 1e-6);
    expect(sarResult.timeline!.steps[customStepIdx]!.action).not.toBe('ageUp');

    const tplBo = buildOrders.find((b) => b.id === 'fast-castle-knights')!;
    const tplTl = simulateBuild(tplBo, 'Saracens', ECO, {}, { walkTiles: 4, autoHouses: true }, { includeAgeClickPop: true });
    const tplCastleReach = tplTl.ageUps.find((x) => x.age === 'castle')!.reachAt;
    const tplStepIdx = slotB.stockAtTarget!.stepNumber - 1;
    expect(tplTl.steps[tplStepIdx]!.startAt).toBeGreaterThanOrEqual(tplCastleReach - 1e-6);
    expect(tplTl.steps[tplStepIdx]!.action).not.toBe('ageUp');
    expect(slotB.stockAtTarget!.stepNumber).toBe(13);
    expect(slotB.villagers.split).toEqual({
      food: tplTl.steps[tplStepIdx]!.villagers.food,
      wood: tplTl.steps[tplStepIdx]!.villagers.wood,
      gold: tplTl.steps[tplStepIdx]!.villagers.gold,
      stone: tplTl.steps[tplStepIdx]!.villagers.stone,
    });

    // P2-4 回归：双模板对照第 7 组标明「双模板实际分民」且同时交代 A/B 步数，不误称「同口径稳态对比」
    const slotTpl2 = resolveCompareSlot({
      ctx,
      source: { kind: 'template', boId: 'scouts-18', civ: 'Franks' },
      currentResult: null,
      savedItems: [],
    })!;
    const tplVsTpl = compareBuilds(slotB, slotTpl2);
    const tplVilGroup = tplVsTpl.groups.find((g) => g.id === 'villagers')!;
    expect(tplVilGroup.basisMismatch).toBe(false);
    expect(tplVilGroup.summaryDiff).toBe('双模板实际分民');
    expect(tplVilGroup.basisNote).toContain('A 取值：');
    expect(tplVilGroup.basisNote).toContain('B 取值：');
    expect(tplVilGroup.rows[0]!.label).toContain('实际分民');

    const report = compareBuilds(slotA, slotB);
    expect(report.groups.length).toBe(7);
    expect(report.hasConditionDiff).toBe(true);

    // 帝王未达显示 "未达到" 且差值为 "—"
    const agesGroup = report.groups.find((g) => g.id === 'ages')!;
    const impRow = agesGroup.rows.find((r) => r.id === 'age-4')!;
    expect(impRow.valueA).toBe('未达到');
    expect(impRow.valueB).toBe('未达到');
    expect(impRow.diff).toBe('—');

    // 城堡到达时间带显式 B 早/B 晚/持平 中文方向
    const castleRow = agesGroup.rows.find((r) => r.id === 'age-3')!;
    expect(castleRow.diff).toMatch(/^(B 早 \d+:\d{2}|B 晚 \d+:\d{2}|持平)$/);

    // 第 7 组自定义 vs 模板：严禁硬减
    const vilGroup = report.groups.find((g) => g.id === 'villagers')!;
    expect(vilGroup.basisMismatch).toBe(true);
    expect(vilGroup.summaryDiff).toBe('口径不同不硬减');
    expect(vilGroup.rows.every((r) => r.diff === '口径不同不硬减')).toBe(true);
    expect(vilGroup.rows[0]!.label).toContain('自定义稳态目标分民');
    expect(vilGroup.rows[1]!.label).toContain('社区模板第');

    // 交换 A/B 方向严格反转
    const swapped = compareBuilds(slotB, slotA);
    const castleSwapped = swapped.groups.find((g) => g.id === 'ages')!.rows.find((r) => r.id === 'age-3')!;
    if (castleRow.diff.startsWith('B 晚')) expect(castleSwapped.diff).toBe(castleRow.diff.replace('B 晚', 'B 早'));
    else if (castleRow.diff.startsWith('B 早')) expect(castleSwapped.diff).toBe(castleRow.diff.replace('B 早', 'B 晚'));
    else expect(castleSwapped.diff).toBe('持平');
  });

  it('URL v=1 扩展编解码：age=4 / ft= / mkt= / cav: / sp:imperial 幂等与越界截断容错', () => {
    const rules = rulesForCustomBuild({ core: CORE, trees });
    const d = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
    d.civ = 'Franks';
    d.targetAge = 3;
    d.buildings = [{ buildingId: 101, count: 2 }];
    d.militaryProduction = [{ unitId: 38, buildingId: 101, count: 2 }];
    d.feudalTransition = { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 };
    d.market = { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 };

    const q = encodeCustomBuildQuery(d, { generated: true });
    expect(q).toContain('ft=448%3A101%3A1%3A4');
    expect(q).toContain('mkt=sell-stone%3A2%3A1');
    expect(`#/builds?${q}`.length).toBeLessThan(180);
    const back = decodeCustomBuildQuery(new URLSearchParams(q), rules);
    expect(back.notices).toEqual([]);
    expect(back.draft.feudalTransition).toEqual(d.feudalTransition);
    expect(back.draft.market).toEqual(d.market);
    expect(encodeCustomBuildQuery(back.draft, { generated: true })).toBe(q);

    // 直帝 + cav + sp:imperial + 自定义市场超 10 手截断
    const impQuery =
      'mode=custom&v=1&civ=Turks&age=4&bld=87:1,49:1&prod=83:109:1,5:87:1,36:49:1&mkt=c:fm.s.s.5,cr.b.f.4,ca.b.w.3&ov=cav:6,sp:imperial.10-16-20-0';
    const impDecoded = decodeCustomBuildQuery(new URLSearchParams(impQuery), rules);
    expect(impDecoded.draft.targetAge).toBe(4);
    expect(impDecoded.draft.overrides.castleAddedVils).toBe(6);
    expect(impDecoded.draft.overrides.phaseSplits?.imperial).toEqual({ food: 10, wood: 16, gold: 20, stone: 0 });
    expect(impDecoded.draft.market.orders?.reduce((s, o) => s + o.lots, 0)).toBe(10);
    expect(impDecoded.notices.join(' ')).toContain('截断');

    // P1-2 回归：?mkt=sell-stone:2:2 安全下夹 buyFoodLots 至 1 且通过领域校验并可解
    const sellOver = decodeCustomBuildQuery(new URLSearchParams('mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:2'), rules);
    expect(sellOver.draft.market).toEqual({ strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 });
    expect(sellOver.notices.join(' ')).toContain('下夹');
    expect(validateCustomBuildGoal(ctx, goalFromDraft(sellOver.draft)).ok).toBe(true);
    expect(planDraft(ctx, sellOver.draft).status).toBe('feasible');

    // P1-3 回归：城堡目标自定义市场批次切至封建时代自动将 timing 归并为 feudal-market 并保持可校验/可解
    const customMkt = cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
    customMkt.civ = 'Saracens';
    customMkt.targetAge = 2;
    customMkt.buildings = [{ buildingId: 101, count: 1 }];
    customMkt.militaryProduction = [{ unitId: 448, buildingId: 101, count: 1 }];
    customMkt.market = {
      strategy: 'custom',
      orders: [
        { timing: 'castle-research', resource: 'Stone', direction: 'sell', lots: 1 },
        { timing: 'castle-arrival', resource: 'Food', direction: 'buy', lots: 1 },
      ],
    };
    const reconciled = reconcileDraftForCivAge(ctx, customMkt);
    expect(reconciled.draft.market.orders?.every((o) => o.timing === 'feudal-market')).toBe(true);
    expect(reconciled.notices.join(' ')).toContain('封建市场建成后');
    expect(validateCustomBuildGoal(ctx, goalFromDraft(reconciled.draft)).ok).toBe(true);
    expect(planDraft(ctx, reconciled.draft).status).toBe('feasible');
  });
});
