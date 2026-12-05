import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { calculateSiege, parseSiegeBudgetInput, SIEGE_DEFAULT_BUDGET, SIEGE_MAX_COUNT } from '../../src/domain/siege';
import { computeSiegeBudgetCompare, type SiegeBudgetBreakableRow, type SiegeBudgetCompareInput } from '../../src/domain/siegeBudgetCompare';
import type { Trees } from '../../src/domain/types';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

const catalog = () => ({ ...core, trees });

function runCompare(overrides: Partial<SiegeBudgetCompareInput> = {}) {
  return computeSiegeBudgetCompare({
    targetBuilding: core.buildingById[82]!,
    defenderCiv: '',
    targetAge: 4,
    armor: [50, 51],
    budget: SIEGE_DEFAULT_BUDGET,
    eraView: 'imperial',
    techPreset: 'full',
    onlyCurrentCiv: false,
    currentCiv: '',
    castleFreeOnly: false,
    catalog: catalog(),
    ...overrides,
  });
}

function findRow(rows: readonly SiegeBudgetBreakableRow[], unitId: number, repCiv: string) {
  return rows.find((r) => r.unitId === unitId && r.repCiv === repCiv);
}

describe('Issue 1873: 同预算拆建筑横向对照（纯 .dat 等价折叠、厘秒排序防倒挂、断点与五态分区）', () => {
  it('预算输入严格正整数 200–10000 校验', () => {
    expect(parseSiegeBudgetInput('200')).toBe(200);
    expect(parseSiegeBudgetInput('1600')).toBe(1600);
    expect(parseSiegeBudgetInput('10000')).toBe(10000);
    for (const bad of ['', '0', '150', '199', '10001', '-500', '1600.5', '01600', 'abc', ' 1600']) {
      expect(parseSiegeBudgetInput(bad), bad).toBeNull();
    }
  });

  it('纯 .dat 等价折叠精准收敛为 27（帝王满）/ 17（帝王无）/ 13（城堡满）档，凯尔特与西班牙不误折叠且全表零 440', () => {
    const impFull = runCompare({ eraView: 'imperial', techPreset: 'full' });
    const impNone = runCompare({ eraView: 'imperial', techPreset: 'none' });
    const casFull = runCompare({ eraView: 'castle', techPreset: 'full' });
    expect(impFull.status).toBe('ok');
    expect(impNone.status).toBe('ok');
    expect(casFull.status).toBe('ok');
    if (impFull.status === 'ok' && impNone.status === 'ok' && casFull.status === 'ok') {
      expect(impFull.totalCandidateGroups).toBe(27);
      expect(impNone.totalCandidateGroups).toBe(17);
      expect(casFull.totalCandidateGroups).toBe(13);
      expect(casFull.breakable.length).toBe(8);
      expect(casFull.unverified.length).toBe(5);
      expect(casFull.unverified.every((r) => r.unitId === 280)).toBe(true);

      // 凯尔特重冲（16s）与西班牙手推炮（44.2s）独立存在不被误折叠
      expect(findRow(impFull.breakable, 548, 'Celts')?.gameSeconds).toBe(16);
      expect(findRow(impFull.breakable, 36, 'Spanish')?.gameSeconds).toBeCloseTo(44.2, 5);
      // 全表零 440 爆破兵
      for (const res of [impFull, impNone, casFull]) {
        const allIds = [...res.breakable, ...res.unbreakable, ...res.insufficientBudget, ...res.untrainable, ...res.unverified].map((r) => r.unitId);
        expect(allIds).not.toContain(440);
      }
    }
  });

  it('防浮点倒挂专项（R1 P1-5）：城堡满科技 1600 预算 vs [50,51] 城堡，女真/斯拉夫 25s·6 轮严格排在孟加拉 25s·11 轮之前', () => {
    const res = runCompare({ eraView: 'castle', techPreset: 'full', budget: 1600 });
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.breakable.slice(0, 4).map((r) => [r.rank, r.tied, r.unitId, r.repCiv, r.hits, Math.round(r.gameSeconds * 100)])).toEqual([
        [1, false, 1744, 'Gurjaras', 7, 1800],
        [2, true, 1258, 'Jurchens', 6, 2500],
        [2, true, 1258, 'Slavs', 6, 2500],
        [4, false, 1744, 'Bengalis', 11, 2500],
      ]);
    }
  });

  it('AC-4：1600 预算通用 [50,51] 城堡全套关键断点、并列名次与三种钱分列精确吻合', () => {
    const res = runCompare({ budget: 1600 });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;

    // 意大利 & 达罗毗荼手推炮：39s · 7 轮并列，且 1440 < 1500 意大利排在达罗毗荼之前
    const itRow = findRow(res.breakable, 36, 'Italians')!;
    const drRow = findRow(res.breakable, 36, 'Dravidians')!;
    expect(itRow).toMatchObject({
      unitTotal: 360,
      count: 4,
      spent: 1440,
      remain: 160,
      hits: 7,
      gameSeconds: 39,
      tied: true,
      requiresCastle: false,
      requiresChemistryUnlock: true,
    });
    expect(drRow).toMatchObject({
      unitTotal: 375,
      count: 4,
      spent: 1500,
      remain: 100,
      hits: 7,
      gameSeconds: 39,
      tied: true,
      requiresCastle: false,
      requiresChemistryUnlock: true,
    });
    expect(itRow.rank).toBe(drRow.rank);
    expect(res.breakable.indexOf(itRow)).toBeLessThan(res.breakable.indexOf(drRow));

    // 预算断点 1439 -> 1440：意大利手推炮 3 台（9 轮 52s）跳至 4 台（7 轮 39s）
    const res1439 = runCompare({ budget: 1439 });
    const res1440 = runCompare({ budget: 1440 });
    if (res1439.status === 'ok' && res1440.status === 'ok') {
      expect(findRow(res1439.breakable, 36, 'Italians')).toMatchObject({ count: 3, hits: 9, gameSeconds: 52 });
      expect(findRow(res1440.breakable, 36, 'Italians')).toMatchObject({ count: 4, hits: 7, gameSeconds: 39 });
    }

    // 魏 288.5×5 与 蜀 385×4 牵引抛石机 5 轮 44s 免城堡，快于葡萄牙 3 台手推炮 45.5s
    const weiRow = findRow(res.breakable, 1942, 'Wei')!;
    const shuRow = findRow(res.breakable, 1942, 'Shu')!;
    const ptRow = findRow(res.breakable, 36, 'Portuguese')!;
    expect(weiRow).toMatchObject({ unitTotal: 288.5, count: 5, spent: 1442.5, remain: 157.5, hits: 5, gameSeconds: 44, requiresCastle: false });
    expect(shuRow).toMatchObject({ unitTotal: 385, count: 4, spent: 1540, remain: 60, hits: 5, gameSeconds: 44, requiresCastle: false });
    expect(ptRow).toMatchObject({ count: 3, gameSeconds: 45.5 });
    expect(weiRow.gameSeconds).toBeLessThan(ptRow.gameSeconds);

    // 波希米亚榴弹炮：450×3 · 6 轮 · 32.5s · 升级 1100 食 + 800 金 + 需化学
    const bohRow = findRow(res.breakable, 1709, 'Bohemians')!;
    expect(bohRow).toMatchObject({
      unitTotal: 450,
      count: 3,
      spent: 1350,
      remain: 250,
      hits: 6,
      gameSeconds: 32.5,
      requiresCastle: false,
      requiresChemistryUnlock: true,
      upgradeCost: { Food: 1100, Gold: 800 },
    });

    // 瞿折罗攻城象：满科技 8 头 15s 需城堡（含 835 刹帝利 500 食 + 450 金）vs 无科技 7 头 18s 免城堡
    const gurjFull = findRow(res.breakable, 1746, 'Gurjaras')!;
    expect(gurjFull).toMatchObject({
      unitTotal: 185,
      count: 8,
      spent: 1480,
      remain: 120,
      hits: 6,
      gameSeconds: 15,
      requiresCastle: true,
      techIds: [67, 68, 835],
      upgradeCost: { Food: 850 },
    });
    expect(gurjFull.techCost.Food).toBeGreaterThanOrEqual(500);
    expect(gurjFull.techCost.Gold).toBeGreaterThanOrEqual(450);

    const noneRes = runCompare({ techPreset: 'none', budget: 1600 });
    if (noneRes.status === 'ok') {
      const gurjNone = findRow(noneRes.breakable, 1746, 'Gurjaras')!;
      expect(gurjNone).toMatchObject({ unitTotal: 215, count: 7, spent: 1505, remain: 95, hits: 7, gameSeconds: 18, requiresCastle: false });
    }

    // 斯拉夫 8 重冲与丹麦 6 重冲同为 4 轮 15s 并列，均快于凯尔特 6 重冲（5 轮 16s）
    const slavRow = findRow(res.breakable, 548, 'Slavs')!;
    const daneRow = findRow(res.breakable, 548, 'Danes')!;
    const celtRow = findRow(res.breakable, 548, 'Celts')!;
    expect(slavRow).toMatchObject({ unitTotal: 200, count: 8, spent: 1600, remain: 0, hits: 4, gameSeconds: 15, requiresCastle: false, tied: true });
    expect(daneRow).toMatchObject({ unitTotal: 235, count: 6, spent: 1410, remain: 190, hits: 4, gameSeconds: 15, requiresCastle: true, tied: true });
    expect(slavRow.rank).toBe(daneRow.rank);
    expect(celtRow).toMatchObject({ count: 6, hits: 5, gameSeconds: 16 });

    // 点行原子同步与主面板 calculateSiege 0 偏差
    for (const row of [gurjFull, itRow, bohRow, weiRow]) {
      const direct = calculateSiege(
        core.unitById[row.unitId]!,
        core.buildingById[82]!,
        row.count,
        row.repCiv,
        [50, 51],
        row.techIds,
        catalog(),
        4,
        row.attackerAge,
        '',
      );
      expect(direct.verified).toBe(true);
      if (direct.verified) {
        expect(direct.hits).toBe(row.hits);
        expect(direct.gameSeconds).toBe(row.gameSeconds);
        expect(direct.damage).toBe(row.damage);
      }
    }
  });

  it('边界与五态分区：budget=200 不足 1 台、budget=10000 封顶 40 台、不列颠空筛选、波斯守方与不可建停算', () => {
    const low = runCompare({ budget: 200 });
    expect(low.status).toBe('ok');
    if (low.status === 'ok') {
      expect(findRow(low.breakable, 548, 'Slavs')?.count).toBe(1);
      expect(findRow(low.breakable, 1746, 'Gurjaras')?.count).toBe(1);
      expect(low.insufficientBudget.some((r) => r.unitId === 36)).toBe(true);
      expect(low.insufficientBudget.some((r) => r.unitId === 331)).toBe(true);
    }

    const high = runCompare({ budget: 10000 });
    expect(high.status).toBe('ok');
    if (high.status === 'ok') {
      const slav = findRow(high.breakable, 548, 'Slavs')!;
      expect(slav.rawCount).toBe(50);
      expect(slav.count).toBe(SIEGE_MAX_COUNT);
      expect(slav.cappedByMaxCount).toBe(true);
    }

    // 不列颠帝王 6 线仅可训 331（需城堡）：开启 onlyCurrentCiv && castleFreeOnly 触发 emptyByFilter 且保留 untrainable
    const britonsFiltered = runCompare({ onlyCurrentCiv: true, currentCiv: 'Britons', castleFreeOnly: true });
    expect(britonsFiltered.status).toBe('ok');
    if (britonsFiltered.status === 'ok') {
      expect(britonsFiltered.emptyByFilter).toBe(true);
      expect(britonsFiltered.untrainable.length).toBe(5);
    }

    // 未审计建筑（12 兵营）：36 与 1709 置底 unverified 区
    const barracksRes = runCompare({ targetBuilding: core.buildingById[12]!, armor: [50, 51] });
    expect(barracksRes.status).toBe('ok');
    if (barracksRes.status === 'ok') {
      expect(barracksRes.unverified.some((r) => r.unitId === 36)).toBe(true);
      expect(barracksRes.unverified.some((r) => r.unitId === 1709)).toBe(true);
    }

    // 守方不可建造（库曼 + 石墙）直接停算
    expect(runCompare({ targetBuilding: core.buildingById[117]!, defenderCiv: 'Cumans', armor: [] }).status).toBe('target-unbuildable');
  });
});
