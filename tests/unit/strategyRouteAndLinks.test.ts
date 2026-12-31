/** 战略路由无损编解码、全站 10 专题 opp 单条拦截与跨工具深链往返测试（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import dataSources from '../../data/sources/data_sources.json';
import {
  buildStrategyHref,
  parseStrategyBaseParams,
  resolveStrategyDefaultSize,
  STRATEGY_MAP_REGISTRY,
} from '../../src/domain/strategyRoute';
import {
  createDefaultArenaCastleDropState,
  encodeArenaCastleDropQuery,
  parseArenaCastleDropQuery,
} from '../../src/domain/strategyArenaCastleDrop';
import {
  encodeArenaRelicsQuery,
  parseArenaRelicsQuery,
} from '../../src/domain/strategyArenaRelics';
import {
  buildStrategyConstructionLink,
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategyProductionMultiLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../src/domain/strategyDeepLinks';
import { buildStrategyMixedDuelPendingBHref } from '../../src/domain/strategyBlackForestChoke';
import { formationRoutesForAge } from '../../src/domain/civFormations';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { mergeStrategyInvalidFields } from '../../src/features/strategy/strategyPageHelpers';
import { getTopicContent } from '../../src/data/mapStrategies';
import { trees } from './helpers';

describe('strategyRoute pure single-civ codecs & 10-topic ?opp= guard (issue 2666)', () => {
  it('registers all four maps in order, updates cardSummaries, and prevents extra from overriding common keys', () => {
    expect(STRATEGY_MAP_REGISTRY.map((r) => r.mapId)).toEqual(['arena', 'arabia', 'black-forest', 'nomad']);
    expect(STRATEGY_MAP_REGISTRY[0]!.cardSummary).toBe('算墙外圣物、隔墙拍堡、直帝推进与反直帝施压，也能评估边路远程防冲车。');
    expect(resolveStrategyDefaultSize('arena', 'flank-anti-ram')).toBe('4v4');
    expect(resolveStrategyDefaultSize('arena', 'relics')).toBe('1v1');
    expect(STRATEGY_MAP_REGISTRY[1]!.cardSummary).toBe('算高地控坡、开放快攻、边路步弓与中路骑兵支援。');
    expect(STRATEGY_MAP_REGISTRY[3]!.cardSummary).toBe('算抢海回本、落基节奏和前置施工。');
    const href = buildStrategyHref({
      map: 'arabia',
      topic: 'hill-control',
      size: '4v4',
      civ: 'Franks',
      age: 3,
      extra: { map: 'nomad', age: '4', opp: 'Britons', topic: 'relics', task: 'none', rt: 'none' },
    });
    expect(href).toBe('/strategy?map=arabia&topic=hill-control&size=4v4&civ=Franks&age=3&task=none&rt=none');
  });

  it('rejects all 6 ?opp= variants with strictly 1 single-civ error across all 11 topics', () => {
    const variants = ['opp=Britons', 'opp=BadCiv', 'opp=', 'opp', 'opp=%20', 'opp=Franks&opp=Britons'];
    let checks = 0;
    for (const reg of STRATEGY_MAP_REGISTRY) {
      for (const topic of reg.topics) {
        const title = getTopicContent(reg.mapId, topic)!.title;
        for (const v of variants) {
          const sp = new URLSearchParams(`map=${reg.mapId}&topic=${topic}&${v}`);
          const base = parseStrategyBaseParams(sp);
          expect(base.invalidFields.some((f) => f.param === 'opp'), `${reg.mapId}:${topic}:${v} no secondary opp error`).toBe(false);
          expect(base.extraParams.some(([k]) => k === 'opp'), `${reg.mapId}:${topic}:${v} not leaked to extraParams`).toBe(false);
          const merged = mergeStrategyInvalidFields({
            hasOppParam: sp.has('opp'),
            topicTitle: title,
            baseInvalid: base.invalidFields,
            ageInvalid: false,
            supportedAges: [1, 2, 3, 4],
          });
          expect(merged, `${reg.mapId}:${topic}:${v}`).toEqual([
            { param: 'opp', label: '对手文明', reason: `${title}为单方战略，不支持对手文明参数。` },
          ]);
          checks += 1;
        }
      }
    }
    expect(checks).toBe(78);
  });

  it('rejects duplicate, blank, unknown, and cross-topic conflicting query params', () => {
    const dup = parseStrategyBaseParams(new URLSearchParams('map=arena&map=arabia&topic=relics&age=5'));
    expect(dup.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['map', 'age']));

    const cross = parseArenaCastleDropQuery(
      new URLSearchParams('map=arena&topic=castle-drop&own=3&task=food&wk=11&fm=0.0001'),
      CORE, trees, 'Spanish', 3,
    );
    expect(cross.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['own', 'task', 'wk', 'fm']));
  });

  it('round-trips castle-drop and relics queries losslessly', () => {
    const state = {
      ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3),
      task: 'none' as const, wk: 10, fm: 0.001, rt: [] as number[], sb: 1.5, builders: 10,
    };
    const enc = encodeArenaCastleDropQuery(state, CORE, trees, 'Spanish', 3);
    const href = buildStrategyHref({ map: 'arena', topic: 'castle-drop', civ: 'Spanish', age: 3, extra: enc });
    const parsed = parseArenaCastleDropQuery(new URLSearchParams(href.split('?')[1]), CORE, trees, 'Spanish', 3);
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state).toMatchObject({ task: 'none', wk: 10, fm: 0.001, rt: [], sb: 1.5, builders: 10 });

    const ok = parseArenaRelicsQuery(new URLSearchParams('civ=Hindustanis&gtr=1'), '1v1', null, 'Hindustanis', { core: CORE, trees, age: 3 });
    expect(ok.invalidFields).toEqual([]);
    expect(encodeArenaRelicsQuery(ok.state, '1v1', null, 'Hindustanis')).toMatchObject({ gtr: '1' });

    // issue 2681: dur= round-trip and legacy min= preservation
    const durOk = parseArenaRelicsQuery(new URLSearchParams('dur=25.5'), '1v1', null, 'Spanish', { core: CORE, trees, age: 3 });
    expect(durOk.invalidFields).toEqual([]);
    expect(durOk.state.durationSource).toBe('dur');
    expect(encodeArenaRelicsQuery(durOk.state, '1v1', null, 'Spanish').dur).toBe('25.5');
    expect(encodeArenaRelicsQuery(durOk.state, '1v1', null, 'Spanish').min).toBeUndefined();

    const minOk = parseArenaRelicsQuery(new URLSearchParams('min=25'), '1v1', null, 'Spanish', { core: CORE, trees, age: 3 });
    expect(minOk.invalidFields).toEqual([]);
    expect(minOk.state.durationSource).toBe('legacy-min');
    expect(encodeArenaRelicsQuery(minOk.state, '1v1', null, 'Spanish').min).toBe('25');
    expect(encodeArenaRelicsQuery(minOk.state, '1v1', null, 'Spanish').dur).toBeUndefined();
  });

  it('builds all tool deep-links cleanly including PendingB mixed duel', () => {
    const maps1v1 = buildStrategyMapsLink('arena', '1v1', 'relics');
    expect(maps1v1.href).toBe('/maps?map=arena');
    const sb = buildStrategySandboxHref({ mapId: 'arena', civ: 'Armenians', size: '1v1', buildingId: 1806, buildingCount: 1 });
    expect(sb.href).toContain('bld=1806%3A1');
    const duelLit = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 38, civ: 'Lithuanians', age: 3, techs: [] },
      b: { uid: 38, civ: 'Chinese', age: 3, techs: [] },
      ra: 5,
    });
    expect(duelLit.href).toContain('ra=4');

    const mixHref = buildStrategyMixedDuelPendingBHref(
      { rule: MIXED_RULE, terrain: 'chokepoint', a: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '93', qty: '5' }] } },
      dataSources,
    );
    expect(mixHref).toContain(`data=${encodeURIComponent(mixedDataVersion(dataSources))}`);
    expect(decodeMixedDuel(new URLSearchParams(mixHref.split('?')[1])).bPending).toBe(true);

    const spImpRoutes = formationRoutesForAge('Spanish', 4).map((r) => ({ id: r.id }));
    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, spImpRoutes).href).toContain('relics=4');
    expect(buildStrategyProductionLink(CORE, trees, 'Armenians', 3, 1811, 1806).href).toContain('rows=1811%3A1806%3A1');
    expect(buildStrategyProductionMultiLink(CORE, trees, 'Turks', 4, [{ unit: 5, building: 87, count: 2 }], [47]).href).toContain('rows=5%3A87%3A2');
    expect(buildStrategySiegeLink(null, false).href).toBeNull();
    expect(buildStrategyConstructionLink(null).href).toBeNull();
  });
});
