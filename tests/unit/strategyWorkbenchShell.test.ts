/** 单文明战略工作台回归单测（issue 2665，保留 R1/R2/R3 全部实质覆盖并验证纯单方契约）。 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import rawStrategies from '../../data/content/map-strategies.json';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import {
  availableCastleDropTechsForCiv,
  computeArenaCastleDropLedger,
  createDefaultArenaCastleDropState,
  encodeArenaCastleDropQuery,
  expandCastleDropTechPrereqs,
  parseArenaCastleDropQuery,
  sanitizeArenaCastleDropForCivOrAge,
} from '../../src/domain/strategyArenaCastleDrop';
import {
  availableCarriersForCiv,
  availableEscortUnitsForCiv,
  availableRelicTechsForSide,
  computeArenaRelicsLedger,
  createDefaultArenaRelicsState,
  encodeArenaRelicsQuery,
  parseArenaRelicsQuery,
  sanitizeArenaRelicsForCivOrAge,
} from '../../src/domain/strategyArenaRelics';
import { buildStrategyDuelLink } from '../../src/domain/strategyDeepLinks';
import { resolveHighlightEvidence } from '../../src/domain/strategyEvidence';
import { StrategyWorkbenchShell } from '../../src/features/strategy/components/StrategyWorkbenchShell';
import type { StrategyTopicAdapter } from '../../src/features/strategy/strategyWorkbenchContract';
import { trees } from './helpers';

const relicData = rawRelicIncome as unknown as RelicIncomeData;
const mapModelList = (rawMapModels as unknown as { maps: readonly MapPhysicalModel[] }).maps;
const arena1v1 = mapModelList.find((m) => m.mapId === 'arena' && m.matchSize === '1v1')!;
const relicHighlightsRaw = (rawStrategies as unknown as { maps: { topics: { highlights: { civ: string; column: string }[] }[] }[] }).maps[0]!.topics[0]!.highlights;

describe('strategy workbench single-civ regressions (issue 2665)', () => {
  it('P1-1: sanitizes single-civ/age transitions atomically for both topics', () => {
    const relicPrev = {
      ...createDefaultArenaRelicsState('1v1', arena1v1, 'Spanish'),
      t: [39, 252],
      e: { unitId: 38, qty: 2 },
    };
    const nextArm = sanitizeArenaRelicsForCivOrAge(relicPrev, 'Spanish', 'Armenians', 3, CORE, trees);
    expect(nextArm.state.cu).toBe(1811);
    expect(nextArm.state.t).toEqual([]);
    // Armenians can train Knight (38), so valid escort is preserved; Aztecs cannot, so escort is cleared
    expect(nextArm.state.e).toEqual({ unitId: 38, qty: 2 });
    expect(nextArm.removedLabels.length).toBeGreaterThan(0);

    const nextAz = sanitizeArenaRelicsForCivOrAge(relicPrev, 'Spanish', 'Aztecs', 3, CORE, trees);
    expect(nextAz.state.e).toBeNull();
    expect(nextAz.removedLabels).toContain('己方护送');

    // 12 = Crop Rotation (Imperial), 422 = Capped Ram (Imperial)
    const cdPrev = { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 4), rt: [199, 200], ct: [213, 12], su: 422 };
    const cdNext = sanitizeArenaCastleDropForCivOrAge(cdPrev, 'Spanish', 'Spanish', 3, CORE, trees);
    expect(cdNext.state.ct).toEqual([213]);
    expect(cdNext.state.su).toBe(1258);

    // Imperial Spanish (1258) -> Gurjaras defaults to armored elephant (1744)
    const spToGur = sanitizeArenaCastleDropForCivOrAge(
      { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 4), su: 1258 },
      'Spanish', 'Gurjaras', 4, CORE, trees,
    );
    expect(spToGur.state.su).toBe(1744);
    expect(spToGur.removedLabels).toContain('攻城单位');
  });

  it('P1-2: rejects invalid tech/escort/gtr, out-of-range own, and retired keys', () => {
    const badTE = parseArenaRelicsQuery(new URLSearchParams('t=99999&e=99999:20'), '1v1', arena1v1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(badTE.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['t', 'e']));
    expect(parseArenaRelicsQuery(new URLSearchParams('own=6'), '1v1', arena1v1, 'Spanish', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('own');
    expect(parseArenaRelicsQuery(new URLSearchParams('gtr=1'), '1v1', arena1v1, 'Spanish', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('gtr');
    expect(parseArenaRelicsQuery(new URLSearchParams('gift=self'), '1v1', arena1v1, 'Armenians', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('gift');

    const badCd = parseArenaCastleDropQuery(new URLSearchParams('rt=200&ct=99999&task=food&wk=11'), CORE, trees, 'Spanish', 3);
    expect(badCd.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['rt', 'ct', 'task', 'wk']));
  });

  it('P1-3: applies sim_research_prices discounts for Burmese Fervor (170G / 1.89m)', () => {
    const bur = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Burmese'), own: 3, t: [252] },
      '1v1', 'Burmese', 3, arena1v1, CORE, trees, relicData,
    );
    expect(bur.self.investment.techCost.Gold).toBe(70);
    expect(bur.self.investment.total.Gold).toBe(170);
    expect(bur.self.steadyPaybackMin).toBeCloseTo(1.89, 2);
  });

  it('P1-4: builds Lithuanian knight duel link against neutral Chinese target without rb', () => {
    const lit = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Lithuanians'), own: 3 },
      '1v1', 'Lithuanians', 4, arena1v1, CORE, trees, relicData,
    );
    expect(lit.self.lithuanianBonus?.bonus).toBe(3);
    const duel = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 38, civ: 'Lithuanians', age: 4, techs: [] },
      b: { uid: 38, civ: 'Chinese', age: 4, techs: [] },
      ra: lit.self.totalRelics,
    });
    expect(duel.href).toContain('ra=3');
    expect(duel.href).not.toContain('rb=');
    expect(duel.href).toContain('Chinese');

    const bur = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Burgundians'), own: 3, minutes: 30 },
      '1v1', 'Burgundians', 3, arena1v1, CORE, trees, relicData,
    );
    expect(bur.self.burgundianBonus?.totalFood).toBe(1800);
  });

  it('P1-5: exposes escort/ct options, 2-row payback, and keeps cost/travel for unsupported su=280 with gate64=null', () => {
    expect(availableEscortUnitsForCiv(CORE, trees, 'Spanish', 3).map((u) => u.id)).toEqual(expect.arrayContaining([448, 546, 38]));
    expect(availableCastleDropTechsForCiv(CORE, trees, 'Spanish', 3, 'wood').map((t) => t.id)).toEqual(expect.arrayContaining([202, 213]));

    const led = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Spanish'), own: 4, e: { unitId: 546, qty: 1 } },
      '1v1', 'Spanish', 3, arena1v1, CORE, trees, relicData,
    );
    expect(led.paybackComparison.map((r) => r.key)).toEqual(['self-1', 'self-2']);
    expect(led.self.investment.escortCost.Food).toBe(80);

    const su280 = computeArenaCastleDropLedger(
      { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), su: 280 },
      '1v1', 'Spanish', 3, arena1v1, CORE, trees,
    );
    expect(su280.breachWall.breachStatus).toBe('unsupported');
    expect(su280.breachWall.breachSeconds).toBeNull();
    expect(su280.breachGate64Seconds).toBeNull();
    expect(su280.breachWall.totalTrainingCost?.Wood).toBe(160);
    expect(su280.breachWall.totalTrainingCost?.Gold).toBe(135);
    expect(su280.breachWall.travel?.status).toBe('known');
  });

  it('P1-6: renders an injected third test topic adapter through StrategyWorkbenchShell without editing shell code', () => {
    interface FakeState { readonly note: string }
    const fakeAdapter: StrategyTopicAdapter<FakeState> = {
      mapId: 'arabia',
      topicSlug: 'hill-control',
      requiresRelicData: false,
      supportedAges: [2, 3, 4],
      defaultAge: 2,
      defaultCiv: 'Franks',
      defaultOpp: 'Britons',
      ownQueryKeys: ['note'],
      createDefaultState: () => ({ note: 'default-note' }),
      parseQuery: (sp) => ({ state: { note: sp.get('note') ?? 'default-note' }, invalidFields: [], droppedNotices: [] }),
      encodeQuery: (st) => ({ note: st.note !== 'default-note' ? st.note : undefined }),
      onSizeChange: (prev) => prev,
      onCivOrAgeChange: (prev) => ({ state: prev, removedLabels: [] }),
      compute: (st) => ({
        physicalCards: [
          { id: 'f1', label: '高地', valueText: '测试卡 1', rangeOrCountText: '0–10' },
          { id: 'f2', label: '高地', valueText: '测试卡 2', rangeOrCountText: '0–10' },
          { id: 'f3', label: '高地', valueText: '测试卡 3', rangeOrCountText: '0–10' },
          { id: 'f4', label: '高地', valueText: '测试卡 4', rangeOrCountText: '0–10' },
        ],
        sampleMetaLine: `injected:${st.note}`,
        sampleLimitsLines: [],
        pairSummary: [],
        matrixRows56: [],
        methodologyNotes: [],
        toolLinks: [],
        firstErrorFieldId: null,
        statusAnnouncement: 'fake-ready',
        copyDisabled: false,
      }),
      renderControls: ({ state }) => createElement('div', { 'data-testid': 'fake-controls' }, `控制:${state.note}`),
      renderResults: ({ state }) => createElement('div', { 'data-testid': 'fake-results' }, `结果:${state.note}`),
    };

    const shared = { map: 'arabia' as const, topic: 'hill-control' as const, size: '1v1' as MapMatchSize, civ: 'Franks', opp: 'Britons', age: 2 as const, civExplicit: false, oppExplicit: false };
    const st = fakeAdapter.parseQuery(new URLSearchParams('note=alpha'), '1v1', null, shared).state;
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/strategy?map=arabia&topic=hill-control&note=alpha'] },
        createElement(StrategyWorkbenchShell, {
          shared,
          renderModel: fakeAdapter.compute(st, shared, { core: CORE, trees, model: null, modelStatus: 'ready', relicData: null, relicStatus: 'idle' }),
          invalidFields: [],
          notices: [],
          busyMessage: null,
          failureBanner: null,
          controlsSlot: fakeAdapter.renderControls({
            shared, state: st, deps: { core: CORE, trees, model: null, modelStatus: 'ready', relicData: null, relicStatus: 'idle' },
            invalidFields: [], onChangeShared: () => {}, onChangeState: () => {}, onRetryModel: () => {}, onRetryRelic: () => {}, onResetTopic: () => {},
          }),
          resultsSlot: fakeAdapter.renderResults({
            shared, state: st, deps: { core: CORE, trees, model: null, modelStatus: 'ready', relicData: null, relicStatus: 'idle' },
            invalidFields: [], onChangeShared: () => {}, onChangeState: () => {}, onRetryModel: () => {}, onRetryRelic: () => {}, onResetTopic: () => {},
          }),
          onSelectMap: () => {},
          onSelectTopic: () => {},
          onSelectSize: () => {},
          onAssignCivFromMatrix: () => {},
          onCopyShareUrl: async () => true,
          shareUrlForManualCopy: '',
          onResetTopic: () => {},
          mapTitle: '阿拉伯测试',
          topicOptions: [{ slug: 'hill-control', shortTitle: '测试高地' }],
        }),
      ),
    );
    expect(html).toContain('控制:alpha');
    expect(html).toContain('结果:alpha');
    expect(html).toContain('injected:alpha');
  });

  it('P2: resolves Aztecs 39.9 & Slavs 0.84 without bare IDs, plus Burmese concrete numbers', () => {
    const relicHighlights = relicHighlightsRaw;
    const burH = relicHighlights.find((h) => h.civ === 'Burmese' && h.column === 'A')!;
    const burEv = resolveHighlightEvidence(burH as never, CORE, trees, 3, relicData);
    expect(burEv.dataBasis).toContain('70 金');
    expect(burEv.dataBasis).toContain('237.5 金');

    const azH = relicHighlights.find((h) => h.civ === 'Aztecs' && h.column === 'B')!;
    const azEv = resolveHighlightEvidence(azH as never, CORE, trees, 3, relicData);
    expect(azEv.dataBasis).toContain('39.9 金/分/件');

    const slvH = relicHighlights.find((h) => h.civ === 'Slavs' && h.column === 'A')!;
    const slvEv = resolveHighlightEvidence(slvH as never, CORE, trees, 3, relicData);
    expect(slvEv.dataBasis).toContain('0.70');
    expect(slvEv.dataBasis).toContain('0.84');
    expect(slvEv.dataBasis).not.toMatch(/类别\s*43|单位\s*125/);
  });

  it('R2 P1-1/P1-2: rejects cavalry armor on monks and unifies Hindustanis Grand Trunk Road', () => {
    const frBad = parseArenaRelicsQuery(new URLSearchParams('civ=Franks&t=81,82'), '1v1', arena1v1, 'Franks', { core: CORE, trees, age: 3 });
    expect(frBad.invalidFields.map((f) => f.param)).toContain('t');
    const spMonkBad = parseArenaRelicsQuery(new URLSearchParams('civ=Spanish&cu=125&t=81,82'), '1v1', arena1v1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(spMonkBad.invalidFields.map((f) => f.param)).toContain('t');

    const prevHin = { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Hindustanis'), own: 4, t: [], gtr: true };
    const cleanedHin = sanitizeArenaRelicsForCivOrAge(prevHin, 'Hindustanis', 'Franks', 3, CORE, trees);
    expect(cleanedHin.state.own).toBe(4);
    expect(cleanedHin.state.gtr).toBe(false);

    expect(availableRelicTechsForSide(CORE, trees, 'Hindustanis', 3, 125).some((t) => t.id === 506)).toBe(false);
    for (const qs of ['civ=Hindustanis&t=506', 'civ=Hindustanis&gtr=1', 'civ=Hindustanis&t=506&gtr=1']) {
      const p = parseArenaRelicsQuery(new URLSearchParams(qs), '1v1', arena1v1, 'Hindustanis', { core: CORE, trees, age: 3 });
      expect(p.invalidFields, qs).toEqual([]);
      expect(p.state.gtr, qs).toBe(true);
      expect(p.state.t, qs).not.toContain(506);
      const enc = encodeArenaRelicsQuery(p.state, '1v1', arena1v1, 'Hindustanis');
      expect(enc.gtr, qs).toBe('1');
      expect(enc.t, qs).toBeUndefined();
      const led = computeArenaRelicsLedger(p.state, '1v1', 'Hindustanis', 3, arena1v1, CORE, trees, relicData);
      expect(led.totalGoldAtSelected, qs).toBeCloseTo(2970, 1);
      expect(led.self.investment.techCost.Food, qs).toBe(250);
      expect(led.self.investment.techCost.Wood, qs).toBe(200);
    }
  });

  it('R2 P1-3 & R3 P1-2: expands castle-drop ct prerequisites and preserves speed techs when task=none', () => {
    expect(expandCastleDropTechPrereqs(CORE, trees, 'Spanish', 3, [249]).expanded).toEqual([213, 249]);
    const parsed = parseArenaCastleDropQuery(new URLSearchParams('ct=249'), CORE, trees, 'Spanish', 3);
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state.ct).toEqual([213, 249]);
    expect(encodeArenaCastleDropQuery(parsed.state, CORE, trees, 'Spanish', 3).ct).toBe('213,249');

    const led = computeArenaCastleDropLedger(parsed.state, '1v1', 'Spanish', 3, arena1v1, CORE, trees);
    expect(led.travelTierSeconds).toBeCloseTo(67.79, 1);
    expect(led.totalTierSeconds).toBeCloseTo(113.94, 1);
    expect(led.forwardDrop.totalForgone?.typical).toBeCloseTo(315.46, 1);
    expect(led.forwardDrop.constructionConfig?.techs).toEqual([213, 249]);

    const base = { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), task: 'none' as const };
    const r0 = computeArenaCastleDropLedger({ ...base, ct: [] }, '1v1', 'Spanish', 3, arena1v1, CORE, trees);
    const r1 = computeArenaCastleDropLedger({ ...base, ct: [213] }, '1v1', 'Spanish', 3, arena1v1, CORE, trees);
    const r2 = computeArenaCastleDropLedger({ ...base, ct: [213, 249] }, '1v1', 'Spanish', 3, arena1v1, CORE, trees);
    expect(r0.travelTierSeconds).toBeCloseTo(82.03, 1);
    expect(r1.travelTierSeconds).toBeCloseTo(74.57, 1);
    expect(r2.travelTierSeconds).toBeCloseTo(67.79, 1);
    expect(r2.forwardDrop.totalForgone).toBeNull();
  });

  it('R3 P1-1: exhaustively verifies 56 civs x 2 ages x all carriers x all offered relic techs round-trip cleanly', () => {
    let checked = 0;
    for (const c of civs) {
      for (const age of [3, 4] as const) {
        for (const cu of availableCarriersForCiv(c.en)) {
          const offered = availableRelicTechsForSide(CORE, trees, c.en, age, cu);
          const offeredSet = new Set(offered.map((t) => t.id));
          for (const t of offered) {
            const chain = new Set<number>([t.id]);
            let pre = CORE.techById[t.id]?.pre;
            while (pre && offeredSet.has(pre)) { chain.add(pre); pre = CORE.techById[pre]?.pre; }
            const ta = [...chain].sort((a, b) => a - b);
            const sp = new URLSearchParams({ civ: c.en, age: String(age), cu: String(cu), t: ta.join(',') });
            const parsed = parseArenaRelicsQuery(sp, '1v1', arena1v1, c.en, { core: CORE, trees, age });
            expect(parsed.invalidFields, `${c.en}@${age} carrier=${cu} t=${ta.join(',')}`).toEqual([]);
            const enc = encodeArenaRelicsQuery(parsed.state, '1v1', arena1v1, c.en);
            const reparsed = parseArenaRelicsQuery(
              new URLSearchParams(Object.entries(enc).filter((e): e is [string, string] => e[1] !== undefined)),
              '1v1', arena1v1, c.en, { core: CORE, trees, age },
            );
            expect(reparsed.invalidFields, `roundtrip ${c.en}@${age} ${cu} ${ta.join(',')}`).toEqual([]);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(500);
    expect(parseArenaRelicsQuery(new URLSearchParams('civ=Saxons&t=1491'), '1v1', arena1v1, 'Saxons', { core: CORE, trees, age: 3 }).invalidFields).toEqual([]);
    expect(parseArenaRelicsQuery(new URLSearchParams('civ=Armenians&cu=1811&t=74,76'), '1v1', arena1v1, 'Armenians', { core: CORE, trees, age: 3 }).invalidFields).toEqual([]);
  });

  it('R3 P1-3: exhaustively verifies 56 civs x 2 ages castle-drop gather techs and Burgundians Castle Age Two-Man Saw (221)', () => {
    let checked = 0;
    for (const c of civs) {
      for (const age of [3, 4] as const) {
        for (const t of availableCastleDropTechsForCiv(CORE, trees, c.en, age, 'wood')) {
          const exp = expandCastleDropTechPrereqs(CORE, trees, c.en, age, [t.id]);
          expect(exp.invalidIds, `${c.en}@${age} ct=${t.id}`).toEqual([]);
          const enc = encodeArenaCastleDropQuery({ ...createDefaultArenaCastleDropState(CORE, trees, c.en, age), ct: exp.expanded }, CORE, trees, c.en, age);
          const parsed = parseArenaCastleDropQuery(new URLSearchParams(enc.ct ? { ct: enc.ct } : {}), CORE, trees, c.en, age);
          expect(parsed.invalidFields, `parse ${c.en}@${age} ct=${enc.ct}`).toEqual([]);
          expect(parsed.state.ct, `silent drop ${c.en}@${age} ${t.id}`).toContain(t.id);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(1160);
    const bgParsed = parseArenaCastleDropQuery(new URLSearchParams('ct=202,203,221'), CORE, trees, 'Burgundians', 3);
    expect(bgParsed.invalidFields).toEqual([]);
    expect(bgParsed.state.ct).toEqual([202, 203, 221]);
    const bgLed = computeArenaCastleDropLedger(bgParsed.state, '1v1', 'Burgundians', 3, arena1v1, CORE, trees);
    expect(bgLed.forwardDrop.totalForgone?.typical).toBeCloseTo(479.66, 1);
  });
});
