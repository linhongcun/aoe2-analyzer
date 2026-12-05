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
  rewards: NonNullable<BuildTimeline['bonusVillagerEvents']>;
  lastStep: Pick<TimelineStep, 'index' | 'startAt' | 'doneAt' | 'stock' | 'pop' | 'villagers'>;
  preFirstSnapshots: Pick<TimelineStep, 'index' | 'startAt' | 'stock' | 'pop' | 'villagers'>[];
  preFirstPaid: BuildTimeline['villagerEvents'];
}
const quantified = JSON.parse(readFileSync(new URL('../../data/evidence/bengalis197-runtime-quantified.json', import.meta.url), 'utf8')) as { cases: Case[] };
const E = eco as unknown as EcoData;
const ups = Object.fromEntries(units.filter((unit) => unit.up).map((unit) => [unit.id, unit.up])) as UpgradeData;
const pick = <T, K extends keyof T>(value: T, keys: K[]): Pick<T, K> => Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<T, K>;
describe('#197 孟加拉独立8开局量化', () => {
  it.each(quantified.cases)('$id matches independently observed ages, free births, stocks and prior observations', (c) => {
    const bo = buildOrders.find((item) => item.id === c.id)!;
    const tl = simulateBuild(bo, 'Bengalis', E, ups);
    const generic = simulateBuild(bo, 'Generic', E, ups);
    expect(tl.villagerEvents).toHaveLength(c.paidCount);
    expect(tl.bonusVillagerEvents).toHaveLength(c.rewards.length);
    expect(tl.bonusVillagerEvents!.reduce((sum, event) => sum + event.count, 0)).toBe(c.freeCount);
    expect(3 + tl.villagerEvents!.length + c.freeCount).toBe(c.endingVillagers);
    expect(tl.steps.at(-1)!.index).toBe(c.lastStep.index);
    expect(pick(tl.steps.at(-1)!.villagers, ['food', 'gold', 'stone', 'idle'])).toEqual(pick(c.lastStep.villagers, ['food', 'gold', 'stone', 'idle']));
    expect(tl.steps.at(-1)!.pop.used).toBe(c.lastStep.pop.used);
    expect(tl.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    tl.bonusVillagerEvents!.forEach((event, idx) => {
      const ref = c.rewards[idx]!;
      expect(pick(event, ['tech', 'trigger', 'count', 'step', 'task'])).toEqual(pick(ref, ['tech', 'trigger', 'count', 'step', 'task']));
      expect(event.pop.used).toBe(ref.pop.used);
      expect(tl.ageUps.find((age) => age.age === ({ 101: 'feudal', 102: 'castle', 103: 'imperial' } as const)[event.trigger as 101 | 102 | 103])!.reachAt).toBe(
        event.at,
      );
    });
    const firstAt = tl.bonusVillagerEvents![0]!.at;
    for (const step of c.preFirstSnapshots) {
      expect(pick(tl.steps[step.index]!, ['index', 'startAt', 'stock', 'pop', 'villagers'])).toEqual(
        pick(generic.steps[step.index]!, ['index', 'startAt', 'stock', 'pop', 'villagers']),
      );
    }
    expect(tl.villagerEvents!.filter((event) => event.to < firstAt)).toEqual(generic.villagerEvents!.filter((event) => event.to < firstAt));
  });
  it('archer hand control saves100food and adds75worker-seconds of gold after the actual age gift', () => {
    const bo = buildOrders.find((bo) => bo.id === 'archers-19')!;
    const e = structuredClone(E);
    e.civEco.Bengalis = [];
    const paid = simulateBuild(bo, 'Bengalis', e, ups);
    const free = simulateBuild(bo, 'Bengalis', E, ups);
    expect(paid.villagerEvents).toHaveLength(18);
    expect(free.villagerEvents).toHaveLength(16);
    const paidLast = paid.steps.at(-1)!;
    const freeLast = free.steps.at(-1)!;
    expect(freeLast.startAt).toBe(paidLast.startAt);
    expect(freeLast.stock.food - paidLast.stock.food).toBe(100);
    expect(freeLast.stock.wood).toBe(paidLast.stock.wood);
    expect(freeLast.stock.stone).toBe(paidLast.stock.stone);
    expect(freeLast.stock.gold).toBeGreaterThanOrEqual(paidLast.stock.gold);
    // 同模板固定金矿距离对照：消除无采矿营地阶段与营地完工时序相位巧合，提前到岗的 2 名免费金农严格多入账黄金
    expect(simulateBuild(bo, 'Bengalis', E, ups, { siteDistances: { gold: 4 } }).steps.at(-1)!.stock.gold).toBeGreaterThan(
      simulateBuild(bo, 'Bengalis', e, ups, { siteDistances: { gold: 4 } }).steps.at(-1)!.stock.gold,
    );
    const feudalAt = free.ageUps.find((a) => a.age === 'feudal')!.reachAt;
    const replaced = [Math.round((feudalAt + 25) * 10) / 10, Math.round((feudalAt + 50) * 10) / 10];
    expect(paid.villagerEvents!.filter((event) => replaced.includes(event.to))).toHaveLength(2);
    expect(free.bonusVillagerEvents![0]).toMatchObject({ at: feudalAt, count: 2, task: 'gold' });
    expect(free.villagerEvents!.some((event) => replaced.includes(event.to))).toBe(false);
  });
});
