/**
 * Issue 1565 (pinned): 6-axis naval objective evaluation (3 ages), 28-unit Dock pool audit,
 * DE 188329 naval red-lines, #1679 multi-projectile ships, ?theater=naval URL codec & useNavalEvaluation.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { clearNavalEvaluationSlice, loadNavalEvaluation, peekNavalEvaluation } from '../../src/data/civEvaluationNaval';
import { useNavalEvaluation, type NavalEvaluationState, type NavalLoaderMod } from '../../src/data/useNavalEvaluation';
import { garrisonArrowsFor } from '../../src/domain/civEvaluationDefense';
import { buildNavalRubric, buildNavalSliceSummary, EVAL_THEATER_SHORT_ZH, EVAL_THEATER_ZH } from '../../src/domain/civEvaluationMeta';
import { evaluateNavalCivs, topNavalAxes, type EvaluateNavalCivsOptions } from '../../src/domain/civEvaluationNaval';
import { computeNavalMissingTechs, computeNavalUnitPower, evaluateNavalCombatAxes, techCostMultiplier } from '../../src/domain/civEvaluationNavalCombat';
import { DOCK_FORM_TARGET_BY_AGE, evaluateNavalWaterEcoAxis, NAVAL_ECO_TECH_IDS } from '../../src/domain/civEvaluationNavalEco';
import {
  auditNavalUnitPool,
  NAVAL_AXIS_BONUS_RE,
  NAVAL_COMBAT_BRANCHES,
  NAVAL_ECO_SHIP_IDS,
  NAVAL_REGIONAL_UNIT_IDS,
  NAVAL_UNIQUE_UNIT_IDS,
  navalUnitDisplayName,
  type NavalPoolAuditResult,
} from '../../src/domain/civEvaluationNavalPool';
import {
  ALL_NAVAL_SLICES,
  DEFAULT_NAVAL_SLICE,
  NAVAL_AXES,
  NAVAL_SLICE_KEYS,
  navalSliceFilename,
  navalSliceKey,
  type NavalEvalSliceKey,
  type NavalEvaluationData,
} from '../../src/domain/civEvaluationTypes';
import { resolveCompareQuery, selectCompareCivilization, selectCompareEvalSlice, swapCompareCivilizations } from '../../src/domain/compare';
import { modeledFullProjectiles } from '../../src/domain/duelFighter';
import { civStatus, makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { NumWrappedText } from '../../src/shared/ui/widgets';
import { buildAllNavalEvaluations, buildNavalEvaluation, civEvaluationNavalDestForAge, formatCivEvaluationJson, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const pinnedNaval = Object.fromEntries(
  ALL_NAVAL_SLICES.map((s) => [navalSliceKey(s.age), JSON.parse(readFileSync(civEvaluationNavalDestForAge(s.age), 'utf8')) as NavalEvaluationData]),
) as Record<NavalEvalSliceKey, NavalEvaluationData>;

const navalIdx = { galley: 0, fire: 1, hulk: 2, demo: 3, siege_ship: 4, water_eco: 5 } as const;
function max2PtWindow(slice: NavalEvaluationData, axis: keyof typeof navalIdx): [number, number] {
  const vals = Object.values(slice.civs).filter((e) => e.axes[axis].status === 'ok').map((e) => e.scores[navalIdx[axis]]!);
  let max = 0;
  for (let lo = 0; lo <= 80; lo++) max = Math.max(max, vals.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length);
  return [max, vals.length];
}

describe('Issue 1565: 28 船坞单位池审计、海战红线与 #1679 多弹丸战船', () => {
  it('28 船坞池审计、同名楼船隔离、6 国缺爆破、攻城舰互斥分区与 6 轴反塌缩', () => {
    const audit: NavalPoolAuditResult = auditNavalUnitPool(CORE);
    expect(audit).toEqual({ dockTotal: 28, combatAssignedCount: 25, ecoShipCount: 3, duplicates: [], unassigned: [], missingInCore: [], nonDockInPool: [] });
    expect([NAVAL_ECO_SHIP_IDS.size, NAVAL_UNIQUE_UNIT_IDS.size, NAVAL_REGIONAL_UNIT_IDS.size]).toEqual([3, 6, 5]);
    expect([Object.keys(NAVAL_COMBAT_BRANCHES), Object.keys(NAVAL_AXIS_BONUS_RE)]).toEqual([['galley', 'fire', 'hulk', 'demo', 'siege_ship'], ['galley', 'fire', 'hulk', 'demo', 'siege_ship']]);
    expect([navalUnitDisplayName({ id: 1948, zh: '楼船' }), navalUnitDisplayName({ id: 1750, zh: '楼船' })]).toEqual(['楼船（东亚攻城舰）', '楼船（达罗毗荼重型独特战船）']);
    expect([DEFAULT_NAVAL_SLICE, NAVAL_SLICE_KEYS, navalSliceFilename(4), EVAL_THEATER_ZH.naval, EVAL_THEATER_SHORT_ZH.naval, DOCK_FORM_TARGET_BY_AGE]).toEqual([
      { age: 4, goldState: 'full', theater: 'naval' }, ['naval_a4', 'naval_a3', 'naval_a2'], 'civ_evaluation_naval_a4.json', '海战能力', '海战', { 2: 'unit:133', 3: 'unit:47', 4: 'unit:51' },
    ]);
    expect([NAVAL_ECO_TECH_IDS[4].includes(373), typeof buildAllNavalEvaluations, typeof evaluateNavalCombatAxes, typeof evaluateNavalWaterEcoAxis]).toEqual([true, 'function', 'function', 'function']);

    const { naval_a4: a4, naval_a3: a3, naval_a2: a2 } = pinnedNaval;
    const noDemo = new Set(['Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings']);
    for (const key of NAVAL_SLICE_KEYS) {
      expect(Object.keys(pinnedNaval[key].civs)).toHaveLength(56);
      for (const [en, e] of Object.entries(pinnedNaval[key].civs)) {
        expect(e.scores.every(Number.isFinite)).toBe(true);
        expect(e.axes.demo.status).toBe(noDemo.has(en) ? 'missing-line' : 'ok');
        expect(e.axes.siege_ship.status).toBe(pinnedNaval[key].meta.slice.age < 4 ? 'age-locked' : 'ok');
      }
    }
    const siegeCounts = { cannon: 0, catapult: 0, dromon: 0, louchuan: 0 };
    for (const e of Object.values(a4.civs)) {
      const id = e.axes.siege_ship.lines[0]!.id;
      if (id === 420 || id === 691) siegeCounts.cannon++;
      else if (id === 2633) siegeCounts.catapult++;
      else if (id === 1795) siegeCounts.dromon++;
      else if (id === 1948) siegeCounts.louchuan++;
    }
    expect(siegeCounts).toEqual({ cannon: 35, catapult: 11, dromon: 5, louchuan: 5 });

    const u1302 = CORE.unitById[1302]!;
    const r1302 = buildUnitCivRank(simCtx, u1302, 4);
    expect(computeNavalMissingTechs(ctx, simCtx, u1302, r1302.rows[0]!, 'Chinese', 4, civStatus(ctx.trees, 'Chinese')).map((t) => t.id)).toContain(907);
    expect([techCostMultiplier(ctx.armyResearch, 'Turks', 376), techCostMultiplier(ctx.armyResearch, 'Italians', 376), techCostMultiplier(ctx.armyResearch, 'Franks', 376)]).toEqual([0.5, 0.75, 1]);
    expect(computeNavalUnitPower('fire', u1302, r1302.rows[0]!, {})).toBeGreaterThan(0);
    expect(topNavalAxes(a4.civs.Byzantines!)[0]?.key).toBe('fire');

    // Malay Harbor 1189 vs Dock 45, Mayans pairing, Persians/Koreans/Italians & forbidden player chars
    expect(a4.civs.Malay!.axes.water_eco.defenseCheck).toMatchObject({ buildingId: 1189, canShoot: true, atk: 8, antiShipBonus: 8, rng: 10, baseProj: 4, maxProj: 14 });
    expect([a3.civs.Malay!.axes.water_eco.defenseCheck.canShoot, a2.civs.Malay!.axes.water_eco.defenseCheck.canShoot]).toEqual([true, false]);
    expect(garrisonArrowsFor(ctx, CORE.buildingById[1189]!, 4).Malay?.maxProjectiles).toBe(14);
    expect(a4.civs.Franks!.axes.water_eco.defenseCheck).toMatchObject({ buildingId: 45, canShoot: false });
    expect(a2.civs.Mayans!.axes.water_eco.score).toBe(a2.civs.Franks!.axes.water_eco.score);
    expect(a4.civs.Koreans!.axes.water_eco.factors.join(' ')).toContain('战船的木材费用 -20%');
    expect(a4.civs.Wu!.axes.demo.unmodeled.join(' ')).toContain('赤壁战术');
    expect(a4.civs.Wu!.axes.fire.unmodeled.join(' ')).not.toContain('赤壁战术');
    const forbiddenText = /[→←↑↓]|[\u{1F300}-\u{1FAFF}]|civ_evaluation|unit:\d|class:\d|res:\d/u;
    for (const key of NAVAL_SLICE_KEYS) {
      expect(forbiddenText.test(pinnedNaval[key].rubric.summary)).toBe(false);
    }
  });

  it('#1679 精确 5 艘满额多弹丸战船、galley/hulk 乘数、三时代 176 命中证据与实时构建一致性', () => {
    const expectedHits = new Map([[250, 4], [533, 4], [2626, 3], [2627, 3], [2628, 3]]);
    let combatCount = 0;
    for (const branches of Object.values(NAVAL_COMBAT_BRANCHES)) {
      for (const b of branches) for (const uid of b.unitIds) {
        combatCount++;
        expect(modeledFullProjectiles(CORE.unitById[uid]!), String(uid)).toBe(expectedHits.get(uid) ?? 1);
      }
    }
    expect(combatCount).toBe(25);

    const u533 = CORE.unitById[533]!;
    const lowRow = { ...buildUnitCivRank(simCtx, u533, 4).rows.find((r) => r.civ === 'Vikings')!, atk: 4, rof: 2, dps: 2 };
    expect(computeNavalUnitPower('galley', u533, lowRow, {}) / computeNavalUnitPower('galley', { ...u533, totalProjectiles: 1 }, lowRow, {})).toBeCloseTo(Math.pow(4, 0.42), 10);
    for (const axis of ['fire', 'demo', 'siege_ship'] as const) {
      expect(computeNavalUnitPower(axis, u533, lowRow, {})).toBe(computeNavalUnitPower(axis, { ...u533, totalProjectiles: 1 }, lowRow, {}));
    }

    const { naval_a4: a4, naval_a3: a3, naval_a2: a2 } = pinnedNaval;
    expect([a2.civs.Vikings!.scores[0], a3.civs.Vikings!.scores[0], a4.civs.Vikings!.scores[0], a4.civs.Portuguese!.scores[2]]).toEqual([6.9, 9.7, 9.8, 9.4]);
    expect([max2PtWindow(a4, 'galley'), max2PtWindow(a4, 'hulk'), max2PtWindow(a4, 'demo')]).toEqual([[22, 56], [22, 56], [25, 50]]);
    for (const ax of NAVAL_AXES) {
      const [c, n] = max2PtWindow(a4, ax.key);
      expect(c / n, ax.key).toBeLessThan(0.8);
    }

    let totalHits = 0;
    for (const key of NAVAL_SLICE_KEYS) {
      for (const e of Object.values(pinnedNaval[key].civs)) {
        for (const ax of ['galley', 'fire', 'hulk', 'demo', 'siege_ship'] as const) {
          for (const line of e.axes[ax].lines) {
            const p = expectedHits.get(line.id);
            if (!p) expect(line.summary).not.toContain('每轮 ×');
            else { expect(line.summary).toContain(`每轮 ×${p}`); totalHits++; }
          }
        }
      }
    }
    expect(totalHits).toBe(176);

    const opts: EvaluateNavalCivsOptions = { civList: ['Vikings', 'Malay', 'Mayans'] };
    const liveA2 = evaluateNavalCivs(ctx, 2, opts);
    expect([liveA2.civs.Vikings, liveA2.civs.Malay, liveA2.civs.Mayans]).toEqual([a2.civs.Vikings, a2.civs.Malay, a2.civs.Mayans]);
    expect(formatCivEvaluationJson(buildNavalEvaluation(ctx, { age: 2, civList: ['Vikings'] }))).toContain('"theater":"naval"');
    expect(buildNavalSliceSummary('188329', 4)).toContain('海战能力 · 帝王时代');
    expect(buildNavalRubric('188329', '2026-10-28', 4).cards).toHaveLength(4);
  });
});

describe('Issue 1565: ?theater=naval URL 编解码、useNavalEvaluation 并发状态机与 NumWrappedText', () => {
  let view: ReactTestRenderer | undefined;
  afterEach(() => {
    if (view) act(() => view!.unmount());
    view = undefined;
    vi.unstubAllGlobals();
    clearNavalEvaluationSlice('naval_a4');
    clearNavalEvaluationSlice('naval_a3');
    clearNavalEvaluationSlice('naval_a2');
  });

  it('compare.ts ?theater=naval 编解码与 NumWrappedText 海战数字包裹正确', () => {
    expect(resolveCompareQuery('?a=Vikings&b=Koreans&theater=land')).toMatchObject({ theater: 'land', search: '?a=Vikings&b=Koreans', needsReplace: true });
    const naval = resolveCompareQuery('?a=Vikings&b=Koreans&theater=naval&age=3');
    expect([swapCompareCivilizations(naval.search), selectCompareCivilization(naval.search, 'a', 'Malay'), selectCompareEvalSlice(naval.search, { theater: 'land' })]).toEqual([
      '?a=Koreans&b=Vikings&theater=naval&age=3', '?a=Malay&b=Koreans&theater=naval&age=3', '?a=Vikings&b=Koreans&age=3',
    ]);
    expect(resolveCompareQuery('?a=Vikings&b=Koreans&theater=naval&gold=none')).toMatchObject({ theater: 'naval', gold: 'full', ignoredNavalGold: true, search: '?a=Vikings&b=Koreans&theater=naval' });
    expect(resolveCompareQuery('?a=Vikings&b=Koreans&theater=air&age=3')).toMatchObject({ theater: 'land', invalidTheater: true, search: '?a=Vikings&b=Koreans&age=3' });

    for (const s of ['#1/20', '20.00 DPS', '15 HP/min', '×0.87', '127.5 木', '0.45 食物/秒', '2.5 格溅射', '14 箭', '2/9 甲']) {
      expect(renderToStaticMarkup(h(NumWrappedText, { text: `文本 ${s} 结束` })), s).toContain(`<span class="num nw">${s}</span>`);
    }
  });

  it('useNavalEvaluation 并发状态机：idle 0 加载、失败重试恢复、fail->land->naval 无旧错', async () => {
    const snaps: NavalEvaluationState[] = [];
    function Harness({ age, enabled, loader }: { age: 2 | 3 | 4; enabled: boolean; loader: () => Promise<NavalLoaderMod> }) {
      snaps.push(useNavalEvaluation(age, enabled, undefined, loader));
      return null;
    }
    const idleLoader = vi.fn<() => Promise<NavalLoaderMod>>();
    await act(async () => { view = create(h(Harness, { age: 4, enabled: false, loader: idleLoader })); });
    expect(idleLoader).not.toHaveBeenCalled();

    let attempts = 0;
    const cache = new Map<NavalEvalSliceKey, NavalEvaluationData>();
    const fakeMod: NavalLoaderMod = {
      peekNavalEvaluation: (k) => cache.get(k) ?? null,
      clearNavalEvaluationSlice: (k) => { cache.delete(k); },
      loadNavalEvaluation: vi.fn(async (age = 4) => {
        const d = pinnedNaval[navalSliceKey(age)];
        cache.set(navalSliceKey(age), d);
        return d;
      }),
    };
    const flaky = vi.fn(async () => (++attempts === 1 ? Promise.reject(new Error('chunk fail')) : fakeMod));
    await act(async () => { view!.update(h(Harness, { age: 4, enabled: true, loader: flaky })); });
    expect(snaps.at(-1)?.error).toBe(true);
    await act(async () => { snaps.at(-1)!.retry(); });
    expect([flaky.mock.calls.length, snaps.at(-1)?.data]).toEqual([2, pinnedNaval.naval_a4]);

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => pinnedNaval.naval_a2 })));
    clearNavalEvaluationSlice('naval_a2');
    expect(peekNavalEvaluation('naval_a2')).toBeNull();
    const loaded = await loadNavalEvaluation(2);
    expect([loaded.meta.slice.age, peekNavalEvaluation('naval_a2')]).toEqual([2, loaded]);
  });
});
