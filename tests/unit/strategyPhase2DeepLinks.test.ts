/** 二期 6 专题跨页深链无损往返与 useLazyCivFormations 异步守卫单测（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import dataSources from '../../data/sources/data_sources.json';
import { formationRoutesForAge } from '../../src/domain/civFormations';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { buildStrategyMixedDuelPendingBHref } from '../../src/domain/strategyBlackForestChoke';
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

describe('Phase 2 strategy deep-links & lazy civFormations boundary (issue 2666)', () => {
  it('emits explicit size=1v1 for black-forest and nomad outbound maps links', () => {
    expect(buildStrategyMapsLink('black-forest', '1v1', 'chokepoint').href).toBe('/maps?map=black-forest&size=1v1');
    expect(buildStrategyMapsLink('black-forest', '4v4', 'chokepoint').href).toBe('/maps?map=black-forest');
    expect(buildStrategyMapsLink('nomad', '1v1', 'dock-boom').href).toBe('/maps?map=nomad&size=1v1');
    expect(buildStrategyMapsLink('nomad', '4v4', 'dock-boom').href).toBe('/maps?map=nomad&size=4v4');
    expect(buildStrategyMapsLink('arabia', '1v1', 'hill-control').href).toBe('/maps?map=arabia');

    const ar3 = buildStrategySandboxHref({ mapId: 'arabia', civ: 'Franks', size: '3v3' });
    const arSp = new URLSearchParams(ar3.href!.split('?')[1]);
    expect([arSp.get('map'), arSp.get('src_map'), arSp.get('src_size'), arSp.get('civ')]).toEqual(['arabia', 'arabia', '3v3', 'Franks']);

    const nm4 = buildStrategySandboxHref({ mapId: 'nomad', civ: 'Spanish', size: '4v4' });
    const nmSp = new URLSearchParams(nm4.href!.split('?')[1]);
    expect([nmSp.get('map'), nmSp.get('size'), nmSp.get('src_map'), nmSp.get('src_size'), nmSp.get('civ')]).toEqual(['nomad', '1v1', 'nomad', '4v4', 'Spanish']);
  });

  it('round-trips PendingB mixed chokepoint duel href with dynamic data version, tf=c, and no mb', () => {
    const href = buildStrategyMixedDuelPendingBHref(
      {
        rule: MIXED_RULE,
        terrain: 'chokepoint',
        a: {
          civ: 'Celts',
          age: '4',
          techs: [],
          rows: [{ uid: '359', qty: '16' }, { uid: '542', qty: '6' }, { uid: '588', qty: '4' }],
        },
      },
      dataSources,
    );
    const sp = new URLSearchParams(href.split('?')[1]);
    expect(sp.get('m')).toBe('mix');
    expect(sp.get('tf')).toBe('c');
    expect(sp.has('mb')).toBe(false);
    expect(sp.get('data')).toBe(mixedDataVersion(dataSources));
    const dec = decodeMixedDuel(sp);
    expect(dec.errors).toEqual([]);
    expect(dec.bPending).toBe(true);
    expect(dec.input.a.rows.map((r) => Number(r.uid))).toEqual([359, 542, 588]);
  });

  it('supports elevation el=a/b vs flat omitted in duel links against Chinese target and production links', () => {
    const duelA = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 24, civ: 'Tatars', age: 3, techs: 'c' },
      b: { uid: 24, civ: 'Chinese', age: 3, techs: 'c' },
      elevation: 'a',
    });
    expect(duelA.href).toContain('el=a');
    expect(duelA.href).toContain('Chinese');

    const duelFlat = buildStrategyDuelLink(CORE, trees, {
      a: { uid: 24, civ: 'Tatars', age: 3, techs: 'c' },
      b: { uid: 24, civ: 'Chinese', age: 3, techs: 'c' },
      elevation: 'flat',
    });
    expect(duelFlat.href).not.toContain('el=');

    expect(buildStrategyProductionLink(CORE, trees, 'Franks', 2, 448, 101).href).toContain('rows=448%3A101%3A1');
    expect(buildStrategyProductionLink(CORE, trees, 'Khmer', 3, 1120, 82).href).toContain('rows=1120%3A82%3A1');
    expect(buildStrategyProductionLink(CORE, trees, 'Spanish', 1, 13, 45).href).toContain('rows=13%3A45%3A1');

    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, null).href).toBe('/formations?civ=Spanish&age=4');
    const resolved = formationRoutesForAge('Spanish', 4).map((r) => ({ id: r.id }));
    expect(buildStrategyFormationsLink('Spanish', 4, 4, undefined, resolved).href).toContain('relics=4');
    expect(buildStrategyFormationsLink('Spanish', 3, 4, undefined, resolved).href).not.toContain('relics=');
  });

  it('prevents stale late responses, falls back on error, and recovers on retry in lazy civFormations controller', async () => {
    let resolveFranks!: (v: readonly { id: string }[]) => void;
    let attempt = 0;
    const loader: CivFormationsAgeLoader = (civ) => {
      if (civ === 'Franks') return new Promise((resolve) => { resolveFranks = resolve; });
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('network fail'));
      return Promise.resolve([{ id: 'sp-route-ok' }]);
    };
    const snapshots: LazyFormationsSnapshot[] = [];
    const ctrl = createLazyCivFormationsController(loader, (snap) => snapshots.push(snap));

    ctrl.request('Franks', 4, 0);
    expect(snapshots.at(-1)).toMatchObject({ key: 'Franks:4#0', status: 'loading', routes: null });
    ctrl.request('Spanish', 4, 0);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#0', status: 'error', routes: null });
    resolveFranks([{ id: 'fr-stale' }]);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#0', status: 'error', routes: null });
    ctrl.request('Spanish', 4, 1);
    await new Promise((r) => setTimeout(r, 10));
    expect(snapshots.at(-1)).toMatchObject({ key: 'Spanish:4#1', status: 'ready', routes: [{ id: 'sp-route-ok' }] });
    ctrl.dispose();
  });
});
