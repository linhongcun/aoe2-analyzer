import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error check-layers is a native Node ESM script without a d.ts declaration.
import { parseImports } from '../../scripts/check-layers.mjs';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildDuelToSimulatorHandoffs } from '../../src/domain/duelToSimulator';
import { resolveDuelSelection } from '../../src/domain/duelSideContract';
import { applicableTrainingTechs } from '../../src/domain/duelTrainingCost';
import { resolveAuditOpponent } from '../../src/domain/simTechAudit';
import { simTechs } from '../../src/domain/simulator';
import { parseSimWorkbenchQuery } from '../../src/domain/simWorkbenchCodec';
import { SIM_CTX as ctx } from './helpers/coreContext';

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

describe('duelToSimulator 纯域映射与零 sim2d 静态闭包守卫（issue 2619）', () => {
  it('静态传递闭包不包含 sim2d、armyResearch、army_research 或 core.ts', () => {
    const closure = collectRuntimeClosure('src/domain/duelToSimulator.ts');
    expect(closure.length).toBeGreaterThan(5);
    const forbidden = closure.filter(
      (f) => /\/sim2d\//.test(f) || /armyResearch|army_research/.test(f) || /\/src\/data\/core\.ts$/.test(f),
    );
    expect(forbidden).toEqual([]);
  });

  it('主/敌非对称过滤：93 弹道学在对手侧保留 2579、过滤 569；531 带游侠 7 科保留 3 项跳过 4 项', () => {
    const tupisBow = CORE.unitById[2579]!;
    const paladin = CORE.unitById[569]!;
    const throwingAxeman = CORE.unitById[531]!;
    const palFull = [39, 67, 68, 75, 80, 81, 82];

    const asym = buildDuelToSimulatorHandoffs({
      ctx,
      unitById: CORE.unitById,
      techById: CORE.techById,
      a: { uid: tupisBow.id, civ: 'Tupi', age: 4, techIds: [93] },
      b: { uid: paladin.id, civ: 'Franks', age: 4, techIds: [...palFull, 93] },
      env: { mode: '1', elevation: 'a' },
    });
    expect(asym.aToB.supported).toBe(true);
    expect(asym.bToA.supported).toBe(true);
    const aToBQuery = parseSimWorkbenchQuery(asym.aToB.href!.split('?')[1]!);
    const bToAQuery = parseSimWorkbenchQuery(asym.bToA.href!.split('?')[1]!);
    expect(aToBQuery.techIds).not.toContain(93);
    expect(asym.aToB.selfSkippedTechIds).toContain(93);
    expect(asym.aToB.oppSkippedTechIds).toContain(93);
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, aToBQuery.oppRaw).status).toBe('ready');
    expect(bToAQuery.oppRaw).toContain('93');
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, bToAQuery.oppRaw).status).toBe('ready');

    const crossRow = buildDuelToSimulatorHandoffs({
      ctx,
      unitById: CORE.unitById,
      techById: CORE.techById,
      a: { uid: throwingAxeman.id, civ: 'Franks', age: 4, techIds: palFull },
      b: { uid: paladin.id, civ: 'Franks', age: 4, techIds: palFull },
      env: { mode: 'mix', isMixed: true, effectiveTerrain: 'chokepoint', effectiveStaggered: 'ab', kiteA: true },
    });
    expect(crossRow.aToB.selfSkippedTechIds.length).toBe(4);
    expect(parseSimWorkbenchQuery(crossRow.aToB.href!.split('?')[1]!).techIds).toEqual([67, 68, 75]);
    expect(crossRow.sharedSummary).toContain('混编多兵种');
    expect(crossRow.sharedSummary).toContain('窄口地形');
    expect(crossRow.sharedSummary).toContain('分散阵型');
    expect(crossRow.sharedSummary).toContain('拉扯');
    expect(crossRow.aOnlyNote).toContain('体检 A 方时：');
  });

  it('全 56 文明代表单位互查零 invalid-techs 且对手圣物未带入明确提示', () => {
    let checked = 0;
    for (const civ of civs) {
      const unit = CORE.units.find((u) => u.civs.includes(civ.en) && u.atks.length > 0 && u.id !== 1260 && u.age <= 4);
      if (!unit) continue;
      const avail = simTechs(ctx, unit, civ.en);
      const costs = applicableTrainingTechs(ctx, unit, civ.en, 4);
      const sel = [...resolveDuelSelection('f', avail, 4, costs, civ.en, unit)];
      const res = buildDuelToSimulatorHandoffs({
        ctx,
        unitById: CORE.unitById,
        techById: CORE.techById,
        a: { uid: unit.id, civ: civ.en, age: 4, techIds: sel },
        b: { uid: 569, civ: 'Lithuanians', age: 4, techIds: [67, 68, 75], relics: 3 },
        env: { mode: 'n' },
      });
      expect(res.aToB.supported, civ.en).toBe(true);
      const oppRaw = parseSimWorkbenchQuery(res.aToB.href!.split('?')[1]!).oppRaw;
      const resolvedOpp = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, oppRaw);
      expect(resolvedOpp.status, `${civ.en}:${unit.id}:${oppRaw}`).toBe('ready');
      expect(res.aToB.oppRelicsDropped).toBe(3);
      expect(res.aOnlyNote).toContain('圣物');
      checked++;
    }
    expect(checked).toBe(56);
  });
});
