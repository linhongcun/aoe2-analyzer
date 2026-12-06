/**
 * 沙盘导出至单位 PK（#/duel）纯领域单测（二）：七大边界、全库 13 不可战单位、56 文明初始斥候与 P1-3 8 组合、
 * 超 3 种/超 200 缩放、小数秒无损往返与 P1-2 冷载零增量静态图校验（issue 1959）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { loadTrees } from '../../src/data';
import { DATA_SOURCES } from '../../src/data/sources';
import { simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import { DAT } from '../../src/domain/datEffects';
import { costSum } from '../../src/domain/duel';
import { decodeMixedDuel, mixedDataVersion } from '../../src/domain/mixedDuelParams';
import {
  buildSandboxDuelExport,
  civSupportsSnapshotUnits,
  describeStartingScoutControl,
  evaluateUnitCombatEligibility,
  formatSandboxClock,
  parseSandboxTimeInput,
  reconcileSandboxDuelOverrides,
  scaleRowsToCap,
  type StartingScoutStatus,
} from '../../src/domain/sandboxDuelExport';
import { extractSandboxSnapshotAt, type SandboxTimeSnapshot } from '../../src/domain/sandboxSnapshot';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import { makeSimContext, type SimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const DATA_VER = mixedDataVersion(DATA_SOURCES);

let trees: Trees;
let simCtx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  simCtx = makeSimContext(CORE.techs, trees);
});

function makeSnap(partial: Partial<SandboxTimeSnapshot>): SandboxTimeSnapshot {
  const z = { food: 0, wood: 0, gold: 0, stone: 0 };
  return {
    atSec: 1200,
    requestedSec: 1200,
    clamped: false,
    timelineEndSec: 1500,
    civ: 'Franks',
    buildId: 'boundary-test',
    reachedAge: 3,
    villagers: { alive: 40, start: 3, paid: 37, bonus: 0, byTask: { food: 16, wood: 14, gold: 10, stone: 0, build: 0, idle: 0 }, byTaskExact: true },
    activeTcCount: 1,
    startingScoutIncluded: false,
    startingScoutCount: 1,
    army: [],
    inTrainingArmy: [],
    completedTechIds: [],
    economy: { stock: z, cumulativeGathered: z, spentEco: z, spentMilitary: z, marketNet: z, hasMacroLedger: false },
    firstCombatUnitAt: null,
    ...partial,
  };
}

describe('#1959 边界 #1/#2/#3：0 兵、全库不可战剥离与 Generic 拦截', () => {
  it('全库 DE 188329 不可战/排除单位精确拦截 14 项（含村民 83 与 13 项非战/排除单位），僧侣与圣洁/狂热透明剥离且不污染经济科技', () => {
    const nonCombatIds = CORE.units
      .filter((u) => u.civs.length > 0 && !evaluateUnitCombatEligibility(u).eligible)
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(nonCombatIds).toEqual([13, 17, 83, 125, 128, 440, 527, 528, 545, 775, 1104, 1105, 1260, 1263]);
    expect(evaluateUnitCombatEligibility(CORE.unitById[1811]).eligible).toBe(true); // 牧师战士可战

    const snap = makeSnap({
      civ: 'Franks',
      reachedAge: 3,
      army: [
        { unitId: 38, count: 6, source: 'steady', bySource: { steady: 6 } },
        { unitId: 125, count: 3, source: 'steady', bySource: { steady: 3 } },
        { unitId: 1105, count: 1, source: 'steady', bySource: { steady: 1 } },
      ],
      inTrainingArmy: [{ unitId: 38, count: 2 }],
      completedTechIds: [67, 231, 252, 202, 14, 22],
    });
    const res = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snap });
    expect(res.ready).toBe(true);
    expect(res.hasOmissions).toBe(true);
    expect(res.sideA.rows.map((r) => r.unitId)).toEqual([38]);
    expect(res.sideA.omittedUnits.map((u) => u.unitId)).toEqual([125, 1105]);
    expect(res.sideA.omittedTechs.map((t) => t.techId)).toEqual([231, 252]);
    expect(res.sideA.techIds).toEqual([67]);

    // 经典 fast-castle-knights + Aztecs（阿兹特克无骑士）透明剥离并阻断 empty_army
    const fcKnights = buildOrders.find((b) => b.id === 'fast-castle-knights')!;
    const tlAz = simulateBuild(fcKnights, 'Aztecs', ECO, UPS);
    const snapAz = extractSandboxSnapshotAt(tlAz, 1200, { lookup: LOOKUP, civ: 'Aztecs' });
    const resAz = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapAz });
    expect(resAz.ready).toBe(false);
    expect(resAz.status).toBe('empty_army');
    expect(resAz.routePath).toBeNull();
    expect(resAz.sideA.omittedUnits.some((u) => u.unitId === 38 && u.code === 'civ_unavailable')).toBe(true);
  });

  it('Generic 无覆写返回 needs_civ 且绝不产出路由；南美 4 国被正确标记缺少武士', () => {
    const snapGen = makeSnap({
      civ: 'Generic',
      reachedAge: 2,
      army: [
        { unitId: 75, count: 3, source: 'order_step', bySource: { order_step: 3 } },
        { unitId: 4, count: 1, source: 'order_step', bySource: { order_step: 1 } },
        { unitId: 93, count: 1, source: 'order_step', bySource: { order_step: 1 } },
      ],
      completedTechIds: [199],
    });
    const blocked = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapGen });
    expect(blocked.ready).toBe(false);
    expect(blocked.status).toBe('needs_civ');
    expect(blocked.routePath).toBeNull();
    expect(blocked.sideA.startingScout.unavailableKind).toBe('generic_civ');

    for (const southAm of ['Incas', 'Mapuche', 'Muisca', 'Tupi'] as const) {
      const sup = civSupportsSnapshotUnits(CORE, trees, southAm, [75, 4, 93], 2);
      expect(sup.supported, southAm).toBe(false);
      expect(sup.reasonZh).toContain('武士');
    }
    expect(civSupportsSnapshotUnits(CORE, trees, 'Franks', [75, 4, 93], 2).supported).toBe(true);

    const fixed = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: { ...snapGen, civ: 'Franks' },
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks' },
    });
    expect(fixed.ready).toBe(true);
    expect(fixed.sideA.resolvedFromGeneric).toBe(true);
    expect(fixed.sideA.techIds).toContain(199);
  });
});

describe('#1959 边界 #4：56 文明初始斥候、黑暗时代护栏、同 ID 合并与 P1-3 8 组合', () => {
  it('全部 56 文明初始斥候准确解析；黑暗时代仅 4 蔷琵文明可用；封建同 ID 合并防重行', () => {
    expect(civs).toHaveLength(56);
    const darkAllowed: string[] = [];
    for (const c of civs) {
      const darkSnap = makeSnap({
        civ: c.en,
        reachedAge: 1,
        army: [{ unitId: 74, count: 3, source: 'order_step', bySource: { order_step: 3 } }],
      });
      const resDark = buildSandboxDuelExport({
        mode: 'single',
        core: CORE,
        trees,
        dataVersion: DATA_VER,
        snapshotA: darkSnap,
        optionsA: { includeStartingScout: true },
      });
      expect(resDark.sideA.startingScout.unitId).not.toBeNull();
      if (resDark.sideA.startingScout.available) {
        darkAllowed.push(c.en);
        expect(resDark.sideA.startingScout.unitId).toBe(2550);
        expect(resDark.sideA.startingScout.included).toBe(true);
        expect(resDark.sideA.rows.some((r) => r.unitId === 2550)).toBe(true);
      } else {
        expect(resDark.sideA.startingScout.unavailableKind).toBe('dark_age_locked');
        expect(resDark.sideA.startingScout.included).toBe(false);
        expect(resDark.sideA.rows.map((r) => r.unitId)).toEqual([74]);
      }
    }
    expect(darkAllowed.sort()).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

    // 封建已有 1 斥候骑兵（448）时开启开关：合并为 448×2，绝不追加重复行，保持 m=n
    const feudalScoutSnap = makeSnap({
      civ: 'Magyars',
      reachedAge: 2,
      army: [{ unitId: 448, count: 1, source: 'order_step', bySource: { order_step: 1 } }],
    });
    const merged = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: feudalScoutSnap,
      optionsA: { includeStartingScout: true },
    });
    expect(merged.ready).toBe(true);
    expect(merged.protocol).toBe('n');
    expect(merged.sideA.startingScout.mergedIntoExisting).toBe(true);
    expect(merged.sideA.rows).toHaveLength(1);
    expect(merged.sideA.rows[0]?.unitId).toBe(448);
    expect(merged.sideA.rows[0]?.qty).toBe(2);
  });

  it('describeStartingScoutControl 覆盖单方案 3 态与 A/B 5 组合（零 null，异时代单侧生效）', () => {
    const gen: StartingScoutStatus = {
      unitId: null,
      unitZh: null,
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'generic_civ',
      disabledReasonZh: '请先指定具体对战文明，再按该文明初始侦察单位计入。',
    };
    const darkScout: StartingScoutStatus = {
      unitId: 448,
      unitZh: '斥候骑兵',
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'dark_age_locked',
      disabledReasonZh: '黑暗时代初始斥候（斥候骑兵）在单位 PK 目录中自封建时代解锁，黑暗快照暂不纳入。',
    };
    const darkEagle: StartingScoutStatus = {
      unitId: 751,
      unitZh: '鹰斥候',
      available: false,
      included: false,
      mergedIntoExisting: false,
      unavailableKind: 'dark_age_locked',
      disabledReasonZh: '黑暗时代初始斥候（鹰斥候）在单位 PK 目录中自封建时代解锁，黑暗快照暂不纳入。',
    };
    const okScout: StartingScoutStatus = { unitId: 448, unitZh: '斥候骑兵', available: true, included: false, mergedIntoExisting: false };
    const okEagle: StartingScoutStatus = { unitId: 751, unitZh: '鹰斥候', available: true, included: false, mergedIntoExisting: false };
    const okChampi: StartingScoutStatus = { unitId: 2550, unitZh: '蔷琵斥候', available: true, included: false, mergedIntoExisting: false };

    expect(describeStartingScoutControl('single', gen)).toMatchObject({ disabled: true, detailZh: null, tone: 'disabled' });
    expect(describeStartingScoutControl('single', darkScout)).toMatchObject({ disabled: true, detailZh: '斥候骑兵', tone: 'disabled' });
    expect(describeStartingScoutControl('single', okChampi)).toEqual({ disabled: false, detailZh: '蔷琵斥候', noteZh: null, tone: 'ready' });
    expect(describeStartingScoutControl('ab', okScout, okScout)).toEqual({ disabled: false, detailZh: '斥候骑兵', noteZh: null, tone: 'ready' });
    expect(describeStartingScoutControl('ab', okScout, okEagle)).toEqual({
      disabled: false,
      detailZh: 'A 斥候骑兵 / B 鹰斥候',
      noteZh: null,
      tone: 'ready',
    });
    const partialDark = describeStartingScoutControl('ab', okScout, darkEagle);
    expect(partialDark.disabled).toBe(false);
    expect(partialDark.tone).toBe('partial');
    expect(partialDark.noteZh).toContain('当前仅对 A 方生效');
    expect(partialDark.noteZh).toContain('B 方跳过');
    const partialGen = describeStartingScoutControl('ab', okScout, gen);
    expect(partialGen.disabled).toBe(false);
    expect(partialGen.detailZh).toBe('A 斥候骑兵');
    expect(partialGen.noteZh).toContain('B 方跳过');
    const bothDis = describeStartingScoutControl('ab', darkScout, darkScout);
    expect(bothDis.disabled).toBe(true);
    expect(bothDis.noteZh).toBe(darkScout.disabledReasonZh);
  });
});

describe('#1959 边界 #5/#6、小数秒无损往返与 P1-2 冷载零增量守卫', () => {
  it('超 3 种按有效总造价降序选前 3（含成对训练单位 2579 单只折算）、自定义勾选与行序、超 200 最大余数缩放', () => {
    const snap4 = makeSnap({
      civ: 'Franks',
      reachedAge: 4,
      army: [
        { unitId: 569, count: 110, source: 'steady', bySource: { steady: 110 } }, // 游侠
        { unitId: 531, count: 85, source: 'steady', bySource: { steady: 85 } }, // 精锐掷斧手
        { unitId: 280, count: 35, source: 'steady', bySource: { steady: 35 } }, // 轻型投石车
        { unitId: 359, count: 60, source: 'steady', bySource: { steady: 60 } }, // 长戟兵
      ],
    });
    const res = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snap4 });
    expect(res.ready).toBe(true);
    expect(res.protocol).toBe('mix');
    expect(res.sideA.overCap).toBe(true);
    expect(res.sideA.scaled).toBe(true);
    expect(res.sideA.omittedUnits).toEqual([expect.objectContaining({ unitId: 359, code: 'over_row_limit' })]);
    // 110/85/35 最大余数缩至 96/74/30 = 200；近战游侠 569 在前，远程掷斧 531、投石车 280 在后
    expect(res.sideA.rows.map((r) => [r.unitId, r.qty])).toEqual([
      [569, 96],
      [531, 74],
      [280, 30],
    ]);
    const decoded = decodeMixedDuel(res.searchParams!);
    expect(decoded.errors).toEqual([]);
    expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors).toEqual([]);

    // 行序无关性与极端 [1000, 1, 1] -> [198, 1, 1]
    const revScale = scaleRowsToCap([
      { unitId: 280, qty: 35 },
      { unitId: 531, qty: 85 },
      { unitId: 569, qty: 110 },
    ]);
    expect(revScale.rows.map((r) => [r.unitId, r.qty])).toEqual([
      [280, 30],
      [531, 74],
      [569, 96],
    ]);
    const extreme = scaleRowsToCap([
      { unitId: 1, qty: 1000 },
      { unitId: 2, qty: 1 },
      { unitId: 3, qty: 1 },
    ]);
    expect(extreme.finalTotal).toBe(200);
    expect(extreme.rows.map((r) => r.qty)).toEqual([198, 1, 1]);

    // 手动微调超 200 与非法草稿均阻断
    const manualOver = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snap4,
      optionsA: { capMode: 'manual', manualQtyByUnitId: { 569: '120', 531: '90', 280: '10' } },
    });
    expect(manualOver.ready).toBe(false);
    expect(manualOver.status).toBe('invalid_qty');
    expect(manualOver.sideA.totalQtyError).toContain('220');

    // 成对训练单位 2579（黑檀木步弓手，trainCount=2）按单只有效造价计算，避免虚高 2 倍
    const pairUnit = CORE.unitById[2579];
    if (pairUnit) {
      const civPair = pairUnit.civs[0]!;
      const snapPair = makeSnap({
        civ: civPair,
        reachedAge: 3,
        army: [{ unitId: 2579, count: 2, source: 'steady', bySource: { steady: 2 } }],
      });
      const resPair = buildSandboxDuelExport({ mode: 'single', core: CORE, trees, dataVersion: DATA_VER, snapshotA: snapPair });
      expect(resPair.sideA.rows[0]!.unitEffectiveCost).toBeCloseTo(costSum(pairUnit.cost) / 2, 2);
    }
  });

  it('formatSandboxClock 与 parseSandboxTimeInput 0.1s 无损往返、零 :60 进位、10 类非法输入全拒', () => {
    expect(formatSandboxClock(59.96)).toBe('1:00');
    for (const sec of [0, 0.1, 59.9, 741.2, 885.5, 895.4, 1020.1, 1200.0]) {
      const text = formatSandboxClock(sec);
      expect(text).not.toContain(':60');
      const parsed = parseSandboxTimeInput(text, 1500);
      expect(parsed, `sec=${sec} text=${text}`).toEqual({ ok: true, sec });
    }
    // R2 P2-1：任意 2 位小数合成 maxSec 亦往返成立
    expect(parseSandboxTimeInput(formatSandboxClock(895.46), 895.46)).toEqual({ ok: true, sec: 895.46 });

    for (const bad of ['', '   ', '-1', '99:99', '18:60', '1:5', '1:05.12', '10:00:00', 'abc', '1500.1']) {
      expect(parseSandboxTimeInput(bad, 1500), `bad="${bad}"`).toEqual({ ok: false });
    }
  });

  it('P1-2 守卫：BuildTimelineDuelTrigger 零静态导入导出引擎、弹层、trees.json 与 datEffects', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/features/builds/custom/BuildTimelineDuelTrigger.tsx'), 'utf8');
    const staticImports = [...src.matchAll(/^import\s+(?!type\b)[^;]+from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    for (const forbidden of ['sandboxDuelExport', 'sandboxDuelBenchmarks', 'SandboxDuelExportModal', 'sandboxSnapshotLookup', 'datEffects', 'trees']) {
      expect(
        staticImports.some((spec) => spec?.includes(forbidden)),
        `unexpected static import ${forbidden}`,
      ).toBe(false);
    }
  });

  it('R1 回归（P1-1 / P1-2 / P2-1）：侦察开关与候选回落清理陈旧勾选、附加斥候不污染文明兼容检查、未超 200 自动退出手动模式', () => {
    // P1-1：maa-archers-18 勾选侦察升至 4 兵种并修改勾选 [75, 448, 93] 后取消侦察回到 3 兵种，自动清空 selectedUnitIds 且零死锁
    const snapMaa = makeSnap({
      civ: 'Generic',
      reachedAge: 2,
      army: [
        { unitId: 75, count: 3, source: 'steady', bySource: { steady: 3 } }, // 武士
        { unitId: 4, count: 1, source: 'steady', bySource: { steady: 1 } }, // 步弓手
        { unitId: 93, count: 1, source: 'steady', bySource: { steady: 1 } }, // 长矛兵
      ],
    });
    const prevWithScout = {
      civOverride: 'Franks',
      selectedUnitIds: [75, 448, 93],
      rowOrder: [448, 75, 93],
      capMode: 'scale' as const,
      manualQtyByUnitId: { 448: '1', 75: '3' },
    };
    const reconciledOff = reconcileSandboxDuelOverrides(prevWithScout, new Set([75, 4, 93]));
    expect(reconciledOff.selectedUnitIds).toBeUndefined();
    expect(reconciledOff.rowOrder).toEqual([75, 93]);
    expect(reconciledOff.manualQtyByUnitId).toEqual({ 75: '3' });
    const resAfterOff = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapMaa,
      optionsA: { originalCiv: 'Generic', ...reconciledOff, includeStartingScout: false },
    });
    expect(resAfterOff.ready).toBe(true);
    expect(resAfterOff.blockers).toEqual([]);
    expect(resAfterOff.sideA.rows.map((r) => r.unitId).sort((a, b) => a - b)).toEqual([4, 75, 93]);
    expect(resAfterOff.sideA.omittedUnits).toEqual([]);

    // P1-1 同源分支：先取消勾 448 留下 [75, 4] 再关侦察，长矛兵 93 亦自动恢复不误省略
    const reconciledSubset = reconcileSandboxDuelOverrides({ ...prevWithScout, selectedUnitIds: [75, 4] }, new Set([75, 4, 93]));
    expect(reconciledSubset.selectedUnitIds).toBeUndefined();

    // P1-1 切文明仍为 4 兵种（Franks -> Aztecs）：448 剔除、剩余有效勾选 [75, 93] 保留；若仅选过 [448] 则回退默认前 3
    expect(reconcileSandboxDuelOverrides(prevWithScout, new Set([75, 751, 4, 93])).selectedUnitIds).toEqual([75, 93]);
    expect(reconcileSandboxDuelOverrides({ ...prevWithScout, selectedUnitIds: [448] }, new Set([75, 751, 4, 93])).selectedUnitIds).toBeUndefined();

    // P1-2：通用文明补选 Franks 并勾选侦察（448 非产线兵种）后，requiredUnitIdsForCivCheck 不含 448，阿兹特克/玛雅/瞿折罗/印加均兼容
    const resFranksScout = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapMaa,
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks', includeStartingScout: true },
    });
    expect(resFranksScout.sideA.startingScout).toMatchObject({ unitId: 448, included: true, mergedIntoExisting: false });
    expect([...resFranksScout.sideA.requiredUnitIdsForCivCheck].sort((a, b) => a - b)).toEqual([4, 75, 93]);
    for (const civ of ['Aztecs', 'Mayans', 'Gurjaras']) {
      expect(civSupportsSnapshotUnits(CORE, trees, civ, resFranksScout.sideA.requiredUnitIdsForCivCheck, 2).supported, civ).toBe(true);
    }

    // P1-2 对照：若开局产线真实训练了斥候骑兵 448（mergedIntoExisting=true），requiredUnitIdsForCivCheck 仍保留 448 拦截无马厩文明
    const snapScoutLine = makeSnap({
      civ: 'Generic',
      reachedAge: 2,
      army: [{ unitId: 448, count: 4, source: 'steady', bySource: { steady: 4 } }],
    });
    const resScoutLine = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapScoutLine,
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks', includeStartingScout: true },
    });
    expect(resScoutLine.sideA.startingScout.mergedIntoExisting).toBe(true);
    expect(resScoutLine.sideA.requiredUnitIdsForCivCheck).toEqual([448]);
    expect(civSupportsSnapshotUnits(CORE, trees, 'Aztecs', resScoutLine.sideA.requiredUnitIdsForCivCheck, 2).supported).toBe(false);

    // P1-2 纯经济开局勾选侦察后不污染任何文明兼容检查
    const snapEco = makeSnap({ civ: 'Generic', reachedAge: 3, army: [] });
    const resEcoScout = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapEco,
      optionsA: { originalCiv: 'Generic', civOverride: 'Franks', includeStartingScout: true },
    });
    expect(resEcoScout.sideA.requiredUnitIdsForCivCheck).toEqual([]);
    for (const civ of ['Aztecs', 'Mayans', 'Gurjaras', 'Incas']) {
      expect(civSupportsSnapshotUnits(CORE, trees, civ, resEcoScout.sideA.requiredUnitIdsForCivCheck, 3).supported, civ).toBe(true);
    }

    // P2-1：总数回落 <= 200 时自动退出 manual 模式，不再沿用陈旧非法手填草稿阻断导出
    const snapSmall = makeSnap({
      civ: 'Franks',
      reachedAge: 3,
      army: [{ unitId: 38, count: 8, source: 'steady', bySource: { steady: 8 } }],
    });
    const resExitManual = buildSandboxDuelExport({
      mode: 'single',
      core: CORE,
      trees,
      dataVersion: DATA_VER,
      snapshotA: snapSmall,
      optionsA: { capMode: 'manual', manualQtyByUnitId: { 38: 'abc' } },
    });
    expect(resExitManual.sideA.overCap).toBe(false);
    expect(resExitManual.sideA.capMode).toBe('scale');
    expect(resExitManual.ready).toBe(true);
    expect(resExitManual.sideA.rows[0]?.qty).toBe(8);
  });
});
