import { describe, expect, it } from 'vitest';
import { computeOriginChanges, type FormationOriginBaseline } from '../../src/features/formations/logic/useFormationsOrigin';

const baseOrigin: FormationOriginBaseline = {
  sourceKind: 'civ-detail',
  civEn: 'Franks',
  civZh: '法兰克',
  initialAge: 2,
  explicitAge: false,
  initialRouteId: 'franks-feudal-scouts',
  initialRouteLabel: '斥候快攻',
  initialPick: '',
  initialEnemyKey: 'none',
  initialActionKey: '0||0||',
  initialSearch: '?civ=Franks',
  onlyCiv: true,
  hasEnemyOrAction: false,
  civDetailPath: '/civ/Franks',
  civDetailHash: '#more',
  civDetailIdx: 1,
};

describe('computeOriginChanges', () => {
  it('returns empty changes when search matches baseline', () => {
    expect(
      computeOriginChanges(baseOrigin, {
        civEn: 'Franks',
        age: 2,
        routeId: 'franks-feudal-scouts',
        pick: '',
        enemyQuery: { kind: 'none' },
        actionQuery: { kind: 'valid', values: { tight: false, field: false } },
        currentSearch: '?civ=Franks',
      }),
    ).toEqual([]);
  });

  it('returns empty changes when explicit default age/route matches implicit civ-only baseline', () => {
    expect(
      computeOriginChanges(baseOrigin, {
        civEn: 'Franks',
        age: 2,
        routeId: 'franks-feudal-scouts',
        pick: '',
        enemyQuery: { kind: 'none' },
        actionQuery: { kind: 'valid', values: { tight: false, field: false } },
        currentSearch: '?civ=Franks&age=2&route=franks-feudal-scouts',
      }),
    ).toEqual([]);
  });

  it('tracks civ, age, enemy, and action mutations accurately', () => {
    expect(
      computeOriginChanges(baseOrigin, {
        civEn: 'Turks',
        age: 4,
        routeId: 'turks-hussar-handcannon',
        pick: '',
        enemyQuery: { kind: 'valid', intel: { mode: 'kind', kind: 'rush', exampleActive: false } },
        actionQuery: { kind: 'valid', values: { tight: true, field: true, tech: [921] } },
        currentSearch: '?civ=Turks&age=4&kind=rush&tight=1&field=1&tech=921',
      }),
    ).toEqual(['文明', '时代', '路线', '敌情', '黄金条件', '续训', '研究']);
  });

  it('tracks same-civ same-age group pick and adopted adjustments', () => {
    const imperialOrigin: FormationOriginBaseline = {
      ...baseOrigin,
      sourceKind: 'link',
      initialAge: 4,
      explicitAge: true,
      initialRouteId: 'franks-paladin-skirmisher',
      initialRouteLabel: '游侠配精锐掷矛手或精锐掷斧兵',
      initialSearch: '?civ=Franks&age=4&route=franks-paladin-skirmisher',
      onlyCiv: false,
    };
    expect(
      computeOriginChanges(imperialOrigin, {
        civEn: 'Franks',
        age: 4,
        routeId: 'franks-paladin-skirmisher',
        pick: '531',
        enemyQuery: { kind: 'none' },
        actionQuery: { kind: 'valid', values: { tight: false, field: false, hold: [569, 531] } },
        currentSearch: '?civ=Franks&age=4&route=franks-paladin-skirmisher&pick=531&hold=569.531',
      }),
    ).toEqual(['组合', '调整']);
  });

  it('tracks batch total/tier/lock/unlock and production queue mutations accurately', () => {
    expect(
      computeOriginChanges(baseOrigin, {
        civEn: 'Franks',
        age: 2,
        routeId: 'franks-feudal-scouts',
        pick: '',
        enemyQuery: { kind: 'none' },
        actionQuery: { kind: 'valid', values: { tight: false, field: false } },
        batchQuery: {
          kind: 'valid',
          values: {
            total: 40,
            shift: 5,
            tier: 'low',
            locks: [{ uid: 36, qty: 9 }],
            unlockTechIds: [47],
            hasExplicitTotal: true,
            hasExplicitShift: true,
            hasExplicitTier: true,
          },
        },
        queueQuery: { kind: 'explicit', rows: [{ unit: 531, building: 82, count: 2 }] },
        currentSearch: '?civ=Franks&n=40&k=5&tier=low&lock=36:9&unlock=47&queue=531:82:2',
      }),
    ).toEqual(['人数', '用金档', '小队锁定', '研究', '生产建筑']);
  });
});
