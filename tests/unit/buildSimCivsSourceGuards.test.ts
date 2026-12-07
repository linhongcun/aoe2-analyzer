// 19 个专项文明来源守卫（fail-closed）：防跨文明误用、防原子族残缺、防顶层数据结构篡改、保完整反事实摘除。
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild, simSupport, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { armenianContext, ARMENIAN_RESEARCH_IDS } from '../../src/domain/armenianEconomy';
import { bengaliRewardFamily } from '../../src/domain/bengaliEconomy';
import { chineseContext } from '../../src/domain/chineseEconomy';
import { georgianContext } from '../../src/domain/georgianEconomy';
import { gurjaraContext } from '../../src/domain/gurjaraEconomy';
import { jurchenContext } from '../../src/domain/jurchenEconomy';
import { khmerContext } from '../../src/domain/khmerEconomy';
import { mapucheContext } from '../../src/domain/mapucheEconomy';
import { polishContext } from '../../src/domain/polishEconomy';
import { romanContext } from '../../src/domain/romanEconomy';
import { slavicContext } from '../../src/domain/slavicEconomy';
import { weiRewardFamily } from '../../src/domain/weiEconomy';

const E = eco as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const cloneEco = (): EcoData => structuredClone(E);
const dropTechs = (civ: string, techs: readonly number[]): EcoData => {
  const e = cloneEco();
  e.civEco[civ] = e.civEco[civ]!.filter((r) => !techs.includes((r as { tech?: number }).tech ?? NaN));
  return e;
};

describe('跨文明复制标记与未知行 fail-closed', () => {
  const REJECTED_ON_GENERIC: [string, number[]][] = [
    ['Armenians', [958]],
    ['Bengalis', [847, 848, 849, 873]],
    ['Chinese', [226, 302, 425]],
    ['Georgians', [925]],
    ['Gurjaras', [856]],
    ['Jurchens', [993]],
    ['Khmer', [638]],
    ['Khmer', [654]],
    ['Mapuche', [1381]],
    ['Poles', [793]],
    ['Romans', [887]],
    ['Slavs', [721]],
    ['Wei', [1039]],
  ];

  it.each(REJECTED_ON_GENERIC)('%s 专属来源行 %j 复制到 Generic 必须拒绝支持', (civ, techs) => {
    const e = cloneEco();
    const copied = e.civEco[civ]!.filter((r) => techs.includes((r as { tech?: number }).tech ?? NaN));
    expect(copied.length).toBeGreaterThan(0);
    e.civEco.Generic = [...(e.civEco.Generic ?? []), ...structuredClone(copied)];
    expect(simSupport(e, 'Generic', buildOrders).supported).toBe(false);
  });

  const NO_CROSS_CIV_EFFECT: [string, number[], string][] = [
    ['Tatars', [704], 'fast-castle-boom'],
    ['Varangians', [1475], 'hybrid-fish-18'],
    ['Sicilians', [770], 'fast-castle-boom'],
  ];

  it.each(NO_CROSS_CIV_EFFECT)('%s 专属机制行 %j 复制到 Britons 不会激活跨文明效果', (civ, techs, boId) => {
    const e = cloneEco();
    const copied = e.civEco[civ]!.filter((r) => techs.includes((r as { tech?: number }).tech ?? NaN));
    e.civEco.Britons = [...e.civEco.Britons!, ...structuredClone(copied)];
    const bo = buildOrders.find((b) => b.id === boId)!;
    const sup = simSupport(e, 'Britons', buildOrders);
    if (sup.supported) {
      expect(simulateBuild(bo, 'Britons', e, ups).steps.at(-1)!.stock).toEqual(simulateBuild(bo, 'Britons', E, ups).steps.at(-1)!.stock);
    }
  });

  it.each(['Armenians', 'Bengalis', 'Chinese', 'Georgians', 'Khmer', 'Romans', 'Sicilians', 'Slavs', 'Wei'] as const)(
    '%s 注入未知资源行必须 fail-closed',
    (civ) => {
      const e = cloneEco();
      e.civEco[civ]!.push({ source: 'bonus', tech: 99999, name: 'unknown probe', age: 1, requires: [], effects: [{ kind: 'res', res: 9999, op: 'add', v: 1 }] } as never);
      expect(simSupport(e, civ, buildOrders).supported).toBe(false);
    },
  );
});

describe('原子族残缺、顶层结构篡改与合法反事实摘除', () => {
  it('原子族残缺与关键来源缺失均 fail-closed', () => {
    expect(armenianContext(dropTechs('Armenians', [960])).reasons.length).toBeGreaterThan(0);
    expect(simSupport(dropTechs('Armenians', [960]), 'Armenians', buildOrders).supported).toBe(false);
    expect(simSupport(dropTechs('Armenians', [949]), 'Armenians', buildOrders).supported).toBe(false);

    expect(bengaliRewardFamily(dropTechs('Bengalis', [847]).civEco.Bengalis!)).toBeNull();
    expect(simSupport(dropTechs('Bengalis', [847]), 'Bengalis', buildOrders).supported).toBe(false);
    expect(simSupport(dropTechs('Bengalis', [847, 848, 849, 873]), 'Bengalis', buildOrders).supported).toBe(false);

    expect(weiRewardFamily(dropTechs('Wei', [1039]).civEco.Wei!)).toBeNull();
    expect(simSupport(dropTechs('Wei', [1039]), 'Wei', buildOrders).supported).toBe(false);
    expect(simSupport(dropTechs('Wei', [1039, 1040, 1041, 1042, 1043, 1044, 1045, 1046, 1047, 1048, 1049, 1050, 1051, 1052, 1053, 1054]), 'Wei', buildOrders).supported).toBe(false);

    expect(simSupport(dropTechs('Mapuche', [1381]), 'Mapuche', buildOrders).supported).toBe(false);
    expect(simSupport(dropTechs('Sicilians', [770]), 'Sicilians', buildOrders).supported).toBe(false);

    const dupJur = cloneEco();
    dupJur.civEco.Jurchens!.push(structuredClone(dupJur.civEco.Jurchens!.find((r) => (r as { tech?: number }).tech === 995)!));
    expect(jurchenContext(dupJur).reasons.length).toBeGreaterThan(0);
    expect(simSupport(dupJur, 'Jurchens', buildOrders).supported).toBe(false);

    expect(chineseContext(dropTechs('Chinese', [350])).reasons.length).toBeGreaterThan(0);
    expect(simSupport(dropTechs('Chinese', [350]), 'Chinese', buildOrders).supported).toBe(false);

    const topChecks: [string, keyof EcoData, (e: EcoData) => { reasons: readonly string[] }][] = [
      ['Armenians', 'armenianInfrastructure', armenianContext],
      ['Georgians', 'georgianInfrastructure', georgianContext],
      ['Khmer', 'khmerFarm', khmerContext],
      ['Khmer', 'khmerPrerequisites', khmerContext],
      ['Mapuche', 'mapucheInfrastructure', mapucheContext],
      ['Poles', 'polesInfrastructure', polishContext],
      ['Romans', 'romanFarm', romanContext],
      ['Slavs', 'slavicFarm', slavicContext],
    ];
    for (const [civ, key, ctxFn] of topChecks) {
      const e = cloneEco();
      delete (e as unknown as Record<string, unknown>)[key];
      expect(ctxFn(e).reasons.length, `${civ}.${String(key)}`).toBeGreaterThan(0);
      expect(simSupport(e, civ, buildOrders).supported, `${civ}.${String(key)}`).toBe(false);
    }

    const badGur = cloneEco();
    badGur.civEco.Gurjaras!.find((r) => (r as { tech?: number }).tech === 856)!.effects.push({ kind: 'res', res: 9998, op: 'set', v: 99 } as never);
    expect(gurjaraContext(badGur).reasons.length).toBeGreaterThan(0);
    expect(simSupport(badGur, 'Gurjaras', buildOrders).supported).toBe(false);
  });

  const LEGAL_OMISSIONS: [string, readonly number[]][] = [
    ['Armenians', [958]],
    ['Armenians', [949, 957]],
    ['Armenians', ARMENIAN_RESEARCH_IDS],
    ['Georgians', [925]],
    ['Georgians', [934]],
    ['Khmer', [638]],
    ['Khmer', [654]],
    ['Malians', [595]],
    ['Portuguese', [453]],
    ['Portuguese', [559]],
    ['Romans', [887]],
    ['Romans', [892]],
    ['Shu', [1071]],
    ['Tatars', [704]],
    ['Varangians', [1475]],
  ];

  it.each(LEGAL_OMISSIONS)('%s 整组反事实摘除 %j 仍保持合法支持', (civ, techs) => {
    expect(simSupport(dropTechs(civ, techs), civ, buildOrders)).toEqual({ supported: true, reasons: [] });
  });
});
