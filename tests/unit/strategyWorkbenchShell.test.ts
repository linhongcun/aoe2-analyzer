// @vitest-environment jsdom
/** 纯单方战略工作台回归与 4,256 组合冷切等价单测（issue 2666）。 */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getTopicContent } from '../../src/data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { parseArabiaHillQuery } from '../../src/domain/strategyArabiaHill';
import { parseBfChokeQuery } from '../../src/domain/strategyBlackForestChoke';
import { STRATEGY_MAP_REGISTRY } from '../../src/domain/strategyRoute';
import { StrategyFastImperialGantt } from '../../src/features/strategy/components/StrategyFastImperialGantt';
import { StrategyRelicDistanceChart } from '../../src/features/strategy/components/StrategyRelicDistanceChart';
import { StrategyTopSelectors } from '../../src/features/strategy/components/StrategyTopSelectors';
import { StrategyWorkbenchShell } from '../../src/features/strategy/components/StrategyWorkbenchShell';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computeFastImperialSiege,
  computeTimelineAndProduction,
  createDefaultFastImperialState,
  getArenaRouteSnapshot,
  getFastImperialAccess,
} from '../../src/domain/strategyArenaFastImperial';
import {
  dropDraftErrorBuckets,
  resolveColdTopicDefaultExtra,
  resolveTopicSwitchPayload,
  updateDraftErrorBucket,
} from '../../src/features/strategy/strategyPageHelpers';
import type { StrategyTopicAdapter } from '../../src/features/strategy/strategyWorkbenchContract';
import { trees } from './helpers';

const mapModelList = (rawMapModels as unknown as { maps: readonly MapPhysicalModel[] }).maps;
const getModel = (mapId: string, size: MapMatchSize) => mapModelList.find((m) => m.mapId === mapId && m.matchSize === size) ?? null;

describe('strategy workbench pure single-civ shell, draft buckets & cold-switch (issue 2666)', () => {
  it('renders single-civ shell without data-civ-mode or pair compare and disables topic selector while pending', async () => {
    interface FakeState { readonly note: string }
    const fakeAdapter: StrategyTopicAdapter<FakeState> = {
      mapId: 'arabia',
      topicSlug: 'hill-control',
      requiresRelicData: false,
      supportedAges: [2, 3, 4],
      defaultAge: 2,
      defaultCiv: 'Franks',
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
        matrixRows56: [],
        methodologyNotes: [],
        toolLinks: [],
        firstErrorFieldId: null,
        statusAnnouncement: 'fake-ready',
        copyDisabled: false,
      }),
      renderControls: ({ state }) => createElement('div', null, `控制:${state.note}`),
      renderResults: ({ state }) => createElement('div', null, `结果:${state.note}`),
    };

    const shared = { map: 'arabia' as const, topic: 'hill-control' as const, size: '1v1' as MapMatchSize, civ: 'Franks', age: 2 as const, civExplicit: false };
    const st = fakeAdapter.parseQuery(new URLSearchParams('note=alpha'), '1v1', null, shared).state;
    const makeShell = (pending: boolean, invalidFields: readonly { param: string; label: string; reason: string }[] = []) =>
      createElement(
        MemoryRouter,
        { initialEntries: ['/strategy?map=arabia&topic=hill-control&note=alpha'] },
        createElement(StrategyWorkbenchShell, {
          shared,
          topicPending: pending,
          renderModel: fakeAdapter.compute(st, shared, { core: CORE, trees, model: null, modelStatus: 'ready', relicData: null, relicStatus: 'idle' }),
          invalidFields,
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
          mapTitle: '阿拉伯战略',
          mapOptions: STRATEGY_MAP_REGISTRY.map((r) => ({ mapId: r.mapId, title: r.title })),
          topicOptions: [
            { slug: 'hill-control', shortTitle: '测试高地', title: '高地控坡与洼地主金' },
            { slug: 'relics', shortTitle: '墙外圣物争夺', title: '墙外圣物争夺' },
          ],
        }),
      );

    // 1) Verify SSR Suspense placeholder on StrategyTopSelectors before lazy chunk resolves (no Router context leak)
    const fallbackHtml = renderToStaticMarkup(
      createElement(StrategyTopSelectors, {
        map: 'arabia',
        topic: 'hill-control',
        size: '1v1',
        mapTitle: '阿拉伯战略',
        mapOptions: STRATEGY_MAP_REGISTRY.map((r) => ({ mapId: r.mapId, title: r.title })),
        topicOptions: [{ slug: 'hill-control', shortTitle: '测试高地', title: '高地控坡与洼地主金' }],
        topicPending: true,
        invalidParams: { map: false, topic: false, size: false },
        onSelectMap: () => {},
        onSelectTopic: () => {},
        onSelectSize: () => {},
      }),
    );
    expect(fallbackHtml).toContain('aria-busy="true"');
    expect(fallbackHtml).not.toContain('<select');
    expect(fallbackHtml).not.toContain('<button');
    expect(fallbackHtml).toContain('地图');
    expect(fallbackHtml).toContain('专题');
    expect(fallbackHtml).toContain('对局规模');

    // 2) Verify resolved async EntityOptionPicker controls, label associations, dialog ARIA, and topicPending gating
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(makeShell(true));
      await import('../../src/shared/ui/EntityOptionPicker');
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const waitForButtons = async () => {
      for (let i = 0; i < 20; i += 1) {
        if (renderer.root.findAllByProps({ id: 'st-topic' }).some((n) => n.type === 'button')) return;
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      }
    };
    await waitForButtons();

    expect(renderer.root.findAllByType('select')).toHaveLength(0);
    for (const [id, text] of [['st-map', '地图'], ['st-topic', '专题'], ['st-size', '对局规模']] as const) {
      const labelNode = renderer.root.findAllByType('label').find((n) => n.props.htmlFor === id);
      expect(labelNode?.children.join(''), `label htmlFor=${id}`).toBe(text);
      const btn = renderer.root.findAllByProps({ id }).find((n) => n.type === 'button')!;
      expect(btn.props['aria-haspopup'], id).toBe('dialog');
      expect(btn.props['aria-expanded'], id).toBe(false);
    }

    const mapBtn = renderer.root.findAllByProps({ id: 'st-map' }).find((n) => n.type === 'button')!;
    const topicBtn = renderer.root.findAllByProps({ id: 'st-topic' }).find((n) => n.type === 'button')!;
    const sizeBtn = renderer.root.findAllByProps({ id: 'st-size' }).find((n) => n.type === 'button')!;
    expect(mapBtn.props.disabled).toBe(false);
    expect(topicBtn.props.disabled).toBe(true);
    expect(sizeBtn.props.disabled).toBe(false);
    expect(mapBtn.props['aria-label']).toBe('地图：阿拉伯');
    expect(topicBtn.props['aria-label']).toBe('专题：测试高地');
    expect(sizeBtn.props['aria-label']).toBe('对局规模：1v1');
    const mapImg = mapBtn.findByType('img');
    expect(mapImg.props.alt).toBe('');
    expect(mapImg.props.src).toContain('img/maps/arabia.webp');

    // Ready state unblocks st-topic in place and invalidFields reflects aria-invalid
    await act(async () => {
      renderer.update(makeShell(false, [{ param: 'topic', label: '专题', reason: '无效' }]));
    });
    const topicReady = renderer.root.findAllByProps({ id: 'st-topic' }).find((n) => n.type === 'button')!;
    expect(topicReady.props.disabled).toBe(false);
    expect(topicReady.props['aria-invalid']).toBe(true);
    await act(async () => { renderer.unmount(); });

    // 3) Verify resolved SSR HTML keeps single-civ shell invariants and disables st-topic when pending
    const html = renderToStaticMarkup(makeShell(true));
    expect(html).not.toContain('data-civ-mode');
    expect(html).not.toContain('st-pair-compare');
    expect(html).not.toContain('is-single');
    expect(html).not.toContain('<select');
    expect(html).toContain('disabled=""');
    expect(html).toContain('控制:alpha');
    expect(html).toContain('结果:alpha');
  });

  it('dedups breadcrumb, derives conditionSummary, and enforces 3-branch civ comparison fallback (issue 2681)', () => {
    const shared = { map: 'arena' as const, topic: 'relics' as const, size: '1v1' as MapMatchSize, civ: 'Spanish', age: 3 as const, civExplicit: false };
    const baseModel = {
      physicalCards: [
        { id: 'f1', label: 'c1', valueText: '1', rangeOrCountText: '' },
        { id: 'f2', label: 'c2', valueText: '2', rangeOrCountText: '' },
        { id: 'f3', label: 'c3', valueText: '3', rangeOrCountText: '' },
        { id: 'f4', label: 'c4', valueText: '4', rangeOrCountText: '' },
      ] as const,
      sampleMetaLine: 'meta',
      sampleLimitsLines: [],
      matrixRows56: [{ civEn: 'Spanish', civZh: '西班牙', cols: ['传教士', 'b', 'c'] as const, evidenceItems: [] }],
      methodologyNotes: [],
      toolLinks: [],
      firstErrorFieldId: null,
      statusAnnouncement: '',
      copyDisabled: false,
    };
    const renderWith = (extra: { civComparisonSlot?: ReturnType<typeof createElement>; civComparison?: unknown }) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: ['/strategy?map=arena&topic=relics'] },
          createElement(StrategyWorkbenchShell, {
            shared,
            renderModel: { ...baseModel, ...(extra.civComparison ? { civComparison: extra.civComparison as never } : {}) },
            invalidFields: [],
            notices: [],
            busyMessage: null,
            failureBanner: null,
            controlsSlot: createElement('div', null, 'controls-body'),
            resultsSlot: createElement('div', null, 'results-body'),
            ...(extra.civComparisonSlot ? { civComparisonSlot: extra.civComparisonSlot } : {}),
            onSelectMap: () => {},
            onSelectTopic: () => {},
            onSelectSize: () => {},
            onAssignCivFromMatrix: () => {},
            onCopyShareUrl: async () => true,
            shareUrlForManualCopy: '',
            onResetTopic: () => {},
            mapTitle: '竞技场战略',
            mapOptions: [{ mapId: 'arena', title: '竞技场战略', topicCount: 4 }],
            topicOptions: [{ slug: 'relics', shortTitle: '墙外圣物争夺', title: '墙外圣物争夺', question: '抢几件圣物能滚出多少金，多久回本？' }],
            columns: getTopicContent('arena', 'relics')!.columns,
            highlights: getTopicContent('arena', 'relics')!.highlights,
          }),
        ),
      );

    // Branch 1: civComparisonSlot takes highest priority over StrategyCivMatrix
    const b1 = renderWith({ civComparisonSlot: createElement('section', { id: 'slot-cmp' }, 'SLOT_CMP') });
    expect(b1).toContain('SLOT_CMP');
    expect(b1).not.toContain('传教士');
    // Breadcrumb "战略" appears exactly once (no duplicate crumb="战略")
    expect((b1.match(/aria-current="page">战略</gu) ?? []).length).toBeLessThanOrEqual(1);
    // Fallback conditionSummary includes Spanish & 1v1
    expect(b1).toContain('西班牙');
    expect(b1).toContain('1v1');
    // Summary toggle button carries aria-expanded and aria-controls="st-controls-panel"
    expect(b1).toContain('id="st-cond-toggle"');
    expect(b1).toContain('aria-controls="st-controls-panel"');
    // Controls panel appears before #strategy-results in DOM order
    expect(b1.indexOf('id="st-controls-panel"')).toBeLessThan(b1.indexOf('id="strategy-results"'));

    // Branch 2: renderModel.civComparison renders StrategyCivComparisonTable
    const b2 = renderWith({
      civComparison: {
        title: 'MODEL_CMP_TITLE',
        activeConditionLine: 'cond',
        axisOrScopeLine: 'axis',
        baselines: [],
        columns: [{ key: 'v', label: '数值', hint: '高更好', primaryKind: 'numeric', direction: 'higher-better', unit: '金', decimals: 0 }],
        groupFilters: [],
        rows: [],
        unavailableReason: '暂无数据',
      },
    });
    expect(b2).toContain('MODEL_CMP_TITLE');
    expect(b2).not.toContain('传教士');

    // Branch 3: legacy StrategyCivMatrix fallback when neither slot nor civComparison is set
    const b3 = renderWith({});
    expect(b3).toContain('传教士');
  });

  it('consumes physicalSectionTitle and physicalCustomBody in Shell, with fallback to StrategyPhysicalStrip (issue 2681 R1 P1-4)', () => {
    const shared = { map: 'arena' as const, topic: 'relics' as const, size: '1v1' as MapMatchSize, civ: 'Spanish', age: 3 as const, civExplicit: false };
    const baseModel = {
      physicalCards: [
        { id: 'f1', label: 'c1', valueText: 'OLD_CARD_1', rangeOrCountText: '' },
        { id: 'f2', label: 'c2', valueText: 'OLD_CARD_2', rangeOrCountText: '' },
        { id: 'f3', label: 'c3', valueText: 'OLD_CARD_3', rangeOrCountText: '' },
        { id: 'f4', label: 'c4', valueText: 'OLD_CARD_4', rangeOrCountText: '' },
      ] as const,
      sampleMetaLine: 'meta-line',
      sampleLimitsLines: ['limit-a'],
      matrixRows56: [],
      methodologyNotes: [],
      toolLinks: [],
      firstErrorFieldId: null,
      statusAnnouncement: '',
      copyDisabled: false,
    };
    const renderPhys = (custom: boolean) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: ['/strategy?map=arena&topic=relics'] },
          createElement(StrategyWorkbenchShell, {
            shared,
            renderModel: custom
              ? { ...baseModel, physicalSectionTitle: 'CUSTOM_PHYS_TITLE', physicalCustomBody: createElement('div', { id: 'custom-phys-probe' }, 'CUSTOM_PHYS_BODY') }
              : baseModel,
            invalidFields: [], notices: [], busyMessage: null, failureBanner: null,
            controlsSlot: createElement('div', null, 'c'), resultsSlot: createElement('div', null, 'r'),
            onSelectMap: () => {}, onSelectTopic: () => {}, onSelectSize: () => {},
            onAssignCivFromMatrix: () => {}, onCopyShareUrl: async () => true,
            shareUrlForManualCopy: '', onResetTopic: () => {},
            mapTitle: '竞技场战略', mapOptions: [{ mapId: 'arena', title: '竞技场战略', topicCount: 4 }],
            topicOptions: [{ slug: 'relics', shortTitle: '墙外圣物争夺' }],
          }),
        ),
      );
    const withCustom = renderPhys(true);
    expect(withCustom).toContain('CUSTOM_PHYS_TITLE');
    expect(withCustom).toContain('CUSTOM_PHYS_BODY');
    expect(withCustom).not.toContain('OLD_CARD_1');

    const withFallback = renderPhys(false);
    expect(withFallback).toContain('OLD_CARD_1');
    expect(withFallback).not.toContain('CUSTOM_PHYS_TITLE');

    // Relic distance distribution chart: loaded, loading, and missing sample states
    const arena1 = getModel('arena', '1v1')!;
    const distLoaded = renderToStaticMarkup(createElement(StrategyRelicDistanceChart, {
      model: arena1, modelStatus: 'ready', size: '1v1', metric: 'straight',
      selectedDist: 'nearest', selectedTier: 'typical', pool: 5, extraGift: 0, split32Pct: 60, split41Pct: 40,
    }));
    expect(distLoaded.match(/st-relic-dist-band/gu)?.length).toBe(3);
    expect(distLoaded.match(/st-relic-dist-p50/gu)?.length).toBe(3);
    const distLoading = renderToStaticMarkup(createElement(StrategyRelicDistanceChart, {
      model: null, modelStatus: 'loading', size: '1v1', metric: 'straight',
      selectedDist: 'nearest', selectedTier: 'typical', pool: 5, extraGift: 0, split32Pct: null, split41Pct: null,
    }));
    expect(distLoading).toContain('正在读取地图样本');
    expect(distLoading).not.toContain('样本不足');

    // Fast-imperial Gantt: Bohemians pre-build starts before 0s & Turks dual workshop parallel tag
    const fiBoh = { ...createDefaultFastImperialState(), pre: true, sw: 2 };
    const bohAcc = getFastImperialAccess(CORE, trees, 'Bohemians');
    const bohAge = computeAgeUpLedger('Bohemians');
    const bohChem = computeChemAndGoldLedger('Bohemians', CORE, trees, bohAge);
    const bohRoute = getArenaRouteSnapshot(arena1, '1v1', 'flank', 'p50', CORE.unitById[36]!.spd ?? 0.7, false);
    const bohTl = computeTimelineAndProduction(fiBoh, 'Bohemians', CORE, trees, bohAge, bohChem, bohRoute, bohAcc, { timeValid: true, arValid: true, swValid: true, postValid: true, preValid: true });
    const bohSiege = computeFastImperialSiege(fiBoh, 'Bohemians', CORE, trees, bohAcc);
    const ganttHtml = renderToStaticMarkup(createElement(StrategyFastImperialGantt, {
      civ: 'Bohemians', state: fiBoh, access: bohAcc, ageUp: bohAge, chem: bohChem, route: bohRoute,
      timeline: bohTl, siege: bohSiege, targetLabel: '城堡',
      timeBlocked: false, preBlocked: false, swBlocked: false, routeBlocked: false, siegeBlocked: false, canArrive: true,
    }));
    expect(ganttHtml).toContain('升帝途中预攒');
    expect(ganttHtml).toContain('双厂并行');
    expect(ganttHtml).toContain('0 秒（抵帝）');
    expect(ganttHtml).toContain('独立计时，不接在到达轴后');
  });

  it('passes zero badges and multiline meta (with question) to StrategyTopSelectors', async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        createElement(StrategyTopSelectors, {
          map: 'arena',
          topic: 'anti-fast-imperial',
          size: '1v1',
          mapTitle: '竞技场战略',
          mapOptions: [{ mapId: 'arena', title: '竞技场战略', topicCount: 4 }],
          topicOptions: [{
            slug: 'anti-fast-imperial',
            shortTitle: '反直帝奇袭',
            title: '反直帝：塔爆与破墙奇袭',
            question: '能否抢在对手直帝前落塔或破墙打断经济？',
          }],
          topicPending: false,
          invalidParams: { map: false, topic: false, size: false },
          onSelectMap: () => {},
          onSelectTopic: () => {},
          onSelectSize: () => {},
        }),
      );
      await import('../../src/shared/ui/EntityOptionPicker');
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const topicTrigger = renderer.root.findAllByProps({ id: 'st-topic' }).find((n) => n.type === 'button')!;
    expect(topicTrigger.props.options).toBeUndefined();
    const eop = renderer.root.findAllByProps({ id: 'st-topic' }).find((n) => Array.isArray(n.props.options))!;
    const topicOpt = (eop.props.options as readonly Record<string, unknown>[])[0]!;
    expect(topicOpt.meta).toBe('反直帝：塔爆与破墙奇袭\n能否抢在对手直帝前落塔或破墙打断经济？');
    expect(topicOpt.badges).toBeUndefined();
    const mapEop = renderer.root.findAllByProps({ id: 'st-map' }).find((n) => Array.isArray(n.props.options))!;
    expect((mapEop.props.options as readonly Record<string, unknown>[])[0]!.meta).toBe('4 个专题');
    expect((mapEop.props.options as readonly Record<string, unknown>[])[0]!.badges).toBeUndefined();
    await act(async () => { renderer.unmount(); });
  });

  it('manages draft error buckets across scopes cleanly', () => {
    const err = { param: 'w', fieldId: 'st-choke-w', label: '窄口宽度', reason: '超界' };
    let b = updateDraftErrorBucket({}, 'black-forest:chokepoint:4v4', 'w', err);
    expect(b['black-forest:chokepoint:4v4']?.w).toEqual(err);
    b = updateDraftErrorBucket(b, 'nomad:dock-boom:1v1', 'boats', { param: 'boats', label: '渔船', reason: '空' });
    b = dropDraftErrorBuckets(b, ['black-forest:chokepoint:4v4']);
    expect(b['black-forest:chokepoint:4v4']).toBeUndefined();
    expect(b['nomad:dock-boom:1v1']?.boats).toBeDefined();
    b = updateDraftErrorBucket(b, 'nomad:dock-boom:1v1', 'boats', null);
    expect(b).toEqual({});
  });

  it('verifies resolveColdTopicDefaultExtra across all 4,256 map×topic×size×civ×supportedAge combos (R2 P2-1)', () => {
    const sizes: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
    let total = 0;
    let hillPatches = 0;
    let chokePatches = 0;

    for (const reg of STRATEGY_MAP_REGISTRY) {
      for (const topic of reg.topics) {
        const content = getTopicContent(reg.mapId, topic)!;
        for (const sz of sizes) {
          for (const c of civs) {
            for (const age of content.supportedAges) {
              const cold = resolveColdTopicDefaultExtra(reg.mapId, topic, c.en, age, CORE, trees);
              const payload = resolveTopicSwitchPayload({
                map: reg.mapId, nextTopic: topic, size: sz, age, explicitCiv: c.en,
                nextContent: content, targetAdapter: null, saved: undefined,
                deps: null, core: CORE, trees, model: getModel(reg.mapId, sz),
              });
              expect(payload.keepAge).toBe(age);
              expect(payload.restoreExtra).toEqual(cold.extra);
              if (reg.mapId === 'arabia' && topic === 'hill-control') {
                const sp = new URLSearchParams();
                for (const [k, v] of Object.entries(cold.extra)) if (v) sp.set(k, v);
                const parsed = parseArabiaHillQuery(sp, CORE, trees, c.en, age);
                expect(parsed.invalidFields, `hill ${sz} ${c.en}@${age}`).toEqual([]);
                if (sz === '1v1' && cold.extra.u) hillPatches += 1;
              }
              if (reg.mapId === 'black-forest' && topic === 'chokepoint') {
                const sp = new URLSearchParams();
                for (const [k, v] of Object.entries(cold.extra)) if (v) sp.set(k, v);
                const parsed = parseBfChokeQuery(sp, getModel(reg.mapId, sz));
                expect(parsed.invalidFields, `choke ${sz} ${c.en}@${age}`).toEqual([]);
                if (sz === '1v1' && cold.extra.wall === 'palisade') chokePatches += 1;
              }
              total += 1;
            }
          }
        }
      }
    }
    expect(total).toBe(5600);
    expect(hillPatches).toBe(60); // 56 feudal + 4 castle/imp Spanish/Bulgarians
    expect(chokePatches).toBe(6); // Goths & Cumans x 3 ages
    // Real supported ages check (R2 P2-1)
    expect(getTopicContent('arena', 'relics')!.supportedAges).toEqual([3, 4]);
    expect(getTopicContent('arena', 'anti-fast-imperial')!.supportedAges).toEqual([2, 3]);
    // Direct external cold open without u at age 2 remains fail-closed
    expect(parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, 'Franks', 2).invalidFields.some((f) => f.param === 'u')).toBe(true);
  });
});

describe('strategy results scroll ordering and sticky-header guards (issue 2737)', () => {
  const originalMatchMedia = window.matchMedia;
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  const emptyModel = {
    physicalCards: ['f1', 'f2', 'f3', 'f4'].map((id) => ({ id, label: 'c', valueText: '1', rangeOrCountText: '' })) as unknown as readonly [{ id: string; label: string; valueText: string; rangeOrCountText: string }, { id: string; label: string; valueText: string; rangeOrCountText: string }, { id: string; label: string; valueText: string; rangeOrCountText: string }, { id: string; label: string; valueText: string; rangeOrCountText: string }],
    sampleMetaLine: 'meta', sampleLimitsLines: [], matrixRows56: [], methodologyNotes: [], toolLinks: [],
    firstErrorFieldId: null, statusAnnouncement: '', copyDisabled: false,
  };
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, writable: true, value: originalScrollIntoView });
  });
  const mockMedia = (compact: boolean, mobileTop: boolean, reducedMotion = false) => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, writable: true,
      value: (query: string) => ({
        matches: query === '(max-width: 900px)' ? compact : query === '(max-width: 720px)' ? mobileTop : query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
        media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
      }),
    });
  };
  const makeShellEl = (open: boolean | undefined, onOpen: (next: boolean) => void) =>
    createElement(MemoryRouter, { initialEntries: ['/strategy?map=arena&topic=flank-anti-ram'] },
      createElement(StrategyWorkbenchShell, {
        shared: { map: 'arena', topic: 'flank-anti-ram', size: '4v4', civ: 'Bengalis', age: 3, civExplicit: false },
        renderModel: emptyModel, invalidFields: [], notices: [], busyMessage: null, failureBanner: null,
        controlsSlot: createElement('div', null, createElement('button', { id: 'strategy-civ-self', type: 'button' }, '孟加拉')),
        resultsSlot: createElement('h2', { id: 'far-verdict-heading' }, '战车要切近战'),
        onSelectMap: () => {}, onSelectTopic: () => {}, onSelectSize: () => {}, onAssignCivFromMatrix: () => {},
        onCopyShareUrl: async () => true, shareUrlForManualCopy: '', onResetTopic: () => {},
        mapTitle: '竞技场战略', mapOptions: [{ mapId: 'arena', title: '竞技场战略', topicCount: 5 }],
        topicOptions: [{ slug: 'flank-anti-ram', shortTitle: '边路防冲车' }],
        controlsOpenOverride: open, onControlsOpenChange: onOpen,
      }),
    );
  const renderControlled = (initialOpen: boolean) => {
    function Wrapper() {
      const [open, setOpen] = useState<boolean | undefined>(initialOpen);
      return makeShellEl(open, setOpen);
    }
    return render(createElement(Wrapper));
  };

  it('hides controls panel before calling scrollIntoView and focus on compact expanded state', () => {
    mockMedia(true, true, false);
    const events: string[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true, writable: true,
      value: vi.fn(function (this: HTMLElement, opts?: ScrollIntoViewOptions) {
        events.push(`scroll:${this.id}:hidden=${String(document.getElementById('st-controls-panel')?.hidden)}:behavior=${opts?.behavior}`);
      }),
    });
    const utils = renderControlled(true);
    const results = document.getElementById('strategy-results')!;
    const focusSpy = vi.spyOn(results, 'focus').mockImplementation(function (this: HTMLElement, opts?: FocusOptions) {
      events.push(`focus:${this.id}:preventScroll=${String(opts?.preventScroll)}`);
      HTMLElement.prototype.focus.call(this, opts);
    });
    fireEvent.click(utils.container.querySelector('[data-dock-action="primary-nav"]')!);
    expect(document.getElementById('st-controls-panel')?.hidden).toBe(true);
    expect(events).toEqual(['scroll:strategy-results:hidden=true:behavior=smooth', 'focus:strategy-results:preventScroll=true']);
    expect(document.activeElement?.id).toBe('strategy-results');
    expect(focusSpy).toHaveBeenCalledTimes(1);
    mockMedia(true, true, true);
    events.length = 0;
    fireEvent.click(document.getElementById('st-cond-toggle')!);
    expect(document.getElementById('st-controls-panel')?.hidden).toBe(false);
    fireEvent.click(utils.getByRole('button', { name: '收起并看结果' }));
    expect(document.getElementById('st-controls-panel')?.hidden).toBe(true);
    expect(events).toEqual(['scroll:strategy-results:hidden=true:behavior=auto', 'focus:strategy-results:preventScroll=true']);
  });

  it('still scrolls and focuses #strategy-results on desktop and compact collapsed states', () => {
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollSpy });
    for (const [compact, mobileTop] of [[false, false], [true, false]] as const) {
      mockMedia(compact, mobileTop);
      const utils = renderControlled(false);
      const focusSpy = vi.spyOn(document.getElementById('strategy-results')!, 'focus');
      expect(document.getElementById('st-controls-panel')?.hidden).toBe(compact);
      fireEvent.click(utils.container.querySelector('[data-dock-action="primary-nav"]')!);
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      expect(document.activeElement?.id).toBe('strategy-results');
      scrollSpy.mockClear();
      cleanup();
    }
  });

  it('does not scroll or focus #strategy-results on pure collapse or Escape, and cancels stale pending intent', () => {
    mockMedia(true, true);
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollSpy });
    const utils = renderControlled(true);
    const resultsFocus = vi.spyOn(document.getElementById('strategy-results')!, 'focus');
    fireEvent.click(utils.container.querySelector('.st-mobile-controls-actions button.st-btn-ghost')!);
    expect(document.getElementById('st-controls-panel')?.hidden).toBe(true);
    expect(document.activeElement?.id).toBe('st-cond-toggle');
    fireEvent.click(document.getElementById('st-cond-toggle')!);
    fireEvent.keyDown(document.getElementById('strategy-page')!, { key: 'Escape' });
    expect(document.getElementById('st-controls-panel')?.hidden).toBe(true);
    expect(document.activeElement?.id).toBe('st-cond-toggle');
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(resultsFocus).not.toHaveBeenCalled();
    cleanup();
    // Stale pending intent when controlled parent blocks close must be cancelled by Escape
    const locked = render(makeShellEl(true, () => {}));
    fireEvent.click(locked.container.querySelector('[data-dock-action="primary-nav"]')!);
    expect(scrollSpy).not.toHaveBeenCalled();
    fireEvent.keyDown(document.getElementById('strategy-page')!, { key: 'Escape' });
    locked.rerender(makeShellEl(false, () => {}));
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});
