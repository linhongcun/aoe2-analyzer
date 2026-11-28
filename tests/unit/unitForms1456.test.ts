import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ageComparison, unitAtAge } from '../../src/domain/ageComparison';
import { DAT, type DatEco } from '../../src/domain/datEffects';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { unitRelatedTechs } from '../../src/domain/relatedTechs';
import { presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { unitAgeChanges } from '../../src/domain/unitAgeChanges';
import { supportsUnitCivRank } from '../../src/domain/unitCivRank';
import { findFormOwnersForSubform, projectSubformUnit, resolveUnitOrForm, subformBudgetNote } from '../../src/domain/unitForm';
import { upgradeComparison, upgradePlan } from '../../src/domain/upgradeComparison';
import { canonicalizeDuelSide, isUnavail, resolve, switchSideForm, type Resolved } from '../../src/features/duel/logic/duelSide';
import { canRecoverSingleDuelSide, resolveMixedSide, stripIneligibleMixedRelics } from '../../src/features/duel/logic/mixedDuel';
import { mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { entryFormKind, simHubTotal } from '../../src/features/simulator/hubList';
import { ctx, trees } from './helpers';

const byId = CORE.unitById;
const prodCtx = { core: CORE, trees };

function fullSim(u: Unit, civ: string, age = 4) {
  const avail = simTechs(ctx, u, civ);
  const sel = presetUpTo(avail, age, civ);
  return { avail, sel, stats: simulate(ctx, u, civ, age, sel, new Set()) };
}

function mustResolve(uid: number, civ: string, age = 4, techs: 'f' | 'c' | number[] = 'f'): Resolved {
  const res = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs, team: [] }, 38);
  if (isUnavail(res)) throw new Error(`Expected ${uid} available for ${civ}`);
  return res;
}

describe('Issue 1456 全站 .form 子形态独立效果导出、模拟与 PK 交互', () => {
  it('遍历全部 7 条 .form：projectSubformUnit 显式逐项覆写无父字段泄漏，7 父单位满科技零漂移', () => {
    const owners = CORE.units.filter((u) => u.form);
    expect(owners.map((u) => [u.id, u.form!.id]).sort((a, b) => a[0]! - b[0]!)).toEqual([
      [1225, 1252],
      [1227, 1253],
      [1254, 1252],
      [1255, 1253],
      [1759, 1738],
      [1761, 1740],
      [1962, 1980],
    ]);

    for (const owner of owners) {
      const form = owner.form!;
      const projected = projectSubformUnit(owner, form);
      expect(projected.id).toBe(form.id);
      expect(projected.form).toBeUndefined();
      expect(projected.formOrigin).toMatchObject({ ownerId: owner.id, ownerZh: owner.zh, kind: form.kind, ownerTt: owner.tt });
      expect(projected.maxCharge).toBeUndefined();
      expect(projected.chargeMultiProjectiles).toBeUndefined();
      expect(projected.onHitEffect).toBeUndefined();
      expect(projected.damagedTargetBonus).toBeUndefined();
      expect(projected.lowHpTransform).toBeUndefined();
      expect(projected.garrisonCapacity).toBe(form.garrisonCapacity);
      expect(projected.totalProjectiles).toBe(form.totalProjectiles);
      expect(projected.projectilePassThrough).toBe(form.projectilePassThrough);
      expect(projected.blastDamage).toBe(form.blastDamage);
      expect(projected.blastAttackLevel).toBe(form.blastAttackLevel);
      expect(projected.friendlyFireDamage).toBe(form.friendlyFireDamage);
      expect(projected.accuracyDispersion).toBe(form.accuracyDispersion);
      expect(projected.collisionRadiusX).toBe(form.collisionRadiusX);
      expect(projected.collisionRadiusY).toBe(form.collisionRadiusY);
      expect(supportsUnitCivRank(projected, true, false)).toBe(false);
    }

    // 7 父单位关键满科技隔离校验（远程战车不吃近战攻、骑乘保加利亚骑兵不吃步兵甲/追踪）
    const p1761 = fullSim(byId[1761]!, 'Bengalis');
    expect(p1761.avail.map((x) => x.t.id)).not.toContain(67);
    expect(p1761.avail.map((x) => x.t.id)).not.toContain(75);
    expect(p1761.stats).toMatchObject({ hp: 135, atk: 10, ma: 6, pa: 7, rng: 7 });

    const p1227 = fullSim(byId[1227]!, 'Bulgarians');
    expect(p1227.avail.map((x) => x.t.id)).not.toContain(74);
    expect(p1227.avail.map((x) => x.t.id)).not.toContain(215);
    expect(p1227.stats).toMatchObject({ hp: 140, atk: 18, ma: 5, pa: 6 });

    const p1962 = fullSim(byId[1962]!, 'Shu');
    expect(p1962.stats).toMatchObject({ hp: 65, atk: 9, ma: 3, pa: 9, rng: 7, minr: 1 });
  });

  it('5 个唯一子形态满科技面板、unitRelatedTechs 数量与 1252/1253 追踪术自动变化精确对齐固定 .dat', () => {
    const cases: readonly [number, string, number][] = [
      [1738, 'Bengalis', 12],
      [1740, 'Bengalis', 12],
      [1980, 'Shu', 6],
      [1252, 'Bulgarians', 8],
      [1253, 'Bulgarians', 8],
    ];
    for (const [subId, civ, expectedRelCount] of cases) {
      const resolved = resolveUnitOrForm(CORE.units, byId, subId)!;
      expect(resolved.isSubform).toBe(true);
      expect(unitRelatedTechs(ctx, resolved.unit, civ)).toHaveLength(expectedRelCount);
    }

    // 1740 孟加拉精锐战车（近战）：12 项数值科技 + 877 对掷矛手 +2；不吃骑甲 81/82/80、化学 47、弹道 93
    const u1740 = resolveUnitOrForm(CORE.units, byId, 1740)!.unit;
    const s1740 = fullSim(u1740, 'Bengalis');
    const numeric1740 = s1740.avail
      .filter((x) => x.ef !== null)
      .map((x) => x.t.id)
      .sort((a, b) => a - b);
    expect(numeric1740).toEqual([39, 67, 68, 75, 199, 200, 201, 211, 212, 219, 435, 833]);
    expect(s1740.avail.map((x) => x.t.id)).not.toContain(93);
    expect(s1740.stats).toMatchObject({ hp: 135, atk: 16, ma: 6, pa: 7, los: 9, rng: 0 });
    expect(s1740.stats.spd).toBeCloseTo(1.43, 2);
    expect(s1740.stats.rof).toBeCloseTo(1.67, 2);
    expect(s1740.stats.bonus['掷矛手']).toBe(2);

    // 1980 蜀战车（掩护）：6 项数值科技 + 93 弹道学 + 1069 弩箭匣；满科技 65/9/3/9/rng7/minr1/los9/rof6.5/acc0
    const u1980 = resolveUnitOrForm(CORE.units, byId, 1980)!.unit;
    const s1980 = fullSim(u1980, 'Shu');
    const numeric1980 = s1980.avail
      .filter((x) => x.ef !== null)
      .map((x) => x.t.id)
      .sort((a, b) => a - b);
    expect(numeric1980).toEqual([39, 47, 80, 81, 82, 377]);
    expect(s1980.avail.map((x) => x.t.id)).toContain(93);
    expect(s1980.avail.map((x) => x.t.id)).toContain(1069);
    expect(s1980.stats).toMatchObject({ hp: 65, atk: 9, ma: 3, pa: 9, rng: 7, minr: 1, los: 9, acc: 0 });
    expect(s1980.stats.spd).toBeCloseTo(1.14, 2);
    expect(s1980.stats.rof).toBeCloseTo(6.5, 2);

    // 1253 保加利亚精锐骑兵（下马）：8 项数值科技 + 90 追踪术（3 -> 5）；不吃血统/畜牧/骑甲/马镫/巴甘斯
    const u1253 = resolveUnitOrForm(CORE.units, byId, 1253)!.unit;
    const s1253 = fullSim(u1253, 'Bulgarians');
    const numeric1253 = s1253.avail
      .filter((x) => x.ef !== null)
      .map((x) => x.t.id)
      .sort((a, b) => a - b);
    expect(numeric1253).toEqual([67, 68, 74, 75, 76, 77, 215, 602]);
    expect(s1253.stats).toMatchObject({ hp: 50, atk: 17, ma: 5, pa: 6, los: 5, rng: 0 });
    expect(s1253.stats.spd).toBeCloseTo(0.99, 2);
    expect(s1253.stats.rof).toBeCloseTo(2.4, 2);

    for (const fid of [1252, 1253]) {
      const uf = resolveUnitOrForm(CORE.units, byId, fid)!.unit;
      const changes = unitAgeChanges(uf, 'Bulgarians');
      expect(changes?.state).toBe('ready');
      if (changes?.state === 'ready') {
        expect(changes.activeRows).toEqual([expect.objectContaining({ key: 'los', before: 3, after: 5, delta: 2 })]);
      }
    }
    expect(
      findFormOwnersForSubform(CORE.units, 1252)
        .map((u) => u.id)
        .sort((a, b) => a - b),
    ).toEqual([1225, 1254]);
  });

  it('#/simulator simHubTotal 折叠后精确 3 条带 entryFormKind，不插入 5 个子形态独立行', () => {
    const total = simHubTotal(CORE.units, CORE.fam);
    const subIds = new Set([1252, 1253, 1738, 1740, 1980]);
    for (const entry of total) expect(subIds.has(entry.u.id)).toBe(false);
    const tagged = total
      .map((entry) => [entry.u.id, entryFormKind(entry)] as const)
      .filter(([, kind]) => kind !== undefined)
      .sort((a, b) => a[0] - b[0]);
    expect(tagged).toEqual([
      [1225, 'dismount'],
      [1759, 'weapon'],
      [1962, 'barrage'],
    ]);
  });

  it('#/duel resolve / canonicalizeDuelSide / switchSideForm / Unavail / 预算说明与未建模提示全覆盖', () => {
    const r1740 = mustResolve(1740, 'Bengalis');
    const r1761 = mustResolve(1761, 'Bengalis');
    expect(r1740.isSubform).toBe(true);
    expect(r1740.owner.id).toBe(1761);
    expect(r1740.F.cost).toEqual(r1761.F.cost);
    expect(r1740.S).toMatchObject({ hp: 135, atk: 16, ma: 6, pa: 7 });

    // Unavail 文明：owner 归属 1761，substituteIn 基于 owner 查替代单位
    const unavail = resolve(ctx, byId, { uid: 1740, civ: 'Franks', age: 4, ageSet: true, techs: 'f', team: [] }, 38);
    expect(isUnavail(unavail)).toBe(true);
    if (isUnavail(unavail)) {
      expect(unavail.owner.id).toBe(1761);
      expect(unavail.isSubform).toBe(true);
    }

    // canonicalizeDuelSide 接受合法子形态且空文明回落 owner.civs[0]
    const canon = canonicalizeDuelSide(
      CORE,
      { uid: 1980, civ: '', age: 4, ageSet: true, techs: 'f', team: [] },
      { uid: 38, civ: 'Franks', age: 4, ageSet: false, techs: 'f', team: [] },
    );
    expect(canon.uid).toBe(1980);
    expect(canon.civ).toBe('Shu');

    // switchSideForm 自定义显式科技精确裁剪
    const sw1740 = switchSideForm(ctx, byId, { uid: 1761, civ: 'Bengalis', age: 4, ageSet: true, techs: [67, 211, 47, 93, 833], team: [] }, 1740);
    expect(sw1740.uid).toBe(1740);
    expect(sw1740.techs).toEqual([67, 211, 833]);

    const sw1253 = switchSideForm(ctx, byId, { uid: 1227, civ: 'Bulgarians', age: 4, ageSet: true, techs: [67, 75, 435, 39, 81, 82, 80, 685], team: [] }, 1253);
    expect(sw1253.uid).toBe(1253);
    expect(sw1253.techs).toEqual([67, 75]);

    const sw1980 = switchSideForm(ctx, byId, { uid: 1962, civ: 'Shu', age: 4, ageSet: true, techs: [39, 81, 47, 93, 1069], team: [] }, 1980);
    expect(sw1980.techs).toEqual([39, 81, 47, 93, 1069]);
    const sw1962 = switchSideForm(ctx, byId, sw1980, 1962);
    expect(sw1962.techs).toEqual([39, 81, 47, 93, 1069]);

    // 预算说明文案（m=r 与 m=t 共用 subformBudgetNote）
    expect(subformBudgetNote(r1740.u.formOrigin!)).toBe('本形态不可直接训练，派出数量与训练投入按原单位「精锐战车」训练价计算，不含一次研究费用。');
    const r1253 = mustResolve(1253, 'Bulgarians');
    expect(subformBudgetNote(r1253.u.formOrigin!)).toBe(
      '下马步兵由骑乘单位阵亡生成、无独立造价；派出数量与训练投入暂按骑乘原单位「精锐保加利亚骑兵」造价折算，不含骑乘阶段战力与一次研究费用。',
    );

    // detectUnitUnmodeled 3 类子形态文案 + 普通无 .form 单位 359 零变化
    const u1740Notes = detectUnitUnmodeled({ unit: r1740.u, civ: 'Bengalis', age: 4, selectedTechs: [] });
    expect(u1740Notes.map((m) => m.pill)).toEqual(['固有溅射伤害', '可切换形态']);
    expect(u1740Notes[1]!.detail).toBe('当前仅按近战模式持续交战结算，未计入战斗中切换为远程模式的效果。');

    const r1980 = mustResolve(1980, 'Shu', 4, [39, 81, 82, 80, 47, 377, 1069]);
    const u1980Notes = detectUnitUnmodeled({ unit: r1980.u, civ: 'Shu', age: 4, selectedTechs: [CORE.techById[1069]!] });
    expect(u1980Notes.map((m) => m.pill)).toEqual(['多弹丸 / 副弹丸', '额外弹矢 · 弩箭匣', '可切换形态', '直线穿透']);
    expect(u1980Notes[2]!.detail).toBe('当前仅按掩护模式持续交战结算，未计入战斗中切换为集中射击的效果。');

    const u1253Notes = detectUnitUnmodeled({ unit: r1253.u, civ: 'Bulgarians', age: 4, selectedTechs: [] });
    expect(u1253Notes.map((m) => m.pill)).toEqual(['单形态下马阶段']);
    expect(u1253Notes[0]!.detail).toBe('当前仅按阵亡后的下马步兵形态独立结算，未计入阵亡前的骑乘阶段承伤与输出。');

    const r359 = mustResolve(359, 'Japanese');
    expect(r359.isSubform).toBe(false);
    expect(r359.owner.id).toBe(359);
    expect(detectUnitUnmodeled({ unit: r359.u, civ: 'Japanese', age: 4, selectedTechs: [] })).toEqual([]);
  });

  it('ageComparison 与 upgradeComparison 完整支持子形态回溯、保存对比与切形态失效提示', () => {
    expect(unitAtAge(byId, 1740, 'Bengalis', 3, trees)?.id).toBe(1738);
    expect(unitAtAge(byId, 1740, 'Bengalis', 2, trees)).toBeNull();
    expect(unitAtAge(byId, 1253, 'Bulgarians', 3, trees)?.id).toBe(1252);
    expect(unitAtAge(byId, 1980, 'Shu', 3, trees)?.id).toBe(1980);
    expect(unitAtAge(byId, 1980, 'Shu', 2, trees)).toBeNull();

    const ageRows = ageComparison(ctx, byId, { uid: 1740, civ: 'Bengalis', team: [] }, { uid: 359, civ: 'Japanese', team: [] });
    expect(ageRows[2]!.a?.u.id).toBe(1738);
    expect(ageRows[3]!.a?.u.id).toBe(1740);

    const before = { uid: 1740, civ: 'Bengalis', age: 4, techs: [] as number[], team: [] };
    const after = { uid: 1740, civ: 'Bengalis', age: 4, techs: [67, 68, 75, 833], team: [] };
    const opp = { uid: 359, civ: 'Japanese', age: 4, techs: 'f' as const, team: [] };
    const plan = upgradePlan(ctx, byId, after);
    expect(plan.ok).toBe(true);
    const cmp = upgradeComparison(ctx, byId, before, after, opp, opp);
    expect(cmp.ok).toBe(true);
    if (cmp.ok) expect(cmp.added.map((t) => t.id)).toEqual([67, 68, 75, 833]);

    // 切形态（1740 -> 1761，带两边均适用的派 833）使旧升级方案失效
    const switched = upgradeComparison(ctx, byId, before, { ...after, uid: 1761, techs: [833] }, opp, opp);
    expect(switched.ok).toBe(false);
    if (!switched.ok) expect(switched.reason).toContain('重新保存升级前方案');
  });

  it('mixedDuel 与 mixedTrainingTransfer：首行 1740 可退回单兵种、多形态共存阻断与未分类 eco 拦截', () => {
    const singleSubInput = {
      civ: 'Bengalis',
      age: '4',
      techs: ['67', '833'],
      team: [],
      rows: [{ uid: '1740', qty: '10' }],
    };
    expect(canRecoverSingleDuelSide(ctx, CORE, singleSubInput, false)).toBe(true);
    expect(canRecoverSingleDuelSide(ctx, CORE, singleSubInput, true)).toBe(true);

    // stripIneligibleMixedRelics 支持子形态（非圣物文明移除 relics，立陶宛圣物不误伤）
    expect(stripIneligibleMixedRelics(CORE, { ...singleSubInput, relics: '2' }).relics).toBeUndefined();

    // 单子形态带入持续生产：自动映射 owner.id=1761
    const singleView = resolveMixedSide(ctx, CORE, singleSubInput, 'a');
    expect(singleView.errors).toEqual([]);
    expect(singleView.rows[0]?.owner?.id).toBe(1761);
    const singleTransfer = mixedTrainingTransfer(prodCtx, singleSubInput, 'a', singleView);
    expect('to' in singleTransfer).toBe(true);
    if ('to' in singleTransfer) expect(singleTransfer.to).toContain('1761');

    // 同原单位主/子形态共存（1740 + 1761）：共用科技并集 13 项，训练带入精确禁用
    const dualRathaInput = {
      civ: 'Bengalis',
      age: '4',
      techs: [],
      team: [],
      rows: [
        { uid: '1740', qty: '10' },
        { uid: '1761', qty: '10' },
      ],
    };
    const dualView = resolveMixedSide(ctx, CORE, dualRathaInput, 'a');
    expect(dualView.errors).toEqual([]);
    expect(dualView.techs.filter((t) => t.numeric)).toHaveLength(13);
    const dualTransfer = mixedTrainingTransfer(prodCtx, dualRathaInput, 'a', dualView);
    expect('errors' in dualTransfer).toBe(true);
    if ('errors' in dualTransfer) {
      expect(dualTransfer.errors[0]?.message).toBe(
        '本方同时包含「精锐战车」的多种形态（近战模式与远程模式），暂不自动合并带入训练总价；请按实际训练总数在持续生产页核对。',
      );
    }

    // 营垒骑兵 1254 + 下马步兵 1252 共存同样阻断
    const krepostDual = {
      civ: 'Bulgarians',
      age: '3',
      techs: [],
      team: [],
      rows: [
        { uid: '1254', qty: '5' },
        { uid: '1252', qty: '5' },
      ],
    };
    const krepostView = resolveMixedSide(ctx, CORE, krepostDual, 'b');
    expect(krepostView.errors).toEqual([]);
    const krepostTransfer = mixedTrainingTransfer(prodCtx, krepostDual, 'b', krepostView);
    expect('errors' in krepostTransfer).toBe(true);
    if ('errors' in krepostTransfer) {
      expect(krepostTransfer.errors[0]?.message).toBe(
        '本方同时包含「保加利亚骑兵」的多种形态（下马步兵与骑乘形态），暂不自动合并带入训练总价；请按实际训练总数在持续生产页核对。',
      );
    }

    // 合成未分类 eco 属性直接命中本方子形态 ID 1740 时严格 fail-closed 拦截（验证 armyUnitIds 含原始子形态 uid）
    const origPaiks = DAT.techs.Paiks!;
    const patchedEco: DatEco[] = [...origPaiks.eco, { a: 999, op: 'add', v: 1, t: [1740] }];
    (DAT.techs as Record<string, typeof origPaiks>).Paiks = { ...origPaiks, eco: patchedEco };
    try {
      const blocked = mixedTrainingTransfer(prodCtx, singleSubInput, 'a', singleView);
      expect('errors' in blocked).toBe(true);
      if ('errors' in blocked) expect(blocked.errors.some((e) => e.message.includes('尚未核实的训练条件'))).toBe(true);
    } finally {
      (DAT.techs as Record<string, typeof origPaiks>).Paiks = origPaiks;
    }
  });
});
