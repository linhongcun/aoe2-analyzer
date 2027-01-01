import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import civs from '../../data/game/civs.json';
import { buildOrders } from '../../src/data/buildOrders';
import { simSupport as simSupportFn } from '../../src/domain/simSupport';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { idleAnomaly, simSupport, simulateBuild, unhandledEffects, unknownCivEffects, WALK, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { hasFreeGuilds } from '../../src/domain/customBuildPlanner/planImperial';
import { planCustomBuild } from '../../src/domain/customBuildPlanner';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import { CORE } from '../../src/data/core';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { isGsEcoRow } from '../../src/domain/gameIds';
import { trees } from './helpers';

const E = eco as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const sim = (bo: BuildOrder, civ = 'Britons', p = {}) => simulateBuild(bo, civ, E, ups, p);
type GoldenRow = [string, string, number, [string, number, number, number, number][], number, number, [number, number, number, number]];
const GOLDEN: GoldenRow[] = [
  ['Britons', 'archers-19', 0.1, [['feudal', 425.1, 555.1, 0, 0]], 11, 755.2, [585, 370, 105, 200]],
  ['Britons', 'drush-fc', 0, [['feudal', 625, 755, 0, 4], ['castle', 895, 1055, 46, 50]], 14, 1090, [1175, 987, 150, 200]],
  ['Britons', 'fast-castle-boom', 42.6, [['feudal', 542.6, 672.6, 13, 13.8], ['castle', 759.4, 919.4, 24.5, 28.7]], 13, 1019.4, [810, 465, 140, 200]],
  ['Britons', 'fast-castle-knights', 42.6, [['feudal', 542.6, 672.6, 13, 13.8], ['castle', 759.4, 919.4, 24.5, 28.7]], 14, 1030.6, [955, 0, 160, 200]],
  ['Britons', 'feudal-drush-18', 12.9, [['feudal', 412.9, 542.9, 7.2, 0.6]], 12, 593, [365, 215, 10, 200]],
  ['Britons', 'hybrid-fish-18', 0, [['feudal', 450, 580, 2.9, 4.4]], 9, 580.1, [175, 415, 170, 200]],
  ['Britons', 'maa-archers-18', 25.1, [['feudal', 425.1, 555.1, 0, 0]], 12, 820.1, [470, 60, 50, 200]],
  ['Britons', 'scouts-18', 0, [['feudal', 400.1, 530.1, 0, 0]], 13, 682.1, [525, 5, 50, 200]],
  ['Spanish', 'archers-19', 44.6, [['feudal', 469.6, 599.6, 1.2, 1.8]], 11, 753.8, [380, 330, 115, 200]],
  ['Spanish', 'drush-fc', 30.5, [['feudal', 655.5, 785.5, 9.4, 7], ['castle', 885.1, 1045.1, 21.3, 51.1]], 14, 1080.1, [633, 967, 140, 200]],
  ['Spanish', 'fast-castle-boom', 32, [['feudal', 532, 662, 9, 21], ['castle', 774.5, 934.5, 0, 11.5]], 13, 1032.2, [597, 535, 190, 200]],
  ['Spanish', 'fast-castle-knights', 32, [['feudal', 532, 662, 9, 21], ['castle', 774.5, 934.5, 0, 11.5]], 14, 1003, [597, 10, 190, 200]],
  ['Spanish', 'feudal-drush-18', 67.7, [['feudal', 467.7, 597.7, 1.3, 2]], 12, 647.8, [245, 305, 50, 200]],
  ['Spanish', 'hybrid-fish-18', 25.4, [['feudal', 506.2, 636.2, 0.6, 0]], 9, 636.3, [165, 525, 190, 200]],
  ['Spanish', 'maa-archers-18', 48.2, [['feudal', 448.2, 578.2, 0.5, 0.9]], 12, 826.7, [195, 100, 110, 200]],
  ['Spanish', 'scouts-18', 5.6, [['feudal', 440, 570, 1.3, 1.9]], 13, 698, [345, 5, 110, 200]],
];

describe('golden numeric benchmarks (Britons & Spanish, default params)', () => {
  it.each(GOLDEN)('%s x %s', (civ, id, idle, ageUps, steps, doneAt, [food, wood, gold, stone]) => {
    const bo = buildOrders.find((b) => b.id === id)!;
    const r = sim(bo, civ);
    expect(r.tcIdleTotal).toBe(idle);
    expect(r.ageUps.map((a) => [a.age, a.clickAt, a.reachAt, a.errSec.early, a.errSec.late])).toEqual(ageUps);
    expect(r.steps).toHaveLength(steps);
    const last = r.steps.at(-1)!;
    expect(last.doneAt).toBe(doneAt);
    expect(last.stock).toEqual({ food, wood, gold, stone });
  });
});

describe('determinism & coverage', () => {
  it('same input -> identical output', () => {
    const bo = buildOrders[0]!;
    expect(JSON.stringify(sim(bo, 'Franks', { walkTiles: 7 }))).toBe(JSON.stringify(sim(bo, 'Franks', { walkTiles: 7 })));
  });
  it('all builds x all civs finish and reach the target age', async () => {
    for (const bo of buildOrders)
      for (const c of civs) {
        const r = sim(bo, c.en);
        expect(
          r.anomalies.filter((a) => a.type === 'timeout'),
          `${bo.id} x ${c.en}`,
        ).toEqual([]);
        expect(r.ageUps.length, `${bo.id} x ${c.en}`).toBe(bo.target.age - 1);
        // 全矩阵在 CI 可超过60秒；逐组合让 IPC 处理回包，保留原覆盖、断言及用例超时。
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
  }, 120_000);
  it('fields align with #3 draft', () => {
    const r = sim(buildOrders.find((b) => b.id === 'archers-19')!);
    expect(Object.keys(r)).toEqual(expect.arrayContaining(['buildId', 'civ', 'variant', 'params', 'ageUps', 'steps', 'model']));
    const s = r.steps[0]!;
    expect(Object.keys(s)).toEqual(expect.arrayContaining(['index', 'action', 'startAt', 'doneAt', 'errSec', 'stock', 'pop', 'villagers', 'anomalies']));
    expect(r.params.walkTiles).toBe(WALK.default);
    expect(r.model.assumptions.length).toBeGreaterThan(3);
  });
});

describe('walking distance & error band', () => {
  const bo = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
  it('clamps to 1-10, presets 2/4/7, default 4', () => {
    expect(WALK.presets).toEqual({ near: 2, mid: 4, far: 7 });
    expect(sim(bo, 'Britons', { walkTiles: 99 }).params.walkTiles).toBe(10);
    expect(sim(bo, 'Britons', { walkTiles: 0 }).params.walkTiles).toBe(1);
  });
  it('farther wood -> later Castle; band is asymmetric and brackets the near/far runs', () => {
    const t = (d: number) => sim(bo, 'Britons', { walkTiles: d }).ageUps.find((a) => a.age === 'castle')!.reachAt;
    expect(t(2)).toBeLessThanOrEqual(t(4));
    expect(t(4)).toBeLessThanOrEqual(t(7));
    const r = sim(bo).ageUps.find((a) => a.age === 'castle')!;
    expect(r.errSec.early).toBeCloseTo(t(4) - t(2), 5);
    expect(r.errSec.late).toBeCloseTo(t(7) - t(4), 5);
    expect(r.errSec.early).not.toBe(r.errSec.late);
  });
});

describe('TC idle threshold (strictly > 2 s)', () => {
  it('1.9 s -> not an anomaly', () => expect(idleAnomaly(100, 101.9, 'food')).toBeNull());
  it('2.0 s -> not an anomaly', () => expect(idleAnomaly(100, 102, 'food')).toBeNull());
  it('2.1 s -> idle_tc with seconds', () =>
    expect(idleAnomaly(100, 102.1, 'pop')).toEqual({ type: 'idle_tc', waitSec: 2.1, from: 100, to: 102.1, reasonZh: '城镇中心闲置 约 2.1 秒（卡人口）' }));
});

describe('hand-computed resource shortfall', () => {
  // 3 个开局村民全部吃羊（近 = 2 格），不再造村民，立即点封建（500 食物）。
  // 起始食物 200 -> 缺口 300；开局找羊 4.0 ÷ 0.8 = 5.0 秒。
  // 单趟填包 10 ÷ 0.33 = 30.303s（304 ticks = 30.4s），单程回仓 2 ÷ 0.8 = 2.5s，完整一趟 35.4s。
  // 前 9 趟 3 人共入库 270 食（耗时 5.0 + 9×35.4 = 323.6s），第 10 趟在 30.4s 采满 10×3 = 30 食后由点时代强交立即凑齐 500 食 -> 第 354.0 秒付清；
  // 研究 130 秒 -> 484.0 秒到达封建。
  const bo: BuildOrder = {
    id: 'hand-case',
    name: { zh: '手算', en: 'hand' },
    style: 'other',
    civs: [],
    map: 'test',
    difficulty: 'beginner',
    target: { age: 2, vils: 3 },
    summary: 's',
    sources: [],
    license: 'test',
    review: { status: 'draft' },
    steps: [
      {
        vils: 3,
        phase: 'feudal-click',
        actions: [
          { type: 'gather', task: 'sheep', count: 3 },
          { type: 'ageUp', age: 2 },
        ],
      },
    ],
  };
  it('food short 300, waits 354.0 s, Feudal at 484.0 s', () => {
    // 无文明加成、不自动补房；手算用例只验资源等待，去掉前置建筑条件（前置另有护栏用例）
    const r = simulateBuild(bo, 'Generic', { ...E, ageReq: undefined }, ups, { autoHouses: false });
    const a = r.steps[0]!.anomalies.find((x) => x.type === 'resource_short')!;
    expect(a).toMatchObject({ resource: 'food', shortfall: 300, from: 0, waitSec: 354, reasonZh: '食物差 300（等待 约 354 秒）' });
    expect(r.ageUps[0]).toMatchObject({ age: 'feudal', clickAt: 354, reachAt: 484 });
    expect(r.steps[0]!.anomalies.some((x) => x.type === 'idle_tc')).toBe(false);
  });
});

describe('civ economy bonuses (vs Generic = no bonuses)', () => {
  it('Britons shepherds work faster -> more food than Generic', () => {
    const b = buildOrders.find((x) => x.id === 'archers-19')!;
    expect(sim(b, 'Britons').steps[6]!.stock.food).toBeGreaterThan(sim(b, 'Generic').steps[6]!.stock.food);
  });
  const bo = buildOrders.find((b) => b.id === 'archers-19')!;
  it('Chinese: start with 6 villagers and -200 food / -50 wood', () => {
    const s = sim(bo, 'Chinese').steps[0]!;
    expect(s.stock).toMatchObject({ food: 0, wood: 150 });
    expect(s.pop.used).toBe(7);
  });
  it('Mayans start with 4 villagers (Generic 3); pop = villagers + scout', () => {
    const vils = (civ: string) => Object.values(sim(bo, civ).steps[0]!.villagers).reduce((a, b) => a + b, 0);
    expect(vils('Mayans')).toBe(4);
    expect(vils('Generic')).toBe(3);
    expect(sim(bo, 'Mayans').steps[0]!.pop.used).toBe(5);
  });
  it('Celts lumberjacks +15% -> more wood at Feudal click than Generic', () => {
    const i = bo.steps.findIndex((s) => s.phase === 'feudal-click');
    expect(sim(bo, 'Celts').steps[i]!.stock.wood).toBeGreaterThan(sim(bo, 'Generic').steps[i]!.stock.wood);
  });
  it('Franks foragers +15% -> more food at Feudal click than a no-bonus baseline', () => {
    const fc = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
    const i = fc.steps.findIndex((s) => s.phase === 'feudal-click');
    expect(sim(fc, 'Franks').steps[i]!.stock.food).toBeGreaterThan(sim(fc, 'Generic').steps[i]!.stock.food);
  });
  it('Hindustanis cheaper villagers -> more food banked at Feudal click', () => {
    const i = bo.steps.findIndex((s) => s.phase === 'feudal-click');
    expect(sim(bo, 'Hindustanis').steps[i]!.stock.food).toBeGreaterThan(sim(bo, 'Generic').steps[i]!.stock.food);
  });
});

describe('pop_block with missing houses', () => {
  const HOUSE = 70;
  const withoutHouses = (bo: BuildOrder): BuildOrder => ({
    ...bo,
    steps: bo.steps.map((s) => ({ ...s, actions: s.actions.filter((a) => !(a.type === 'build' && a.building === HOUSE)) })),
  });
  it('autoHouses off + no house builds -> pop_block anomaly (卡人口)', () => {
    const bo = withoutHouses(buildOrders.find((b) => b.id === 'fast-castle-boom')!);
    const pb = sim(bo, 'Britons', { autoHouses: false }).anomalies.filter((a) => a.type === 'pop_block');
    expect(pb.length).toBeGreaterThan(0);
    expect(pb[0]!.waitSec).toBeGreaterThan(0);
    expect(pb[0]!.reasonZh).toContain('卡人口');
  });
  it('造兵被人口卡住直到超时：从阻塞开始记 pop_block，且早于 timeout（scouts-18 × house=0）', () => {
    const bo = buildOrders.find((b) => b.id === 'scouts-18')!;
    const r = sim(bo, 'Britons', { autoHouses: false });
    const pb = r.anomalies.find((a) => a.type === 'pop_block');
    const to = r.anomalies.find((a) => a.type === 'timeout');
    expect(pb).toBeDefined();
    expect(to).toBeDefined();
    expect(pb!.from).toBeLessThan(to!.from);
    expect(pb!.reasonZh).toContain('卡人口');
    const step = r.steps.find((s) => s.anomalies.includes(pb!))!;
    expect(step.action).toBe('train');
  });
});

describe('end-to-end idle_tc', () => {
  it('fast-castle-boom x Britons (default params) -> idle_tc > 2 s; raising the threshold hides it', () => {
    const bo = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
    const idle = sim(bo).anomalies.filter((a) => a.type === 'idle_tc');
    expect(idle.length).toBeGreaterThan(0);
    expect(idle[0]!.waitSec).toBeGreaterThan(2);
    expect(sim(bo, 'Britons', { idleThreshold: 120 }).anomalies.some((a) => a.type === 'idle_tc')).toBe(false);
  });
});

describe('#42 P0 buildSim 文明加成不得静默忽略', () => {
  const fcb = buildOrders.find((b) => b.id === 'fast-castle-boom')!;
  const feudal = (civ: string, e: EcoData = E) => simulateBuild(fcb, civ, e, ups, { walkTiles: 4 }).ageUps.find((a) => a.age === 'feudal')!.reachAt;
  const castle = (civ: string, e: EcoData = E) => simulateBuild(fcb, civ, e, ups, { walkTiles: 4 }).ageUps.find((a) => a.age === 'castle')!.reachAt;
  const without = (civ: string, tech: number): EcoData => {
    const e = structuredClone(E);
    e.civEco[civ] = e.civEco[civ]!.filter((r) => (r as { tech?: number }).tech !== tech);
    return e;
  };
  it('丹麦人交食物 +5%（1494 / res 299）：到封建早于通用 726.5 秒', () => expect(feudal('Danes')).toBeLessThan(feudal('Generic')));
  it('去掉 1494 后到封建应更慢（加成确实生效）', () => expect(feudal('Danes', without('Danes', 1494))).toBeGreaterThan(feudal('Danes')));
  it('马来升级时代时间 ×0.6（634）：到封建早于不列颠', () => expect(feudal('Malay')).toBeLessThan(feudal('Britons')));
  it('意大利升级时代 −15%、穆伊斯卡进城堡黄金 −50%：到城堡更快且库存优势真实落地', () => {
    const run = (civ: string) => simulateBuild(fcb, civ, E, ups, { walkTiles: 4 }, { recordCashflow: true });
    const gRun = run('Generic');
    const itRun = run('Italians');
    const ageFood = (r: ReturnType<typeof run>) =>
      (r.cashflowEvents ?? []).filter((e) => e.kind === 'age_up_start').reduce((sum, e) => sum - e.delta.food, 0);
    expect(Math.round(ageFood(gRun) - ageFood(itRun))).toBe(Math.round(500 * 0.15) + Math.round(800 * 0.15));
    expect(itRun.steps.at(-1)!.stock.food).toBeGreaterThan(gRun.steps.at(-1)!.stock.food);
    expect(run('Muisca').steps.at(-1)!.stock.gold - gRun.steps.at(-1)!.stock.gold).toBe(110);
    expect(castle('Italians')).toBeLessThan(castle('Generic'));
  });
  it('初始资源：波斯 +50 食 +50 木只算一次；阿兹特克 +50 金；埃塞俄比亚暗黑无幻影起资、仅升封建赠 +100 食 +100 金', () => {
    const s0 = (civ: string) => simulateBuild(fcb, civ, E, ups).steps[0]!.stock;
    const g = s0('Generic');
    expect(s0('Persians').food - g.food).toBe(50);
    expect(s0('Persians').wood - g.wood).toBe(50);
    expect(s0('Aztecs').gold - g.gold).toBe(50);
    expect(s0('Ethiopians').food - g.food).toBe(0);
    expect(s0('Ethiopians').gold - g.gold).toBe(0);
  });
  it('eco.json 零 GS/非标准起始与后帝王隐藏行，达罗毗荼与埃塞 scouts-18 及 hybrid-fish-18 仅升封建赠资一次（issue 2751）', () => {
    const allRows = Object.values(E.civEco).flat();
    expect(allRows).toHaveLength(258);
    for (const r of allRows) {
      expect(isGsEcoRow(r)).toBe(false);
      expect([871, 872, 873, 790, 791]).not.toContain((r as { tech?: number }).tech);
    }
    const run = (boId: string, civ: string, e: EcoData = E) =>
      simulateBuild(buildOrders.find((b) => b.id === boId)!, civ, e, ups, undefined, { recordCashflow: true });
    const check = (
      boId: string,
      civ: string,
      idle: number,
      clickAt: number,
      reachAt: number,
      grantDelta: { food: number; wood: number; gold: number; stone: number } | null,
      endStock: { food: number; wood: number; gold: number; stone: number },
      dock?: [number, number],
    ) => {
      const r = run(boId, civ);
      expect(r.openingLedger?.preSpendStock, `${boId}/${civ} preSpendStock`).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
      expect(r.steps[0]!.stock, `${boId}/${civ} s0`).toEqual({ food: 200, wood: 200, gold: 100, stone: 200 });
      expect(r.tcIdleTotal, `${boId}/${civ} idle`).toBe(idle);
      const feudalUp = r.ageUps.find((a) => a.age === 'feudal')!;
      expect([feudalUp.clickAt, feudalUp.reachAt], `${boId}/${civ} feudal`).toEqual([clickAt, reachAt]);
      if (dock) {
        const dockPaid = (r.cashflowEvents ?? []).find((ev) => ev.kind === 'build_foundation' && ev.entityId === 45)!;
        const dockDone = r.buildingsDone.find((b) => b.building === 45)!;
        expect([dockPaid.atSec, dockDone.at], `${boId}/${civ} dock`).toEqual(dock);
      }
      const grants = (r.cashflowEvents ?? []).filter((ev) => ev.kind === 'age_up_grant');
      if (grantDelta) {
        expect(grants, `${boId}/${civ} grants`).toHaveLength(1);
        expect([grants[0]!.atSec, grants[0]!.delta], `${boId}/${civ} grant`).toEqual([reachAt, grantDelta]);
      } else {
        expect(grants, `${boId}/${civ} grants`).toEqual([]);
      }
      expect(r.steps.at(-1)!.stock, `${boId}/${civ} endStock`).toEqual(endStock);
    };
    for (const baseCiv of ['Generic', 'Saracens']) {
      check('scouts-18', baseCiv, 5.6, 442.5, 572.5, null, { food: 385, wood: 5, gold: 50, stone: 200 });
      check('hybrid-fish-18', baseCiv, 25.4, 506.2, 636.2, null, { food: 165, wood: 515, gold: 170, stone: 200 }, [275.4, 310.3]);
    }
    check('scouts-18', 'Dravidians', 5.6, 442.5, 572.5, { food: 0, wood: 200, gold: 0, stone: 0 }, { food: 220, wood: 25, gold: 50, stone: 200 });
    check('scouts-18', 'Ethiopians', 5.6, 442.5, 572.5, { food: 100, wood: 0, gold: 100, stone: 0 }, { food: 485, wood: 5, gold: 150, stone: 200 });
    check('scouts-18', 'Bengalis', 5.6, 442.5, 572.5, null, { food: 385, wood: 5, gold: 50, stone: 200 });
    check('hybrid-fish-18', 'Dravidians', 25.4, 514.8, 644.8, { food: 0, wood: 200, gold: 0, stone: 0 }, { food: 210, wood: 735, gold: 170, stone: 200 }, [275.4, 310.3]);
    check('hybrid-fish-18', 'Ethiopians', 25.4, 506.2, 636.2, { food: 100, wood: 0, gold: 100, stone: 0 }, { food: 265, wood: 515, gold: 270, stone: 200 }, [275.4, 310.3]);
    // 合成注入无 GS 后缀但 requires: [298] 行，验证 Generic 与 Saracens 均完全免疫
    for (const civ of ['Generic', 'Saracens']) {
      const injected = structuredClone(E);
      injected.civEco[civ] = [
        ...(injected.civEco[civ] ?? []),
        { source: 'bonus', tech: 9998, name: 'C-Bonus, hidden feudal wood', age: 1, requires: [298], effects: [{ kind: 'res', res: 1, op: 'add', v: 200 }] } as never,
      ];
      expect(run('scouts-18', civ, injected).steps, `injected ${civ}`).toEqual(run('scouts-18', civ, E).steps);
    }
  });
  it('未知效果类型要报错而不是跳过', () => {
    const e = structuredClone(E);
    e.civEco.Danes!.push({ source: 'bonus', tech: -1, name: 'probe', age: 1, requires: [], effects: [{ kind: 'res', res: 9999, op: 'add', v: 1 }] } as never);
    expect(unhandledEffects(e, 'Danes').some((x) => x.kind === 'unknown')).toBe(true);
    expect(unknownCivEffects(e, buildOrders)).toEqual(['Danes tech -1: res res 9999 add 1']);
  });
  it('真实 eco.json：没有未分类的效果（bo:check 同一检查）', () => expect(unknownCivEffects(E, buildOrders)).toEqual([]));
  it('simSupport：固定数据的56个文明与通用文明全部支持', () => {
    expect(Object.keys(E.civEco)).toHaveLength(56);
    for (const c of [...Object.keys(E.civEco), 'Generic']) expect(simSupport(E, c, buildOrders), c).toEqual({ supported: true, reasons: [] });
  });
  it('按 tech 整条判定：鞑靼704混入未知伴随时两半均不生效（去掉704结果相同）', () => {
    const e = structuredClone(E);
    e.civEco.Tatars!.find((row) => (row as { tech?: number }).tech === 704)!.effects.push({ kind: 'res', res: 9999, op: 'add', v: 1 });
    expect(simulateBuild(fcb, 'Tatars', e, ups, { walkTiles: 4 }).ageUps).toEqual(
      simulateBuild(fcb, 'Tatars', without('Tatars', 704), ups, { walkTiles: 4 }).ageUps,
    );
    expect(feudal('Tatars')).toBeLessThan(750);
  });
  it('按 tech 整条判定：混入一条未实现效果，整条 tech 都不生效', () => {
    const e = structuredClone(E);
    const malay = e.civEco.Malay!.find((r) => (r as { tech?: number }).tech === 634)!;
    malay.effects.push({ kind: 'res', res: 267, op: 'add', v: 1 });
    expect(feudal('Malay', e)).toBe(feudal('Malay', without('Malay', 634)));
    expect(simSupport(e, 'Malay', buildOrders).supported).toBe(false);
  });
  // Kent 草稿（#43 comment 6106496636；营地槽位校准后伐木提速使点击城堡提前，高棉农田免行进仍显著缩短食物等待并早于通用到城）
  it('高棉 fast-castle-boom 距离 4：农田免行进显著缓解食物短缺并早于通用到城堡', () => {
    const r = simulateBuild(fcb, 'Khmer', E, ups, { walkTiles: 4 });
    const g = simulateBuild(fcb, 'Generic', E, ups, { walkTiles: 4 });
    const foodWait = (tl: ReturnType<typeof simulateBuild>) =>
      tl.steps.flatMap((s) => s.anomalies.filter((a) => a.type === 'resource_short' && a.resource === 'food')).reduce((s, a) => s + (a.waitSec ?? 0), 0);
    expect(foodWait(r)).toBeLessThan(foodWait(g));
    expect(castle('Khmer')).toBeLessThan(castle('Generic'));
  });
  it.todo('高棉：农田为瓶颈的开局里，去掉 654 必须让结果变慢（证明后再把高棉放出来）');
  // 波斯 TC 工作速度（409：黑暗 109 ×1.05、封建 71 ×1.10、城堡 141 ×1.15）：村民训练与升时代研究都按当前城镇中心计
  const researchDur = (civ: string, age: 'feudal' | 'castle', e: EcoData = E) => {
    const a = simulateBuild(fcb, civ, e, ups, { walkTiles: 4 }).ageUps.find((x) => x.age === age)!;
    return a.reachAt - a.clickAt;
  };
  it('波斯封建研究：黑暗 TC ×1.05，130 ÷ 1.05 ≈ 123.81 秒（误差不超过一个 0.1 秒步长）', () =>
    expect(Math.abs(researchDur('Persians', 'feudal') - 130 / 1.05)).toBeLessThanOrEqual(0.1 + 1e-9));
  it('波斯城堡研究：封建 TC ×1.10，160 ÷ 1.10 ≈ 145.45 秒（不是黑暗 TC 的 ×1.05）', () =>
    expect(Math.abs(researchDur('Persians', 'castle') - 160 / 1.1)).toBeLessThanOrEqual(0.1 + 1e-9));
  it('波斯封建研究快于不列颠（130 秒）', () => expect(researchDur('Persians', 'feudal')).toBeLessThan(researchDur('Britons', 'feudal')));
  it('波斯村民训练也按当前城镇中心加速（去掉 409 则第 9 名村民更晚）', () => {
    const at = (e: EcoData) => simulateBuild(fcb, 'Persians', e, ups, { walkTiles: 4 }).steps.find((s) => s.vils === 9)!.startAt;
    expect(at(E)).toBeLessThan(at(without('Persians', 409)));
  });
  it('src/domain/simSupport 导出 (civId) => boolean', () => {
    expect(simSupportFn('Danes')).toBe(true);
    expect(simSupportFn('Persians')).toBe(true);
    expect(simSupportFn('Khmer')).toBe(true);
    expect(simSupportFn('Chinese')).toBe(true);
  });
});

describe('免费经济科技全链路一致与跨时代守卫', () => {
  const fck = buildOrders.find((b) => b.id === 'fast-castle-knights')!;
  const maa = buildOrders.find((b) => b.id === 'maa-archers-18')!;
  const drushFc = buildOrders.find((b) => b.id === 'drush-fc')!;
  const withTech = (bo: BuildOrder, tech: number, phase: 'feudal' | 'castle' | 'imperial' | 'last'): BuildOrder => {
    const out = structuredClone(bo);
    (phase === 'last' ? out.steps.at(-1)! : (out.steps.find((s) => s.phase === phase) ?? out.steps.at(-1)!)).actions.push({ type: 'research', tech });
    return out;
  };
  const imperialBo = (): BuildOrder => {
    const out = structuredClone(fck);
    out.target = { ...out.target, age: 4 };
    out.steps.push(
      { vils: 25, actions: [{ type: 'build', building: 209 }, { type: 'build', building: 104 }, { type: 'ageUp', age: 4 }], note: '升帝' },
      { vils: 25, phase: 'imperial' as never, actions: [{ type: 'build', building: 70 }], note: '帝王' },
    );
    return out;
  };

  it('hasFreeGuilds 全 56+1 文明仅 Muisca 为真', () => {
    expect([...Object.keys(E.civEco), 'Generic'].filter((c) => hasFreeGuilds(E, c))).toEqual(['Muisca']);
  });

  it('5 国 × 14 项免费经济科技 simulateBuild 显式与省略逐字段相等', () => {
    const cases: [string, number, 'feudal' | 'castle' | 'imperial'][] = [
      ['Franks', 14, 'feudal'], ['Franks', 13, 'castle'], ['Franks', 12, 'imperial'], ['Vikings', 213, 'feudal'], ['Vikings', 249, 'castle'],
      ['Bohemians', 55, 'feudal'], ['Bohemians', 278, 'feudal'], ['Bohemians', 182, 'castle'], ['Bohemians', 279, 'castle'],
      ['Burmese', 202, 'feudal'], ['Burmese', 203, 'castle'], ['Burmese', 221, 'imperial'], ['Muisca', 48, 'castle'], ['Muisca', 15, 'imperial'],
    ];
    for (const [civ, tid, phase] of cases) {
      const base = phase === 'imperial' ? imperialBo() : fck;
      const explicit = sim(withTech(base, tid, phase), civ);
      expect(explicit.ageUps.find((a) => a.age === phase)?.reachAt ?? 3600, `${civ} T${tid}`).toBeLessThan(3600);
      expect(explicit, `${civ} T${tid}`).toEqual(sim(base, civ));
    }
  });

  it('跨时代防抢跑与无市场穆伊斯卡 T48 真正到城且零超时', () => {
    for (const [civ, tid, expectedDone] of [['Burmese', 221, 1154.2], ['Franks', 12, 1159.2], ['Muisca', 15, 1074.5]] as const) {
      const injected = sim(withTech(fck, tid, 'last'), civ);
      expect(injected.steps.at(-1)!.doneAt, `${civ} T${tid}`).toBe(expectedDone);
      expect(injected.steps.at(-1)!.doneAt).toBeGreaterThan(sim(fck, civ).steps.at(-1)!.doneAt);
    }
    const noMarket = { ...structuredClone(fck), steps: structuredClone(fck.steps).map((s) => ({ ...s, actions: s.actions.map((a) => (a.type === 'build' && a.building === 84 ? { ...a, building: 87 } : a)) })) };
    const explicit = sim(withTech(noMarket, 48, 'castle'), 'Muisca');
    expect(explicit.ageUps.find((a) => a.age === 'castle')?.reachAt ?? 3600).toBeLessThan(3600);
    expect(explicit.anomalies.filter((a) => a.type === 'timeout')).toHaveLength(0);
    expect(explicit).toEqual(sim(noMarket, 'Muisca'));
  });

  it('缅甸正向改善、保加利亚零回归与维京/缅甸/波希米亚沙盘基准', () => {
    expect([sim(maa, 'Burmese').steps.at(-1)!.stock.wood, sim(drushFc, 'Burmese').steps.at(-1)!.stock.wood]).toEqual([170, 1097]);
    const bg = sim(maa, 'Bulgarians');
    expect([bg.ageUps.find((a) => a.age === 'feudal')?.clickAt, bg.steps.at(-1)!.stock]).toEqual([448.2, { food: 305, wood: 110, gold: 90, stone: 200 }]);
    const pctx = { core: CORE, trees, eco: E, mapModelOverride: getMapPhysicalModel('arabia')! };
    const rules = rulesForCustomBuild({ core: CORE, trees });
    const runQ = (q: string) => planCustomBuild(pctx, goalFromDraft(decodeCustomBuildQuery(new URLSearchParams(q), rules).draft));
    for (const t of ['202,203,14,13,213,249', '202,203,14,13']) {
      const r = runQ(`v=1&civ=Vikings&map=arabia&age=3&bld=109:2&tech=${t}&prod=83:109:3&hz=25`);
      const cu = r.timeline!.ageUps.find((a) => a.age === 'castle')!;
      expect([cu.clickAt, cu.reachAt, cu.clickVils, r.timeline!.steps.length, r.timeline!.macroTrace?.samples.at(-1)?.aliveVillagers, r.timeline!.steps.at(-1)!.stock]).toEqual([917.3, 1077.3, 33, 42, 75, { food: 272, wood: 208, gold: 162, stone: 0 }]);
    }
    for (const [civ, list, exp] of [
      ['Burmese', ['', '&tech=202', '&tech=202,203'], [958.3, 35, { food: 224, wood: 555, gold: 250, stone: 0 }]],
      ['Bohemians', ['&tech=202', '&tech=202,55', '&tech=202,55,182,278,279'], [984.4, 36, { food: 222, wood: 165, gold: 380, stone: 0 }]],
    ] as const) {
      for (const t of list) {
        const r = runQ(`v=1&civ=${civ}&map=arabia&age=3&bld=109:2&prod=38:101:2${t}`);
        const cu = r.timeline!.ageUps.find((a) => a.age === 'castle')!;
        expect([cu.clickAt, cu.clickVils, r.timeline!.steps.at(-1)!.stock], `${civ}${t}`).toEqual(exp);
      }
    }
  });
});
