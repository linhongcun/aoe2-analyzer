import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild, type EcoData, type UpgradeData, type BuildTimeline, type TimelineStep } from '../../src/domain/buildSim';

interface Case {
  id: string;
  paidCount: number;
  freeCount: number;
  endingVillagers: number;
  lastStep: Pick<TimelineStep, 'index' | 'startAt' | 'doneAt' | 'stock' | 'pop' | 'villagers'>;
  rewards: NonNullable<BuildTimeline['bonusVillagerEvents']>;
  research: { tech: number; startedAt: number; doneAt: number; step: number }[];
  preFirstSnapshots: Pick<TimelineStep, 'index' | 'startAt' | 'stock' | 'pop' | 'villagers'>[];
  preFirstCompleted: { index: number; doneAt: number }[];
  preFirstPaid: BuildTimeline['villagerEvents'];
  preFirstAgeUps: BuildTimeline['ageUps'];
  preFirstBuildings: BuildTimeline['buildingsDone'];
  preFirstHouses: number[];
  noRewardBaseline?: Pick<
    BuildTimeline,
    'steps' | 'villagerEvents' | 'ageUps' | 'housePaidAt' | 'buildingsDone' | 'anomalies' | 'tcIdleTotal' | 'noHouses' | 'params'
  >;
}
const quantified = JSON.parse(readFileSync(new URL('../../data/evidence/wei197-runtime-quantified.json', import.meta.url), 'utf8')) as { cases: Case[] };
const E = eco as unknown as EcoData;
const ups = Object.fromEntries(units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const pick = <T, K extends keyof T>(value: T, keys: K[]): Pick<T, K> => Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<T, K>;

describe('#197 魏8实际BO数量、库存、人口与独立研究时钟', () => {
  it.each(quantified.cases)('$id matches independently observed clocks and concrete final observation', (c) => {
    const bo = buildOrders.find((item) => item.id === c.id)!;
    const tl = simulateBuild(bo, 'Wei', E, ups);
    const eNo = structuredClone(E);
    eNo.civEco.Wei = [];
    const baseline = simulateBuild(bo, 'Wei', eNo, ups);
    expect(tl.villagerEvents).toHaveLength(c.paidCount);
    expect(tl.bonusVillagerEvents).toHaveLength(c.rewards.length);
    expect(tl.bonusVillagerEvents!.reduce((n, e) => n + e.count, 0)).toBe(c.freeCount);
    expect(3 + tl.villagerEvents!.length + c.freeCount).toBe(c.endingVillagers);
    expect(tl.steps.at(-1)!.index).toBe(c.lastStep.index);
    expect(pick(tl.steps.at(-1)!.villagers, ['food', 'gold', 'stone', 'idle'])).toEqual(pick(c.lastStep.villagers, ['food', 'gold', 'stone', 'idle']));
    expect(tl.steps.at(-1)!.pop.used).toBe(c.lastStep.pop.used);
    expect(tl.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    tl.bonusVillagerEvents!.forEach((reward, idx) => {
      const ref = c.rewards[idx]!;
      expect(pick(reward, ['tech', 'trigger', 'count', 'step'])).toEqual(pick(ref, ['tech', 'trigger', 'count', 'step']));
      expect(reward.pop.used).toBeGreaterThan(4);
      expect(reward.pop.used).toBeLessThanOrEqual(c.lastStep.pop.used + 5);
      const step = tl.steps[reward.step]!;
      // 多动作步骤 doneAt 取所有动作最晚完工时刻；研究赠村在对应经济研究自身完成时触发
      expect(reward.at).toBeLessThanOrEqual(step.doneAt);
      expect(reward.at).toBeGreaterThan(step.startAt);
      expect(reward.at - step.startAt).toBeGreaterThanOrEqual(E.techs[reward.trigger]!.researchTime - 0.2);
    });
    const first = tl.bonusVillagerEvents![0]?.at;
    if (first !== undefined) {
      for (const s of c.preFirstSnapshots) {
        expect(pick(tl.steps[s.index]!, ['index', 'startAt', 'stock', 'pop', 'villagers'])).toEqual(
          pick(baseline.steps[s.index]!, ['index', 'startAt', 'stock', 'pop', 'villagers']),
        );
      }
      for (const s of c.preFirstCompleted) expect(tl.steps[s.index]!.doneAt).toBe(baseline.steps[s.index]!.doneAt);
      expect(tl.villagerEvents!.filter((e) => e.to < first)).toEqual(baseline.villagerEvents!.filter((e) => e.to < first));
      expect(tl.ageUps.filter((e) => e.reachAt < first)).toEqual(baseline.ageUps.filter((e) => e.reachAt < first));
      expect(tl.buildingsDone.filter((e) => e.at < first)).toEqual(baseline.buildingsDone.filter((e) => e.at < first));
      expect(tl.housePaidAt.filter((t) => t < first)).toEqual(baseline.housePaidAt.filter((t) => t < first));
    } else {
      expect(pick(tl, ['steps', 'villagerEvents', 'ageUps', 'housePaidAt', 'buildingsDone', 'anomalies', 'tcIdleTotal', 'noHouses', 'params'])).toEqual(
        pick(baseline, ['steps', 'villagerEvents', 'ageUps', 'housePaidAt', 'buildingsDone', 'anomalies', 'tcIdleTotal', 'noHouses', 'params']),
      );
    }
  });
  it('actual archers hand control saves one50food paid villager and gains25seconds of gold work', () => {
    const bo = buildOrders.find((bo) => bo.id === 'archers-19')!;
    const e = structuredClone(E);
    e.civEco.Wei = [];
    const paid = simulateBuild(bo, 'Wei', e, ups);
    const free = simulateBuild(bo, 'Wei', E, ups);
    expect(paid.villagerEvents).toHaveLength(18);
    expect(free.villagerEvents).toHaveLength(17);
    const paidLast = paid.steps.at(-1)!;
    const freeLast = free.steps.at(-1)!;
    expect(freeLast.startAt).toBe(paidLast.startAt);
    expect(freeLast.stock.food - paidLast.stock.food).toBe(50);
    expect(freeLast.stock.wood).toBe(paidLast.stock.wood);
    expect(freeLast.stock.stone).toBe(paidLast.stock.stone);
    expect(freeLast.stock.gold).toBeGreaterThanOrEqual(paidLast.stock.gold);
    const grantAt = free.bonusVillagerEvents![0]!.at;
    const paidEnd = Math.round((grantAt + 25) * 10) / 10;
    expect(free.villagerEvents?.some((ev) => ev.from === grantAt)).toBe(false);
    expect(paid.villagerEvents?.some((ev) => ev.from === grantAt && ev.to === paidEnd)).toBe(true);
  });
});
