/** 战略路由无损编解码与 7 大跨工具深链往返测试（issue 2644）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import dataSources from '../../data/sources/data_sources.json';
import {
  buildStrategyHref,
  parseStrategyBaseParams,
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
import { buildStrategyMixedDuelHref } from '../../src/domain/strategyBlackForestChoke';
import { formationRoutesForAge } from '../../src/domain/civFormations';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { trees } from './helpers';

describe('strategyRoute & topic query lossless codecs (issue 2644 / issue 2645)', () => {
  it('registers all four maps in order and prevents extra from overriding common keys', () => {
    expect(STRATEGY_MAP_REGISTRY.map((r) => r.mapId)).toEqual(['arena', 'arabia', 'black-forest', 'nomad']);
    const href = buildStrategyHref({
      map: 'arena',
      topic: 'castle-drop',
      size: '4v4',
      civ: 'Spanish',
      opp: 'Teutons',
      age: 3,
      extra: { map: 'nomad', age: '4', topic: 'relics', task: 'none', rt: 'none' },
    });
    expect(href).toBe('/strategy?map=arena&topic=castle-drop&size=4v4&civ=Spanish&opp=Teutons&age=3&task=none&rt=none');
  });

  it('rejects duplicate, blank, unknown, and cross-topic conflicting query params', () => {
    const dup = parseStrategyBaseParams(new URLSearchParams('map=arena&map=arabia&topic=relics&age=5'));
    expect(dup.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['map', 'age']));

    const cross = parseArenaCastleDropQuery(
      new URLSearchParams('map=arena&topic=castle-drop&own=3&task=food&wk=11&fm=0.0001'),
      CORE,
      trees,
      'Spanish',
      3,
    );
    expect(cross.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['own', 'task', 'wk', 'fm']));
  });

  it('round-trips castle-drop task=none, farm, wk/fm 3 decimals, and rt=none losslessly', () => {
    const state = {
      ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3),
      task: 'none' as const,
      wk: 10,
      fm: 0.001,
      rt: [] as number[],
      sb: 1.5,
      builders: 10,
    };
    const enc = encodeArenaCastleDropQuery(state, CORE, trees, 'Spanish', 3);
    expect(enc.task).toBe('none');
    expect(enc.rt).toBe('none');
    const href = buildStrategyHref({ map: 'arena', topic: 'castle-drop', civ: 'Spanish', opp: 'Teutons', age: 3, extra: enc });
    const parsed = parseArenaCastleDropQuery(new URLSearchParams(href.split('?')[1]), CORE, trees, 'Spanish', 3);
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state).toMatchObject({ task: 'none', wk: 10, fm: 0.001, rt: [], sb: 1.5, builders: 10 });

    const farmState = { ...state, task: 'farm' as const, rt: [199, 200] };
    const farmEnc = encodeArenaCastleDropQuery(farmState, CORE, trees, 'Spanish', 3);
    expect(farmEnc.task).toBe('farm');
    expect(farmEnc.rt).toBe('199,200');
  });

  it('handles mirror Hindustanis gtra/gtrb and mirror Huns atha/athb without guessing sides', () => {
    const mirror = parseArenaRelicsQuery(
      new URLSearchParams('civ=Hindustanis&opp=Hindustanis&gtr=1'),
      '1v1',
      null,
      'Hindustanis',
      'Hindustanis',
    );
    expect(mirror.invalidFields.some((f) => f.param === 'gtr')).toBe(true);

    const explicit = parseArenaRelicsQuery(
      new URLSearchParams('civ=Hindustanis&opp=Hindustanis&gtra=1&gtrb=0'),
      '1v1',
      null,
      'Hindustanis',
      'Hindustanis',
    );
    expect(explicit.invalidFields).toEqual([]);
    expect(explicit.state).toMatchObject({ gtra: true, gtrb: false });

    const enc = encodeArenaRelicsQuery(explicit.state, '1v1', null, 'Hindustanis', 'Hindustanis');
    expect(enc).toMatchObject({ gtra: '1' });
    expect(enc.gtrb).toBeUndefined();

    const hunsMirror = parseArenaRelicsQuery(
      new URLSearchParams('civ=Huns&opp=Huns&age=4&atha=one&athb=unknown'),
      '1v1',
      null,
      'Huns',
      'Huns',
      { age: 4 },
    );
    expect(hunsMirror.invalidFields).toEqual([]);
    expect(hunsMirror.state).toMatchObject({ atha: 'one', athb: 'unknown' });
    expect(encodeArenaRelicsQuery(hunsMirror.state, '1v1', null, 'Huns', 'Huns')).toMatchObject({ atha: 'one', athb: 'unknown' });
  });

  it('builds all 7 tool deep-links without /relic-income or #/maps/arena', () => {
    const maps1v1 = buildStrategyMapsLink('arena', '1v1', 'relics');
    expect(maps1v1.href).toBe('/maps?map=arena');
    expect(maps1v1.note).toContain('地形与距离');
    expect(buildStrategyMapsLink('arena', '4v4', 'relics').href).toBe('/maps?map=arena&size=4v4&route=flank_to_relic_nearest');

    const sb = buildStrategySandboxHref({ mapId: 'arena', civ: 'Armenians', size: '1v1', buildingId: 1806, buildingCount: 1 });
    expect(sb.href).toContain('bld=1806%3A1');
    expect(sb.note).toContain('强化教堂');

    const duelLit = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 38, civ: 'Lithuanians', age: 3, techs: [] },
      b: { uid: 38, civ: 'Spanish', age: 3, techs: [] },
      ra: 5,
    });
    expect(duelLit.href).toContain('ra=4');
    expect(duelLit.note).toContain('最多按 4 件');

    const duelWinged = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 1707, civ: 'Lithuanians', age: 4, techs: [] },
      b: { uid: 546, civ: 'Spanish', age: 4, techs: [] },
      ra: 4,
    });
    expect(duelWinged.href).not.toContain('ra=');

    const mixHref = buildStrategyMixedDuelHref(
      {
        rule: MIXED_RULE,
        a: { civ: 'Spanish', age: '3', techs: [], rows: [{ uid: '38', qty: '2' }] },
        b: { civ: 'Teutons', age: '3', techs: [], rows: [{ uid: '93', qty: '3' }] },
      },
      dataSources,
    );
    expect(mixHref).toContain(`data=${encodeURIComponent(mixedDataVersion(dataSources))}`);

    const spRoutes = formationRoutesForAge('Spanish', 3).map((r) => ({ id: r.id }));
    const spImpRoutes = formationRoutesForAge('Spanish', 4).map((r) => ({ id: r.id }));
    expect(buildStrategyFormationsLink('Spanish', 3, 4, undefined, spRoutes).href).not.toContain('relics=');
    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, spImpRoutes).href).toContain('relics=4');
    expect(buildStrategyProductionLink(CORE, trees, 'Armenians', 3, 1811, 1806).href).toContain('rows=1811%3A1806%3A1');
    expect(buildStrategySiegeLink(null, false).href).toBeNull();
    expect(buildStrategyConstructionLink(null).href).toBeNull();

    // Fast-imperial outbound deep-link checks (issue 2659)
    const sbFi = buildStrategySandboxHref({ mapId: 'arena', civ: 'Turks', size: '4v4', age: 4, prod: '5:87:2,36:49:1' });
    expect(sbFi.href).toBe('/sandbox?v=1&civ=Turks&map=arena&age=4&prod=5%3A87%3A2%2C36%3A49%3A1&src_map=arena&src_size=4v4');
    const prodMulti = buildStrategyProductionMultiLink(
      CORE,
      trees,
      'Turks',
      4,
      [
        { unit: 5, building: 87, count: 2 },
        { unit: 36, building: 49, count: 1 },
      ],
      [47],
    );
    expect(prodMulti.href).toBe('/production?civ=Turks&age=4&walk=3&farm=1&techs=47&rows=5%3A87%3A2%2C36%3A49%3A1');
    const prodEmpty = buildStrategyProductionMultiLink(CORE, trees, 'Britons', 4, [{ unit: 5, building: 87, count: 2 }], [47]);
    expect(prodEmpty.href).toBeNull();
    expect(prodEmpty.disabledReason).toBe('没有可带入的火药队列。');

    for (const url of [maps1v1.href, sb.href, duelLit.href, mixHref]) {
      expect(url).not.toContain('/relic-income');
      expect(url).not.toContain('/maps/arena');
    }
  });
});
