import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ecoJson from '../../data/game/eco.json';
import unitsJson from '../../data/game/units.json';
// @ts-expect-error 纯 JS 构建插件脚本，无类型声明
import { dataSlicesPlugin, stripEffectsAuditFields } from '../../scripts/vite-data-slices.mjs';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { resolveCivBuildingPop } from '../../src/domain/buildSimMechanisms';
import { DAT } from '../../src/domain/datEffects';
import { collectDuelUnmodeled } from '../../src/domain/duelUnmodeled';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { resolveAuditOpponent } from '../../src/domain/simTechAudit';
import { DuelUnmodeledNotes } from '../../src/features/duel/components/DuelUnmodeledNotes';
import { computeDuelRiskAnchor } from '../../src/features/duel/components/DuelMechanicsBox';
import { buildBreakEvenSnapshot } from '../../src/features/duel/logic/breakEven2dView';
import { buildDuelMechLedgerModel } from '../../src/features/duel/logic/duelMechLedgerView';
import { buildModeledMechanismView } from '../../src/features/duel/logic/duelModeledCopy';
import { collectDuelUnmodeledWithCivGuidance } from '../../src/features/duel/logic/duelModeledStatusCopy';
import { selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { byId, mustOk, mustRes } from './helpers/sim2dFixtures';

const ECO = ecoJson as unknown as EcoData;
const UPS = Object.fromEntries(
  (unitsJson as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up]),
) as UpgradeData;
const hybridBo = buildOrders.find((b) => b.id === 'hybrid-fish-18')!;

function run1v1(aUid: number, aCiv: string, bUid: number, bCiv: string) {
  const resA = mustRes({ uid: aUid, civ: aCiv, age: 4, techs: 'f' });
  const resB = mustRes({ uid: bUid, civ: bCiv, age: 4, techs: 'f' });
  const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: resA, count: 1 }], [{ resolved: resB, count: 1 }]);
  const ok = mustOk(
    runSim2d({
      a: bundle.a,
      b: bundle.b,
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bundle.enabledHookIds },
    }),
  );
  const entries = [
    { side: 'a' as const, badge: 'A', unit: resA.u, civ: resA.civ, age: 4, selectedTechs: selectedTechsOf(resA), rowIndex: 0, count: 1 },
    { side: 'b' as const, badge: 'B', unit: resB.u, civ: resB.civ, age: 4, selectedTechs: selectedTechsOf(resB), rowIndex: 0, count: 1 },
  ];
  const ledger = buildDuelMechLedgerModel({
    entries,
    engineKind: 'sim2d',
    activeSim2dMechs: bundle.activeMechs,
    specialTelemetry: ok.summary.specialTelemetry,
    simSummary: ok.summary,
  });
  return { resA, resB, bundle, ok, entries, ledger };
}

function makeDockTrainBo(unitId: number, targetAge: 1 | 2 | 3 | 4, count: number): BuildOrder {
  const steps: BuildOrder['steps'] = [
    {
      vils: 3,
      actions: [
        { type: 'gather', task: 'build', count: 3 },
        { type: 'build', building: 45 },
        { type: 'build', building: 70, count: 2 },
        { type: 'build', building: 68 },
        { type: 'build', building: 562 },
      ],
    },
  ];
  if (targetAge >= 2) {
    steps.push({ vils: 3, actions: [{ type: 'ageUp', age: 2 }] });
    steps.push({ vils: 3, phase: 'feudal', actions: [] });
  }
  if (targetAge >= 3) {
    steps.push({ vils: 3, actions: [{ type: 'build', building: 103 }, { type: 'build', building: 84 }, { type: 'ageUp', age: 3 }] });
    steps.push({ vils: 3, phase: 'castle', actions: [] });
  }
  if (targetAge >= 4) {
    steps.push({ vils: 3, actions: [{ type: 'build', building: 82 }, { type: 'ageUp', age: 4 }] });
    steps.push({ vils: 3, phase: 'imperial', actions: [] });
  }
  steps.push({ vils: 3, actions: [{ type: 'train', unit: unitId, count }] });
  return {
    id: `dock-rate-${unitId}-a${targetAge}-c${count}`,
    name: { zh: '船坞工效合成测试', en: 'Dock rate synthetic' },
    style: 'other',
    civs: [],
    map: 'synthetic',
    difficulty: 'beginner',
    target: { age: targetAge === 1 ? 2 : targetAge, vils: 3, time: '0:00' },
    summary: 'synthetic',
    sources: [],
    license: 'MIT',
    review: { status: 'reviewed', by: 'test', date: '2027-01-01', notes: 'synthetic' },
    steps,
  };
}

function measureShipCycle(civ: string, unitId: number, targetAge: 1 | 2 | 3 | 4): number {
  const freeEco: EcoData = structuredClone(ECO);
  for (const id of ['13', '539']) freeEco.units[id]!.cost = {};
  for (const id of ['45', '70', '68', '562', '103', '84', '82']) freeEco.buildings[id]!.cost = {};
  for (const id of ['101', '102', '103']) {
    freeEco.techs[id]!.cost = {};
    freeEco.techs[id]!.researchTime = 1;
  }
  const t1 = simulateBuild(makeDockTrainBo(unitId, targetAge, 1), civ, freeEco, UPS, { autoHouses: true });
  const t2 = simulateBuild(makeDockTrainBo(unitId, targetAge, 2), civ, freeEco, UPS, { autoHouses: true });
  return Number((t2.steps.at(-1)!.doneAt - t1.steps.at(-1)!.doneAt).toFixed(1));
}

function listSrcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSrcFiles(full));
    else if (/\.(?:ts|tsx|js|mjs)$/u.test(entry.name)) out.push(full);
  }
  return out;
}

describe('文明级炮舰追踪提速、船坞跨时代工效与团队船坞人口', () => {
  it('西班牙炮舰 420/691 在 DAT、PK 选侧、simTechAudit 与 2D 配置中保持单源一致且零硬编码', () => {
    expect(DAT.civProjectileGuidance).toEqual({ Spanish: { '420': 3.5, '691': 3.5 } });
    expect(Object.keys(DAT.projectileGuidance ?? {})).toEqual(['Arquebus']);

    for (const uid of [420, 691] as const) {
      const baseSpd = byId[uid]!.projectileSpeed!;
      for (const techs of ['f' as const, [] as number[]]) {
        const res = mustRes({ uid, civ: 'Spanish', age: 4, techs });
        expect(res.F.contact?.projectileSpeed).toBeCloseTo(baseSpd + 3.5, 6);
        expect(res.F.contact?.projectileGuidance).toBe(true);
        const opp = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, `${uid}.Spanish.4.${techs === 'f' ? 'f' : ''}`);
        expect(opp.status).toBe('ready');
        if (opp.status === 'ready') {
          expect(opp.fighter.contact?.projectileSpeed).toBeCloseTo(baseSpd + 3.5, 6);
          expect(opp.fighter.contact?.projectileGuidance).toBe(true);
        }
      }
      const orig = DAT.civProjectileGuidance;
      try {
        DAT.civProjectileGuidance = {};
        const stripped = mustRes({ uid, civ: 'Spanish', age: 4, techs: [] });
        expect(stripped.F.contact?.projectileSpeed).toBeCloseTo(baseSpd, 6);
        expect(stripped.F.contact?.projectileGuidance).toBe(false);
        const oppStripped = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, `${uid}.Spanish.4.`);
        expect(oppStripped.status).toBe('ready');
        if (oppStripped.status === 'ready') {
          expect(oppStripped.fighter.contact?.projectileSpeed).toBeCloseTo(baseSpd, 6);
          expect(oppStripped.fighter.contact?.projectileGuidance).toBe(false);
        }
      } finally {
        DAT.civProjectileGuidance = orig;
      }
    }
  });

  it('seed=42 四组 2D 炮舰对局胜负、账本芯片、正文、零发射与静态回落全部对齐', () => {
    const es691Tk = run1v1(691, 'Spanish', 691, 'Turks');
    expect([es691Tk.ok.summary.winner, es691Tk.ok.summary.duration, es691Tk.ok.summary.a.total.alive, es691Tk.ok.summary.b.total.alive]).toEqual(['a', 29.8, 1, 0]);
    expect([es691Tk.ok.summary.a.total.hp, es691Tk.ok.summary.b.total.hp]).toEqual([30, 0]);
    expect([es691Tk.ok.summary.a.rows[0]!.shotsFired, es691Tk.ok.summary.a.rows[0]!.shotsHit, es691Tk.ok.summary.b.rows[0]!.shotsFired, es691Tk.ok.summary.b.rows[0]!.shotsHit]).toEqual([4, 4, 3, 2]);
    expect(es691Tk.bundle.activeMechs.has('projectile-guidance')).toBe(true);
    expect(es691Tk.ledger.chipsA.map((c) => c.label)).toContain('弹丸追踪与提速 · 发射 4 发 · 命中 4 发');
    expect(es691Tk.ledger.tableRows[0]!.unitTitle).toBe('西班牙 · 精锐炮舰');
    expect(es691Tk.ledger.tableRows[0]!.mechLabel).toBe('弹丸追踪与提速');
    expect(es691Tk.ledger.tableRows[0]!.detail).toBe(
      '已实算弹道对移动目标的追踪提前量，并将弹丸飞行速度由 3.5 格/秒提升至 7.0 格/秒（+3.5 格/秒）；本行本场共发射 4 发，命中 4 发。',
    );

    const es691Pt = run1v1(691, 'Spanish', 691, 'Portuguese');
    expect([es691Pt.ok.summary.winner, es691Pt.ok.summary.duration, es691Pt.ok.summary.a.total.hp, es691Pt.ok.summary.b.total.hp]).toEqual(['a', 29.0, 30, 0]);
    expect([es691Pt.ok.summary.a.rows[0]!.shotsFired, es691Pt.ok.summary.a.rows[0]!.shotsHit, es691Pt.ok.summary.b.rows[0]!.shotsFired, es691Pt.ok.summary.b.rows[0]!.shotsHit]).toEqual([4, 4, 3, 2]);
    expect(es691Pt.ledger.chipsA.map((c) => c.label)).toContain('弹丸追踪与提速 · 发射 4 发 · 命中 4 发');
    expect(es691Pt.ledger.chipsB.map((c) => c.label)).toContain('弹丸追踪与提速 · 火绳枪 · 发射 3 发 · 命中 2 发');
    expect(es691Pt.ledger.tableRows.map((r) => r.side)).toEqual(['a', 'b']);

    const es420Pt = run1v1(420, 'Spanish', 420, 'Portuguese');
    expect([es420Pt.ok.summary.winner, es420Pt.ok.summary.duration, es420Pt.ok.summary.a.total.hp, es420Pt.ok.summary.b.total.hp]).toEqual(['a', 20.2, 70, 0]);
    expect([es420Pt.ok.summary.a.rows[0]!.shotsFired, es420Pt.ok.summary.a.rows[0]!.shotsHit, es420Pt.ok.summary.b.rows[0]!.shotsFired, es420Pt.ok.summary.b.rows[0]!.shotsHit]).toEqual([3, 3, 2, 1]);
    expect(es420Pt.ledger.chipsA.map((c) => c.label)).toContain('弹丸追踪与提速 · 发射 3 发 · 命中 3 发');
    expect(es420Pt.ledger.tableRows.map((r) => r.side)).toEqual(['a', 'b']);

    const es420Tk = run1v1(420, 'Spanish', 420, 'Turks');
    expect([es420Tk.ok.summary.winner, es420Tk.ok.summary.duration, es420Tk.ok.summary.a.total.hp, es420Tk.ok.summary.b.total.hp]).toEqual(['a', 24.4, 20, 0]);
    expect([es420Tk.ok.summary.a.rows[0]!.shotsFired, es420Tk.ok.summary.a.rows[0]!.shotsHit, es420Tk.ok.summary.b.rows[0]!.shotsFired, es420Tk.ok.summary.b.rows[0]!.shotsHit]).toEqual([3, 3, 3, 2]);
    expect(es420Tk.bundle.activeMechs.has('projectile-guidance')).toBe(true);

    // 葡萄牙对土耳其非西班牙零回归
    for (const uid of [420, 691] as const) {
      const pt = mustRes({ uid, civ: 'Portuguese', age: 4, techs: 'f' });
      expect(pt.F.contact?.projectileSpeed).toBeCloseTo(4.0, 6);
    }

    // 包装收集器去重、保序、不修改原返回值并保留附加字段
    const baseInput = [
      { ...es691Tk.entries[0]!, fighter: es691Tk.resA.F },
      { ...es691Tk.entries[0]!, rowIndex: 99 },
      es691Pt.entries[1]!,
    ];
    const rawBase = collectDuelUnmodeled(baseInput, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
    const rawSnap = JSON.stringify(rawBase);
    const wrapped = collectDuelUnmodeledWithCivGuidance(baseInput, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
    expect(JSON.stringify(rawBase)).toBe(rawSnap);
    expect(wrapped.map((x) => `${x.side}:${x.unit.id}`)).toEqual(['a:691', 'b:691']);
    expect(wrapped[0]!.rowIndex).toBe(0);
    expect(wrapped[0]!.count).toBe(1);
    expect(wrapped[0]!.fighter).toBe(es691Tk.resA.F);
    expect(wrapped[0]!.mechanisms.filter((m) => m.kind === 'projectile-guidance')).toHaveLength(1);
    const withSplash = collectDuelUnmodeledWithCivGuidance(es691Tk.entries);
    expect(withSplash[0]!.mechanisms.map((m) => m.kind)).toEqual(['splash', 'projectile-guidance']);

    // 零发射文案
    const baseSum = es691Tk.ok.summary;
    const zeroSummary = {
      ...baseSum,
      a: {
        ...baseSum.a,
        rows: baseSum.a.rows.map((r, idx) => (idx === 0 ? { ...r, shotsFired: 0, shotsHit: 0 } : r)),
      },
    };
    const itemA = wrapped[0]!;
    const zeroView = buildModeledMechanismView(
      itemA,
      itemA.mechanisms[0]!,
      es691Tk.entries,
      es691Tk.ok.summary.specialTelemetry!.a.rows[0],
      { simSummary: zeroSummary },
    );
    expect(zeroView.active).toBe(false);
    expect(zeroView.pillLabel).toBe('弹丸追踪与提速 · 未触发');
    expect(zeroView.detail).toBe(
      '已启用弹道追踪提前量并将弹丸飞行速度由 3.5 格/秒提升至 7.0 格/秒（+3.5 格/秒）；本行本场尚未发射弹丸即阵亡，发射 0 发（命中 0 发）。',
    );

    // 静态回落组件文案与风险锚点、盈亏平衡机制名
    const html = renderToStaticMarkup(
      createElement(DuelUnmodeledNotes, {
        entries: es691Tk.entries,
        vgSides: [],
      }),
    );
    expect(html).toContain('仅 2D 实算');
    expect(html).toContain('弹丸追踪与提速');
    expect(html).toContain('（文明加成）');
    expect(computeDuelRiskAnchor({ entries: es691Tk.entries })).toBeTruthy();

    const beSnap = buildBreakEvenSnapshot({
      ctx,
      sideA: es691Tk.resA,
      sideB: es691Tk.resB,
      mode: '1',
      nb: 1,
      battle: { env: { elevation: 'flat', terrain: 'open', staggered: 'none' }, friendlyFireOnAllies: true, seed: SIM2D_DEFAULT_SEED },
    });
    expect(beSnap.activeMechNames).toContain('弹丸追踪与提速');
  });

  it('波斯船坞跨时代工效按 45/133/47/51 映射，不列颠对照不变', () => {
    expect([1, 2, 3, 4].map((age) => measureShipCycle('Persians', 13, age as 1 | 2 | 3 | 4))).toEqual([38.1, 36.4, 34.8, 33.4]);
    expect([2, 3, 4].map((age) => measureShipCycle('Persians', 539, age as 2 | 3 | 4))).toEqual([41.0, 39.2, 37.5]);
    expect(measureShipCycle('Britons', 13, 2)).toBe(40.0);
    expect(measureShipCycle('Britons', 539, 2)).toBe(45.0);
  });

  it('达罗毗荼团队船坞 +5 人口仅在 team=true 生效并 fail-closed，混合图实算省房 +35 木', () => {
    const dockIds = [45, 47, 51, 133, 1189] as const;
    for (const bid of dockIds) {
      expect(resolveCivBuildingPop(ECO, 'Dravidians', bid)).toBe(0);
      expect(resolveCivBuildingPop(ECO, 'Dravidians', bid, undefined, false)).toBe(0);
      expect(resolveCivBuildingPop(ECO, 'Dravidians', bid, undefined, true)).toBe(5);
      expect(resolveCivBuildingPop(ECO, 'Britons', bid, undefined, true)).toBe(0);
    }
    const strippedEco: EcoData = {
      ...ECO,
      buildingPop: ECO.buildingPop ? { base: ECO.buildingPop.base, civAdd: ECO.buildingPop.civAdd } : undefined,
    };
    for (const bid of dockIds) {
      expect(resolveCivBuildingPop(strippedEco, 'Dravidians', bid, undefined, true)).toBe(0);
    }

    const off = simulateBuild(hybridBo, 'Dravidians', ECO, UPS, { walkTiles: 4, team: false });
    const on = simulateBuild(hybridBo, 'Dravidians', ECO, UPS, { walkTiles: 4, team: true });
    expect(off.housePaidAt).toEqual([0, 0, 234.1, 350.5]);
    expect(off.steps.at(-1)!.stock.wood).toBe(735);
    expect(off.steps[4]!.doneAt).toBe(447.3);
    expect(off.steps[5]!.startAt).toBe(407.5);
    expect(off.buildingsDone.find((b) => b.building === 45)?.at).toBe(310.3);
    expect(off.steps[4]!.pop.cap).toBe(20);
    expect(off.steps[5]!.pop.cap).toBe(25);

    expect(on.housePaidAt).toEqual([0, 0, 234.1]);
    expect(on.buildingsDone.find((b) => b.building === 45)?.at).toBe(310.3);
    expect(on.steps[4]!.pop.cap).toBe(20);
    expect(on.steps[5]!.pop.cap).toBe(25);
    expect(on.steps.at(-1)!.stock.wood).toBe(770);
    expect(on.steps[4]!.doneAt).toBe(442.3);
    expect(on.steps[5]!.startAt).toBe(386.5);
    expect(on.steps[6]!.startAt).toBe(400.5);
  });

  it('构建期剥离 effects.json 审计字段：静态消费者守卫、纯函数不可变与 serve/build 插件隔离', async () => {
    const srcRoot = resolve('src');
    const freshCallers: string[] = [];
    for (const file of listSrcFiles(srcRoot)) {
      const rel = file.slice(process.cwd().length + 1).replace(/\\/g, '/');
      if (rel === 'src/domain/datEffects.ts') continue;
      const text = readFileSync(file, 'utf8');
      expect(text, rel).not.toMatch(/\.fresh(?:\?\.|\.)[^\n;]*\.(?:dat|text)\b/u);
      expect(text, rel).not.toMatch(/DAT\.civs[^\n;]*\.(?:bonus|conditional)[^\n;]*\.linked\b/u);
      if (/DAT\.civs[^\n;]*\.fresh\b/u.test(text)) freshCallers.push(rel);
    }
    expect(freshCallers).toEqual(['src/domain/effects.ts']);
    const effectsSrc = readFileSync(resolve('src/domain/effects.ts'), 'utf8');
    expect(effectsSrc).toMatch(/DAT\.civs\[civ\]\?\.fresh\[k\]\?\.ok/u);

    const effectsPath = resolve('data/game/effects.json');
    const rawDisk = JSON.parse(readFileSync(effectsPath, 'utf8')) as Record<string, unknown>;
    const rawSnapshot = JSON.stringify(rawDisk);
    const stripped = stripEffectsAuditFields(rawDisk) as {
      civs: Record<string, { bonus: Record<string, unknown>[]; conditional?: Record<string, unknown>[]; fresh: Record<string, Record<string, unknown>> }>;
      civProjectileGuidance: Record<string, Record<string, number>>;
      projectileGuidance: Record<string, unknown>;
    };
    expect(JSON.stringify(rawDisk)).toBe(rawSnapshot);
    expect(stripped.civProjectileGuidance).toEqual({ Spanish: { '420': 3.5, '691': 3.5 } });
    expect(Object.keys(stripped.projectileGuidance)).toEqual(['Arquebus']);

    let trueCnt = 0;
    let nullCnt = 0;
    const falseKeys: string[] = [];
    for (const [civEn, rec] of Object.entries(stripped.civs)) {
      for (const e of [...rec.bonus, ...(rec.conditional ?? [])]) {
        expect('linked' in e, `${civEn}`).toBe(false);
      }
      for (const [k, fr] of Object.entries(rec.fresh)) {
        expect(Object.keys(fr), `${civEn}:${k}`).toEqual(['ok']);
        if (fr.ok === true) trueCnt++;
        else if (fr.ok === null) nullCnt++;
        else if (fr.ok === false) falseKeys.push(`${civEn}:${k}`);
      }
    }
    expect([trueCnt + nullCnt + falseKeys.length, trueCnt, nullCnt, falseKeys.sort()]).toEqual([252, 136, 114, ['Gurjaras:2', 'Wei:1']]);

    const plugin = dataSlicesPlugin();
    plugin.configResolved({ command: 'serve' });
    expect(await plugin.load(effectsPath)).toBeNull();
    expect(await plugin.load(`${realpathSync(effectsPath)}?raw`)).toBeNull();

    plugin.configResolved({ command: 'build' });
    const builtRaw = await plugin.load(`${realpathSync(effectsPath)}?raw`);
    expect(typeof builtRaw).toBe('string');
    const builtJson = JSON.parse(builtRaw as string) as typeof stripped;
    expect(builtJson.civs.Gurjaras!.fresh['2']).toEqual({ ok: false });
    expect(builtJson.civProjectileGuidance).toEqual({ Spanish: { '420': 3.5, '691': 3.5 } });
  });
});
