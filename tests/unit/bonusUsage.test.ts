// 文明加成「各工具计入情况」全站对账（合并原 bonusUsage317 / v0300-331 / v0300-332）。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import relicJson from '../../data/game/relic_income.json';
import units from '../../data/game/units.json';
import { CONSTRUCTION_DATA as constructionJson } from '../../src/data/construction';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { armenianContext, ARMENIAN_RESEARCH_IDS } from '../../src/domain/armenianEconomy';
import { CIV_MECHANISMS } from '../../src/domain/buildSimMechanisms';
import { CIV_MECHANISM_KEYS } from '../../src/domain/buildSimMechanismMeta';
import { bonusLevel, bonusTechs, bonusUsage, showEcoSourceTag, usageLevel } from '../../src/domain/bonusUsage';
import { BONUS_SIM_SLICE } from '../../src/data/bonusSimSlice';
import { evalBonusSimSlice } from '../../src/domain/bonusSimEval';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { civBonuses, type CivBonusEnt } from '../../src/domain/civBonus';
import { calculateConstruction, constructionBuildings, DEFAULT_CONSTRUCTION, type ConstructionContext } from '../../src/domain/construction';
import { discountedCost } from '../../src/domain/costDiscount';
import { bonusDiscountCounted } from '../../src/domain/costPolicy';
import { DAT } from '../../src/domain/datEffects';
import { defaultGatherEcoTechIds, gatherModel } from '../../src/domain/realCost';
import { calculateRelicIncome, newRelicIncomeConfig, type RelicIncomeData } from '../../src/domain/relicIncome';
import { simSupport } from '../../src/domain/simSupport';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';

const E = eco as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const CJ = constructionJson as unknown as { civs: Record<string, { team: unknown[]; automatic?: { id: number; commands: { C: number; A: number; D: number }[] }[] }> };
const RELIC = relicJson as unknown as RelicIncomeData;

const ALL_BONUSES = civs.flatMap((c) => civBonuses(c));
const NON_TEAM = ALL_BONUSES.filter((b) => !b.team);
const ECO = NON_TEAM.filter((b) => b.src === 'eco' || b.src === 'text');
const TEAM = ALL_BONUSES.filter((b) => b.team);
const TEAM22 = TEAM.filter((b) => b.src === 'eco');

const byId = (id: string) => ALL_BONUSES.find((b) => b.id === id)!;
const line = (b: CivBonusEnt, tool: string) => bonusUsage(b).filter((l) => l.tool === tool);
const techsOf = (b: CivBonusEnt) => bonusTechs(b).techs;
const runBo = (bo: (typeof buildOrders)[number], civ: string, e: EcoData) =>
  JSON.stringify(simulateBuild(bo, civ, e, ups, { walkTiles: 4 }).steps.map((s) => [s.doneAt, s.stock]));
const runAll = (civ: string, e: EcoData = E) => JSON.stringify(buildOrders.map((bo) => simulateBuild(bo, civ, e, ups, { walkTiles: 4 }).steps.map((s) => [s.doneAt, s.stock])));
const without = (civ: string, techs: number[]): EcoData => ({
  ...E,
  civEco: { ...E.civEco, [civ]: E.civEco[civ]!.filter((r) => !techs.includes((r as { tech?: number }).tech ?? NaN)) },
});
const firstChanged = (b: CivBonusEnt, bos = buildOrders): string | null => {
  const e = without(b.civ, techsOf(b));
  return bos.find((bo) => runBo(bo, b.civ, e) !== runBo(bo, b.civ, E))?.id ?? null;
};

const SIM_CHECKED = ECO.filter((b) => simSupport(b.civ) && techsOf(b).length > 0);
const SNAP_URL = new URL('../../data/fixtures/unit/fixtures/bonusUsage317-sim.json', import.meta.url);
const sha = (...xs: string[]) => createHash('sha256').update(xs.join('\n')).digest('hex');
const inputsHash = () =>
  sha(
    JSON.stringify(E),
    JSON.stringify(buildOrders),
    JSON.stringify(ups),
    ...[
      'buildSim.ts', 'buildSimPhysics.ts', 'farmPhysicsConstants.ts', 'buildSimWorkers.ts', 'buildSimCivRules.ts', 'buildSimCoverage.ts',
      'unhandledRes.ts', 'numericEffects.ts', 'trainingCycle.ts', 'buildSimEffects.ts', 'buildSimMechanisms.ts', 'buildSimMechanismMeta.ts',
      'specialIncome.ts', 'buildSimNotes.ts', 'roundHalfPrice.ts', 'costPolicy.ts', 'buildOrder.ts',
      'weiEconomy.ts', 'bengaliEconomy.ts', 'armenianEconomy.ts', 'georgianEconomy.ts', 'slavicEconomy.ts',
      'khmerEconomy.ts', 'jurchenEconomy.ts', 'chineseEconomy.ts', 'mapucheEconomy.ts', 'gurjaraEconomy.ts',
      'polishEconomy.ts', 'romanEconomy.ts', 'khmerSource.ts', 'khmerPrerequisiteSource.ts', 'civEcoSourceHelpers.ts',
    ].map((f) => readFileSync(fileURLToPath(new URL(`../../src/domain/${f}`, import.meta.url)), 'utf8')),
    readFileSync(fileURLToPath(new URL('../../data/game/construction.json', import.meta.url)), 'utf8'),
    readFileSync(fileURLToPath(new URL('../../src/data/construction.ts', import.meta.url)), 'utf8'),
    readFileSync(fileURLToPath(new URL('../../data/schemas/wei-spawn.json', import.meta.url)), 'utf8'),
  );
type Snap = { inputs: string; firstChanged: Record<string, string | null> };
const UPDATE = !!process.env.UPDATE_BONUS317;
const readSnap = (): Snap => JSON.parse(readFileSync(SNAP_URL, 'utf8')) as Snap;

const UNTRIGGERED = new Set([
  'Berbers-1', 'Bulgarians-2', 'Byzantines-1', 'Goths-0', 'Incas-1',
  'Muisca-4', 'Shu-1', 'Mayans-2', 'Armenians-3', 'Armenians-4',
]);

function staticClosure(rootFiles: readonly string[]): Set<string> {
  const visited = new Set<string>();
  const queue = [...rootFiles];
  while (queue.length) {
    const rel = queue.shift()!;
    if (visited.has(rel)) continue;
    visited.add(rel);
    if (!/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(rel)) continue;
    for (const edge of parseImports(resolve(rel))) {
      if (edge.to && !edge.dynamic && !edge.typeOnly && !visited.has(edge.to)) queue.push(edge.to);
    }
  }
  return visited;
}

let core: Core;
let ctx: ConstructionContext;
beforeAll(async () => {
  core = await loadCore();
  ctx = { core, trees: await loadTrees() };
});

describe('bonusUsage 非团队加成全站对账（#317 / #1497）', () => {
  it('罗马第 1/3 条工具标注与真实计算一致', () => {
    const b0 = byId('Romans-0');
    expect(b0.encoded).toBe(false);
    expect(bonusUsage(b0).map((l) => [l.tool, l.on])).toEqual([['sim', true], ['gather', true], ['construction', true], ['repair', false]]);
    expect([usageLevel(bonusUsage(b0)), simSupport('Romans')]).toEqual(['part', true]);
    const g = gatherModel(4, 'Romans');
    expect(g.applied.map((a) => [a.label, a.techs])).toContainEqual(['村民采集速度 +5%', [887]]);
    expect(g.rate.wood).toBeGreaterThan(gatherModel(4, '', { techIds: defaultGatherEcoTechIds(4, 'Romans') }).rate.wood);
    expect(g.rate.farm).toBeGreaterThan(gatherModel(4, '').rate.farm);
    const r = calculateConstruction(ctx, { ...DEFAULT_CONSTRUCTION, techs: [], civ: 'Romans' });
    const base = calculateConstruction(ctx, { ...DEFAULT_CONSTRUCTION, techs: [], civ: 'Britons' });
    expect(r.errors).toEqual([]);
    expect(r.builderRate! / base.builderRate!).toBeCloseTo(1.05, 6);

    const b2 = byId('Romans-2');
    expect(bonusUsage(b2).map((l) => [l.tool, l.on])).toEqual([['cost', true]]);
    expect(usageLevel(bonusUsage(b2))).toBe('all');
    for (const id of [279, 542]) {
      const u = core.unitById[id]!;
      const d = discountedCost(u, 'Romans', 4);
      expect([d.applied.map((a) => a.idx), d.cost.Gold]).toEqual([[2], u.cost.Gold! / 2]);
    }
  });

  it('分类覆盖面、src=text 计数 6 条、Armenians-1 反事实与来源标签显隐', () => {
    expect([NON_TEAM.length, NON_TEAM.filter((b) => b.src === 'dat').length, ECO.filter((b) => b.src === 'eco').length, ECO.filter((b) => b.src === 'text').length, NON_TEAM.filter((b) => b.src === 'manual').length]).toEqual([225, 76, 120, 29, 0]);
    const countedText = ECO.filter((b) => b.src === 'text' && bonusUsage(b).some((l) => l.on === true)).map((b) => b.id);
    expect(countedText).toEqual(['Armenians-1', 'Celts-0', 'Khmer-0', 'Koreans-0', 'Koreans-3', 'Turks-0']);
    expect(usageLevel(bonusUsage(byId('Armenians-1')))).toBe('all');
    expect(bonusTechs(byId('Armenians-1'))).toEqual({ techs: [...ARMENIAN_RESEARCH_IDS], treeOnly: false });
    const armNoRes = without('Armenians', bonusTechs(byId('Armenians-1')).techs);
    expect([armenianContext(armNoRes).reasons, armenianContext(armNoRes).research]).toEqual([[], []]);
    expect(line(byId('Koreans-0'), 'sim').map((l) => l.on)).toEqual([false]);
    for (const b of ECO) {
      const counted = bonusUsage(b).some((l) => l.on === true);
      expect([b.id, showEcoSourceTag(b)]).toEqual([b.id, !counted]);
      if (!counted) expect([b.id, usageLevel(bonusUsage(b))]).toEqual([b.id, 'none']);
    }
  });

  it.runIf(UPDATE)('（UPDATE_BONUS317=1）重新生成开局模拟快照', () => {
    const snap: Snap = { inputs: inputsHash(), firstChanged: Object.fromEntries(SIM_CHECKED.map((b) => [b.id, firstChanged(b)])) };
    writeFileSync(SNAP_URL, JSON.stringify(snap, null, 2) + '\n');
  }, 300_000);

  it('开局模拟快照指纹一致、现场抽查与全部 src=eco/text 开局对账', () => {
    const snap = readSnap();
    expect(snap.inputs).toBe(inputsHash());
    expect(Object.keys(snap.firstChanged).sort()).toEqual(SIM_CHECKED.map((b) => b.id).sort());
    for (const id of ['Teutons-0', 'Aztecs-0']) {
      const bo = snap.firstChanged[id];
      expect(bo).not.toBeNull();
      expect(firstChanged(byId(id), buildOrders.filter((x) => x.id === bo))).toBe(bo);
    }
    const bad: string[] = [];
    for (const b of ECO) {
      const sim = line(b, 'sim')[0];
      if (!simSupport(b.civ)) {
        if (sim && sim.on !== false) bad.push(b.id);
        continue;
      }
      if (!techsOf(b).length) {
        if (sim && sim.on === null && !sim.note.trimStart().startsWith('无法核实')) bad.push(b.id);
        continue;
      }
      const changed = snap.firstChanged[b.id] !== null;
      if (changed && sim?.on !== true) bad.push(`${b.id}:unmarked`);
      if (!changed && sim?.on === true && !UNTRIGGERED.has(b.id)) bad.push(`${b.id}:unexpected`);
      if (changed && UNTRIGGERED.has(b.id)) bad.push(`${b.id}:stale-untriggered`);
    }
    expect(bad).toEqual([]);
  });

  it('零拥有规则归正（Italians-3 / Huns-0）、8 条混合 src=dat 与全站 225 条对账及分包隔离', () => {
    for (const [id, tool, tech, targetIds] of [
      ['Italians-3', 'cost', 500, [1901, 1903, 1904, 1907, 1911]],
      ['Huns-0', 'sim', 289, [70]],
    ] as const) {
      const b = byId(id);
      expect([b.src, b.encoded, bonusLevel(b), showEcoSourceTag(b)]).toEqual(['eco', false, 'all', false]);
      expect(bonusUsage(b).map((l) => [l.tool, l.on])).toEqual([[tool, true]]);
      expect(b.dat.find((e) => e.tech === tech)?.rulesUnowned).toBe(true);
      expect(b.dat.find((e) => e.tech === tech)?.rules[0]?.t).toEqual([...targetIds]);
    }
    expect([byId('Burgundians-3').src, byId('Burgundians-3').dat.some((e) => e.rulesUnowned)]).toEqual(['dat', false]);
    expect(bonusUsage(byId('Berbers-0')).map((l) => [l.tool, l.on])).toEqual([['sim', true], ['gather', true]]);
    expect(bonusUsage(byId('Spanish-0')).map((l) => [l.tool, l.on])).toEqual([['sim', true], ['construction', true]]);
    for (const id of ['Persians-1', 'Japanese-3', 'Berbers-2', 'Bohemians-3', 'Khitans-2', 'Aztecs-2']) {
      expect(bonusUsage(byId(id)).map((l) => [l.tool, l.on]), id).toEqual([['sim', true]]);
    }
    expect(NON_TEAM.filter((b) => b.src === 'dat' && bonusUsage(b).length === 0)).toHaveLength(61);

    for (const b of NON_TEAM) {
      const idx = b.idx as number;
      expect([b.id, line(b, 'cost').some((l) => l.on === true)]).toEqual([b.id, bonusDiscountCounted(b.civ, idx, core.units)]);
      const text = civs.find((c) => c.en === b.civ)!.bon[idx];
      expect([b.id, line(b, 'gather').some((l) => l.on === true)]).toEqual([b.id, gatherModel(4, b.civ).applied.some((a) => a.source === text)]);
    }
    const datWithEco = NON_TEAM.filter((b) => b.src === 'dat' && simSupport(b.civ) && techsOf(b).length > 0 &&
      (E.civEco[b.civ] ?? []).some((r) => r.source !== 'team' && techsOf(b).includes((r as { tech?: number }).tech ?? NaN)));
    expect(datWithEco.length).toBeGreaterThanOrEqual(6);
    for (const b of datWithEco) {
      if (firstChanged(b) !== null) expect(line(b, 'sim')[0]?.on, b.id).toBe(true);
    }
    const spa = calculateConstruction(ctx, { ...DEFAULT_CONSTRUCTION, techs: [], civ: 'Spanish' });
    const base = calculateConstruction(ctx, { ...DEFAULT_CONSTRUCTION, techs: [], civ: 'Britons' });
    expect(spa.builderRate! / base.builderRate!).toBeCloseTo(1.3, 6);

    const effClosure = staticClosure(['src/domain/effects.ts']);
    for (const forbidden of ['src/data/core.ts', 'data/game/units.json', 'data/game/buildings.json']) {
      expect(effClosure.has(forbidden)).toBe(false);
    }
    for (const file of ['src/domain/civBonus.ts', 'src/features/civs/components/CivDetail.tsx']) {
      const direct = parseImports(resolve(file)).filter((e: { to: string | null; dynamic: boolean; typeOnly: boolean }) => e.to && !e.dynamic && !e.typeOnly).map((e: { to: string }) => e.to);
      for (const forbidden of ['src/data/core.ts', 'data/game/units.json', 'data/game/buildings.json']) expect(direct, file).not.toContain(forbidden);
    }
  }, 60_000);
});

describe('bonusUsage 团队加成（#331）与科技树汇总 23 条（#332）反事实对账', () => {
  function withoutTeam<T>(civ: string, fn: () => T): T {
    const rows = E.civEco[civ]!;
    const saved = rows.slice();
    const savedTeam = CJ.civs[civ]?.team;
    rows.splice(0, rows.length, ...saved.filter((r) => (r as { source?: string }).source !== 'team'));
    if (CJ.civs[civ]) CJ.civs[civ]!.team = [];
    try { return fn(); } finally {
      rows.splice(0, rows.length, ...saved);
      if (CJ.civs[civ]) CJ.civs[civ]!.team = savedTeam!;
    }
  }
  const gatherOut = (civ: string) => JSON.stringify([1, 2, 3, 4].map((age) => gatherModel(age, civ).rate));
  const constOut = (civ: string) =>
    JSON.stringify((constructionBuildings(ctx, { civ, age: 4 }) as { id: number }[]).map((x) => {
      const r = calculateConstruction(ctx, { ...DEFAULT_CONSTRUCTION, civ, age: 4, buildingId: x.id });
      return [x.id, r.single, r.builderRate, r.baseTime];
    }));
  const RELIC_MOD: Record<string, 'aztecs' | 'burgundians'> = { Aztecs: 'aztecs', Burgundians: 'burgundians' };
  const relicChanged = (civ: string) => {
    const mod = RELIC_MOD[civ];
    if (!mod) return false;
    const withoutMod: RelicIncomeData = { ...RELIC, modifiers: { ...RELIC.modifiers, [mod]: { ...RELIC.modifiers[mod], civ: '__removed__' } } };
    const cfg = { ...newRelicIncomeConfig(), civ, count: '3' };
    return JSON.stringify(calculateRelicIncome(cfg, RELIC).resources) !== JSON.stringify(calculateRelicIncome(cfg, withoutMod).resources);
  };
  const teamChanges = (b: CivBonusEnt, tool: string, name = ''): boolean => {
    if (tool === 'relic' || /圣物/.test(name)) return relicChanged(b.civ);
    if (tool === 'sim') return simSupport(b.civ) && runAll(b.civ) !== withoutTeam(b.civ, () => runAll(b.civ));
    if (tool === 'gather') return gatherOut(b.civ) !== withoutTeam(b.civ, () => gatherOut(b.civ));
    if (tool === 'construction') return constOut(b.civ) !== withoutTeam(b.civ, () => constOut(b.civ));
    if (tool === 'cost') return (DAT.costDiscounts?.[b.civ] ?? []).some((d) => (d as { idx: unknown }).idx === 'team');
    if (tool === 'repair') return false;
    throw new Error(`未知工具 ${tool}`);
  };

  it('22 条 eco 团队加成标注与去团队反事实一致，含吴施工与阿兹特克/勃艮第圣物正向对照', () => {
    expect([TEAM.length, TEAM22.length]).toEqual([56, 22]);
    const constTeam = new Set(['Bohemians', 'Britons', 'Bulgarians', 'Celts', 'Goths', 'Huns', 'Lithuanians', 'Malians']);
    for (const b of TEAM22) {
      const lines = bonusUsage(b);
      expect(lines.map((l) => l.tool), b.id).toContain('sim');
      if (constTeam.has(b.civ)) expect(lines.map((l) => l.tool), b.id).toContain('construction');
      for (const l of lines) {
        expect(l.note, `${b.id}:${l.name}`).toMatch(/团队加成|本方|未计入|已计入/);
        expect(l.note, `${b.id}:${l.name}`).not.toMatch(/队友|盟友/);
        expect(l.on, `${b.id}:${l.name}`).toBe(teamChanges(b, l.tool, l.name));
      }
    }
    expect(TEAM22.flatMap((b) => ['sim', 'gather', 'construction', 'cost'].filter((t) => teamChanges(b, t)).map((t) => `${b.id}:${t}`))).toEqual([]);
    for (const bo of buildOrders) {
      expect(withoutTeam('Portuguese', () => simulateBuild(bo, 'Portuguese', E, ups)), bo.id).toEqual(simulateBuild(bo, 'Portuguese', E, ups));
    }
    for (const id of ['Aztecs-team', 'Burgundians-team']) {
      const relic = bonusUsage(byId(id)).find((l) => /圣物/.test(l.name))!;
      expect([relic.on, relicChanged(id.split('-')[0]!)]).toEqual([true, true]);
    }
    const W = CJ.civs.Wu!.automatic!;
    const cfg = { ...DEFAULT_CONSTRUCTION, civ: 'Wu', buildingId: 70, age: 4 };
    const withWu = calculateConstruction(ctx, cfg);
    const saved = W.slice();
    W.splice(0, W.length, ...saved.filter((r) => !r.commands.some((c) => c.C === 101 && c.A === 70)));
    try {
      expect(calculateConstruction(ctx, cfg).single!).toBeGreaterThan(withWu.single!);
    } finally {
      W.splice(0, W.length, ...saved);
    }
  }, 120_000);

  type Fx = { kind: string; techName?: string; tech?: number; target?: string; attr?: string; v?: number; res?: string };
  const free = (...names: string[]) => (e: Fx) => e.kind === 'freeTech' && names.includes(e.techName ?? '');
  const TREE23: Record<string, { en: string; pick: (e: Fx) => boolean }> = {
    'Aztecs-1': { en: 'Villagers carry +3', pick: (e) => e.kind === 'attr' && e.attr === 'carry' && e.target === 'class:4' },
    'Aztecs-2': { en: 'Military Units train +15% faster', pick: (e) => e.kind === 'attr' && e.attr === 'trainTime' },
    'Bohemians-0': { en: 'Mining Camp technologies free', pick: free('Gold Mining', 'Gold Shaft Mining', 'Stone Mining', 'Stone Shaft Mining') },
    'Bulgarians-1': { en: 'Blacksmith and Siege Workshop technologies cost -50% food', pick: (e) => e.kind === 'techCost' && e.res === 'Food' && e.v === 0.5 },
    'Burgundians-0': { en: 'Economic upgrades available one age earlier and cost -40% food', pick: (e) => e.kind === 'techCost' && e.res === 'Food' && Math.abs((e.v ?? 0) - 0.6) < 0.01 },
    'Burgundians-1': { en: 'Stable technologies cost -50%', pick: (e) => e.kind === 'techCost' && e.v === 0.5 },
    'Byzantines-2': { en: 'Town Watch, Town Patrol free', pick: free('Town Watch', 'Town Patrol') },
    'Byzantines-3': { en: 'Advancing to Imperial Age costs -33%', pick: (e) => e.kind === 'techCost' && e.tech === 103 },
    'Dravidians-3': { en: 'Barracks technologies cost -50%', pick: (e) => e.kind === 'techCost' && e.v === 0.5 },
    'Franks-1': { en: 'Mill technologies free', pick: free('Crop rotation', 'Heavy plow', 'Horse collar') },
    'Italians-0': { en: 'Advancing to the next Age costs -15%', pick: (e) => e.kind === 'techCost' && [101, 102, 103].includes(e.tech ?? -1) },
    'Italians-2': { en: 'Dock and University technologies cost -25%', pick: (e) => e.kind === 'techCost' && e.v === 0.75 },
    'Italians-4': { en: 'Fishing Ships cost -15%', pick: (e) => e.kind === 'attr' && e.attr === 'woodCost' && e.target === 'unit:13' },
    'Koreans-0': { en: 'Stone miners work +20% faster', pick: (e) => e.kind === 'attr' && e.attr === 'workRate' && e.target === 'task:stone' },
    'Magyars-2': { en: 'Melee attack upgrades free', pick: free('Forging', 'Iron casting', 'Blast Furnace') },
    'Malay-1': { en: 'Infantry armor upgrades free', pick: free('Scale Mail Armor', 'Chain Mail Armor', 'Plate Mail Armor') },
    'Spanish-0': { en: 'Builders work +30% faster', pick: (e) => e.kind === 'attr' && e.attr === 'workRate' && e.target === 'task:build' },
    'Spanish-2': { en: 'Blacksmith upgrades cost no gold', pick: (e) => e.kind === 'techCost' && e.res === 'Gold' && e.v === 0 },
    'Teutons-4': { en: 'Murder Holes, Herbal Medicine free', pick: free('Murder Holes', 'Herbal Medicine') },
    'Turks-2': { en: 'Chemistry free; Gunpowder technologies costs -50%', pick: (e) => free('Chemistry')(e) || (e.kind === 'techCost' && [64, 376].includes(e.tech ?? -1)) },
    'Vietnamese-1': { en: 'Economic upgrades cost no wood and research +100% faster', pick: (e) => (e.kind === 'techCost' && e.res === 'Wood' && e.v === 0) || (e.kind === 'techTime' && e.v === 0.5) },
    'Vietnamese-3': { en: 'Conscription free', pick: free('Conscription') },
    'Vikings-0': { en: 'Wheelbarrow, Hand Cart free', pick: free('Wheel Barrow', 'Hand Cart') },
  };

  it('23 条科技树汇总加成零「未逐条核对」、与去效果重跑一致（10 已计入 / 13 未计入）', () => {
    const GENERIC = '本条属于科技树汇总效果，未逐条核对是否计入';
    expect(NON_TEAM.filter((b) => bonusUsage(b).some((l) => l.on === null && l.note.includes(GENERIC)))).toEqual([]);
    expect([byId('Burgundians-2').src, bonusUsage(byId('Burgundians-2'))]).toEqual(['text', []]);
    let onCount = 0;
    let offCount = 0;
    for (const [id, spec] of Object.entries(TREE23)) {
      const b = byId(id);
      expect(b.en, id).toBe(spec.en);
      let removed = 0;
      const rows = E.civEco[b.civ]!.map((r) => {
        if ((r as { source?: string }).source !== 'tree') return r;
        return { ...r, effects: (r.effects as Fx[]).filter((e) => !(spec.pick(e) && ++removed)) } as typeof r;
      });
      expect(removed, id).toBeGreaterThan(0);
      const l = line(b, 'sim')[0]!;
      expect(l.on, id).toBe(runAll(b.civ, E) !== runAll(b.civ, { ...E, civEco: { ...E.civEco, [b.civ]: rows } }));
      if (l.on) onCount++;
      else offCount++;
    }
    expect([onCount, offCount]).toEqual([10, 13]);
  }, 120_000);

  it('bonusUsage 与 simSupport 静态闭包隔离 buildSim/relicIncome/buildOrders（issue 2624）', () => {
    const closure = staticClosure(['src/domain/bonusUsage.ts', 'src/domain/simSupport.ts']);
    const usageOnly = staticClosure(['src/domain/bonusUsage.ts']);
    for (const forbidden of [
      'src/domain/buildSim.ts',
      'src/domain/buildSimMechanisms.ts',
      'src/domain/buildSimPhysics.ts',
      'src/data/relicIncome.ts',
      'src/data/buildOrders.ts',
    ]) {
      expect(closure.has(forbidden), forbidden).toBe(false);
    }
    for (const forbidden of ['src/domain/buildSimCoverage.ts', 'src/data/construction.ts', 'src/domain/polishEconomy.ts', 'src/domain/khmerEconomy.ts']) {
      expect(usageOnly.has(forbidden), forbidden).toBe(false);
    }
    expect(BONUS_SIM_SLICE).toEqual(evalBonusSimSlice());
    expect([...CIV_MECHANISM_KEYS]).toEqual(Object.keys(CIV_MECHANISMS));
    expect(bonusUsage(byId('Aztecs-team')).some((l) => l.tool === 'relic' && l.on === true && l.href === '/relic-income')).toBe(true);
    expect(bonusUsage(byId('Burgundians-team')).some((l) => l.tool === 'relic' && l.on === true && l.href === '/relic-income')).toBe(true);
  });
});
