import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error check-layers is a native Node ESM script without a d.ts declaration.
import { parseImports } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import { evaluateArmyCost } from '../../src/domain/armyCost';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import {
  buildArmyCostDuelHandoff,
  buildTrainTotalDuelHandoff,
  classifyProductionDuelUnitExclusion,
  mixedDataVersion,
} from '../../src/domain/productionToDuel';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';
import { SIM_CTX as ctx } from './helpers/coreContext';

const DATA_VER = mixedDataVersion(DATA_SOURCES);
const prodCtx = { core: CORE, trees: ctx.trees };

function resolveLocalImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

function collectRuntimeClosure(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [resolve(entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    const imports: { spec: string; dynamic?: boolean; typeOnly?: boolean }[] = parseImports(file, src);
    for (const imp of imports) {
      if (imp.dynamic || imp.typeOnly) continue;
      const target = resolveLocalImport(file, imp.spec);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].map((p) => p.replaceAll('\\', '/'));
}

describe('productionToDuel 纯域映射、双用途科技与零 sim2d/armyResearch 闭包（issue 2619）', () => {
  it('静态传递闭包不包含 sim2d、armyResearch、army_research 或 core.ts', () => {
    const closure = collectRuntimeClosure('src/domain/productionToDuel.ts');
    expect(closure.length).toBeGreaterThan(5);
    const forbidden = closure.filter(
      (f) => /\/sim2d\//.test(f) || /armyResearch|army_research/.test(f) || /\/src\/data\/core\.ts$/.test(f),
    );
    expect(forbidden).toEqual([]);
  });

  it('全 248 单位精确分区：1 免费召唤 + 7 无攻 + 5 自爆 + 1 村民 + 234 可参战', () => {
    let free = 0;
    let excludedVillager = 0;
    let noAtk = 0;
    let suicide = 0;
    let valid = 0;
    for (const u of CORE.units) {
      const reason = classifyProductionDuelUnitExclusion(u);
      if (!reason) valid++;
      else if (reason.includes('免费召唤')) free++;
      else if (reason.includes('生产带兵范围')) excludedVillager++;
      else if (reason.includes('没有普通攻击')) noAtk++;
      else suicide++;
    }
    expect([free, excludedVillager, noAtk, suicide, valid]).toEqual([1, 1, 7, 5, 234]);
  });

  it('train-total：2579 成对奇数交付、重复行合并、三项超限同时阻断、121..200 快速解析提示', () => {
    const tupiPair = evaluateTrainTotal(prodCtx, { civ: 'Tupi', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2579, qty: '3' }, { unit: 2579, qty: '2' }] });
    const hPair = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Tupi', age: 4, selectedTechIds: [], lines: tupiPair.lines, dataVersion: DATA_VER,
    });
    expect(hPair.enabled).toBe(true);
    expect(hPair.rows).toEqual([expect.objectContaining({ unitId: 2579, qty: 6, mergedLines: 2, pairAdjusted: true })]);
    const decoded = decodeMixedDuel(new URLSearchParams(hPair.href!.split('?')[1]!));
    expect([decoded.bPending, decoded.input.rule, decoded.input.data, decoded.input.a.rows]).toEqual([true, MIXED_RULE, DATA_VER, [{ uid: '2579', qty: '6' }]]);

    // 4 种 + 单行 202 + 合计 205 同时报 3 条
    const overLines = [
      { unit: CORE.unitById[569]!, status: 'ok' as const, qtyValue: 202, deliveredQty: 202, trainCount: 1 },
      { unit: CORE.unitById[359]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
      { unit: CORE.unitById[38]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
      { unit: CORE.unitById[4]!, status: 'ok' as const, qtyValue: 1, deliveredQty: 1, trainCount: 1 },
    ];
    const hOver = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [], lines: overLines, dataVersion: DATA_VER,
    });
    expect(hOver.enabled).toBe(false);
    expect(hOver.href).toBeNull();
    expect(hOver.errors).toHaveLength(3);

    const hFast = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [],
      lines: [{ unit: CORE.unitById[569]!, status: 'ok', qtyValue: 150, deliveredQty: 150, trainCount: 1 }],
      dataVersion: DATA_VER,
    });
    expect(hFast.enabled).toBe(true);
    expect(hFast.fastAnalyticHint).toBe(true);
  });

  it('army-cost P1-1：保留双用途战斗研究（47/52/464/924/75），剥离纯形态与纯解锁并区分空科技态', () => {
    const runArmy = (civ: string, unitIds: number[], done: string[], targets: string[]) => {
      const evaluated = evaluateArmyCost(prodCtx, {
        civ, age: '4', done, targets,
        rows: unitIds.map((unit) => ({ unit, qty: '10' })),
      });
      return buildArmyCostDuelHandoff({
        ctx, unitById: CORE.unitById, techById: CORE.techById,
        civ, age: 4, lines: evaluated.training.lines, ledger: evaluated.ledger, dataVersion: DATA_VER,
      });
    };

    // 正例（planned & done）：1800+47、492+47、1948+52、1103+464、1803+924、569+75
    expect(runArmy('Armenians', [1800], [], ['t:47']).techIds).toContain(47);
    expect(runArmy('Armenians', [1800], ['t:47'], []).techIds).toContain(47);
    expect(runArmy('Britons', [492], [], ['t:47']).techIds).toContain(47);
    expect(runArmy('Chinese', [1948], [], ['t:52']).techIds).toContain(52);
    expect(runArmy('Byzantines', [1103], [], ['t:464']).techIds).toContain(464);
    expect(runArmy('Georgians', [1803], [], ['t:924']).techIds).toContain(924);
    expect(runArmy('Franks', [569], [], ['t:75']).techIds).toEqual(expect.arrayContaining([67, 68, 75]));

    // 负例：纯形态（569 265/209）与纯解锁（5+47、759+16、886+483）
    const frBare = runArmy('Franks', [569], ['t:265', 't:209'], []);
    expect([frBare.techIds, frBare.emptyTechState]).toEqual([[], 'unselected']);
    expect(runArmy('Turks', [5], ['t:47'], []).techIds).toEqual([]);
    expect(runArmy('Goths', [759], ['t:16'], []).techIds).toEqual([]);
    expect(runArmy('Huns', [886], ['t:483'], []).techIds).toEqual([]);

    // 共编：5+4 同编保留 47（对弓兵有效）
    expect(runArmy('Britons', [5, 4], [], ['t:47']).techIds).toContain(47);

    // 所选战斗科技均不适用 → filtered-empty
    const frMismatch = runArmy('Franks', [569], ['t:199'], []);
    expect([frMismatch.techIds, frMismatch.emptyTechState]).toEqual([[], 'filtered-empty']);

    // 空数量行点名具体兵种；禁用条（201 / 仅僧侣）均包含研究与升级费边界说明（issue 2619 P2-4）
    const hPending = buildTrainTotalDuelHandoff({
      ctx, units: CORE.units, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4, selectedTechIds: [],
      lines: [
        { unit: CORE.unitById[569]!, status: 'ok', qtyValue: 13, deliveredQty: 13, trainCount: 1 },
        { unit: CORE.unitById[359]!, status: 'pending', qtyValue: null, deliveredQty: null, trainCount: 1 },
      ],
      dataVersion: DATA_VER,
    });
    expect(hPending.warnings.some((w) => w.includes('长戟兵'))).toBe(true);

    const hOver201 = buildArmyCostDuelHandoff({
      ctx, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4,
      lines: [{ unit: CORE.unitById[569]!, status: 'ok', qtyValue: 201, deliveredQty: 201, trainCount: 1 }],
      ledger: [], dataVersion: DATA_VER,
    });
    expect(hOver201.enabled).toBe(false);
    expect(hOver201.notes).toContain('一次性研究与升级费不折算为兵力。');

    const hMonkOnly = buildArmyCostDuelHandoff({
      ctx, unitById: CORE.unitById, techById: CORE.techById,
      civ: 'Franks', age: 4,
      lines: [{ unit: CORE.unitById[125]!, status: 'ok', qtyValue: 5, deliveredQty: 5, trainCount: 1 }],
      ledger: [], dataVersion: DATA_VER,
    });
    expect(hMonkOnly.enabled).toBe(false);
    expect(hMonkOnly.notes).toContain('一次性研究与升级费不折算为兵力。');
  });
});
