import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { DPS_UNAVAILABLE_REASON, NO_NORMAL_ATTACK_REASON } from '../../src/domain/duel';
import { applicableSimCostTechs, mergeSimCostTechs } from '../../src/domain/simEffectiveCost';
import { makeSimContext, simTechs, type SimContext } from '../../src/domain/simulator';
import type { Trees, Unit } from '../../src/domain/types';
import { deltaOf, reconcileDeltaParts } from '../../src/domain/unitCoreDelta';
import {
  buildUnitCorePreview,
  DELTA_SOURCE_ORDER,
  resolveUnitCoreFullTechIds,
  round2,
  sanitizeUnitSelectionForCiv,
  unitCoreAvailableAges,
  unitCoreNaturalAge,
  type UnitCoreDeltaPart,
  type UnitCorePreviewResult,
} from '../../src/domain/unitCorePreview';
import { closeUnitSimLocation, stripUnitRouteToBase } from '../../src/domain/unitDetailView';
import { projectSubformUnit } from '../../src/domain/unitForm';
import {
  buildUnitPortraitDps,
  buildUnitPortraitRadar,
  clampRadarRatio,
  classifyUnitArchetype,
  deriveTechShortEffect,
  RADAR_SCALES,
  type UnitPortraitArchetype,
} from '../../src/domain/unitPortrait';
import { buildCloseSimTarget, computeTechToggleOutcome, splitTechsForTargetAge } from '../../src/features/units/unitCoreRoute';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
});

const unit = (id: number): Unit => core.unitById[id]!;
const runCustom = (id: number, civ: string, age: number, ids: number[], ownerOverride?: Unit): UnitCorePreviewResult => {
  const u = unit(id);
  return buildUnitCorePreview({ ctx, unit: u, owner: ownerOverride ?? u, civ, mode: 'custom', requestedAge: age, selectedTechIds: ids });
};

function assertConserved(parts: readonly UnitCoreDeltaPart[], base: number, value: number, delta: number, label: string) {
  expect(parts.length, `${label} non-empty`).toBeGreaterThanOrEqual(1);
  expect(parts.length, `${label} max 4`).toBeLessThanOrEqual(4);
  let last = -1;
  for (const part of parts) {
    const rank = DELTA_SOURCE_ORDER.indexOf(part.source);
    expect(rank, `${label} order`).toBeGreaterThan(last);
    expect(part.delta, `${label} non-zero`).not.toBe(0);
    last = rank;
  }
  const sum = round2(parts.reduce((acc, p) => acc + p.delta, 0));
  expect(sum, `${label} sum === delta`).toBe(delta);
  expect(round2(round2(base) + sum), `${label} base + sum === value`).toBe(round2(value));
}

describe('issue 1941 单位详情实时战力画像纯领域契约', () => {
  it('AC3：全库 248 目录单位 + 5 唯一子形态 × 全可训练文明 × 全时代/满科技守恒不变量与 5 类分型精确计数', () => {
    const entries: { u: Unit; owner: Unit }[] = core.units.map((u) => ({ u, owner: u }));
    const seenSub = new Set<number>();
    for (const owner of core.units) {
      if (!owner.form || seenSub.has(owner.form.id)) continue;
      seenSub.add(owner.form.id);
      entries.push({ u: projectSubformUnit(owner, owner.form), owner });
    }
    expect(entries.length).toBe(253);

    const archetypeCounts: Record<UnitPortraitArchetype, number> = {
      'ranged-combat': 0,
      'melee-combat': 0,
      suicide: 0,
      caster: 0,
      'non-combat': 0,
    };
    for (const { u } of entries) {
      archetypeCounts[classifyUnitArchetype(u, u.rng, u.rng)]++;
    }
    expect(archetypeCounts).toEqual({
      'ranged-combat': 111,
      'melee-combat': 130,
      suicide: 5,
      caster: 2,
      'non-combat': 5,
    });

    const forbidden = /[\u2190-\u21FF\u2600-\u27BF\u2B00-\u2BFF]/u;
    const seenTechLabels = new Map<number, string>();
    let totalRuns = 0;
    let dpsRuns = 0;

    for (const { u, owner } of entries) {
      for (const civ of u.civs) {
        const natAge = unitCoreNaturalAge(civ, owner);
        const ages = unitCoreAvailableAges(natAge);
        const civAges = ages.length > 0 ? ages : [natAge];
        const runs = [...civAges.map((age) => ({ mode: 'civ-bonus' as const, age })), { mode: 'full-tech' as const, age: 4 }];
        for (const run of runs) {
          totalRuns++;
          const p = buildUnitCorePreview({ ctx, unit: u, owner, civ, mode: run.mode, requestedAge: run.age });
          const tag = `${u.id}/${civ}/${run.mode}@${run.age}`;
          for (const cell of Object.values(p.grid)) {
            expect(Number.isFinite(cell.value), tag).toBe(true);
            if (cell.delta) assertConserved(cell.delta.parts, p.baseStats[cell.key], cell.value, cell.delta.delta, `${tag}.${cell.key}`);
          }
          if (p.rof.delta) assertConserved(p.rof.delta.parts, p.baseStats.rof, p.rof.value, p.rof.delta.delta, `${tag}.rof`);
          if (p.dps.applicable) {
            dpsRuns++;
            expect(Number.isFinite(p.dps.value!), tag).toBe(true);
            if (p.dps.delta) assertConserved(p.dps.delta.parts, p.dps.baseValue!, p.dps.value!, p.dps.delta.delta, `${tag}.dps`);
          }
          for (const row of p.extendedChanges) {
            if (row.kind === 'ignore-armor' || row.kind === 'bdr' || row.kind === 'cost') continue;
            assertConserved(row.parts, row.base, row.value, row.delta, `${tag}.ext.${row.kind}`);
          }
          expect(p.radar.axes.length).toBeGreaterThanOrEqual(5);
          expect(p.radar.axes.length).toBeLessThanOrEqual(6);
          expect(forbidden.test(p.radar.ariaLabel), tag).toBe(false);
          for (const axis of p.radar.axes) {
            expect(Number.isFinite(axis.baseRatio) && axis.baseRatio >= 0 && axis.baseRatio <= 1, `${tag}.${axis.key}.base`).toBe(true);
            expect(Number.isFinite(axis.currentRatio) && axis.currentRatio >= 0 && axis.currentRatio <= 1, `${tag}.${axis.key}.cur`).toBe(true);
          }
          if (run.mode === 'full-tech') {
            for (const grp of p.selectableGroups) {
              for (const item of grp.items) {
                if (!seenTechLabels.has(item.tech.id)) seenTechLabels.set(item.tech.id, item.shortEffect);
                expect(item.shortEffect.length, `${tag} tech ${item.tech.id}`).toBeGreaterThan(0);
                expect(item.shortEffect).not.toMatch(/NaN|undefined/);
                expect(forbidden.test(item.shortEffect), `${tag} tech ${item.tech.id} sym`).toBe(false);
              }
            }
          }
        }
      }
    }
    expect(totalRuns).toBe(8568);
    expect(dpsRuns).toBe(6651);
    expect(seenTechLabels.size).toBe(107);
  }, 30000);

  it('AC1 & AC2：长剑士 77 四组对账、custom 模式全分支与 1105/Danes 去噪同源', () => {
    const byz0 = buildUnitCorePreview({ ctx, unit: unit(77), owner: unit(77), civ: 'Byzantines', mode: 'civ-bonus', requestedAge: 3 });
    expect(byz0.grid.atk.valueText).toBe('9');
    expect(byz0.rof.valueText).toBe('2.00');
    expect(byz0.dps.valueText).toBe('4.50');
    expect(byz0.dps.delta).toBeNull();
    expect(byz0.grid.los.delta?.parts).toEqual([{ source: 'age-auto', delta: 2, deltaText: '+2', tone: 'good' }]);

    const byzForge = runCustom(77, 'Byzantines', 3, [67]);
    expect(byzForge.grid.atk.valueText).toBe('10');
    expect(byzForge.grid.atk.delta?.parts).toEqual([{ source: 'tech', delta: 1, deltaText: '+1', tone: 'good' }]);
    expect(byzForge.rof.valueText).toBe('2.00');
    expect(byzForge.dps.valueText).toBe('5.00');
    expect(byzForge.dps.delta?.parts).toEqual([{ source: 'tech', delta: 0.5, deltaText: '+0.50', tone: 'good' }]);
    expect(byzForge.timingHeading).toBe('攻击节奏（含拜占庭城堡自选配置）');
    expect(byzForge.sources.appliedTechs.map((t) => t.id)).toEqual([67]);
    expect(byzForge.simTechIds).toEqual([67]);

    const jp0 = buildUnitCorePreview({ ctx, unit: unit(77), owner: unit(77), civ: 'Japanese', mode: 'civ-bonus', requestedAge: 3 });
    expect(jp0.rof.valueText).toBe('1.50');
    expect(jp0.rof.delta?.parts).toEqual([{ source: 'civ', delta: -0.5, deltaText: '-0.50 秒', tone: 'good' }]);
    expect(jp0.dps.valueText).toBe('6.00');
    expect(jp0.dps.delta?.parts).toEqual([{ source: 'civ', delta: 1.5, deltaText: '+1.50', tone: 'good' }]);

    const jpForge = runCustom(77, 'Japanese', 3, [67]);
    expect(jpForge.grid.atk.valueText).toBe('10');
    expect(jpForge.rof.valueText).toBe('1.50');
    expect(jpForge.dps.valueText).toBe('6.67');
    expect(jpForge.dps.delta?.parts).toEqual([
      { source: 'civ', delta: 1.5, deltaText: '+1.50', tone: 'good' },
      { source: 'tech', delta: 0.67, deltaText: '+0.67', tone: 'good' },
    ]);
    assertConserved(jpForge.dps.delta!.parts, jpForge.dps.baseValue!, jpForge.dps.value!, jpForge.dps.delta!.delta, 'jpForge');

    // custom 模式覆盖 detectUnitUnmodeled、costAppliedIds 与 CIV_TECH_EXTRAS
    const warwolf = runCustom(331, 'Britons', 4, [461]);
    expect(warwolf.unmodeled.some((x) => x.pill.includes('战狼号') || x.pill.includes('溅射'))).toBe(true);

    const pirotechnia = runCustom(5, 'Italians', 4, [902]);
    expect(pirotechnia.unmodeled.some((x) => x.pill.includes('直线穿透'))).toBe(true);

    const comitatenses = runCustom(77, 'Romans', 4, [884]);
    expect(comitatenses.unmodeled.some((x) => x.pill.includes('蓄力'))).toBe(true);

    const shipwright = runCustom(545, 'Britons', 4, [373]);
    expect(shipwright.extendedChanges.some((x) => x.kind === 'cost')).toBe(true);
    expect(shipwright.sources.appliedTechs.find((t) => t.id === 373)?.kind).toBe('both');

    // 1105/Danes 去噪对齐
    expect(resolveUnitCoreFullTechIds(ctx, unit(1105), unit(1105), 'Danes')).toEqual([377]);
    const daneTower = buildUnitCorePreview({ ctx, unit: unit(1105), owner: unit(1105), civ: 'Danes', mode: 'full-tech' });
    expect(daneTower.simTechIds).toEqual([377]);
    expect(daneTower.fullTechIds).toEqual([377]);
  });

  it('AC3 极值与 Hamilton 边界：女真斥候 3 源同现、负差额、正负抵消归零与优先调和 inexact 源', () => {
    const jurchenScout = buildUnitCorePreview({ ctx, unit: unit(448), owner: unit(448), civ: 'Jurchens', mode: 'full-tech' });
    expect(jurchenScout.dps.baseText).toBe('1.50');
    expect(jurchenScout.dps.valueText).toBe('5.63');
    expect(jurchenScout.dps.delta?.parts).toEqual([
      { source: 'age-auto', delta: 1, deltaText: '+1.00', tone: 'good' },
      { source: 'civ', delta: 0.63, deltaText: '+0.63', tone: 'good' },
      { source: 'tech', delta: 2.5, deltaText: '+2.50', tone: 'good' },
    ]);
    assertConserved(jurchenScout.dps.delta!.parts, 1.5, jurchenScout.dps.value!, jurchenScout.dps.delta!.delta, 'jurchen448');

    // 负差额
    const neg = deltaOf(5, 3.5, { civ: -1.5 }, false, '', 'fixed2');
    expect(neg).toMatchObject({ delta: -1.5, deltaText: '-1.50', tone: 'bad', baseText: '5.00' });
    expect(neg?.parts).toEqual([{ source: 'civ', delta: -1.5, deltaText: '-1.50', tone: 'bad' }]);

    // 正负抵消归零返回 null
    expect(deltaOf(5, 5, { civ: 1, tech: -1 }, false, '', 'fixed2')).toBeNull();

    // 舍入 0.01 差额优先落在 inexact 源而非精确整数源
    const parts = reconcileDeltaParts({ civ: 1, tech: 0.664, 'own-team': 0.334 }, 2.0, false, '', 'fixed2');
    expect(parts.find((p) => p.source === 'civ')?.delta).toBe(1);
    expect(round2(parts.reduce((s, p) => s + p.delta, 0))).toBe(2);
  });

  it('AC4：六类代表兵种、特殊边界与夹紧规则精确表达', () => {
    // 不列颠步弓手 4（A 类 6 轴射程，真实 0 护甲）
    const archer = buildUnitCorePreview({ ctx, unit: unit(4), owner: unit(4), civ: 'Britons', mode: 'civ-bonus', requestedAge: 3 });
    expect(archer.radar.archetype).toBe('ranged-combat');
    expect(archer.radar.axes.map((a) => a.key)).toEqual(['dps', 'hp', 'ma', 'pa', 'spd', 'rng']);
    expect(archer.grid.ma.valueText).toBe('0');
    expect(archer.grid.pa.valueText).toBe('0');
    expect(archer.grid.rng.valueText).toBe('5');

    // 法兰克骑士 38（B 类 6 轴视野）
    const knight = buildUnitCorePreview({ ctx, unit: unit(38), owner: unit(38), civ: 'Franks', mode: 'civ-bonus', requestedAge: 3 });
    expect(knight.radar.archetype).toBe('melee-combat');
    expect(knight.radar.axes.map((a) => a.key)).toEqual(['dps', 'hp', 'ma', 'pa', 'spd', 'los']);
    expect(knight.grid.hp.valueText).toBe('120');
    expect(knight.grid.los.delta?.parts).toEqual([{ source: 'own-team', delta: 2, deltaText: '+2', tone: 'good' }]);

    // 轻型投石车 280（A 类，最大射程 7 / 最小射程 3）
    const mangonel = buildUnitCorePreview({ ctx, unit: unit(280), owner: unit(280), civ: 'Byzantines', mode: 'civ-bonus', requestedAge: 3 });
    expect(mangonel.dps.valueText).toBe('6.67');
    expect(mangonel.grid.rng.value).toBe(7);
    expect(mangonel.minr).toBe(3);

    // 诸葛弩 73 + 扳指 437（多弹道副注 + 2.67 -> 3.33 守恒 + 准确度 100%）
    const ckn = runCustom(73, 'Chinese', 3, [437]);
    expect(ckn.dps.isMultiProjectile).toBe(true);
    expect(ckn.dps.footnote).toBe('按单发主攻击 ÷ 间隔，不含额外弹道');
    expect(ckn.dps.baseText).toBe('2.67');
    expect(ckn.dps.valueText).toBe('3.33');
    expect(ckn.dps.delta?.parts).toEqual([{ source: 'tech', delta: 0.66, deltaText: '+0.66', tone: 'good' }]);
    expect(ckn.extendedChanges).toContainEqual(expect.objectContaining({ kind: 'acc', base: 85, value: 100 }));

    // 僧侣 125 + 圣洁 231 + 狂热 252（D 类 6 轴无攻/DPS，移速 round2 = 0.8 非 0.81）
    const monk = runCustom(125, 'Byzantines', 3, [231, 252]);
    expect(monk.radar.archetype).toBe('caster');
    expect(monk.radar.axes.map((a) => a.key)).toEqual(['hp', 'ma', 'pa', 'spd', 'rng', 'los']);
    expect(monk.radar.axes.find((a) => a.key === 'rng')?.srLabel).toBe('射程（招降/治疗）');
    expect(monk.dps.applicable).toBe(false);
    expect(monk.dps.unavailableReason).toBe(NO_NORMAL_ATTACK_REASON);
    expect(monk.rof.applicable).toBe(false);
    expect(monk.grid.hp.valueText).toBe('45');
    expect(monk.grid.spd.valueText).toBe('0.8');

    // 自爆爆破兵 440（C 类 6 轴单次攻击）
    const petard = buildUnitCorePreview({ ctx, unit: unit(440), owner: unit(440), civ: 'Byzantines', mode: 'civ-bonus', requestedAge: 3 });
    expect(petard.radar.archetype).toBe('suicide');
    expect(petard.radar.axes[0]?.key).toBe('singleAtk');
    expect(petard.dps.applicable).toBe(false);
    expect(petard.dps.unavailableReason).toBe(DPS_UNAVAILABLE_REASON);

    // 攻城塔 1105 + 攻城技师 377（E 类锁定 5 轴 + 负近甲 -2 + 超限穿甲 100）
    const tower = runCustom(1105, 'Danes', 4, [377]);
    expect(tower.radar.archetype).toBe('non-combat');
    expect(tower.radar.axes.map((a) => a.key)).toEqual(['hp', 'ma', 'pa', 'spd', 'los']);
    expect(tower.grid.rng.valueText).toBe('1');
    expect(tower.radar.axes.find((a) => a.key === 'ma')).toMatchObject({ currentRatio: 0, clampKind: 'negative', clampNoteText: '负护甲（实值 -2）' });
    expect(tower.radar.axes.find((a) => a.key === 'pa')).toMatchObject({ currentRatio: 1, clampKind: 'high', clampNoteText: '超标尺上限（实值 100）' });

    // 巨投 331 满科技（双轴超限）
    const treb = buildUnitCorePreview({ ctx, unit: unit(331), owner: unit(331), civ: 'Japanese', mode: 'full-tech' });
    expect(treb.dps.valueText).toBe('26.80');
    expect(treb.dps.clampKind).toBe('high');
    expect(treb.radar.axes.find((a) => a.key === 'rng')?.clampKind).toBe('high');

    // 下马子形态 1252（无造价变化）
    const konnikOwner = unit(1225);
    const dismounted = projectSubformUnit(konnikOwner, konnikOwner.form!);
    const subPrev = buildUnitCorePreview({ ctx, unit: dismounted, owner: konnikOwner, civ: 'Bulgarians', mode: 'custom', requestedAge: 3, selectedTechIds: [67] });
    expect(subPrev.isSubform).toBe(true);
    expect(subPrev.effectiveCost).toBeNull();
    expect(subPrev.grid.atk.delta?.delta).toBe(1);

    // 非有限数 fail-closed
    expect(clampRadarRatio(Number.NaN, RADAR_SCALES.hp.max, '—')).toEqual({ ratio: 0, clampKind: null, clampNoteText: null });
    const zeroCost = unit(1260);
    const baseZero = { ...zeroCost, hp: zeroCost.hp, atk: zeroCost.atk, ma: zeroCost.ma, pa: zeroCost.pa, spd: zeroCost.spd, rng: zeroCost.rng, los: zeroCost.los, rof: zeroCost.rof };
    const zeroDps = buildUnitPortraitDps(zeroCost, baseZero, baseZero, undefined, false);
    const zeroRadar = buildUnitPortraitRadar(zeroCost, baseZero, baseZero, zeroDps, false);
    expect(zeroRadar.axes.every((a) => Number.isFinite(a.currentRatio))).toBe(true);
  });

  it('AC2 & AC5：跨文明科技净化、#93 自然时代钳制、返回概览与交互播报纯函数', () => {
    // 日本帝王 [67, 68, 75] 切拜占庭 -> 留 [67, 68]、移出 鼓风炉
    const switched = sanitizeUnitSelectionForCiv(ctx, unit(77), unit(77), 'Byzantines', 4, [67, 68, 75], core.techById);
    expect(switched.nextAge).toBe(4);
    expect(switched.keptIds).toEqual([67, 68]);
    expect(switched.removedTechs.map((t) => t.zh)).toEqual(['鼓风炉']);

    // 长矛兵 93 亚美尼亚黑暗 age=1 切法兰克 -> nextAge 钳制为封建 2
    const clamped = sanitizeUnitSelectionForCiv(ctx, unit(93), unit(93), 'Franks', 1, [], core.techById);
    expect(clamped.nextAge).toBe(2);
    expect(clamped.keptIds).toEqual([]);

    // closeUnitSimLocation / buildCloseSimTarget / stripUnitRouteToBase
    const edited = { pathname: '/unit/77/Japanese/3/67', search: '?tab=sim&civ=Japanese&relics=2', hash: '#unit-sim' };
    expect(closeUnitSimLocation(edited)).toEqual({ pathname: '/unit/77/Japanese/3/67', search: '', hash: '#unit-sim' });
    const sourceSame = { pathname: '/unit/40', search: '?civ=Byzantines&tab=ov', hash: '' };
    expect(buildCloseSimTarget({ pathname: '/unit/40', search: '?civ=Byzantines&tab=sim', hash: '' }, sourceSame)).toEqual(sourceSame);
    expect(buildCloseSimTarget({ pathname: '/unit/40/Byzantines/3/67', search: '?tab=sim', hash: '' }, sourceSame)).toEqual({
      pathname: '/unit/40/Byzantines/3/67',
      search: '',
      hash: '',
    });
    expect(stripUnitRouteToBase('/unit/77/Byzantines/3/67', '?relics=2&me=Franks', 'Byzantines', false)).toEqual({
      pathname: '/unit/77',
      search: '?me=Franks&civ=Byzantines',
    });
    expect(stripUnitRouteToBase('/unit/8/Britons/4/199', '?relics=1', 'Britons', true)).toEqual({
      pathname: '/unit/8',
      search: '',
    });

    // 勾选鼓风炉自动升代并补前置、降代移出播报
    const avail = simTechs(ctx, unit(77), 'Japanese');
    const costTechs = applicableSimCostTechs(ctx, unit(77), 'Japanese');
    const selectable = mergeSimCostTechs(avail, costTechs).filter((r) => r.ef !== null).map((r) => r.t);
    const toggle = computeTechToggleOutcome('Japanese', 75, new Set<number>(), 3, selectable, core.techById)!;
    expect(toggle.nextAge).toBe(4);
    expect(toggle.sortedNext).toEqual([67, 68, 75]);
    expect(toggle.message).toBe('已勾选「鼓风炉」，自动提升至帝王时代并补齐前置：锻造、铸铁');

    const dropped = splitTechsForTargetAge('Japanese', [67, 68, 75], 3, core.techById);
    expect(dropped.kept).toEqual([67, 68]);
    expect(dropped.message).toBe('已切至城堡时代，自动移出高时代科技：鼓风炉');

    // deriveTechShortEffect 代表检查
    const thumbEf = simTechs(ctx, unit(73), 'Chinese').find((x) => x.t.id === 437)?.ef ?? null;
    expect(deriveTechShortEffect(thumbEf, false)).toContain('攻速');
    expect(deriveTechShortEffect(thumbEf, false)).toContain('100%命中');
  });
});
