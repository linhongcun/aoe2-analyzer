/** R1 复核返修回归单测（issue 2644：P1-1 ~ P1-6 与 P2 证据实值披露，含测试第三适配器注入验证）。 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import rawStrategies from '../../data/content/map-strategies.json';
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
import { buildArenaCastleDropMatrix56 } from '../../src/domain/strategyArenaMatrix';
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
const arena1v1 = rawMapModels.maps.find((m) => m.mapId === 'arena' && m.matchSize === '1v1') as unknown as MapPhysicalModel;

describe('PR 2652 R1 rework regressions (issue 2644)', () => {
  it('P1-1: sanitizes civ/age transitions atomically for both topics', () => {
    const relicPrev = {
      ...createDefaultArenaRelicsState('1v1', arena1v1, 'Spanish', 'Huns'),
      ta: [39, 252],
      ea: { unitId: 38, qty: 2 },
      atha: 'one' as const,
      gift: 'self' as const,
    };
    const nextArm = sanitizeArenaRelicsForCivOrAge(relicPrev, 'Spanish', 'Huns', 'Armenians', 'Britons', 3, CORE, trees);
    expect(nextArm.state.cua).toBe(1811);
    expect(nextArm.state.ta).toEqual([]);
    expect(nextArm.state.ea).toBeNull();
    expect(nextArm.state.atha).toBe('none');
    expect(nextArm.state.gift).toBeNull();
    expect(nextArm.removedLabels.length).toBeGreaterThan(0);

    // 12 = Crop Rotation (Imperial Age), 422 = Capped Ram (Imperial Age)
    const cdPrev = { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 4), rt: [199, 200], ct: [213, 12], su: 422 };
    const cdNext = sanitizeArenaCastleDropForCivOrAge(cdPrev, 'Spanish', 'Spanish', 3, CORE, trees);
    expect(cdNext.state.ct).toEqual([213]);
    expect(cdNext.state.su).toBe(1258);
  });

  it('P1-2: rejects invalid atheism, age-gated tech, unknown tech/escort, and non-mirror gift', () => {
    expect(parseArenaRelicsQuery(new URLSearchParams('atha=one'), '1v1', arena1v1, 'Spanish', 'Britons', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('atha');
    expect(parseArenaRelicsQuery(new URLSearchParams('opp=Huns&age=3&ath=one'), '1v1', arena1v1, 'Spanish', 'Huns', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('atha');
    const badTaEa = parseArenaRelicsQuery(new URLSearchParams('ta=99999&ea=99999:20'), '1v1', arena1v1, 'Spanish', 'Britons', { core: CORE, trees, age: 3 });
    expect(badTaEa.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['ta', 'ea']));
    expect(parseArenaRelicsQuery(new URLSearchParams('own=6'), '1v1', arena1v1, 'Spanish', 'Britons', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('own');
    expect(parseArenaRelicsQuery(new URLSearchParams('gift=self'), '1v1', arena1v1, 'Spanish', 'Britons', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('gift');

    // Valid Huns atheism in Imperial Age
    expect(parseArenaRelicsQuery(new URLSearchParams('opp=Huns&age=4&ath=one'), '1v1', arena1v1, 'Spanish', 'Huns', { core: CORE, trees, age: 4 }).invalidFields).toEqual([]);

    // Castle-drop rejects missing prerequisite 199 when 200 is passed, and rejects unknown ct/su
    const badCd = parseArenaCastleDropQuery(new URLSearchParams('rt=200&ct=99999&task=food&wk=11'), CORE, trees, 'Spanish', 3);
    expect(badCd.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['rt', 'ct', 'task', 'wk']));
  });

  it('P1-3: applies sim_research_prices discounts for Burmese Fervor (170G / 1.89m) and Redemption (237.5G)', () => {
    const bur = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Burmese', 'Britons'), own: 3, ta: [252] },
      '1v1', 'Burmese', 'Britons', 3, arena1v1, CORE, trees, relicData,
    );
    expect(bur.self.investment.techCost.Gold).toBe(70);
    expect(bur.self.investment.total.Gold).toBe(170);
    expect(bur.self.steadyPaybackMin).toBeCloseTo(1.89, 2);

    const cdMatrix = buildArenaCastleDropMatrix56(CORE, trees, 3, 8);
    const burRow = cdMatrix.find((r) => r.civEn === 'Burmese')!;
    expect(burRow.cols[2]).toContain('237.5 金');
    expect(burRow.cols[2]).toContain('原价 475 金');
  });

  it('P1-4: computes dual-side mirror bonuses and passes both ra and rb into duel link', () => {
    const litMirror = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Lithuanians', 'Lithuanians'), own: 3 },
      '1v1', 'Lithuanians', 'Lithuanians', 4, arena1v1, CORE, trees, relicData,
    );
    expect(litMirror.self.lithuanianBonus?.bonus).toBe(3);
    expect(litMirror.opp.lithuanianBonus?.bonus).toBe(2);

    const duel = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 38, civ: 'Lithuanians', age: 4, techs: [] },
      b: { uid: 38, civ: 'Lithuanians', age: 4, techs: [] },
      ra: litMirror.self.totalRelics,
      rb: litMirror.opp.totalRelics,
    });
    expect(duel.href).toContain('ra=3');
    expect(duel.href).toContain('rb=2');

    const burMirror = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Burgundians', 'Burgundians'), own: 3, minutes: 30 },
      '1v1', 'Burgundians', 'Burgundians', 3, arena1v1, CORE, trees, relicData,
    );
    expect(burMirror.self.burgundianBonus?.totalFood).toBe(1800);
    expect(burMirror.opp.burgundianBonus?.totalFood).toBe(1200);
  });

  it('P1-5: exposes escort/ct options, 1v2 payback comparison, and keeps cost/travel for unsupported su=280', () => {
    expect(availableEscortUnitsForCiv(CORE, trees, 'Spanish', 3).map((u) => u.id)).toEqual(expect.arrayContaining([448, 546, 38]));
    expect(availableCastleDropTechsForCiv(CORE, trees, 'Spanish', 3, 'wood').map((t) => t.id)).toEqual(expect.arrayContaining([202, 213]));

    const led = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Spanish', 'Britons'), own: 4, ea: { unitId: 546, qty: 1 } },
      '1v1', 'Spanish', 'Britons', 3, arena1v1, CORE, trees, relicData,
    );
    expect(led.paybackComparison.map((r) => r.key)).toEqual(['self-1', 'self-2', 'opp']);
    expect(led.self.investment.escortCost.Food).toBe(80);

    const su280 = computeArenaCastleDropLedger(
      { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), su: 280 },
      '1v1', 'Spanish', 'Teutons', 3, arena1v1, CORE, trees,
    );
    expect(su280.breachWall.breachStatus).toBe('unsupported');
    expect(su280.breachWall.breachSeconds).toBeNull();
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

  it('P2: resolves concrete evidence numbers for Burmese discount and Slavs speed effect', () => {
    const relicHighlights = rawStrategies.maps[0]!.topics[0]!.highlights;
    const burH = relicHighlights.find((h) => h.civ === 'Burmese' && h.column === 'A')!;
    const burEv = resolveHighlightEvidence(burH as never, CORE, trees, 3, relicData);
    expect(burEv.dataBasis).toContain('70 金');
    expect(burEv.dataBasis).toContain('237.5 金');

    const slvH = relicHighlights.find((h) => h.civ === 'Slavs' && h.column === 'A')!;
    const slvEv = resolveHighlightEvidence(slvH as never, CORE, trees, 3, relicData);
    expect(slvEv.dataBasis).toContain('×1.20');
  });

  it('R2 P1-1: rejects cavalry armor on monks via direct URL and strips stale tech/gtr on cross-topic civ change', () => {
    const frBad = parseArenaRelicsQuery(new URLSearchParams('civ=Franks&ta=81,82'), '1v1', arena1v1, 'Franks', 'Britons', { core: CORE, trees, age: 3 });
    expect(frBad.invalidFields.map((f) => f.param)).toContain('ta');
    expect(frBad.invalidFields[0]!.reason).toContain('当前载体不适用');

    const spMonkBad = parseArenaRelicsQuery(new URLSearchParams('civ=Spanish&cua=125&ta=81,82'), '1v1', arena1v1, 'Spanish', 'Britons', { core: CORE, trees, age: 3 });
    expect(spMonkBad.invalidFields.map((f) => f.param)).toContain('ta');

    // Cross-topic sanitize keeps own=4 while dropping missionary armor and Grand Trunk Road
    const prevHin = { ...createDefaultArenaRelicsState('1v1', arena1v1, 'Hindustanis', 'Britons'), own: 4, ta: [506], gtra: true };
    const cleanedHin = sanitizeArenaRelicsForCivOrAge(prevHin, 'Hindustanis', 'Britons', 'Franks', 'Britons', 3, CORE, trees);
    expect(cleanedHin.state.own).toBe(4);
    expect(cleanedHin.state.ta).toEqual([]);
    expect(cleanedHin.state.gtra).toBe(false);
  });

  it('R2 P1-2: unifies Hindustanis Grand Trunk Road (ta=506 / gtra=1 / both) with single cost and +10% gold', () => {
    expect(availableRelicTechsForSide(CORE, trees, 'Hindustanis', 3, 125).some((t) => t.id === 506)).toBe(false);
    for (const qs of ['civ=Hindustanis&ta=506', 'civ=Hindustanis&gtra=1', 'civ=Hindustanis&ta=506&gtra=1']) {
      const p = parseArenaRelicsQuery(new URLSearchParams(qs), '1v1', arena1v1, 'Hindustanis', 'Britons', { core: CORE, trees, age: 3 });
      expect(p.invalidFields, qs).toEqual([]);
      expect(p.state.gtra, qs).toBe(true);
      expect(p.state.ta, qs).toContain(506);
      const enc = encodeArenaRelicsQuery(p.state, '1v1', arena1v1, 'Hindustanis', 'Britons');
      expect(enc.gtra, qs).toBe('1');
      expect(enc.ta, qs).toBeUndefined();

      const led = computeArenaRelicsLedger(p.state, '1v1', 'Hindustanis', 'Britons', 3, arena1v1, CORE, trees, relicData);
      expect(led.netGoldAtSelected, qs).toBeCloseTo(1170, 2);
      expect(led.self.investment.techCost.Food, qs).toBe(250);
      expect(led.self.investment.techCost.Wood, qs).toBe(200);
      expect(led.self.steadyPaybackMin, qs).toBeCloseTo(1.01, 2);
    }

    // Mirror Hindustanis supports independent gtra/gtrb and tb=506
    const mir = parseArenaRelicsQuery(new URLSearchParams('civ=Hindustanis&opp=Hindustanis&gtra=1&tb=506'), '1v1', arena1v1, 'Hindustanis', 'Hindustanis', { core: CORE, trees, age: 3 });
    expect(mir.invalidFields).toEqual([]);
    expect(mir.state.gtra).toBe(true);
    expect(mir.state.gtrb).toBe(true);
    const mirLed = computeArenaRelicsLedger(mir.state, '1v1', 'Hindustanis', 'Hindustanis', 3, arena1v1, CORE, trees, relicData);
    expect(mirLed.opp.investment.techCost.Food).toBe(250);
    expect(mirLed.opp.investment.techCost.Wood).toBe(200);
  });

  it('R2 P1-3: expands castle-drop ct prerequisites recursively across URL, travel, construction, and link', () => {
    expect(expandCastleDropTechPrereqs(CORE, trees, 'Spanish', 3, [249]).expanded).toEqual([213, 249]);
    const parsed = parseArenaCastleDropQuery(new URLSearchParams('ct=249'), CORE, trees, 'Spanish', 3);
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state.ct).toEqual([213, 249]);
    expect(encodeArenaCastleDropQuery(parsed.state, CORE, trees, 'Spanish', 3).ct).toBe('213,249');

    const led = computeArenaCastleDropLedger(parsed.state, '1v1', 'Spanish', 'Teutons', 3, arena1v1, CORE, trees);
    expect(led.travelTierSeconds).toBeCloseTo(67.79, 1);
    expect(led.totalTierSeconds).toBeCloseTo(113.94, 1);
    expect(led.forwardDrop.totalForgone?.typical).toBeCloseTo(315.46, 1);
    expect(led.forwardDrop.constructionConfig?.techs).toEqual([213, 249]);
  });

  it('R3 P1-1: exhaustively verifies 56 civs x 2 ages x all carriers x all offered relic techs round-trip cleanly', () => {
    let checked = 0;
    for (const c of civs) {
      for (const age of [3, 4] as const) {
        for (const cua of availableCarriersForCiv(c.en)) {
          const offered = availableRelicTechsForSide(CORE, trees, c.en, age, cua);
          const offeredSet = new Set(offered.map((t) => t.id));
          for (const t of offered) {
            // 收集有效前置链
            const chain = new Set<number>([t.id]);
            let pre = CORE.techById[t.id]?.pre;
            while (pre && offeredSet.has(pre)) { chain.add(pre); pre = CORE.techById[pre]?.pre; }
            const ta = [...chain].sort((a, b) => a - b);
            const sp = new URLSearchParams({ civ: c.en, age: String(age), cua: String(cua), ta: ta.join(',') });
            const parsed = parseArenaRelicsQuery(sp, '1v1', arena1v1, c.en, 'Britons', { core: CORE, trees, age });
            expect(parsed.invalidFields, `${c.en}@${age} carrier=${cua} ta=${ta.join(',')}`).toEqual([]);
            const enc = encodeArenaRelicsQuery(parsed.state, '1v1', arena1v1, c.en, 'Britons');
            const reparsed = parseArenaRelicsQuery(
              new URLSearchParams(Object.entries(enc).filter((e): e is [string, string] => e[1] !== undefined)),
              '1v1', arena1v1, c.en, 'Britons', { core: CORE, trees, age },
            );
            expect(reparsed.invalidFields, `roundtrip ${c.en}@${age} ${cua} ${ta.join(',')}`).toEqual([]);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(500);
    // 撒克逊 1491 与亚美尼亚牧师战士步兵锁甲 74,76 均放行
    expect(parseArenaRelicsQuery(new URLSearchParams('civ=Saxons&ta=1491'), '1v1', arena1v1, 'Saxons', 'Britons', { core: CORE, trees, age: 3 }).invalidFields).toEqual([]);
    expect(parseArenaRelicsQuery(new URLSearchParams('civ=Armenians&cua=1811&ta=74,76'), '1v1', arena1v1, 'Armenians', 'Britons', { core: CORE, trees, age: 3 }).invalidFields).toEqual([]);
    // 僧侣配骑兵甲 81,82 依然拦截
    expect(parseArenaRelicsQuery(new URLSearchParams('civ=Franks&ta=81,82'), '1v1', arena1v1, 'Franks', 'Britons', { core: CORE, trees, age: 3 }).invalidFields.map((f) => f.param)).toContain('ta');
  });

  it('R3 P1-2: preserves villager speed techs (213/249) when castle-drop task is none', () => {
    const base = { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), task: 'none' as const };
    const r0 = computeArenaCastleDropLedger({ ...base, ct: [] }, '1v1', 'Spanish', 'Teutons', 3, arena1v1, CORE, trees);
    const r1 = computeArenaCastleDropLedger({ ...base, ct: [213] }, '1v1', 'Spanish', 'Teutons', 3, arena1v1, CORE, trees);
    const r2 = computeArenaCastleDropLedger({ ...base, ct: [213, 249] }, '1v1', 'Spanish', 'Teutons', 3, arena1v1, CORE, trees);
    expect(r0.travelTierSeconds).toBeCloseTo(82.03, 1);
    expect(r1.travelTierSeconds).toBeCloseTo(74.57, 1);
    expect(r2.travelTierSeconds).toBeCloseTo(67.79, 1);
    expect(r2.totalTierSeconds).toBeCloseTo(113.94, 1);
    expect(r2.forwardDrop.totalForgone).toBeNull();
    expect(r2.forwardDrop.constructionConfig?.techs).toEqual([213, 249]);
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
    // 勃艮第城堡时代双人锯 221：ct=202,203,221，少采 479.66 木
    const bgParsed = parseArenaCastleDropQuery(new URLSearchParams('ct=202,203,221'), CORE, trees, 'Burgundians', 3);
    expect(bgParsed.invalidFields).toEqual([]);
    expect(bgParsed.state.ct).toEqual([202, 203, 221]);
    const bgLed = computeArenaCastleDropLedger(bgParsed.state, '1v1', 'Burgundians', 'Teutons', 3, arena1v1, CORE, trees);
    expect(bgLed.forwardDrop.totalForgone?.typical).toBeCloseTo(479.66, 1);
  });
});
