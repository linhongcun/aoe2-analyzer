/**
 * 真实成本与 PK 派出数量 6,048 行已审计金标准全量对照（原 v0290-322 迁入成本领域套件，Issue 2391）。
 * 覆盖 56 文明 × 4 时代 ×（26 代表单位 + 1 组采集速率），复核折后价、未取整折后价、单单位村民秒、
 * 等采集时间派出数、等资源派出数及原始 .dat 乘数独立抽查。
 * 重新录制命令：REAL_COST_GOLDEN_RECORD=1 npx vitest run tests/unit/realCostGolden.test.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import civsRaw from '../../data/game/civs.json';
import { discountedCost, priceAge } from '../../src/domain/costDiscount';
import { countForBudget } from '../../src/domain/duel';
import { countForTime, gatherModel, realCost } from '../../src/domain/realCost';
import { units } from './helpers';

const FIXTURE = 'data/fixtures/unit/fixtures/v0290-322-golden.json';
/** 覆盖：步兵 / 弓 / 骑 / 攻城 / 僧侣 / 海军 / 村民，含文明费用折扣和采集加成会作用到的单位 */
const UNIT_IDS = [83, 74, 4, 7, 93, 448, 38, 329, 279, 39, 553, 280, 125, 5, 6, 492, 569, 474, 1258, 331, 542, 36, 21, 1795, 13, 527];
const TIME = [
  [10, 10],
  [20, 15],
  [5, 3],
  [1, 1],
  [200, 60],
] as const;
const BUDGET = [100, 1000, 3000, 10000];
/** 单位行 [折后价, 未取整折后价, 单个总村民秒, 等采集时间派出数量×5, 等资源派出数量×4]；另有 `rate|文明|时代` 行记采集速率 */
type Row = unknown[];
interface EncodedGolden {
  _civs: string[];
  _base: Record<string, Row>;
  _diff: Record<string, Row>;
}

function compactRow(isRate: boolean, row: Row): Row {
  if (isRate) return row;
  const [cost, exact, total, times, budgets] = row;
  return JSON.stringify(cost) === JSON.stringify(exact) ? [cost, total, times, budgets] : row;
}

function expandRow(isRate: boolean, row: Row): Row {
  return isRate || row.length !== 4 ? row : [row[0], row[0], row[1], row[2], row[3]];
}

function encodeGolden(rows: Record<string, Row>): EncodedGolden {
  const groups = new Map<string, [string, Row][]>();
  for (const [k, row] of Object.entries(rows)) {
    const [prefix, , age] = k.split('|');
    const gk = `${prefix}|${age}`;
    let list = groups.get(gk);
    if (!list) {
      list = [];
      groups.set(gk, list);
    }
    list.push([k, compactRow(prefix === 'rate', row)]);
  }
  const _base: Record<string, Row> = {};
  const _diff: Record<string, Row> = {};
  for (const [gk, entries] of groups) {
    const counts = new Map<string, number>();
    for (const [, r] of entries) {
      const s = JSON.stringify(r);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    let modeStr = '';
    let modeCount = -1;
    for (const [s, cnt] of counts) {
      if (cnt > modeCount) {
        modeCount = cnt;
        modeStr = s;
      }
    }
    _base[gk] = JSON.parse(modeStr) as Row;
    for (const [k, r] of entries) {
      if (JSON.stringify(r) !== modeStr) _diff[k] = r;
    }
  }
  return { _civs: (civsRaw as { en: string }[]).map((c) => c.en), _base, _diff };
}

function decodeGolden(encoded: EncodedGolden): Record<string, Row> {
  const out: Record<string, Row> = {};
  for (const [baseKey, baseRow] of Object.entries(encoded._base)) {
    const [prefix, age] = baseKey.split('|');
    const isRate = prefix === 'rate';
    for (const civ of encoded._civs) {
      const k = `${prefix}|${civ}|${age}`;
      const raw = Object.hasOwn(encoded._diff, k) ? encoded._diff[k]! : baseRow;
      out[k] = expandRow(isRate, raw);
    }
  }
  for (const k of Object.keys(encoded._diff)) {
    if (!Object.hasOwn(out, k)) throw new Error(`Orphan _diff key: ${k}`);
  }
  return out;
}

function readGolden(): Record<string, Row> {
  return decodeGolden(JSON.parse(readFileSync(FIXTURE, 'utf8')) as EncodedGolden);
}

function compute(): Record<string, Row> {
  const out: Record<string, Row> = {};
  for (const c of civsRaw as { en: string }[]) {
    for (const age of [1, 2, 3, 4]) out[`rate|${c.en}|${age}`] = [gatherModel(age, c.en).rate];
    for (const id of UNIT_IDS) {
      const u = units.find((x) => x.id === id)!;
      for (const age of [1, 2, 3, 4]) {
        const a = priceAge(u.age, age);
        const d = discountedCost(u, c.en, a);
        const rc = realCost(d.cost, gatherModel(a, c.en));
        out[`${id}|${c.en}|${age}`] = [
          d.cost,
          d.exact,
          rc.total,
          // 与既有金标准口径一致（Issue 1368 起 countForBudget 不再钳制为至少 1，此处核对正数换算未漂移）
          TIME.map(([v, m]) => Math.max(1, countForTime(rc.total, v, m))),
          BUDGET.map((b) => Math.max(1, countForBudget(d.cost, b) ?? 0)),
        ];
      }
    }
  }
  return out;
}

describe('真实成本与 PK 派出数量 6,048 行金标准对照', () => {
  const got = compute();
  if (process.env.REAL_COST_GOLDEN_RECORD) writeFileSync(FIXTURE, JSON.stringify(encodeGolden(got)) + '\n');
  const want = readGolden();

  it('用例清单一致（全部文明 × 26 单位 × 4 时代，另加每文明每时代的采集速率）', () => {
    expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
    expect(Object.keys(want)).toHaveLength((civsRaw as unknown[]).length * (UNIT_IDS.length + 1) * 4);
  });

  it('每组的折后价、未取整折后价、采集时间和派出数量与已审计金标准完全一致', () => {
    const diff = Object.keys(want).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
    expect(diff.slice(0, 20), `${diff.length} 组不一致`).toEqual([]);
  });

  it('realCostOf 唯一实现与 gatherModel + realCost 结果相同', () => {
    const mods = import.meta.glob(['../../src/domain/**/*.ts', '../../src/shared/ui/RealCost.tsx'], { eager: true }) as Record<string, Record<string, unknown>>;
    const fns = [
      ...new Set(
        Object.values(mods)
          .map((m) => m.realCostOf)
          .filter((f) => typeof f === 'function'),
      ),
    ];
    expect(fns.length, '找到唯一的 realCostOf 实现').toBe(1);
    const realCostOf = fns[0] as (d: ReturnType<typeof discountedCost>, age: number, civ: string) => { g: unknown; rc: unknown };
    for (const civ of ['Romans', 'Slavs', 'Britons', 'Goths', '']) {
      const u = units.find((x) => x.id === 38)!;
      const d = discountedCost(u, civ, 3);
      expect(realCostOf(d, 3, civ)).toEqual({ g: gatherModel(3, civ), rc: realCost(d.cost, gatherModel(3, civ)) });
    }
  });
});

// 独立抽查不调用计算函数：固定目录基价 × 已审核 .dat 原始乘数
describe('真实成本金标准抽查对照公开 .dat 乘数', () => {
  const want = readGolden();
  it.each([
    ['74|Goths|4', { Food: 50 * 0.700367, Gold: 20 * 0.700367 }, '民兵 50 食 20 金；哥特帝王 .dat 原始乘数 0.700367，显示仍为35食14金'],
    ['280|Dravidians|3', { Gold: 135, Wood: 160 * 0.666667 }, '德罗毗荼攻城器木材原始乘数 0.666667'],
    ['6|Incas|3', { Food: 25 * 0.748425, Wood: 35 }, '印加城堡时代军事单位食物原始乘数 0.748425'],
    ['4|Koreans|2', { Gold: 45, Wood: 25 * 0.5 }, '高丽步弓木材乘数 0.5'],
    ['21|Koreans|2', { Gold: 30, Wood: 90 * 0.8 }, '高丽战船已审计跨句木材乘数 0.8'],
    ['492|Mayans|4', { Gold: 45 * 0.70488, Wood: 25 * 0.70488 }, '玛雅劲弩手帝王原始乘数 0.70488'],
    ['21|Vikings|2', { Gold: 30 * 0.847053, Wood: 90 * 0.847053 }, '维京封建战船原始乘数 0.847053'],
    ['93|Byzantines|2', { Food: 26.25, Wood: 18.75 }, '长矛兵 35 食 25 木；拜占庭长矛兵系 -25%'],
    ['279|Romans|3', { Gold: 37.5, Wood: 75 }, '蝎式弩 75 木 75 金；罗马黄金 -50%'],
    ['38|Portuguese|3', { Food: 60, Gold: 60 }, '骑士 60 食 75 金；葡萄牙所有单位黄金 -20%'],
    ['38|Britons|3', { Food: 60, Gold: 75 }, '骑士 60 食 75 金；不列颠无折扣'],
    ['448|Magyars|2', { Food: 68 }, '斥候 80 食；马扎尔斥候系 -15%'],
  ] as [string, Record<string, number>, string][])('%s => %j（%s）', (key, exact) => {
    expect(want[key]![1]).toEqual(exact);
  });
});
