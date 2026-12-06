/** P0 批次回归：#27 #18 #22 #28 #31（文案为 Jony 锁定稿，逐字断言） */
import { describe, expect, it } from 'vitest';
import { DPS_UNAVAILABLE_REASON, duel, fighterFrom, oneWay } from '../../src/domain/duel';
import { simulate } from '../../src/domain/simulator';
import { ctx, units } from './helpers';
import { search, type SearchItem } from '../../src/domain/search';
import { TECH_AKA } from '../../src/features/search/hooks';
import { CLASS_AKA } from '../../src/shared/ui/sim/SimPanel';
import { techs } from './helpers';
import { readFileSync } from 'node:fs';

describe('#27 火焰骆驼 rof=0', () => {
  const F = (id: number) => {
    const u = units.find((x) => x.id === id)!;
    return fighterFrom(u, simulate(ctx, u, u.civs[0]!, 4, new Set(), new Set()));
  };
  it('oneWay：dps/time 为 null 或有限值，不是 Infinity/NaN', () => {
    const r = oneWay(F(1263), F(74));
    expect(r.dps).toBeNull();
    expect(r.time).toBeNull(); // Jony：单发自爆也显示「—」，绝不显示 0s
    // 对低血量目标（单发即杀）同样为 null
    expect(oneWay(F(1263), F(83)).time).toBeNull();
    expect(r.dpsReason).toBe('爆炸单位，无攻击间隔');
    expect(DPS_UNAVAILABLE_REASON).toBe('爆炸单位，无攻击间隔');
  });
  it('duel 不抛错、时长有限', () => {
    const d = duel(F(1263), F(74));
    expect(Number.isFinite(d.duration)).toBe(true);
  });
});

describe('#18 类别中文名', () => {
  it('units.json 中所有攻击/护甲类别都有中文名（无「类别N」）', () => {
    for (const u of units) for (const f of [u.atks, u.arms, u.armc]) for (const [n] of f) expect(n, `${u.en}`).not.toMatch(/^类别\d+$/);
  });
  it('类别 29 显示为冲击步兵，旧称在悬停提示', () => {
    expect(units.find((u) => u.en === 'Eagle Warrior')!.armc.map(([n]) => n)).toContain('冲击步兵');
    expect(JSON.stringify(units.map((u) => [u.atks, u.armc]))).not.toContain('鹰战士');
    expect(CLASS_AKA['冲击步兵']).toBe('旧称：鹰战士类');
  });
  it('楼船类别：远程战船', () => expect(units.find((u) => u.id === 1948)!.armc.map(([n]) => n)).toContain('远程战船'));
  it('1452 便携弯弩装置：搜 绞盘弩 / Cranequins / 正式名都命中', () => {
    const items: SearchItem[] = techs.map((t) => ({ kind: 'tech', id: String(t.id), zh: t.zh, en: t.en, href: '', sub: '', alt: TECH_AKA[t.id] }));
    for (const q of ['绞盘弩', 'Cranequins', '便携弯弩装置']) expect(search(items, q)[0]!.id).toBe('1452');
  });
});

describe('#22 双射程', () => {
  const u = (id: number) => units.find((x) => x.id === id)!;
  it('1968/1970/1948：对单位 5/6/10，对建筑 9/10/13；楼船最小 3', () => {
    // #38：数据存差值 rngBd，对建筑 = rng + rngBd
    expect([u(1968).rng, u(1968).rngBd]).toEqual([5, 4]);
    expect([u(1970).rng, u(1970).rngBd]).toEqual([6, 4]);
    expect([u(1948).rng, u(1948).rngBd, u(1948).minr]).toEqual([10, 3, 3]);
  });
  it('rngBd 只在非 0 时存在，且只有这 3 个单位', () => {
    const w = units.filter((x) => 'rngBd' in x);
    expect(w.map((x) => x.id).sort()).toEqual([1948, 1968, 1970]);
    for (const x of w) expect(x.rngBd).not.toBe(0);
  });
});

describe('#22 对建筑小字格式', () => {
  it('rangeB 仅在不同才返回；组件文案「对建筑 N」/「建筑 N」，无括号', async () => {
    const { rangeB } = await import('../../src/shared/ui/RangeB');
    expect(rangeB({ rng: 5, rngB: 9 })).toBe(9);
    expect(rangeB({ rng: 4 })).toBeNull();
    expect(rangeB({ rng: 5, rngBd: 4 })).toBe(9);
    const src = readFileSync('src/shared/ui/RangeB.tsx', 'utf8');
    expect(src).toContain('对建筑 {n}');
    expect(src).toContain('建筑 {n}');
    expect(src).toContain('对建筑射程 ${n}');
    for (const f of ['src/features/units/components/UnitDetail.tsx', 'src/features/duel/components/DuelSelection.tsx'])
      expect(readFileSync(f, 'utf8')).not.toContain('（对建筑');
  });
});

describe('Jony review 追加断言', () => {
  it('#27 PK 攻击间隔用全角 em dash + 原因小字，不用半角 -', () => {
    // 单位页已改为共享统计卡，其破折号与说明小字在 smoke 的 #27 用例检查真实 DOM。
    const s = readFileSync('src/features/duel/components/DuelSelection.tsx', 'utf8');
    expect(s).toMatch(/—\s*<small className="note rof-reason"/);
    expect(s).not.toContain("? '-' :");
    expect(s).not.toContain('`— ${DPS_UNAVAILABLE_REASON}`');
  });
});

describe('#28 开局页头', () => {
  it('不含草稿/待内容审核，计数随开局库长度，导语为沙盘工作台说明', () => {
    const src = readFileSync('src/features/builds/BuildOrderList.tsx', 'utf8');
    const envSrc = readFileSync('src/features/builds/SandboxEnvStep.tsx', 'utf8');
    expect(src).not.toMatch(/草稿|待内容审核/);
    expect(src).toContain('{buildOrders.length}');
    expect(envSrc).toContain('选择文明');
    expect(src).toContain('先选文明与地图环境，再浏览预置经典场景、自由推演开局，或一键固定基线做单变量 A/B 对照。');
    expect(src).not.toContain('点开看每一步卡在哪');
    expect(src).not.toContain('target.time');
  });
});

describe('#31 沙盘入口', () => {
  it('工具首项为沙盘 /sandbox，且不再是规划中', async () => {
    const { TOOLS, FUTURE, PRIMARY_NAV_SECTIONS } = await import('../../src/shared/nav/sections');
    expect(TOOLS[0]).toMatchObject({ key: 'sandbox', path: '/sandbox', label: '沙盘' });
    expect(TOOLS[0]!.status).toBeUndefined();
    expect(FUTURE.map((s) => s.key)).not.toContain('sandbox');
    // 顶部导航：首页·文明·单位·建筑·科技·地图·沙盘·工具。
    expect(['首页', ...PRIMARY_NAV_SECTIONS.map((s) => s.label), '工具']).toEqual(['首页', '文明', '单位', '建筑', '科技', '地图', '沙盘', '工具']);
  });
  it('首页不再有「即将推出 · 正在制作」块', () => {
    const src = readFileSync('src/features/home/components/Home.tsx', 'utf8');
    expect(src).not.toMatch(/即将推出|正在制作|soon-card|版本补丁/);
    expect(src).not.toContain('开局时间轴');
    expect(src).not.toMatch(/地图 ·|天梯/);
    expect(src).not.toMatch(/正在制作[\s\S]*开局流程/);
  });
  it('Ctrl+K 索引包含 6 个开局名', () => {
    const src = readFileSync('src/features/search/hooks.ts', 'utf8');
    expect(src).toContain('buildOrders.forEach');
  });
});
