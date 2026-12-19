import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { buildArmyCostUsage, formatArmyCostUsageJson } from '../../scripts/army_cost_usage_lib';
import { civs } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { armyResearchChoices, emptyArmyCost, evaluateArmyCost, researchKey } from '../../src/domain/armyCost';
import { civBonuses } from '../../src/domain/civBonus';
import { DAT } from '../../src/domain/datEffects';
import { PRODUCTION_UNLOCK_TECH_IDS, productionUnits } from '../../src/domain/production';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

describe('阵容新增费用生成器归属守卫、单项回退与 CLI 无副作用入口', () => {
  it('命令级 1 对 1 归属、容差/中点歧义、混用 add C=1/-1 与跨时代/异资源联合摘除防掩盖', () => {
    const spanishBonuses = civBonuses(civs.find((c) => c.en === 'Spanish')!);
    const baseIdx68 = ARMY_RESEARCH.civs.Spanish!.mods.findIndex((m) => m.Type === 101 && m.A === 68 && m.B === 3 && m.C === 0 && m.D === 0);
    expect(baseIdx68).toBeGreaterThanOrEqual(0);

    const patch68 = (op: string, v: number, what = '黄金') =>
      spanishBonuses.map((bon) =>
        bon.id !== 'Spanish-2'
          ? bon
          : { ...bon, dat: bon.dat.map((d) => (d.tech >= 0 ? d : { ...d, eco: d.eco.map((e) => (e.tid === 68 && e.what === '黄金' ? { ...e, what, op, v } : e)) })) },
      );

    // 1) 未归属、容差跨桶歧义、中点歧义
    for (const [m0, m1, teamEco, pattern] of [
      [{ Type: 101, A: 68, B: 3, C: 2, D: 0.5 }, { Type: 101, A: 68, B: 3, C: 0, D: 0 }, { tech: 'Iron Casting', tid: 68, what: '黄金', op: 'set', v: 0 }, /Spanish.*未归属.*68/u],
      [{ Type: 101, A: 68, B: 3, C: 2, D: 0.5 }, { Type: 101, A: 68, B: 3, C: 2, D: 0.500008 }, { tech: 'Iron Casting', tid: 68, what: '黄金', op: 'mul', v: 0.500008 }, /容差内同时|来源无法唯一确定/u],
      [{ Type: 101, A: 68, B: 3, C: 2, D: 0.500007 }, { Type: 101, A: 68, B: 3, C: 2, D: 0.500015 }, { tech: 'Iron Casting', tid: 68, what: '黄金', op: 'mul', v: 0.500015 }, /同时匹配多个来源|来源无法唯一确定/u],
    ] as const) {
      const data = structuredClone(ARMY_RESEARCH);
      data.civs.Spanish!.mods[baseIdx68] = { ...m0 };
      data.civs.Spanish!.mods.push({ ...m1 });
      expect(() => buildArmyCostUsage(ctx, data, { civList: ['Spanish'], bonusesByCiv: { Spanish: patch68('mul', 0.5) }, teamEcoByCiv: { Spanish: [...(DAT.civs.Spanish?.team.eco ?? []), teamEco] } })).toThrow(pattern);
    }

    // 2) 同来源混用 add (C=1 / C=-1) 合法通过；缺项/多余命令 fail-closed
    const mixedAdd = structuredClone(ARMY_RESEARCH);
    mixedAdd.civs.Spanish!.mods[baseIdx68] = { Type: 101, A: 68, B: 3, C: 1, D: -60 };
    mixedAdd.civs.Spanish!.mods.push({ Type: 101, A: 68, B: 3, C: -1, D: -59.999992 });
    const mixedBon = spanishBonuses.map((bon) =>
      bon.id !== 'Spanish-2'
        ? bon
        : {
            ...bon,
            dat: bon.dat.map((d) =>
              d.tech >= 0 || !d.eco.some((e) => e.tid === 68 && e.what === '黄金')
                ? d
                : { ...d, eco: [...d.eco.map((e) => (e.tid === 68 && e.what === '黄金' ? { ...e, op: 'add', v: -60 } : e)), { tech: 'Iron Casting', tid: 68, what: '黄金', op: 'add', v: -59.999985 }] },
            ),
          },
    );
    expect(buildArmyCostUsage(ctx, mixedAdd, { civList: ['Spanish'], bonusesByCiv: { Spanish: mixedBon } }).bonuses['Spanish-2']?.tids).toContain(68);

    const missing = structuredClone(ARMY_RESEARCH);
    missing.civs.Spanish!.mods = missing.civs.Spanish!.mods.filter((_, i) => i !== baseIdx68);
    expect(() => buildArmyCostUsage(ctx, missing, { civList: ['Spanish'] })).toThrow(/缺少匹配/u);
    const extra = structuredClone(ARMY_RESEARCH);
    extra.civs.Spanish!.mods.push({ Type: 101, A: 68, B: 0, C: 2, D: 0.5 });
    expect(() => buildArmyCostUsage(ctx, extra, { civList: ['Spanish'] })).toThrow(/未归属/u);

    // 3) 跨时代与异资源加价掩盖团队折价反例
    const teamHalf68 = [...(DAT.civs.Spanish?.team.eco ?? []), { tech: 'Iron Casting', tid: 68, what: '黄金', op: 'mul', v: 0.5 }];
    const crossAge = structuredClone(ARMY_RESEARCH);
    crossAge.civs.Spanish!.mods[baseIdx68] = { Type: 101, A: 68, B: 3, C: 2, D: 0.5 };
    crossAge.nodes['99901'] = { name: 'Synthetic Imp', civ: crossAge.civs.Spanish!.id, location: 0, cost: [], time: 0, requires: [103], count: 1, mods: [{ Type: 101, A: 68, B: 3, C: 2, D: 0.5 }], upgrades: [], combatUnits: [], enables: [] };
    const crossAgeBon = spanishBonuses.map((bon) =>
      bon.id !== 'Spanish-2'
        ? bon
        : {
            ...bon,
            dat: [
              ...bon.dat.map((d) => (d.tech >= 0 ? d : { ...d, eco: d.eco.filter((e) => !(e.tid === 68 && e.what === '黄金')) })),
              { tech: 99901, name: 'Synthetic Imp', age: 4, req: [], combat: false, rules: [], eco: [{ tech: 'Iron Casting', tid: 68, what: '黄金', op: 'mul', v: 0.5 }], idx: 2, linked: 'auto' as const },
            ],
          },
    );
    expect(() => buildArmyCostUsage(ctx, crossAge, { civList: ['Spanish'], bonusesByCiv: { Spanish: crossAgeBon }, teamEcoByCiv: { Spanish: teamHalf68 } })).toThrow(/Spanish.*3\|full\|68/u);

    const crossRes = structuredClone(ARMY_RESEARCH);
    crossRes.civs.Spanish!.mods[baseIdx68] = { Type: 101, A: 68, B: 0, C: 1, D: -70 };
    crossRes.civs.Spanish!.mods.push({ Type: 101, A: 68, B: 3, C: 2, D: 0.5 });
    crossRes.nodes['99902'] = { name: 'Food Surcharge', civ: crossRes.civs.Spanish!.id, location: 0, cost: [], time: 0, requires: [], count: 0, mods: [{ Type: 101, A: 68, B: 0, C: 1, D: 20 }], upgrades: [], combatUnits: [], enables: [] };
    expect(() => buildArmyCostUsage(ctx, crossRes, { civList: ['Spanish'], bonusesByCiv: { Spanish: patch68('add', -70, '食物') }, teamEcoByCiv: { Spanish: teamHalf68 } })).toThrow(/残余折价.*68/u);
  });

  it('波希米亚 t:45 单项回退捕获与独立符号链接 CLI 守卫', async () => {
    const syn = structuredClone(ARMY_RESEARCH);
    syn.civs.Bohemians!.mods.push({ Type: 101, A: 45, B: 3, C: 2, D: 0.5 });
    const rows4 = productionUnits(ctx, { civ: 'Bohemians', age: 4, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' }));
    const base4 = { ...emptyArmyCost('Bohemians', '4'), rows: rows4 };
    const choices4 = armyResearchChoices(ctx, base4, false, syn);
    expect(evaluateArmyCost(ctx, { ...base4, targets: choices4.map(researchKey) }, syn).ledger.find((e) => e.id === 45)).toMatchObject({ status: 'invalid', problem: 'price' });
    const base45 = Object.fromEntries(ARMY_RESEARCH.nodes['45']!.cost.filter(([, , en]) => en).map(([r, v]) => [r, v]));
    expect(evaluateArmyCost(ctx, { ...base4, targets: ['t:45'] }, syn).ledger.find((e) => e.id === 45)).toMatchObject({ status: 'planned', cost: { Food: base45[0], Gold: base45[3]! * 0.5 } });

    const bohBon = civBonuses(civs.find((c) => c.en === 'Bohemians')!).map((bon) =>
      bon.id !== 'Bohemians-0'
        ? bon
        : { ...bon, dat: [...bon.dat, { tech: -1, name: 'Faith Disc', age: 1, req: [], combat: false, rules: [], eco: [{ tech: 'Faith', tid: 45, what: '黄金', op: 'mul', v: 0.5 }], idx: 0, linked: 'auto' as const }] },
    );
    expect(buildArmyCostUsage(ctx, syn, { civList: ['Bohemians'], bonusesByCiv: { Bohemians: bohBon } }).bonuses['Bohemians-0']).toEqual({ tids: [45], allFree: false, ecoOnlyUnits: [] });

    // CLI 隔离测试
    const execFileAsync = promisify(execFile);
    const viteNodeBin = resolve('node_modules/.bin/vite-node');
    const tempDir = mkdtempSync(join(tmpdir(), 'army-cost-usage-'));
    const runBuild = (...args: string[]) => execFileAsync(viteNodeBin, ['scripts/army_cost_usage_build.ts', ...args], { cwd: tempDir });
    try {
      for (const sub of ['scripts', 'data/game', 'data/game-other', 'node_modules']) mkdirSync(join(tempDir, sub), { recursive: true });
      cpSync(resolve('scripts/army_cost_usage_build.ts'), join(tempDir, 'scripts/army_cost_usage_build.ts'));
      cpSync(resolve('scripts/army_cost_usage_lib.ts'), join(tempDir, 'scripts/army_cost_usage_lib.ts'));
      symlinkSync(resolve('scripts/lib'), join(tempDir, 'scripts/lib'));
      for (const rel of ['src', 'data/sources', 'data/patch-notes', 'package.json', 'tsconfig.json', 'vite.config.ts']) symlinkSync(resolve(rel), join(tempDir, rel));
      for (const e of readdirSync(resolve('node_modules'))) if (!e.startsWith('.vite')) symlinkSync(resolve('node_modules', e), join(tempDir, 'node_modules', e));
      for (const n of readdirSync(resolve('data/game'))) if (n !== 'army_cost_usage.json') symlinkSync(resolve('data/game', n), join(tempDir, 'data/game', n));

      const target = join(tempDir, 'data/game/army_cost_usage.json');
      const unexpectedOut = join(tempDir, 'unexpected.json');
      const subsetOut = join(tempDir, 'spanish.json');
      const zeroStack = join(tempDir, 'zero-stack.cjs');
      writeFileSync(zeroStack, 'Error.stackTraceLimit = 0;\n');
      writeFileSync(join(tempDir, 'import-lib.ts'), "Error.prepareStackTrace = () => 'ViteNodeRunner.executeFile';\nconst m = await import('./scripts/army_cost_usage_lib');\nconsole.log(typeof m.buildArmyCostUsage);\n");

      await Promise.all([
        expect(execFileAsync(viteNodeBin, ['scripts/army_cost_usage_build.ts', '--check', '--out', target], { cwd: tempDir, env: { ...process.env, NODE_OPTIONS: `--require ${zeroStack}` } })).rejects.toThrow(),
        expect(runBuild('--civ', 'Spanish')).rejects.toThrow(/--out/),
        expect(runBuild('--civ', 'Spanish', '--out', target)).rejects.toThrow(/--out/),
        execFileAsync(viteNodeBin, ['import-lib.ts', '--out', unexpectedOut], { cwd: tempDir }).then(({ stdout }) => expect(stdout.trim()).toBe('function')),
        runBuild('--civ', 'Spanish', '--out', subsetOut),
      ]);
      expect([existsSync(unexpectedOut), existsSync(target)]).toEqual([false, false]);
      await runBuild('--civ', 'Spanish', '--check', '--out', subsetOut);
      const builtSpa = buildArmyCostUsage(ctx, ARMY_RESEARCH, { civList: ['Spanish'] });
      expect(readFileSync(subsetOut, 'utf8')).toBe(formatArmyCostUsageJson(builtSpa));
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 30_000);
});
