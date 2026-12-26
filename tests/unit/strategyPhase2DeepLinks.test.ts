/** 二期 6 专题跨页深链无损往返与 useLazyCivFormations 异步守卫单测（issue 2645）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import dataSources from '../../data/sources/data_sources.json';
import { formationRoutesForAge } from '../../src/domain/civFormations';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { buildStrategyMixedDuelHref } from '../../src/domain/strategyBlackForestChoke';
import {
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../src/domain/strategyDeepLinks';
import {
  createLazyCivFormationsController,
  type CivFormationsAgeLoader,
  type LazyFormationsSnapshot,
} from '../../src/features/strategy/useLazyCivFormations';
import { trees } from './helpers';

describe('Phase 2 strategy deep-links & lazy civFormations boundary (issue 2645)', () => {
  it('emits explicit size=1v1 for black-forest and nomad outbound maps links', () => {
    expect(buildStrategyMapsLink('black-forest', '1v1', 'chokepoint').href).toBe('/maps?map=black-forest&size=1v1');
    expect(buildStrategyMapsLink('black-forest', '4v4', 'chokepoint').href).toBe('/maps?map=black-forest');
    expect(buildStrategyMapsLink('nomad', '1v1', 'dock-boom').href).toBe('/maps?map=nomad&size=1v1');
    expect(buildStrategyMapsLink('nomad', '4v4', 'dock-boom').href).toBe('/maps?map=nomad&size=4v4');
    expect(buildStrategyMapsLink('arabia', '1v1', 'hill-control').href).toBe('/maps?map=arabia');

    // R1 P2-3: team-size sandbox conversions preserve src_map and src_size
    const ar3 = buildStrategySandboxHref({ mapId: 'arabia', civ: 'Franks', size: '3v3' });
    const arSp = new URLSearchParams(ar3.href!.split('?')[1]);
    expect([arSp.get('map'), arSp.get('src_map'), arSp.get('src_size'), arSp.get('civ')]).toEqual(['arabia', 'arabia', '3v3', 'Franks']);

    const nm4 = buildStrategySandboxHref({ mapId: 'nomad', civ: 'Spanish', size: '4v4' });
    const nmSp = new URLSearchParams(nm4.href!.split('?')[1]);
    expect([nmSp.get('map'), nmSp.get('size'), nmSp.get('src_map'), nmSp.get('src_size'), nmSp.get('civ')]).toEqual(['nomad', '1v1', 'nomad', '4v4', 'Spanish']);
  });

  it('round-trips mixed chokepoint duel href with dynamic data version and tf=c', () => {
    const href = buildStrategyMixedDuelHref(
      {
        rule: MIXED_RULE,
        terrain: 'chokepoint',
        a: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '93', qty: '5' }] },
        b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '93', qty: '5' }] },
      },
      dataSources,
    );
    const sp = new URLSearchParams(href.split('?')[1]);
    expect(sp.get('m')).toBe('mix');
    expect(sp.get('tf')).toBe('c');
    expect(sp.get('data')).toBe(mixedDataVersion(dataSources));
    expect(decodeMixedDuel(sp).errors).toEqual([]);
  });

  it('supports elevation el=a/b in duel links and single-building production links via formationRoute', () => {
    const duelA = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 24, civ: 'Tatars', age: 3, techs: [] },
      b: { uid: 24, civ: 'Georgians', age: 3, techs: [] },
      elevation: 'a',
    });
    expect(duelA.href).toContain('el=a');

    const prodKhmer = buildStrategyProductionLink(CORE, trees, 'Khmer', 3, 1120, 82);
    expect(prodKhmer.href).toContain('rows=1120%3A82%3A1');
    const prodShip = buildStrategyProductionLink(CORE, trees, 'Spanish', 1, 13, 45);
    expect(prodShip.href).toContain('rows=13%3A45%3A1');

    // Without resolved routes, formations link degrades safely to civ + age
    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, null).href).toBe('/formations?civ=Spanish&age=4');
    const resolved = formationRoutesForAge('Spanish', 4).map((r) => ({ id: r.id }));
    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, resolved).href).toContain('relics=4');
    expect(buildStrategyFormationsLink('Spanish', 3, 4, undefined, resolved).href).not.toContain('relics=');
    expect(buildStrategyFormationsLink('Spanish', 4, 0, undefined, resolved).href).not.toContain('relics=');
  });

  it('prevents stale late responses, falls back on error, and recovers on retry in lazy civFormations controller', async () => {
    let resolveFranks!: (v: readonly { id: string }[]) => void;
    let attempt = 0;
    const loader: CivFormationsAgeLoader = (civ) => {
      if (civ === 'Franks') {
        return new Promise((resolve) => { resolveFranks = resolve; });
      }
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('network fail'));
      return Promise.resolve([{ id: 'sp-route-ok' }]);
    };

    const snapshots: LazyFormationsSnapshot[] = [];
    const ctrl = createLazyCivFormationsController(loader, (snap) => snapshots.push(snap));

    ctrl.request('Franks', 4, 0);
    expect(snapshots.at(-1)).toMatchObject({ key: 'Franks:4#0', status: 'loading', routes: null });

    // Switch to Spanish before Franks resolves; Spanish fails first
    ctrl.request('Spanish', 4, 0);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#0', status: 'error', routes: null });

    // Late Franks resolution MUST NOT overwrite Spanish error state
    resolveFranks([{ id: 'fr-stale' }]);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#0', status: 'error', routes: null });

    // Retry succeeds with Spanish route
    ctrl.request('Spanish', 4, 1);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#1', status: 'ready', routes: [{ id: 'sp-route-ok' }] });
    ctrl.dispose();
  });
});
