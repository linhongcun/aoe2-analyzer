/** 纯单方战略工作台回归与 4,256 组合冷切等价单测（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getTopicContent } from '../../src/data/mapStrategies';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { parseArabiaHillQuery } from '../../src/domain/strategyArabiaHill';
import { parseBfChokeQuery } from '../../src/domain/strategyBlackForestChoke';
import { STRATEGY_MAP_REGISTRY } from '../../src/domain/strategyRoute';
import { StrategyWorkbenchShell } from '../../src/features/strategy/components/StrategyWorkbenchShell';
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
  it('renders single-civ shell without data-civ-mode or pair compare and disables topic tabs while pending', () => {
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
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/strategy?map=arabia&topic=hill-control&note=alpha'] },
        createElement(StrategyWorkbenchShell, {
          shared,
          topicPending: true,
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
    expect(html).not.toContain('data-civ-mode');
    expect(html).not.toContain('st-pair-compare');
    expect(html).not.toContain('is-single');
    expect(html).toContain('disabled=""');
    expect(html).toContain('控制:alpha');
    expect(html).toContain('结果:alpha');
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
    expect(total).toBe(4704);
    expect(hillPatches).toBe(60); // 56 feudal + 4 castle/imp Spanish/Bulgarians
    expect(chokePatches).toBe(6); // Goths & Cumans x 3 ages
    // Real supported ages check (R2 P2-1)
    expect(getTopicContent('arena', 'relics')!.supportedAges).toEqual([3, 4]);
    expect(getTopicContent('arena', 'anti-fast-imperial')!.supportedAges).toEqual([2, 3]);
    // Direct external cold open without u at age 2 remains fail-closed
    expect(parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, 'Franks', 2).invalidFields.some((f) => f.param === 'u')).toBe(true);
  });
});
