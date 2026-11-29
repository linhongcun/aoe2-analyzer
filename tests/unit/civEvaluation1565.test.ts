/**
 * Issue 1565: Comprehensive unit test suite for 6-axis naval objective evaluation (3 ages),
 * 28-unit Dock pool audit, DE 188329 naval red-lines, compare.ts ?theater=naval URL codec,
 * useNavalEvaluation 3 concurrency races, NumWrappedText regex, and React 18 SSR dual paths.
 * Imports all new exports to keep ts-prune unused:check at zero.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { civByEn } from '../../src/data';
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
import { CompareEvaluation } from '../../src/features/compare/components/CompareEvaluation';
import { CompareNavalBoard } from '../../src/features/compare/components/CompareNavalBoard';
import { CompareRubric } from '../../src/features/compare/components/CompareRubric';
import { NumWrappedText } from '../../src/shared/ui/widgets';
import {
  buildAllNavalEvaluations,
  buildNavalEvaluation,
  civEvaluationNavalDestForAge,
  formatCivEvaluationJson,
  loadCivEvalContext,
} from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const pinnedNaval = Object.fromEntries(
  ALL_NAVAL_SLICES.map((s) => [navalSliceKey(s.age), JSON.parse(readFileSync(civEvaluationNavalDestForAge(s.age), 'utf8')) as NavalEvaluationData]),
) as Record<NavalEvalSliceKey, NavalEvaluationData>;

const navalScoreIndex = { galley: 0, fire: 1, hulk: 2, demo: 3, siege_ship: 4, water_eco: 5 } as const;
type NavalScoreAxis = keyof typeof navalScoreIndex;

function maxTwoPointWindow(slice: NavalEvaluationData, axis: NavalScoreAxis): [number, number] {
  const vals = Object.values(slice.civs)
    .filter((entry) => entry.axes[axis].status === 'ok')
    .map((entry) => entry.scores[navalScoreIndex[axis]]!);
  let maxCount = 0;
  for (let lo10 = 0; lo10 <= 80; lo10++) {
    const count = vals.filter((v) => v >= lo10 / 10 - 1e-9 && v <= (lo10 + 20) / 10 + 1e-9).length;
    if (count > maxCount) maxCount = count;
  }
  return [maxCount, vals.length];
}

describe('Issue 1565: 28 项船坞单位池审计与 DE 188329 海战红线全集', () => {
  it('28 项船坞单位 0 重复/0 遗漏，全 25 战船耗金，同名楼船 1948 vs 1750 按 ID 严格隔离', () => {
    const poolAudit: NavalPoolAuditResult = auditNavalUnitPool(CORE);
    expect(poolAudit).toEqual({
      dockTotal: 28,
      combatAssignedCount: 25,
      ecoShipCount: 3,
      duplicates: [],
      unassigned: [],
      missingInCore: [],
      nonDockInPool: [],
    });
    expect([NAVAL_ECO_SHIP_IDS.size, NAVAL_UNIQUE_UNIT_IDS.size, NAVAL_REGIONAL_UNIT_IDS.size]).toEqual([3, 6, 5]);
    expect(Object.keys(NAVAL_COMBAT_BRANCHES)).toEqual(['galley', 'fire', 'hulk', 'demo', 'siege_ship']);
    expect(Object.keys(NAVAL_AXIS_BONUS_RE)).toEqual(['galley', 'fire', 'hulk', 'demo', 'siege_ship']);
    expect(navalUnitDisplayName({ id: 1948, zh: '楼船' })).toBe('楼船（东亚攻城舰）');
    expect(navalUnitDisplayName({ id: 1750, zh: '楼船' })).toBe('楼船（达罗毗荼重型独特战船）');
    expect(DEFAULT_NAVAL_SLICE).toEqual({ age: 4, goldState: 'full', theater: 'naval' });
    expect(NAVAL_SLICE_KEYS).toEqual(['naval_a4', 'naval_a3', 'naval_a2']);
    expect(navalSliceFilename(4)).toBe('civ_evaluation_naval_a4.json');
    expect([EVAL_THEATER_ZH.naval, EVAL_THEATER_SHORT_ZH.naval]).toEqual(['海战能力', '海战']);
    expect(DOCK_FORM_TARGET_BY_AGE).toEqual({ 2: 'unit:133', 3: 'unit:47', 4: 'unit:51' });
    expect(NAVAL_ECO_TECH_IDS[4]).toContain(373);
    expect([typeof buildAllNavalEvaluations, typeof evaluateNavalCombatAxes, typeof evaluateNavalWaterEcoAxis]).toEqual(['function', 'function', 'function']);

    for (const branches of Object.values(NAVAL_COMBAT_BRANCHES)) {
      for (const b of branches) {
        for (const uid of b.unitIds) expect((CORE.unitById[uid]!.cost.Gold ?? 0) > 0, `unit ${uid}`).toBe(true);
      }
    }
    const a4 = pinnedNaval.naval_a4;
    for (const eastAsia of ['Chinese', 'Jurchens', 'Shu', 'Wei', 'Wu']) {
      expect(a4.civs[eastAsia]!.axes.siege_ship.lines.some((l) => l.id === 1948 && l.zh === '楼船（东亚攻城舰）')).toBe(true);
      expect(a4.civs[eastAsia]!.axes.hulk.lines.some((l) => l.id === 1948 || l.id === 1750)).toBe(false);
    }
    expect(a4.civs.Dravidians!.axes.hulk.lines.some((l) => l.id === 1750 && l.zh === '楼船（达罗毗荼重型独特战船）' && l.unique)).toBe(true);
    expect(a4.civs.Dravidians!.axes.siege_ship.lines.some((l) => l.id === 691)).toBe(true);
    expect(a4.civs.Dravidians!.axes.siege_ship.lines.some((l) => l.id === 1750 || l.id === 1948)).toBe(false);
  });

  it('6 国缺爆破、全 56 国喷火与攻城舰互斥分区、单文明独特船缺科修复与帝王 6 轴反塌缩 (<80%)', () => {
    const noDemoCivs = ['Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings'];
    for (const key of NAVAL_SLICE_KEYS) {
      const slice = pinnedNaval[key];
      expect(Object.keys(slice.civs), key).toHaveLength(56);
      for (const [civEn, entry] of Object.entries(slice.civs)) {
        for (let i = 0; i < 6; i++) expect(Number.isFinite(entry.scores[i]), `${key} ${civEn}[${i}]`).toBe(true);
        expect(entry.axes.fire.status).toBe('ok');
        expect(entry.axes.fire.score).toBeGreaterThan(0);
        if (noDemoCivs.includes(civEn)) {
          expect(entry.axes.demo.status).toBe('missing-line');
          expect(entry.axes.demo.score).toBe(0);
        } else {
          expect(entry.axes.demo.status).toBe('ok');
          expect(entry.axes.demo.score).toBeGreaterThan(0);
        }
        expect(entry.axes.siege_ship.status).toBe(slice.meta.slice.age < 4 ? 'age-locked' : 'ok');
      }
    }

    const a4 = pinnedNaval.naval_a4;
    const siegeCounts = { cannon: 0, catapult: 0, dromon: 0, louchuan: 0 };
    for (const entry of Object.values(a4.civs)) {
      const id = entry.axes.siege_ship.lines[0]!.id;
      if (id === 420 || id === 691) siegeCounts.cannon++;
      else if (id === 2633) siegeCounts.catapult++;
      else if (id === 1795) siegeCounts.dromon++;
      else if (id === 1948) siegeCounts.louchuan++;
    }
    expect(siegeCounts).toEqual({ cannon: 35, catapult: 11, dromon: 5, louchuan: 5 });

    const u1302 = CORE.unitById[1302]!;
    const r1302 = buildUnitCivRank(simCtx, u1302, 4);
    expect(computeNavalMissingTechs(ctx, simCtx, u1302, r1302.rows[0]!, 'Chinese', 4, civStatus(ctx.trees, 'Chinese')).map((t) => t.id)).toContain(907);
    expect(a4.civs.Chinese!.axes.fire.lines[0]!.id).toBe(1302);
    expect(a4.civs.Chinese!.axes.fire.lines[0]!.summary).toContain('缺外板平接船体');
    expect(a4.civs.Portuguese!.axes.galley.lines.some((l) => l.id === 1006 && l.summary.includes('缺造船匠'))).toBe(true);

    for (let i = 0; i < NAVAL_AXES.length; i++) {
      const key = NAVAL_AXES[i]!.key;
      const vals = Object.values(a4.civs)
        .filter((e) => e.axes[key].status === 'ok')
        .map((e) => e.scores[i]!);
      let maxIn2Pt = 0;
      for (let lo = 0; lo <= 80; lo++) {
        const cnt = vals.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length;
        if (cnt > maxIn2Pt) maxIn2Pt = cnt;
      }
      expect(maxIn2Pt / vals.length, key).toBeLessThan(0.8);
    }

    expect([
      techCostMultiplier(ctx.armyResearch, 'Turks', 376),
      techCostMultiplier(ctx.armyResearch, 'Italians', 376),
      techCostMultiplier(ctx.armyResearch, 'Franks', 376),
    ]).toEqual([0.5, 0.75, 1]);
    expect(computeNavalUnitPower('fire', u1302, r1302.rows[0]!, {})).toBeGreaterThan(0);
    expect(topNavalAxes(a4.civs.Byzantines!)[0]?.key).toBe('fire');
  });

  it('反失真红线：船坞 45 vs 巨港 1189、波斯 409、印加排除、高丽文案、玛雅成对防扣分与零禁用玩家字符', () => {
    const { naval_a4: a4, naval_a3: a3, naval_a2: a2 } = pinnedNaval;
    for (const [civEn, entry] of Object.entries(a4.civs)) {
      const dc = entry.axes.water_eco.defenseCheck;
      if (civEn === 'Malay') {
        expect(dc.buildingId).toBe(1189);
        expect(dc.canShoot).toBe(true);
        if (dc.canShoot) expect([dc.atk, dc.antiShipBonus, dc.rng, dc.baseProj, dc.maxProj]).toEqual([8, 8, 10, 4, 14]);
      } else {
        expect(dc.buildingId, civEn).toBe(45);
        expect(dc.canShoot, civEn).toBe(false);
        expect('atk' in dc || 'rng' in dc || 'maxProj' in dc, civEn).toBe(false);
      }
    }
    expect([a3.civs.Malay!.axes.water_eco.defenseCheck.canShoot, a2.civs.Malay!.axes.water_eco.defenseCheck.canShoot]).toEqual([true, false]);
    expect(garrisonArrowsFor(ctx, CORE.buildingById[1189]!, 4).Malay?.maxProjectiles).toBe(14);

    expect(a2.civs.Persians!.axes.water_eco.factors.join(' ')).toContain('码头工作效率 +10%');
    expect(a3.civs.Persians!.axes.water_eco.factors.join(' ')).toContain('码头工作效率 +15%');
    expect(a4.civs.Persians!.axes.water_eco.factors.join(' ')).toContain('码头工作效率 +20%');
    expect(a4.civs.Incas!.axes.water_eco.factors.join(' ')).not.toContain('码头木材费用');
    expect(a4.civs.Malians!.axes.water_eco.factors.join(' ')).toContain('127.5 木');
    expect(a4.civs.Vikings!.axes.water_eco.factors.join(' ')).toContain('127.5 木');
    expect(a4.civs.Koreans!.axes.water_eco.factors.join(' ')).toContain('战船的木材费用 -20%');
    expect(a4.civs.Koreans!.axes.water_eco.factors.join(' ')).not.toContain('远程士兵和步兵');

    expect(a2.civs.Mayans!.axes.water_eco.score).toBe(a2.civs.Franks!.axes.water_eco.score);
    expect(a3.civs.Mayans!.axes.water_eco.score).toBe(a3.civs.Britons!.axes.water_eco.score);
    expect(a4.civs.Mayans!.axes.water_eco.unmodeled.join(' ')).toContain('×0.87');
    expect(a4.civs.Mayans!.axes.water_eco.unmodeled.join(' ')).toContain('不作单边扣分');

    expect(a4.civs.Turks!.axes.fire.unmodeled.join(' ')).toContain('燃烧弹');
    expect(a3.civs.Wu!.axes.demo.unmodeled.join(' ')).toContain('赤壁战术');
    expect(a4.civs.Wu!.axes.demo.unmodeled.join(' ')).toContain('赤壁战术');
    expect(a3.civs.Wu!.axes.fire.unmodeled.join(' ')).not.toContain('赤壁战术');
    expect(a4.civs.Wu!.axes.fire.unmodeled.join(' ')).not.toContain('赤壁战术');
    expect(a4.civs.Spanish!.axes.siege_ship.unmodeled.join(' ')).toContain('炮舰攻击移动目标的准确度提高');
    expect(a4.civs.Byzantines!.axes.siege_ship.unmodeled.filter((s) => s.includes('希腊之火'))).toHaveLength(1);
    expect(a4.civs.Armenians!.axes.demo.unmodeled.join(' ')).toContain('奇里乞亚舰队');

    expect(a4.civs.Incas!.axes.water_eco.factors.join(' ')).not.toContain('渔船造价');
    expect(a4.civs.Mayans!.axes.water_eco.factors.join(' ')).not.toContain('渔船造价');
    expect(a2.civs.Italians!.axes.water_eco.factors.join(' ')).toContain('渔船造价 -15%');
    expect(a3.civs.Italians!.axes.water_eco.factors.join(' ')).toContain('渔船造价 -15%');
    expect(a4.civs.Italians!.axes.water_eco.factors.join(' ')).toContain('渔船造价 -15%');
    expect(a2.civs.Italians!.axes.water_eco.factors.join(' ')).not.toContain('海战/码头相关科技费用折价');

    const forbiddenPlayerText = /[→←↑↓]|[\u{1F300}-\u{1FAFF}]|civ_evaluation|unit:\d|class:\d|res:\d/u;
    for (const key of NAVAL_SLICE_KEYS) {
      const slice = pinnedNaval[key];
      const strings: string[] = [slice.rubric.summary, ...slice.rubric.cards.flatMap((c) => [c.title, c.body])];
      for (const entry of Object.values(slice.civs)) {
        for (const ax of ['galley', 'fire', 'hulk', 'demo', 'siege_ship'] as const) {
          const d = entry.axes[ax];
          strings.push(...d.lines.flatMap((l) => [l.zh, l.summary]), ...d.bonuses, ...d.gaps, ...d.unmodeled, ...(d.emptyReason ? [d.emptyReason] : []));
        }
        const we = entry.axes.water_eco;
        strings.push(...we.factors, ...we.gaps, ...we.unmodeled, we.defenseCheck.buildingZh, we.defenseCheck.summary);
      }
      for (const s of strings) expect(forbiddenPlayerText.test(s), `${key}: ${s}`).toBe(false);
    }
  });

  it('Issue 1679 精确 5 艘满额多弹丸战船命中，其余 20 艘战斗船全部为 1', () => {
    const expectedHits = new Map([
      [250, 4],
      [533, 4],
      [2626, 3],
      [2627, 3],
      [2628, 3],
    ]);
    const ids: number[] = [];
    for (const branches of Object.values(NAVAL_COMBAT_BRANCHES)) {
      for (const branch of branches) {
        for (const uid of branch.unitIds) {
          ids.push(uid);
          expect(modeledFullProjectiles(CORE.unitById[uid]!), `unit ${uid}`).toBe(expectedHits.get(uid) ?? 1);
        }
      }
    }
    expect(ids).toHaveLength(25);
    expect(new Set(ids).size).toBe(25);
    expect(ids.filter((id) => expectedHits.has(id)).sort((a, b) => a - b)).toEqual([250, 533, 2626, 2627, 2628]);
  });
  it('Issue 1679 galley/hulk 先单发折算再乘一次发数，fire/demo/siege_ship 零外溢', () => {
    const u533 = CORE.unitById[533]!;
    const single533 = { ...u533, totalProjectiles: 1 };
    const row533 = buildUnitCivRank(simCtx, u533, 4).rows.find((r) => r.civ === 'Vikings')!;
    const lowRow = { ...row533, atk: 4, rof: 2, dps: 2 };
    const galleyRatio = computeNavalUnitPower('galley', u533, lowRow, {}) / computeNavalUnitPower('galley', single533, lowRow, {});
    expect(galleyRatio).toBeCloseTo(Math.pow(4, 0.42), 10);
    const wrongArmorOnceRatio = Math.pow((0.55 * 16 + 0.45 * Math.max(1, 16 - 5)) / 2 / ((0.55 * 4 + 0.45 * Math.max(1, 4 - 5)) / 2), 0.42);
    expect(Math.abs(galleyRatio - wrongArmorOnceRatio)).toBeGreaterThan(0.1);
    expect(Math.abs(galleyRatio - Math.pow(16, 0.42))).toBeGreaterThan(0.5);
    for (const [uid, age, civEn] of [
      [2626, 2, 'Franks'],
      [2628, 4, 'Italians'],
    ] as const) {
      const unit = CORE.unitById[uid]!;
      const row = buildUnitCivRank(simCtx, unit, age).rows.find((r) => r.civ === civEn)!;
      const ratio = computeNavalUnitPower('hulk', unit, row, {}) / computeNavalUnitPower('hulk', { ...unit, totalProjectiles: 1 }, row, {});
      expect(ratio, `hulk ${uid}`).toBeCloseTo(Math.pow(3, 0.38), 10);
    }
    for (const axis of ['fire', 'demo', 'siege_ship'] as const) {
      expect(computeNavalUnitPower(axis, u533, lowRow, {}), axis).toBe(computeNavalUnitPower(axis, single533, lowRow, {}));
    }
  });
  it('Issue 1679 封建分数不变且趸船证据保留单发攻击并标明每轮 ×3', () => {
    const a2 = pinnedNaval.naval_a2;
    for (const [civEn, galleyScore, hulkScore] of [
      ['Vikings', 6.9, 6.8],
      ['Portuguese', 7.5, 7.6],
      ['Koreans', 6.9, 6.8],
      ['Italians', 6.0, 6.0],
    ] as const) {
      expect(a2.civs[civEn]!.scores[0], `${civEn} galley`).toBe(galleyScore);
      expect(a2.civs[civEn]!.scores[2], `${civEn} hulk`).toBe(hulkScore);
    }
    expect(a2.civs.Vikings!.axes.hulk.lines[0]!.summary).toContain('5 攻 / 每轮 ×3');
  });
  it('Issue 1679 城堡长船四国晋升与高丽趸船重排，未建模告警保留', () => {
    const a3 = pinnedNaval.naval_a3;
    for (const [civEn, score] of [
      ['Vikings', 9.7],
      ['Danes', 9.6],
      ['Varangians', 9.6],
      ['Saxons', 9.5],
    ] as const) {
      expect(a3.civs[civEn]!.scores[0], civEn).toBe(score);
      expect(a3.civs[civEn]!.axes.galley.lines[0]!.id, civEn).toBe(250);
    }
    expect(a3.civs.Portuguese!.scores[0]).toBe(8.3);
    expect(a3.civs.Italians!.scores[0]).toBe(6.0);
    const koreans = a3.civs.Koreans!.axes.hulk;
    expect(a3.civs.Koreans!.scores[2]).toBe(7.0);
    expect(koreans.lines.map((line) => line.id)).toEqual([2627, 831]);
    expect(koreans.unmodeled.join(' ')).toContain('充能远程攻击、多弹丸 / 副弹丸、固有溅射伤害');
  });
  it('Issue 1679 帝王分布、首条代表舰、无倒挂与 2 分窗集中度锁定', () => {
    const { naval_a3: a3, naval_a4: a4 } = pinnedNaval;
    for (const [civEn, score] of [
      ['Vikings', 9.8],
      ['Varangians', 9.8],
      ['Danes', 9.7],
      ['Saxons', 9.4],
    ] as const) {
      expect(a4.civs[civEn]!.scores[0], civEn).toBe(score);
      expect(a4.civs[civEn]!.axes.galley.lines[0]!.id, civEn).toBe(533);
    }
    expect(a4.civs.Vikings!.scores[0]).toBeGreaterThanOrEqual(a4.civs.Varangians!.scores[0]);
    expect(a4.civs.Portuguese!.scores[0]).toBeGreaterThanOrEqual(9.0);
    expect(a4.civs.Koreans!.scores[0]).toBeGreaterThanOrEqual(9.0);
    expect(a4.civs.Saracens!.scores[0]).toBeGreaterThanOrEqual(8.3);
    for (const civEn of ['Italians', 'Spanish', 'Malay'] as const) expect(a4.civs[civEn]!.scores[0], civEn).toBeGreaterThanOrEqual(8.0);
    for (const civEn of ['Portuguese', 'Koreans', 'Saracens'] as const) {
      expect(a4.civs[civEn]!.scores[0], `${civEn} a4<a3`).toBeGreaterThanOrEqual(a3.civs[civEn]!.scores[0]!);
    }
    expect(a4.civs.Portuguese!.scores[2]).toBe(9.4);
    expect(a4.civs.Berbers!.scores[2]).toBe(9.4);
    expect(a4.civs.Vikings!.scores[2]).toBe(9.3);
    expect(a4.civs.Koreans!.axes.hulk.lines.map((line) => line.id)).toEqual([2628, 832]);
    expect(a4.civs.Dravidians!.axes.hulk.lines.map((line) => line.id)).toEqual([2628, 1750]);
    expect(a4.civs.Koreans!.axes.hulk.unmodeled.join(' ')).toContain('充能远程攻击、多弹丸 / 副弹丸、额外弹矢 · 神机箭、固有溅射伤害');
    expect(a4.civs.Dravidians!.axes.hulk.unmodeled.join(' ')).toContain('多弹丸 / 副弹丸');
    expect(maxTwoPointWindow(a4, 'galley')).toEqual([22, 56]);
    expect(maxTwoPointWindow(a4, 'hulk')).toEqual([22, 56]);
    expect(maxTwoPointWindow(a4, 'demo')).toEqual([25, 50]);
    for (const axis of Object.keys(navalScoreIndex) as NavalScoreAxis[]) {
      const [count, total] = maxTwoPointWindow(a4, axis);
      expect(count / total, axis).toBeLessThan(0.8);
    }
  });
  it('Issue 1679 三时代 176 条命中证据全覆盖，20 艘非命中船 0 误标', () => {
    const projectileByUnit: Readonly<Record<number, number>> = { 250: 4, 533: 4, 2626: 3, 2627: 3, 2628: 3 };
    const hitCounts = [0, 0, 0];
    let totalHits = 0;
    for (const key of NAVAL_SLICE_KEYS) {
      const slice = pinnedNaval[key];
      for (const entry of Object.values(slice.civs)) {
        for (const axis of ['galley', 'fire', 'hulk', 'demo', 'siege_ship'] as const) {
          for (const line of entry.axes[axis].lines) {
            const projectiles = projectileByUnit[line.id];
            if (!projectiles) {
              expect(line.summary, `${key} ${line.id}`).not.toContain('每轮 ×');
              continue;
            }
            const token = `每轮 ×${projectiles}`;
            const tokenIndex = line.summary.indexOf(token);
            expect(tokenIndex, `${key} ${line.id} ${line.summary}`).toBeGreaterThan(0);
            const beforeToken = line.summary.slice(0, tokenIndex);
            expect(beforeToken.endsWith(' / ')).toBe(true);
            expect(beforeToken.slice(0, -3).split(' / ')[1]).toMatch(/^\d+(?:\.\d+)? 攻(?: 全站 #1\/\d+)?$/);
            hitCounts[slice.meta.slice.age - 2]!++;
            totalHits++;
          }
        }
      }
    }
    expect(hitCounts).toEqual([56, 60, 60]);
    expect(totalHits).toBe(176);
    expect(pinnedNaval.naval_a4.civs.Portuguese!.axes.galley.unmodeled.join(' ')).toContain('直线穿透');
  });
  it('实时构建子集复现一致性（封建单切面轻量核对）', () => {
    const opts: EvaluateNavalCivsOptions = { civList: ['Vikings', 'Malay', 'Mayans'] };
    const liveA2 = evaluateNavalCivs(ctx, 2, opts);
    expect(liveA2.civs.Vikings).toEqual(pinnedNaval.naval_a2.civs.Vikings);
    expect(liveA2.civs.Malay).toEqual(pinnedNaval.naval_a2.civs.Malay);
    expect(liveA2.civs.Mayans).toEqual(pinnedNaval.naval_a2.civs.Mayans);
    expect(formatCivEvaluationJson(buildNavalEvaluation(ctx, { age: 2, civList: ['Vikings'] }))).toContain('"theater":"naval"');
    expect(buildNavalSliceSummary('188329', 4)).toContain('海战能力 · 帝王时代');
    expect(buildNavalSliceSummary('188329', 3)).toContain('攻城舰船线显式标为「未解锁」');
    expect(buildNavalRubric('188329', '2026-10-28', 4).cards).toHaveLength(4);
  });
});

describe('Issue 1565: URL 编解码、useNavalEvaluation 并发状态机、NumWrappedText 与 SSR 双路径', () => {
  let view: ReactTestRenderer | undefined;
  afterEach(() => {
    if (view) act(() => view!.unmount());
    view = undefined;
    vi.unstubAllGlobals();
    clearNavalEvaluationSlice('naval_a4');
    clearNavalEvaluationSlice('naval_a3');
    clearNavalEvaluationSlice('naval_a2');
  });

  it('compare.ts 编解码 ?theater=naval、剥离 gold=none、深链 ignoredNavalGold 与非法 theater 回退', () => {
    const landDef = resolveCompareQuery('?a=Vikings&b=Koreans&theater=land');
    expect(landDef).toMatchObject({ theater: 'land', invalidTheater: false, ignoredNavalGold: false, needsReplace: true });
    expect(landDef.search).toBe('?a=Vikings&b=Koreans');

    const naval = resolveCompareQuery('?a=Vikings&b=Koreans&theater=naval&age=3');
    expect(naval).toMatchObject({ theater: 'naval', age: 3, gold: 'full', invalidTheater: false, ignoredNavalGold: false, needsReplace: false });
    expect(swapCompareCivilizations(naval.search)).toBe('?a=Koreans&b=Vikings&theater=naval&age=3');
    expect(selectCompareCivilization(naval.search, 'a', 'Malay')).toBe('?a=Malay&b=Koreans&theater=naval&age=3');
    expect(selectCompareEvalSlice(naval.search, { theater: 'land' })).toBe('?a=Vikings&b=Koreans&age=3');
    expect(selectCompareEvalSlice('?a=Vikings&b=Koreans&gold=none', { theater: 'naval' })).toBe('?a=Vikings&b=Koreans&theater=naval');

    const deep = resolveCompareQuery('?a=Vikings&b=Koreans&theater=naval&gold=none');
    expect(deep).toMatchObject({ theater: 'naval', gold: 'full', ignoredNavalGold: true, invalidEval: false, needsReplace: true });
    expect(deep.search).toBe('?a=Vikings&b=Koreans&theater=naval');
    expect(selectCompareEvalSlice('?a=Vikings&b=Koreans&theater=naval&gold=none', {})).toBe('?a=Vikings&b=Koreans&theater=naval');

    const badTheater = resolveCompareQuery('?a=Vikings&b=Koreans&theater=air&age=3');
    expect(badTheater).toMatchObject({ a: 'Vikings', b: 'Koreans', theater: 'land', age: 3, invalidTheater: true, invalidEval: false });
    expect(badTheater.search).toBe('?a=Vikings&b=Koreans&age=3');
    expect(selectCompareEvalSlice('?a=Vikings&b=Koreans&theater=air', {})).toBe('?a=Vikings&b=Koreans');
  });

  it('useNavalEvaluation 并发状态机：默认 0 加载、chunk 失败重试恢复、fail->land->naval 无旧错、在途切回 0 骨架闪现', async () => {
    const snapshots: NavalEvaluationState[] = [];
    function Harness({ age, enabled, loader }: { age: 2 | 3 | 4; enabled: boolean; loader: () => Promise<NavalLoaderMod> }) {
      snapshots.push(useNavalEvaluation(age, enabled, undefined, loader));
      return null;
    }

    const idleLoader = vi.fn<() => Promise<NavalLoaderMod>>();
    await act(async () => {
      view = create(h(Harness, { age: 4, enabled: false, loader: idleLoader }));
    });
    expect(idleLoader).not.toHaveBeenCalled();

    let loadCalls = 0;
    const mockCache = new Map<NavalEvalSliceKey, NavalEvaluationData>();
    const fakeMod: NavalLoaderMod = {
      peekNavalEvaluation: (k) => mockCache.get(k) ?? null,
      clearNavalEvaluationSlice: (k) => {
        mockCache.delete(k);
      },
      loadNavalEvaluation: vi.fn(async (age = 4) => {
        const data = pinnedNaval[navalSliceKey(age)];
        mockCache.set(navalSliceKey(age), data);
        return data;
      }),
    };
    const flakyLoader = vi.fn(async () => {
      if (++loadCalls === 1) throw new Error('chunk network error');
      return fakeMod;
    });
    await act(async () => {
      view!.update(h(Harness, { age: 4, enabled: true, loader: flakyLoader }));
    });
    expect(snapshots.at(-1)?.error).toBe(true);
    await act(async () => {
      snapshots.at(-1)!.retry();
    });
    expect(flakyLoader).toHaveBeenCalledTimes(2);
    expect(snapshots.at(-1)?.data).toBe(pinnedNaval.naval_a4);

    act(() => view!.unmount());
    let fetchAttempt = 0;
    let resolveSecond!: (d: NavalEvaluationData) => void;
    const mod2Cache = new Map<NavalEvalSliceKey, NavalEvaluationData>();
    const mod2: NavalLoaderMod = {
      peekNavalEvaluation: (k) => mod2Cache.get(k) ?? null,
      clearNavalEvaluationSlice: (k) => {
        mod2Cache.delete(k);
      },
      loadNavalEvaluation: vi.fn((age = 3) => {
        if (++fetchAttempt === 1) return Promise.reject(new Error('500'));
        return new Promise<NavalEvaluationData>((res) => {
          resolveSecond = (d) => {
            mod2Cache.set(navalSliceKey(age), d);
            res(d);
          };
        });
      }),
    };
    const loader2 = vi.fn(async () => mod2);
    snapshots.length = 0;
    await act(async () => {
      view = create(h(Harness, { age: 3, enabled: true, loader: loader2 }));
    });
    expect(snapshots.at(-1)?.error).toBe(true);
    await act(async () => {
      view!.update(h(Harness, { age: 3, enabled: false, loader: loader2 }));
    });
    const beforeReenter = snapshots.length;
    await act(async () => {
      view!.update(h(Harness, { age: 3, enabled: true, loader: loader2 }));
    });
    expect(snapshots.slice(beforeReenter).every((s) => !s.error)).toBe(true);

    await act(async () => {
      view!.update(h(Harness, { age: 3, enabled: false, loader: loader2 }));
    });
    await act(async () => {
      resolveSecond(pinnedNaval.naval_a3);
    });
    const beforeReturn = snapshots.length;
    await act(async () => {
      view!.update(h(Harness, { age: 3, enabled: true, loader: loader2 }));
    });
    expect(snapshots.slice(beforeReturn).every((s) => s.data === pinnedNaval.naval_a3 && !s.error)).toBe(true);
    expect(fetchAttempt).toBe(2);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => pinnedNaval.naval_a2 })),
    );
    clearNavalEvaluationSlice('naval_a2');
    expect(peekNavalEvaluation('naval_a2')).toBeNull();
    const loadedA2 = await loadNavalEvaluation(2);
    expect(loadedA2.meta.slice.age).toBe(2);
    expect(peekNavalEvaluation('naval_a2')).toBe(loadedA2);
  });

  it('NumWrappedText 修正正则覆盖海战样本，且 CompareEvaluation SSR 双路径均 0 异常', () => {
    const samples = [
      '#1/20',
      '#1/37',
      '20.00 DPS',
      '15 HP/min',
      '×0.87',
      '66.67 木',
      '2130 食物',
      '3 倍',
      '0.45 食物/秒',
      '2.5 格溅射',
      '+5 人口空间',
      '14 箭',
      '2/9 甲',
      '127.5 木',
      '0–10',
      '6 维',
      '56 国',
    ];
    for (const s of samples) {
      expect(renderToStaticMarkup(h(NumWrappedText, { text: `文本 ${s} 结束` })), s).toContain(`<span class="num nw">${s}</span>`);
    }

    const vikings = civByEn('Vikings')!;
    const koreans = civByEn('Koreans')!;
    const lazySsr = renderToStaticMarkup(
      h(MemoryRouter, null, h(CompareEvaluation, { a: vikings, b: koreans, theater: 'naval', age: 4, initialNavalData: pinnedNaval.naval_a4 })),
    );
    expect(lazySsr).toContain('compare-eval-loading');

    const syncSsr = renderToStaticMarkup(
      h(
        MemoryRouter,
        null,
        h(CompareEvaluation, {
          a: vikings,
          b: koreans,
          theater: 'naval',
          age: 4,
          initialNavalData: pinnedNaval.naval_a4,
          NavalBoardComponent: CompareNavalBoard,
        }),
      ),
    );
    expect(syncSsr).toContain('id="ctab"');
    expect(syncSsr).toContain('无此舰种');
    expect(syncSsr).toContain('全部战斗舰船均耗黄金，缺金对照仅适用于陆战。');
    const ecoHtml = renderToStaticMarkup(
      h(MemoryRouter, null, h(CompareNavalBoard, { a: civByEn('Malay')!, b: civByEn('Mayans')!, data: pinnedNaval.naval_a4, expanded: { water_eco: true } })),
    );
    expect(ecoHtml).toContain('船坞 / 巨港防御核验');
    expect(ecoHtml).toContain('不作单边扣分');
    const castleHtml = renderToStaticMarkup(
      h(MemoryRouter, null, h(CompareNavalBoard, { a: vikings, b: koreans, data: pinnedNaval.naval_a3, expanded: { siege_ship: true } })),
    );
    expect(castleHtml).toContain('城堡时代尚未解锁攻城舰船');
    const card4Note =
      '同型满额弹丸按单位 PK 的发数计分。维京长船系先折算单发护甲影响，再计每轮 ×4，趸船系按单发输出计每轮 ×3。独立副弹丸、散射、溅射和充能等附加效果仍在未折算项单列。';
    expect(buildNavalRubric('188329', '2026-10-28', 4).cards[3]!.body.endsWith(card4Note)).toBe(true);
    const rubricHtml = renderToStaticMarkup(h(CompareRubric, { rubric: pinnedNaval.naval_a4.rubric }));
    expect(rubricHtml).toContain('<span class="num nw">每轮 ×4</span>');
    expect(rubricHtml).toContain('<span class="num nw">每轮 ×3</span>');
    const galleyHtml = renderToStaticMarkup(
      h(MemoryRouter, null, h(CompareNavalBoard, { a: vikings, b: civByEn('Portuguese')!, data: pinnedNaval.naval_a4, expanded: { galley: true } })),
    );
    expect(galleyHtml).toContain('<span class="num nw">全站 #1/4</span>');
    expect(galleyHtml).toContain('<span class="num nw">每轮 ×4</span>');
    const numSpans = [...galleyHtml.matchAll(/<span class="num nw">([^<]*)<\/span>/g)].map((m) => m[1]!);
    expect(numSpans.some((s) => s.includes(' / '))).toBe(false);
    expect(galleyHtml).not.toContain('<span class="num nw">全站 #1/4 / 每轮 ×4</span>');
    expect(galleyHtml).not.toContain('<span class="num nw">每轮 ×4 / 10 射程</span>');
  });
});
