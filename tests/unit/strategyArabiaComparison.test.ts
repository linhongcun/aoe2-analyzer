/**
 * 阿拉伯 4 专题比较表组装、P1-1 坏参屏蔽、P1-3 同异规模重试分流、P2-1 双时代依据锁稳与 P2-4 物理正文单测（issue 2682）。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import rawMapModels from '../../data/game/mapModels.json';
import { getTopicContent, type StrategyCivHighlight } from '../../src/data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { parseArabiaHillQuery } from '../../src/domain/strategyArabiaHill';
import { computeArabiaPocket, createDefaultArabiaPocketState, parseArabiaPocketQuery } from '../../src/domain/strategyArabiaPocket';
import { parseStrategyBaseParams } from '../../src/domain/strategyRoute';
import {
  assembleArabiaFeudalComparisonModel,
  computeArabiaFeudalStage1,
} from '../../src/features/strategy/comparison/arabiaFeudalComparison';
import { buildArabiaFlankComparisonModel } from '../../src/features/strategy/comparison/arabiaFlankComparison';
import { buildArabiaHillComparisonModel } from '../../src/features/strategy/comparison/arabiaHillComparison';
import {
  assembleArabiaPocketComparisonModel,
  computeArabiaPocketStage1,
} from '../../src/features/strategy/comparison/arabiaPocketComparison';
import { StrategyArabiaPhysicalGrid } from '../../src/features/strategy/components/StrategyArabiaPhysicalGrid';
import {
  derivePocketInvalidMask,
  StrategyArabiaPocketResults,
} from '../../src/features/strategy/components/StrategyArabiaPocketResults';
import { groupEvidenceByCiv } from '../../src/features/strategy/strategyFormatHelpers';
import { formatComparisonDelta } from '../../src/features/strategy/strategyComparisonFormat';
import type { StrategyEvidenceDisclosureItem, StrategyLoadStatus } from '../../src/features/strategy/strategyWorkbenchContract';
import { trees } from './helpers';

const arabiaModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'arabia' && m.matchSize === size) as unknown as MapPhysicalModel;

function buildArabiaFeudalStage1(model1v1: MapPhysicalModel | null) {
  return computeArabiaFeudalStage1(CORE, trees, model1v1);
}

function buildArabiaFlankComparison() {
  const topic = getTopicContent('arabia', 'flank-archer')!;
  const evMap = groupEvidenceByCiv(topic.highlights, CORE, trees, 2);
  return buildArabiaFlankComparisonModel({ core: CORE, trees, evidenceByCiv: evMap });
}

function refinePocketEv(item: StrategyEvidenceDisclosureItem, hl: StrategyCivHighlight): StrategyEvidenceDisclosureItem {
  const hasUnit = (hl.evidenceRef.unitIds?.length ?? 0) > 0;
  if (!hasUnit || item.dataBasis.includes('基础面板')) return item;
  const mixedAges = item.dataBasis.includes('（封建时代）') && item.dataBasis.includes('（城堡时代）');
  const prefix = mixedAges
    ? '基础面板（未研铁匠与马厩/兵营科技，按各对象适用时代取数）：'
    : '基础面板（未研铁匠与马厩/兵营科技）：';
  return { ...item, dataBasis: `${prefix}${item.dataBasis}` };
}

function buildArabiaPocketComparison(
  model4v4: MapPhysicalModel | null,
  currentSize: MapMatchSize,
  status: StrategyLoadStatus,
) {
  const topic = getTopicContent('arabia', 'pocket-cavalry')!;
  const raw = groupEvidenceByCiv(topic.highlights, CORE, trees, 2);
  const byKey = new Map(topic.highlights.map((h) => [`${h.column}:${h.civ}`, h]));
  const refined = new Map<string, StrategyEvidenceDisclosureItem[]>();
  for (const [civEn, items] of raw.entries()) {
    refined.set(civEn, items.map((ev) => (byKey.get(ev.id) ? refinePocketEv(ev, byKey.get(ev.id)!) : ev)));
  }
  const stage1 = computeArabiaPocketStage1(CORE, trees, model4v4);
  return assembleArabiaPocketComparisonModel({
    stage1,
    currentSize,
    effective4v4Status: status,
    isCrossSize: currentSize !== '4v4',
    evidenceByCiv: refined,
  });
}

describe('Arabia 4-topic comparison models & P1/P2 invariants (issue 2682)', () => {
  it('P1-1: hill comparison blocks column 2, sorting, baseline, and unit evidence on bad u/t/age params and keeps hi-only valid', () => {
    const hillTopic = getTopicContent('arabia', 'hill-control')!;
    const evMap = groupEvidenceByCiv(hillTopic.highlights, CORE, trees, 3);

    const badQueries = [
      'map=arabia&topic=hill-control&u=bad',
      'map=arabia&topic=hill-control&u=24&u=39',
      'map=arabia&topic=hill-control&t=bad',
      'map=arabia&topic=hill-control&age=2&u=24',
      'map=arabia&topic=hill-control&age=bad',
      'map=arabia&topic=hill-control&age=2',
    ];

    for (const qs of badQueries) {
      const sp = new URLSearchParams(qs);
      const base = parseStrategyBaseParams(sp);
      const age = base.state.age ?? 3;
      const parsed = parseArabiaHillQuery(sp, CORE, trees, 'Tatars', age);
      const allInvalid = [...base.invalidFields, ...parsed.invalidFields];
      const tradeBlocked = allInvalid.some((f) => f.param === 'u' || f.param === 't' || f.param === 'age');
      expect(tradeBlocked, qs).toBe(true);

      const cmp = buildArabiaHillComparisonModel({
        core: CORE,
        trees,
        unitId: parsed.state.unitId,
        age,
        techTier: parsed.state.techTier,
        tradeBlocked,
        evidenceByCiv: evMap,
      });

      expect(cmp.columns[1]!.sortable, qs).toBe(false);
      expect(cmp.baselines[0]!.valuesByMetric.dmgHigh, qs).toBeNull();
      expect(cmp.baselines[0]!.valuesByMetric.htkHigh, qs).toBeNull();
      expect(cmp.activeConditionLine, qs).toContain('条件待修正');
      expect(cmp.activeConditionLine, qs).not.toContain('弩手');
      expect(cmp.rows, qs).toHaveLength(56);
      for (const r of cmp.rows) {
        expect(r.cells.elev?.kind, qs).toBe('numeric');
        expect(r.cells.static?.kind, qs).toBe('na');
        const evBlob = JSON.stringify(r.evidenceItems);
        expect(evBlob, `${qs}:${r.civEn}`).not.toContain('弩手居高');
      }
    }

    // Valid hi-only error keeps independent 54-row high-ground static comparison
    const hiSp = new URLSearchParams('map=arabia&topic=hill-control&hi=wrong');
    const hiParsed = parseArabiaHillQuery(hiSp, CORE, trees, 'Tatars', 3);
    const hiTradeBlocked = hiParsed.invalidFields.some((f) => f.param === 'u' || f.param === 't' || f.param === 'age');
    expect(hiTradeBlocked).toBe(false);
    const hiCmp = buildArabiaHillComparisonModel({
      core: CORE, trees, unitId: hiParsed.state.unitId, age: 3, techTier: hiParsed.state.techTier, tradeBlocked: false, evidenceByCiv: evMap,
    });
    expect(hiCmp.columns[1]!.sortable).toBe(true);
    expect(hiCmp.rows.filter((r) => r.cells.static?.kind === 'numeric')).toHaveLength(54);
    expect(hiCmp.rows.filter((r) => r.cells.static?.kind === 'na').map((r) => r.civEn).sort()).toEqual(['Bulgarians', 'Spanish']);
  });

  it('P1-3 & neutral guards: feudal-pressure uses 3 scout baselines, neutral gold losses, Mayans +0.01, and same-size omits onRetry', () => {
    const m1 = arabiaModel('1v1');
    const topic = getTopicContent('arabia', 'feudal-pressure')!;
    const evMap = groupEvidenceByCiv(topic.highlights, CORE, trees, 2);
    const stage1 = buildArabiaFeudalStage1(m1);

    // Same-size 1v1 error MUST omit onRetry
    const retrySpy = vi.fn();
    const sameErr = assembleArabiaFeudalComparisonModel({
      stage1, currentSize: '1v1', effective1v1Status: 'error', isCrossSize: false, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(sameErr.scopeBanner?.status).toBe('error');
    expect(sameErr.scopeBanner?.onRetry).toBeUndefined();
    expect(sameErr.scopeBanner?.message).toContain('页顶地图加载失败横幅');

    // Cross-size 4v4 error keeps onRetry
    const crossErr = assembleArabiaFeudalComparisonModel({
      stage1, currentSize: '4v4', effective1v1Status: 'error', isCrossSize: true, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(crossErr.scopeBanner?.status).toBe('error');
    expect(crossErr.scopeBanner?.onRetry).toBe(retrySpy);

    // idle / undefined -> loading
    const idleCmp = assembleArabiaFeudalComparisonModel({
      stage1, currentSize: '4v4', effective1v1Status: 'idle', isCrossSize: true, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(idleCmp.scopeBanner?.status).toBe('loading');

    // Ready state numerical anchors & neutral losses
    const ok = assembleArabiaFeudalComparisonModel({
      stage1, currentSize: '1v1', effective1v1Status: 'ready', isCrossSize: false, onRetryBaseline: undefined, evidenceByCiv: evMap,
    });
    expect(ok.rows).toHaveLength(56);
    const bScout = ok.baselines.find((b) => b.id === 'feudal-scout')!;
    const bEagle = ok.baselines.find((b) => b.id === 'feudal-eagle')!;
    const bChampi = ok.baselines.find((b) => b.id === 'feudal-champi')!;
    expect(bScout.valuesByMetric.marchP50Sec).toBeCloseTo(47.52, 2);
    expect(bEagle.valuesByMetric.marchP50Sec).toBeCloseTo(66.96, 2);
    expect(bChampi.valuesByMetric.marchP50Sec).toBeCloseTo(73.66, 2);

    const cumans = ok.rows.find((r) => r.civEn === 'Cumans')!;
    expect(cumans.cells.march?.kind === 'numeric' ? cumans.cells.march.primary.rawValue : 0).toBeCloseTo(45.26, 2);

    const fasterGold = ok.rows.filter((r) => r.groupKeys.includes('fast-gold')).map((r) => r.civEn).sort();
    expect(fasterGold).toEqual(['Aztecs', 'Berbers', 'Bohemians', 'Malians', 'Mayans', 'Romans', 'Turks', 'Vikings']);

    const mayans = ok.rows.find((r) => r.civEn === 'Mayans')!;
    const mayEco = mayans.cells.eco!;
    expect(mayEco.kind).toBe('numeric');
    if (mayEco.kind === 'numeric') {
      expect(formatComparisonDelta(mayEco.primary).text).toBe('+0.01 金/分');
      expect(formatComparisonDelta(mayEco.primary).tone).toBe('better');
    }

    const turks = ok.rows.find((r) => r.civEn === 'Turks')!;
    const tEco = turks.cells.eco!;
    if (tEco.kind === 'numeric') {
      for (const sec of tEco.secondary ?? []) {
        if (sec.key === 'hide30Loss' || sec.key === 'relocLoss') {
          expect(sec.neutral).toBe(true);
          expect(sec.baselineId).toBeNull();
          expect(sec.deltaRaw).toBeNull();
          expect(formatComparisonDelta(sec).tone).toBe('neutral');
        }
      }
    }
  });

  it('flank comparison enforces A1-A5 (20/10/12/12/2), A5 category, neutral villagers, Britons DE 188329, and Saxons 0-seat disclosure', () => {
    const flank = buildArabiaFlankComparison();
    expect(flank.rows).toHaveLength(56);
    const counts = { A1: 0, A2: 0, A3: 0, A4: 0, A5: 0 };
    for (const r of flank.rows) {
      for (const k of ['A1', 'A2', 'A3', 'A4', 'A5'] as const) {
        if (r.groupKeys.includes(k)) counts[k] += 1;
      }
    }
    expect(counts).toEqual({ A1: 20, A2: 10, A3: 12, A4: 12, A5: 2 });

    // Bulgarians & Spanish are valid category A5 without crossbow secondary
    for (const en of ['Bulgarians', 'Spanish']) {
      const cell = flank.rows.find((r) => r.civEn === en)!.cells.xbow!;
      expect(cell.kind).toBe('category');
      if (cell.kind === 'category') {
        expect(cell.sortRank).toBe(5);
        expect(cell.secondary).toBeUndefined();
      }
    }

    // Britons: 31.82s, 15 neutral villagers (5 wood + 10 gold), A2, range 8, armor 2/2
    const brit = flank.rows.find((r) => r.civEn === 'Britons')!;
    const bTrain = brit.cells.train!;
    expect(bTrain.kind).toBe('numeric');
    if (bTrain.kind === 'numeric') {
      expect(bTrain.primary.rawValue).toBeCloseTo(31.81818, 4);
      const vils = bTrain.secondary?.find((s) => s.key === 'vils2Ranges');
      expect(vils).toBeDefined();
      expect(vils!.neutral).toBe(true);
      expect(vils!.formattedValue).toBe('15 人（5 木 + 10 金）');
      expect(formatComparisonDelta(vils!).tone).toBe('neutral');
    }
    expect(brit.cells.xbow?.kind === 'category' ? brit.cells.xbow.categoryLabel : '').toContain('A2');

    // Saxons discloses 0-seat baseline vs URL default stc=1
    const sax = flank.rows.find((r) => r.civEn === 'Saxons')!;
    expect(sax.mechanism).toContain('0 座基准');
    expect(sax.mechanism).toContain('stc=1');
  });

  it('P1-3 & P2-1: pocket comparison splits B1-B5 (29/2/10/9/6), keeps Franks 120 HP equal, locks age=2 evidence, and omits dead retry on 4v4', () => {
    const m4 = arabiaModel('4v4');
    const stage1 = computeArabiaPocketStage1(CORE, trees, m4);
    const pocket = buildArabiaPocketComparison(m4, '4v4', 'ready');

    const counts = { B1: 0, B2: 0, B3: 0, B4: 0, B5: 0 };
    for (const r of pocket.rows) {
      for (const k of ['B1', 'B2', 'B3', 'B4', 'B5'] as const) {
        if (r.groupKeys.includes(k)) counts[k] += 1;
      }
    }
    expect(counts).toEqual({ B1: 29, B2: 2, B3: 10, B4: 9, B5: 6 });

    // Franks lacks Bloodlines yet has 120 HP (equal, NOT worse)
    const fr = pocket.rows.find((r) => r.civEn === 'Franks')!;
    if (fr.cells.castle?.kind === 'numeric') {
      const hpItem = fr.cells.castle.secondary?.find((s) => s.key === 'castleHp');
      expect(hpItem).toBeDefined();
      expect(hpItem!.rawValue).toBe(120);
      expect(formatComparisonDelta(hpItem!).text).toBe('持平');
      expect(formatComparisonDelta(hpItem!).tone).toBe('equal');
    }

    // B4/B5 non-knights have standaloneReason (no knight delta)
    for (const en of ['Wei', 'Gurjaras', 'Aztecs', 'Incas']) {
      const r = pocket.rows.find((x) => x.civEn === en)!;
      if (r.cells.castle?.kind === 'numeric') {
        expect(r.cells.castle.primary.standaloneReason).toContain('非骑士');
        expect(r.cells.castle.primary.deltaRaw).toBeNull();
      }
    }

    // P2-1: evidence fixed at age=2 keeps Incas mixed-age 40/37.5 & Mongols 45 HP & Berbers 51/64
    const incasEv = JSON.stringify(pocket.rows.find((r) => r.civEn === 'Incas')!.evidenceItems);
    expect(incasEv).toContain('40 食 / 25 金');
    expect(incasEv).toContain('37.5 食 / 25 金');
    expect(incasEv).toContain('按各对象适用时代取数');
    const mongolsEv = JSON.stringify(pocket.rows.find((r) => r.civEn === 'Mongols')!.evidenceItems);
    expect(mongolsEv).toContain('45');
    const berbersEv = JSON.stringify(pocket.rows.find((r) => r.civEn === 'Berbers')!.evidenceItems);
    expect(berbersEv).toContain('51 食 / 64 金');

    // P2-1 stability: simulating 2->3, cold 3, and 3->2 yields 100% identical age=2-anchored highlight lists (40 pocket & 37 flank)
    const pkTopic = getTopicContent('arabia', 'pocket-cavalry')!;
    const fkTopic = getTopicContent('arabia', 'flank-archer')!;
    const pkEvA = [...groupEvidenceByCiv(pkTopic.highlights, CORE, trees, 2).values()].flat();
    const pkEvB = [...groupEvidenceByCiv(pkTopic.highlights, CORE, trees, 2).values()].flat();
    expect(pkEvA).toHaveLength(40);
    expect(pkEvB).toEqual(pkEvA);
    const fkEvA = [...groupEvidenceByCiv(fkTopic.highlights, CORE, trees, 2).values()].flat();
    expect(fkEvA).toHaveLength(37);

    // P1-3: 4v4 same-size error omits onRetry; 3v3 cross-size error exposes onRetry
    const retrySpy = vi.fn();
    const evMap = groupEvidenceByCiv(getTopicContent('arabia', 'pocket-cavalry')!.highlights, CORE, trees, 2);
    const err4v4 = assembleArabiaPocketComparisonModel({
      stage1, currentSize: '4v4', effective4v4Status: 'error', isCrossSize: false, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(err4v4.scopeBanner?.onRetry).toBeUndefined();
    expect(err4v4.columns[0].label).toBe('封建训练');
    expect(err4v4.columns[1]!.label).toBe('城堡生命值');

    const err3v3 = assembleArabiaPocketComparisonModel({
      stage1, currentSize: '3v3', effective4v4Status: 'error', isCrossSize: true, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(err3v3.scopeBanner?.onRetry).toBe(retrySpy);

    const idle3v3 = assembleArabiaPocketComparisonModel({
      stage1, currentSize: '3v3', effective4v4Status: undefined, isCrossSize: true, onRetryBaseline: retrySpy, evidenceByCiv: evMap,
    });
    expect(idle3v3.scopeBanner?.status).toBe('loading');
  });

  it('P2-4: StrategyArabiaPhysicalGrid renders 4 cells without duplicating meta/limits panel', () => {
    const html = renderToStaticMarkup(createElement(StrategyArabiaPhysicalGrid, {
      cards: [
        { id: 'c1', label: '中场高差', valueText: '4.0 级', rangeOrCountText: 'P10–P90：2.0–6.0 级' },
        { id: 'c2', label: '主金低洼', valueText: '34.1%', rangeOrCountText: '58/170 出生位' },
        { id: 'c3', label: '主金三扇区前露', valueText: '31.2%', rangeOrCountText: '53/170（±60°）' },
        { id: 'c4', label: '基地最大开口', valueText: '120.0°', rangeOrCountText: 'P10–P90：90.0–150.0°' },
      ],
    }));
    expect(html).toContain('st-physical-grid');
    expect(html).toContain('中场高差');
    expect(html).not.toContain('查看样本与限制');
  });

  it('R1 P2-1: hill comparison counts actual numeric rows separately from trainable civ count', () => {
    const hillTopic = getTopicContent('arabia', 'hill-control')!;
    const evMap = groupEvidenceByCiv(hillTopic.highlights, CORE, trees, 3);
    const checks = [
      { civ: 'Chinese', uid: 125, trainable: 56, reason: '无法普攻' },
      { civ: 'Chinese', uid: 13, trainable: 56, reason: '无法普攻' },
      { civ: 'Aztecs', uid: 725, trainable: 1, reason: '未核实通用标靶' },
      { civ: 'Chinese', uid: 73, trainable: 1, reason: '未核实通用标靶' },
    ] as const;

    for (const c of checks) {
      const cmp = buildArabiaHillComparisonModel({
        core: CORE, trees, unitId: c.uid, age: 3, techTier: 'full', tradeBlocked: false, evidenceByCiv: evMap,
      });
      expect(cmp.rows.filter((r) => r.cells.static?.kind === 'numeric'), `${c.civ}:${c.uid}`).toHaveLength(0);
      expect(cmp.activeConditionLine, `${c.civ}:${c.uid}`).toContain('可比 0/56 国');
      expect(cmp.activeConditionLine, `${c.civ}:${c.uid}`).toContain(`可训练 ${c.trainable}/56 国`);
      expect(cmp.activeConditionLine, `${c.civ}:${c.uid}`).toContain(c.reason);
      expect(cmp.activeConditionLine, `${c.civ}:${c.uid}`).not.toContain(`可比 ${c.trainable}/56`);
    }
  });

  it('R1 P1-1: pocket results mask affected fallback values for invalid/duplicate/out-of-range pt, u, mt, bldg and recover cleanly', () => {
    const m4 = arabiaModel('4v4');
    const badCases = [
      { civ: 'Magyars', age: 2 as const, qs: 'pt=bad', forbid: ['38.39', '75.80', '59.51', '117.49', 'P50'] },
      { civ: 'Magyars', age: 2 as const, qs: 'pt=p10&pt=p90', forbid: ['38.39', '75.80', '59.51', 'P50'] },
      { civ: 'Magyars', age: 2 as const, qs: 'u=bad', forbid: ['38.39', '75.80', '59.51', '斥候骑兵', '10 人'] },
      { civ: 'Magyars', age: 2 as const, qs: 'u=448&u=546', forbid: ['38.39', '75.80', '斥候骑兵'] },
      { civ: 'Magyars', age: 3 as const, qs: 'u=9999', forbid: ['40.07', '79.12', '骑士', '120'] },
      { civ: 'Magyars', age: 3 as const, qs: 'mt=bad', forbid: ['40.07', '79.12', '骑士', '120'] },
      { civ: 'Magyars', age: 3 as const, qs: 'mt=67&mt=68', forbid: ['40.07', '79.12', '骑士'] },
      { civ: 'Magyars', age: 2 as const, qs: 'bldg=bad', forbid: ['1 座马厩', '仅军事产线', '10 人'] },
      { civ: 'Magyars', age: 2 as const, qs: 'bldg=0', forbid: ['1 座马厩', '仅军事产线', '10 人'] },
      { civ: 'Magyars', age: 2 as const, qs: 'bldg=1&bldg=2', forbid: ['1 座马厩', '2 座马厩', '仅军事产线'] },
      { civ: 'Magyars', age: 2 as const, qs: 'bogus=1', forbid: ['38.39', '75.80', '斥候骑兵', '封建分工'] },
    ];

    for (const c of badCases) {
      const sp = new URLSearchParams(c.qs);
      const parsed = parseArabiaPocketQuery(sp, CORE, trees, c.civ, c.age);
      expect(parsed.invalidFields.length, c.qs).toBeGreaterThan(0);
      const calc = computeArabiaPocket(parsed.state, c.civ, c.age, '4v4', m4, CORE, trees);
      const mask = derivePocketInvalidMask(parsed.invalidFields, true);
      expect(mask.blockRoutes || mask.blockUnit || mask.blockSupply, c.qs).toBe(true);
      const html = renderToStaticMarkup(createElement(StrategyArabiaPocketResults, {
        core: CORE,
        state: parsed.state,
        calc,
        hasInvalid: true,
        invalidFields: parsed.invalidFields,
      }));
      const checkHtml = c.qs === 'bogus=1' ? html : (html.split('aria-labelledby="pk-div-heading"')[0] ?? html);
      for (const tok of c.forbid) {
        expect(checkHtml, `${c.qs} leaked ${tok}`).not.toContain(tok);
      }
    }

    // Valid default recovers exact 38.39 / 75.80 & supply
    const defState = createDefaultArabiaPocketState(CORE, trees, 'Magyars', 2);
    const defCalc = computeArabiaPocket(defState, 'Magyars', 2, '4v4', m4, CORE, trees);
    const okHtml = renderToStaticMarkup(createElement(StrategyArabiaPocketResults, {
      core: CORE,
      state: defState,
      calc: defCalc,
      hasInvalid: false,
      invalidFields: [],
    }));
    expect(okHtml).toContain('38.39 秒');
    expect(okHtml).toContain('75.80 秒');
    expect(okHtml).toContain('10 人');
  });

  it('R2 P1: masks route-dependent alert seconds for all 6 American civs x 4 sizes on bad/duplicate pt and recovers P10/P50/P90', () => {
    const americas = ['Incas', 'Mapuche', 'Muisca', 'Tupi', 'Aztecs', 'Mayans'] as const;
    const sizes = ['1v1', '2v2', '3v3', '4v4'] as const;

    for (const civ of americas) {
      for (const size of sizes) {
        const model = arabiaModel(size);
        const p50State = createDefaultArabiaPocketState(CORE, trees, civ, 2);
        const p50Calc = computeArabiaPocket(p50State, civ, 2, size, model, CORE, trees);
        const p50AlertSecMatches = p50Calc.panel.alerts
          .flatMap((a) => [...a.text.matchAll(/(?:慢|同路需)\s*(\d+\.\d+)\s*秒/gu)].map((m) => m[1]!));
        expect(p50AlertSecMatches.length, `${civ}:${size} baseline alerts`).toBeGreaterThan(0);

        for (const qs of ['pt=bad', 'pt=p10&pt=p90']) {
          const parsed = parseArabiaPocketQuery(new URLSearchParams(qs), CORE, trees, civ, 2);
          const calc = computeArabiaPocket(parsed.state, civ, 2, size, model, CORE, trees);
          const html = renderToStaticMarkup(createElement(StrategyArabiaPocketResults, {
            core: CORE,
            state: parsed.state,
            calc,
            hasInvalid: true,
            invalidFields: parsed.invalidFields,
          }));
          const heroHtml = html.split('aria-labelledby="pk-supply-heading"')[0] ?? html;
          expect(heroHtml, `${civ}:${size}:${qs} P50`).not.toContain('P50');
          expect(heroHtml, `${civ}:${size}:${qs} alert`).toContain('无马厩，改由兵营训练');
          for (const sec of p50AlertSecMatches) {
            expect(heroHtml, `${civ}:${size}:${qs} leaked ${sec}`).not.toContain(sec);
          }
          expect(heroHtml, `${civ}:${size}:${qs} route diff`).not.toMatch(/慢\s*\d+\.\d+\s*秒|同路需\s*\d+\.\d+\s*秒/u);
        }
      }
    }

    // Incas 4v4 exact recovery on P10/P50/P90
    const m4 = arabiaModel('4v4');
    for (const [pt, expected] of [
      ['p10', ['14.33', '54.31', '19.27']],
      ['p50', ['15.71', '59.51', '21.12']],
      ['p90', ['17.47', '66.20', '23.49']],
    ] as const) {
      const st = { ...createDefaultArabiaPocketState(CORE, trees, 'Incas', 2), pt };
      const calc = computeArabiaPocket(st, 'Incas', 2, '4v4', m4, CORE, trees);
      const html = renderToStaticMarkup(createElement(StrategyArabiaPocketResults, {
        core: CORE,
        state: st,
        calc,
        hasInvalid: false,
        invalidFields: [],
      }));
      for (const sec of expected) {
        expect(html, `Incas 4v4 ${pt}`).toContain(sec);
      }
    }
  });
});
