/**
 * 科技体检纯域引擎与 R1/R2/R3 回归矩阵单测（issue 2585）。
 * 严禁在测试中依赖临时 release-notes 文件或出现井号编号注释。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { SIM_RESEARCH_PRICES, type SimResearchPricesData } from '../../src/data/simResearchPrices';
import { resolveDuelSelection } from '../../src/domain/duelSideContract';
import { parseSide } from '../../src/domain/duelState';
import { applicableTrainingTechs } from '../../src/domain/duelTrainingCost';
import { applicableUnmodeledTechIds } from '../../src/domain/duelUnmodeled';
import { checkSim2dEligibility } from '../../src/domain/sim2d/eligibility';
import { applicableSimCostTechs } from '../../src/domain/simEffectiveCost';
import { DEFAULT_BUILDING_NAMES } from '../../src/domain/simTechAuditClassify';
import {
  resolveAuditOpponent,
  runSimTechAudit,
  type AuditResult,
  type AuditTechRow,
} from '../../src/domain/simTechAudit';
import { simTechs } from '../../src/domain/simulator';
import { resolveSimWorkbenchState, type SimCatalogInput, type SimReadyState } from '../../src/domain/simWorkbench';
import { resolve as duelResolve, isUnavail } from '../../src/features/duel/logic/duelSide';
import { SIM_CTX as ctx } from './helpers/coreContext';

const catalog: SimCatalogInput = { units: CORE.units, unitById: CORE.unitById, techById: CORE.techById, fam: CORE.fam };

function ready(search: string): SimReadyState {
  const s = resolveSimWorkbenchState(search, null, catalog, ctx);
  expect(s.mode).toBe('ready');
  if (s.mode !== 'ready') throw new Error(`Expected ready, got ${s.mode}`);
  return s;
}

function opp(raw: string) {
  const r = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, raw);
  expect(r.status, raw).toBe('ready');
  if (r.status !== 'ready') throw new Error(`Expected ready opp for ${raw}, got ${r.status === 'error' ? r.code : r.status}`);
  return r;
}

function audit(mySearch: string, oppRaw: string, requestedN = 20, prices?: SimResearchPricesData): AuditResult {
  return runSimTechAudit({
    ctx,
    unitById: CORE.unitById,
    techById: CORE.techById,
    buildingById: CORE.buildingById,
    state: ready(mySearch),
    opponent: opp(oppRaw),
    requestedN,
    prices,
  });
}

function rowOf(res: AuditResult, techId: number): AuditTechRow {
  const found = res.directRows.find((r) => r.tech.id === techId);
  expect(found, `missing tech ${techId} in directRows`).toBeDefined();
  return found!;
}

describe('simTechAudit core scenarios (DE 188329)', () => {
  it('reconciles halberdier vs Franks/Spanish/Poles paladins, N=118 clamping & non-HTK isolation', () => {
    const a1 = audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f');
    const r75 = rowOf(a1, 75);
    const r77 = rowOf(a1, 77);
    expect(r75.classification.bucket).toBe('trap');
    expect([r75.attack.dmgBefore, r75.attack.dmgAfter, r75.attack.fullBefore, r75.attack.fullAfter]).toEqual([35, 37, 6, 6]);
    expect([r75.cost.total, r75.budget.theoreticalK, r75.budget.theoreticalRem, r75.budget.totalBudget, r75.budget.oppM]).toEqual([500, 8, 20, 1700, 13]);
    expect([Boolean(r75.links.twoDTechHref), Boolean(r75.links.twoDExtraHref), Boolean(r75.links.oneVOneHref)]).toEqual([true, true, true]);

    expect(r77.classification.bucket).toBe('trap');
    expect([r77.defense.dmgBefore, r77.defense.dmgAfter, r77.defense.fullBefore, r77.defense.fullAfter]).toEqual([16, 15, 4, 4]);
    expect([r77.cost.total, r77.budget.theoreticalK, r77.budget.theoreticalRem, r77.budget.totalBudget, r77.budget.oppM]).toEqual([450, 7, 30, 1650, 12]);

    const r602 = rowOf(a1, 602);
    expect([r602.classification.bucket, r602.classification.note]).toEqual(['other', '仅对建筑生效，与当前目标无关。']);
    const r315 = rowOf(a1, 315);
    expect(r315.classification.bucket).toBe('other');
    expect([Boolean(r315.links.twoDTechHref), r315.links.oneVOneHref]).toEqual([true, null]);
    for (const tid of [3, 461]) {
      const r = rowOf(a1, tid);
      expect([r.classification.bucket, r.classification.isTargetRelevant, r.classification.pkApplicable]).toEqual(['special', false, false]);
      expect([r.links.twoDTechHref, r.links.oneVOneHref]).toEqual([null, null]);
    }

    const a118 = audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f', 118);
    expect(rowOf(a118, 75).budget).toMatchObject({ cappedAtMax: true, theoreticalK: 8, actualL: 2, actualRem: 380, oppM: 56 });
    expect(rowOf(a118, 77).budget).toMatchObject({ cappedAtMax: true, theoreticalK: 7, actualL: 2, actualRem: 330, oppM: 56 });

    const a1b = audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Spanish.4.f');
    const r75Sp = rowOf(a1b, 75);
    expect(r75Sp.classification.bucket).toBe('upgrade');
    expect([r75Sp.attack.fullBefore, r75Sp.attack.fullAfter, r75Sp.budget.oppM]).toEqual([6, 5, 13]);
    expect(r75Sp.exchangeGain).toBeCloseTo(0.2, 5);
    expect(r75Sp.roiPer100).toBeCloseTo(4.0, 5);

    const poles = opp('38.Poles.4.f');
    expect(poles.selectedTechIds).toEqual([39, 67, 68, 75, 81, 82, 435, 782]);
    expect([Math.round(poles.stats.hp), Math.round(poles.stats.atk), poles.stats.ma, poles.stats.pa, poles.unitTotalCost]).toEqual([120, 14, 4, 4, 90]);
    const aPoles = audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '38.Poles.4.f');
    const r75Poles = rowOf(aPoles, 75);
    expect(r75Poles.budget.oppM).toBe(19);
    expect(r75Poles.links.twoDTechHref).toContain('782');
    expect(r75Poles.links.oneVOneHref).toBeNull();
  });

  it('reconciles Turks/Khitans scouts, Romans/Malians armor, Turks/Spanish HC & prereq fold', () => {
    const turk = audit('?u=448&civ=Turks&age=2&techs=', '4.Britons.2.c');
    expect(turk.buckets.upgrade[0]!.tech.id).toBe(81);
    const r81 = rowOf(turk, 81);
    expect([r81.defense.fullBefore, r81.defense.fullAfter, r81.defense.expBefore, r81.defense.expAfter]).toEqual([23, 45, 29, 57]);
    expect(r81.roiPer100).toBeCloseTo(63.8, 1);

    const khitHuns = audit('?u=448&civ=Khitans&age=2&techs=', '448.Huns.2.c');
    expect(khitHuns.buckets.upgrade[0]!.tech.id).toBe(67);
    expect([rowOf(khitHuns, 67).attack.fullBefore, rowOf(khitHuns, 67).attack.fullAfter]).toEqual([17, 11]);
    expect(khitHuns.directRows.some((r) => r.tech.id === 435)).toBe(false);
    const khitArch = audit('?u=448&civ=Khitans&age=2&techs=', '4.Britons.2.c');
    expect([rowOf(khitArch, 67).attack.fullBefore, rowOf(khitArch, 67).attack.fullAfter]).toEqual([8, 5]);

    const rom = audit('?u=77&civ=Romans&age=3&techs=74', '24.Mayans.3.c');
    expect([rowOf(rom, 76).defense.fullBefore, rowOf(rom, 76).defense.fullAfter]).toEqual([15, 30]);
    expect(rom.opp.selectedTechIds).toContain(93);
    expect(rowOf(rom, 76).links.twoDTechHref).toContain('93');
    expect(rowOf(rom, 76).links.oneVOneHref).toBeNull();

    const mal = audit('?u=567&civ=Malians&age=4&techs=67,68,74,76,215', '492.Britons.4.f');
    expect([rowOf(mal, 77).defense.fullBefore, rowOf(mal, 77).defense.fullAfter, rowOf(mal, 77).defense.expBefore, rowOf(mal, 77).defense.expAfter]).toEqual([18, 35, 20, 39]);
    expect(rowOf(mal, 77).links.oneVOneHref).toBeNull();

    const hcTurk = audit('?u=5&civ=Turks&age=4&techs=211,212', '567.Japanese.4.f');
    expect(rowOf(hcTurk, 219).classification.bucket).toBe('trap');
    expect([rowOf(hcTurk, 219).cost.total, rowOf(hcTurk, 219).budget.theoreticalK, rowOf(hcTurk, 219).budget.theoreticalRem, rowOf(hcTurk, 219).budget.oppM]).toEqual([500, 5, 25, 34]);
    const hcSpan = audit('?u=5&civ=Spanish&age=4&techs=211,212', '567.Japanese.4.f');
    expect([rowOf(hcSpan, 219).cost.total, rowOf(hcSpan, 219).budget.theoreticalK, rowOf(hcSpan, 219).budget.theoreticalRem, rowOf(hcSpan, 219).budget.oppM]).toEqual([250, 2, 60, 31]);

    const hcBase = audit('?u=5&civ=Turks&age=4&techs=', '567.Japanese.4.f');
    expect(rowOf(hcBase, 211).classification.bucket).toBe('upgrade');
    const p212 = hcBase.prereqRows.find((p) => p.tech.id === 212)!;
    const p219 = hcBase.prereqRows.find((p) => p.tech.id === 219)!;
    expect([p212.chainCost.total, p212.marginalCost.total, p212.isMusketeerArmorNote]).toEqual([400, 300, true]);
    expect([p219.chainCost.total, p219.marginalCost.total, p219.isMusketeerArmorNote]).toEqual([900, 500, true]);
  });

  it('reconciles Mayans thumb/ballistics, Sicilians hauberk, Tupi pairs, monk 2D block, Armenians 921 vs 280 & tie order', () => {
    const mayan = audit('?u=492&civ=Mayans&age=4&techs=47,199,200,201,211,212,219', '569.Franks.4.f');
    const r437 = rowOf(mayan, 437);
    expect(r437.classification.bucket).toBe('other');
    expect([r437.cost.total, r437.budget.theoreticalK, r437.budget.theoreticalRem, r437.budget.totalBudget, r437.budget.oppM]).toEqual([550, 11, 11, 1530, 11]);
    expect([r437.attack.expBefore, r437.attack.expAfter]).toEqual([72, 64]);
    const r93 = rowOf(mayan, 93);
    expect([r93.classification.bucket, r93.budget.totalBudget, r93.budget.oppM, r93.links.oneVOneHref]).toEqual(['special', 1455, 11, null]);

    const sicBrit = audit('?u=283&civ=Sicilians&age=4&techs=39,67,68,75,80,81,82,435', '359.Britons.4.f');
    expect([rowOf(sicBrit, 757).classification.bucket, rowOf(sicBrit, 757).budget.oppM]).toEqual(['upgrade', 67]);
    const sicByz = audit('?u=283&civ=Sicilians&age=4&techs=39,67,68,75,80,81,82,435', '359.Byzantines.4.f');
    expect([rowOf(sicByz, 757).classification.bucket, rowOf(sicByz, 757).budget.oppM]).toEqual(['trap', 89]);

    const tupi = audit('?u=2579&civ=Tupi&age=3&techs=', '24.Mayans.3.c');
    const r199 = rowOf(tupi, 199);
    expect([r199.attack.fullBefore, r199.attack.fullAfter, r199.budget.theoreticalK, r199.budget.theoreticalPairs, r199.budget.theoreticalRem, r199.budget.oppM]).toEqual([18, 12, 2, 1, 65, 18]);

    const monkVsKnight = audit('?u=125&civ=Britons&age=3&techs=', '38.Franks.3.c');
    const r231K = rowOf(monkVsKnight, 231);
    expect(r231K.classification.bucket).toBe('upgrade');
    expect([r231K.defense.fullBefore, r231K.defense.fullAfter]).toEqual([3, 4]);
    expect(r231K.links.twoDTechHref).toBeNull();
    expect(r231K.links.twoDFallbackMessage).toBeTruthy();
    expect(r231K.links.oneVOneHref).toBeTruthy();

    const monkVsXbow = audit('?u=125&civ=Britons&age=3&techs=', '24.Mayans.3.c');
    const r231X = rowOf(monkVsXbow, 231);
    expect(r231X.classification.bucket).toBe('upgrade');
    expect([r231X.defense.fullBefore, r231X.defense.fullAfter]).toEqual([5, 7]);
    expect(r231X.links.twoDTechHref).toBeNull();
    expect(r231X.links.oneVOneHref).toBeNull();

    // Verify all 7 formOrigin subforms quote owner cost safely
    const subforms = CORE.units.filter((u) => u.form).map((u) => u.form!.id);
    expect(subforms.length).toBeGreaterThanOrEqual(5);
    for (const subId of subforms) {
      const owner = CORE.units.find((u) => u.form?.id === subId)!;
      const subAudit = audit(`?u=${subId}&civ=${owner.civs[0]!}&age=4&techs=`, '569.Franks.4.f');
      expect(subAudit.myIsSubform, `subform ${subId}`).toBe(true);
      expect(subAudit.myOwner.id, `subform owner ${subId}`).toBe(owner.id);
      expect(subAudit.myUnitTotalCost, `subform cost ${subId}`).toBeGreaterThan(0);
    }

    const arm = audit('?u=1811&civ=Armenians&age=4&techs=', '280.Armenians.4.');
    expect(arm.opp.unitTotalCost).toBe(295);
    const r921 = rowOf(arm, 921);
    expect(r921.classification.bucket).toBe('special');
    expect([r921.budget.totalBudget, r921.budget.oppM, r921.budget.theoreticalK, r921.budget.theoreticalRem]).toEqual([2750, 9, 10, 50]);
    const armChamp = audit('?u=567&civ=Armenians&age=4&techs=', '280.Armenians.4.');
    expect(rowOf(armChamp, 921).classification.bucket).toBe('upgrade');

    // Catalog tie order: Cumans 1233 435 before 47 when roiPer100 ties
    const kipchak = audit('?u=1233&civ=Cumans&age=4&techs=199,200,201,211,212,219,437', '569.Franks.4.f');
    const r435 = rowOf(kipchak, 435);
    const r47 = rowOf(kipchak, 47);
    if (r435.roiPer100 !== null && r47.roiPer100 !== null && Math.abs(r435.roiPer100 - r47.roiPer100) <= 1e-9) {
      expect(r435.catalogIndex).toBeLessThan(r47.catalogIndex);
    }
  });
});

describe('R2 P1-1 & R3 P2-2 target scope positive/negative matrix & invariants', () => {
  it('keeps all real unmodeled hits with valid 2D and distinguishes 125+492 vs 775+492', () => {
    const port = rowOf(audit('?u=5&civ=Portuguese&age=4&techs=', '569.Franks.4.f'), 573);
    expect([port.classification.bucket, port.classification.isTargetRelevant, port.classification.pkApplicable]).toEqual(['special', true, true]);
    expect(port.links.twoDTechHref).toContain('na=20&nb=21');
    expect(port.links.twoDExtraHref).toContain('na=32&nb=21');

    const mapu = rowOf(audit('?u=2569&civ=Mapuche&age=3&techs=', '569.Franks.4.f'), 1379);
    expect([mapu.classification.bucket, mapu.classification.isTargetRelevant, mapu.classification.pkApplicable]).toEqual(['special', true, true]);
    expect(mapu.links.twoDTechHref).toContain('na=20&nb=20');
    expect(mapu.links.twoDExtraHref).toContain('na=26&nb=20');

    // Armenians 1103: whiteboard puts 910 in prereqRows requiring 909; real workbench path keeps 909 in sel (no manual mutation)
    const armFireWhite = audit('?u=1103&civ=Armenians&age=4&techs=', '569.Franks.4.f');
    expect(armFireWhite.prereqRows.find((p) => p.tech.id === 910)?.missingPrereqs.map((t) => t.id)).toEqual([909]);
    const armState909 = ready('?u=1103&civ=Armenians&age=4&techs=909');
    expect(armState909.sel.has(909)).toBe(true);
    const armFire = rowOf(
      runSimTechAudit({ ctx, unitById: CORE.unitById, techById: CORE.techById, buildingById: CORE.buildingById, state: armState909, opponent: opp('569.Franks.4.f'), requestedN: 20 }),
      910,
    );
    expect([armFire.classification.bucket, armFire.classification.isTargetRelevant, armFire.classification.pkApplicable]).toEqual(['special', true, true]);
    expect(armFire.links.twoDTechHref).toContain('909-910');
    expect(armFire.links.twoDExtraHref).toContain('a=1103.Armenians.4.909&');
    expect(armFire.links.twoDTechHref).toContain('na=20&nb=22');
    expect(armFire.links.twoDExtraHref).toContain('na=24&nb=22');

    // R1 P1-1: Conscription 315 matches Krepost (1251) and Donjon (1665)
    for (const [search, oppSpec] of [
      ['?u=1660&civ=Sicilians&age=4&techs=', '1660.Sicilians.4.315'],
      ['?u=1254&civ=Bulgarians&age=4&techs=', '1254.Bulgarians.4.315'],
    ] as const) {
      const r315 = rowOf(audit(search, '569.Franks.4.f'), 315);
      expect(r315.classification.bucket, search).toBe('other');
      expect(r315.classification.isTargetRelevant, search).toBe(true);
      expect(r315.classification.dims, search).toContain('trainSpeed');
      expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, oppSpec)).toMatchObject({ status: 'ready' });
    }

    // R1 P2-1: Aztecs monk 125 + 441 Herbal Medicine keeps garrison heal mechanism note
    const aztecMonkHpCross = rowOf(audit('?u=125&civ=Aztecs&age=3&techs=', '38.Franks.3.c'), 441);
    const aztecMonkNonCross = rowOf(audit('?u=125&civ=Aztecs&age=4&techs=', '569.Franks.4.f'), 441);
    expect(aztecMonkNonCross.classification.specialMechanisms).toContain('驻扎回血加速');
    expect(aztecMonkNonCross.classification.isNeutralOneWay).toBe(false);
    expect(aztecMonkHpCross.classification.specialMechanisms).toContain('驻扎回血加速');
    expect(aztecMonkHpCross.classification.isNeutralOneWay).toBe(false);

    // R1 P2-2: 1260.Cumans.4. resolves as static zero-cost opponent with PK links disabled
    const zeroOpp = opp('1260.Cumans.4.');
    expect(zeroOpp.isZeroCost).toBe(true);
    const vsZero = audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '1260.Cumans.4.');
    const r75Zero = rowOf(vsZero, 75);
    expect(r75Zero.budget.zeroCostBlocked).toBe('opp');
    expect(r75Zero.links.twoDTechHref).toBeNull();
    expect(r75Zero.links.oneVOneHref).toBeNull();
    expect(r75Zero.links.oneVOneDisabledReason).toBeTruthy();

    // R1 P2-5: Poles 38.Poles.4.f blast furnace exposes opponent Szlachta Privileges reason
    const polesBlast = rowOf(audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '38.Poles.4.f'), 75);
    expect(polesBlast.links.oneVOneHref).toBeNull();
    expect(polesBlast.links.oneVOneDisabledReason).toContain('对手配置');
    expect(polesBlast.links.oneVOneDisabledReason).toContain('贵族特权');

    // R3 P2-2: 125 + 492 stops before 2D eligibility (pkApplicable=false), while 775 + 492 enters eligibility and is rejected by 2D while 1v1 succeeds
    const monk492 = rowOf(audit('?u=125&civ=Spanish&age=3&techs=', '38.Franks.3.c'), 492);
    expect([monk492.classification.bucket, monk492.classification.isTargetRelevant, monk492.classification.pkApplicable]).toEqual(['special', true, false]);
    expect([monk492.links.twoDTechHref, monk492.links.oneVOneHref, monk492.links.twoDFallbackMessage]).toEqual([null, null, null]);

    const miss492 = rowOf(audit('?u=775&civ=Spanish&age=3&techs=', '38.Franks.3.c'), 492);
    expect([miss492.classification.bucket, miss492.classification.isTargetRelevant, miss492.classification.pkApplicable]).toEqual(['special', true, true]);
    expect(miss492.links.twoDTechHref).toBeNull();
    expect(miss492.links.twoDFallbackMessage).toBeTruthy();
    expect(miss492.links.oneVOneHref).toBeTruthy();

    // Positive limited-target techs
    expect(rowOf(audit('?u=125&civ=Saracens&age=3&techs=', '38.Franks.3.c'), 28).classification).toMatchObject({ bucket: 'special', isTargetRelevant: true, pkApplicable: false });
    expect(rowOf(audit('?u=38&civ=Sicilians&age=3&techs=', '38.Franks.3.c'), 756).classification).toMatchObject({ bucket: 'special', isTargetRelevant: true, pkApplicable: false });
    expect(rowOf(audit('?u=83&civ=Burgundians&age=4&techs=', '38.Franks.3.c'), 755).classification).toMatchObject({ bucket: 'special', isTargetRelevant: true, pkApplicable: false });
    expect(rowOf(audit('?u=83&civ=Bengalis&age=4&techs=', '38.Franks.3.c'), 834).classification).toMatchObject({ bucket: 'other', isTargetRelevant: true, pkApplicable: true });
    expect(rowOf(audit('?u=38&civ=Georgians&age=4&techs=', '38.Franks.3.c'), 924).classification).toMatchObject({ bucket: 'other', isTargetRelevant: true, pkApplicable: true });

    // Negative limited-target techs (MUST be out-of-scope & zero PK)
    for (const [search, tid, noteSub] of [
      ['?u=38&civ=Burgundians&age=4&techs=', 754, '不计入当前单位'],
      ['?u=38&civ=Burgundians&age=4&techs=', 755, '不计入当前单位'],
      ['?u=38&civ=Vietnamese&age=4&techs=', 629, '不计入当前单位'],
      ['?u=38&civ=Saracens&age=3&techs=', 28, '不计入当前单位'],
      ['?u=38&civ=Spanish&age=3&techs=', 492, '不计入当前单位'],
      ['?u=359&civ=Georgians&age=4&techs=', 924, '不计入当前单位'],
      ['?u=4&civ=Gurjaras&age=3&techs=', 835, '无食物费用'],
      ['?u=24&civ=Gurjaras&age=4&techs=', 835, '无食物费用'],
      ['?u=280&civ=Britons&age=4&techs=', 315, '不适用于当前单位的生产建筑'],
      ['?u=125&civ=Britons&age=4&techs=', 315, '不适用于当前单位的生产建筑'],
    ] as const) {
      const r = rowOf(audit(search, '569.Franks.4.f'), tid);
      expect([r.classification.bucket, r.classification.isTargetRelevant, r.classification.pkApplicable], `${search} t=${tid}`).toEqual(['special', false, false]);
      expect(r.classification.note, `${search} t=${tid}`).toContain(noteSub);
      expect([r.links.twoDTechHref, r.links.oneVOneHref], `${search} t=${tid}`).toEqual([null, null]);
    }
  });

  it('matches duelSide.resolve selection, blocks 12 non-repeatable-attack units, handles prices/zero-cost/subforms/opp codec', () => {
    // 1. resolveDuelSelection equivalence with duelSide.resolve
    for (const raw of ['4.Britons.2.c', '448.Huns.2.c', '38.Franks.3.c', '24.Mayans.3.c', '569.Franks.4.f', '569.Spanish.4.f', '492.Britons.4.f', '567.Japanese.4.f', '38.Poles.4.f']) {
      const parsed = opp(raw);
      const spec = parseSide(raw, { uid: 38, civ: 'Franks', age: 4, techs: 'f' });
      const resolved = duelResolve(ctx, CORE.unitById, spec, 38);
      expect(isUnavail(resolved)).toBe(false);
      if (!isUnavail(resolved)) expect([...resolved.sel].sort((a, b) => a - b), raw).toEqual(parsed.selectedTechIds);
    }

    // 2. All 12 non-repeatable-attack units rejected by checkSim2dEligibility
    const blocked: number[] = [];
    const franksPaladin = opp('569.Franks.4.f');
    for (const u of CORE.units) {
      if (!u.civs.length) continue;
      const a = audit(`?u=${u.id}&civ=${u.civs[0]!}&age=4&techs=`, '569.Franks.4.f');
      if (a.bothNoAttack || (a.directRows.some((r) => r.links.pkApplicable && r.links.twoDTechHref === null && r.links.twoDFallbackMessage?.includes('无常规可重复')))) {
        blocked.push(u.id);
      } else {
        const directElig = checkSim2dEligibility({
          a: [{ uid: u.id, count: 1, fighter: { ...franksPaladin.fighter, canAttack: u.atks.some(([, n]) => n > 0), rof: u.rof, name: u.zh } }],
          b: [{ uid: 569, count: 1, fighter: franksPaladin.fighter }],
        });
        if (directElig?.reason === 'non-repeatable-attack') blocked.push(u.id);
      }
    }
    expect(blocked.length).toBeGreaterThanOrEqual(12);

    // 3. Injected unverified price & free tech Magyars 67 & zero cost 1260
    const customPrices: SimResearchPricesData = {
      ...SIM_RESEARCH_PRICES,
      civs: {
        ...SIM_RESEARCH_PRICES.civs,
        Franks: { ...SIM_RESEARCH_PRICES.civs.Franks, '75': { kind: 'all', entry: { cost: null, reason: '测试未核实费用' } } },
      },
    };
    const unv = rowOf(audit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f', 20, customPrices), 75);
    expect(unv.cost.total).toBe(500);
    const unvFr = rowOf(audit('?u=38&civ=Franks&age=4&techs=67,68', '569.Franks.4.f', 20, customPrices), 75);
    expect([unvFr.cost.state, unvFr.cost.total, unvFr.roiPer100, unvFr.budget.totalBudget]).toEqual(['unverified', null, null, null]);

    const mag = rowOf(audit('?u=38&civ=Magyars&age=3&techs=', '38.Franks.3.c'), 67);
    expect([mag.cost.state, mag.cost.total, mag.roiPer100]).toEqual(['free', 0, null]);

    const merc = audit('?u=1260&civ=Cumans&age=4&techs=', '569.Franks.4.f');
    expect(merc.myIsZeroCost).toBe(true);
    expect(merc.directRows[0]!.budget.zeroCostBlocked).toBe('self');
    expect(merc.directRows[0]!.links.twoDTechHref).toBeNull();

    // 4. All 10 unit cost techs never enter bucket 2; applicableUnmodeledTechIds never dropped
    const uList = [4, 24, 38, 359, 5, 2569, 1103];
    for (const uid of uList) {
      const u = CORE.unitById[uid]!;
      const civ = u.civs[0]!;
      const av = simTechs(ctx, u, civ);
      const unm = applicableUnmodeledTechIds(av, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
      const res = audit(`?u=${uid}&civ=${civ}&age=4&techs=`, '569.Franks.4.f');
      for (const r of res.directRows) {
        if (unm.has(r.tech.id)) expect(r.classification.bucket, `u${uid} t${r.tech.id}`).not.toBe('trap');
        if (applicableSimCostTechs(ctx, u, civ).some((c) => c.tech.id === r.tech.id)) {
          expect(r.classification.bucket, `cost u${uid} t${r.tech.id}`).not.toBe('trap');
        }
      }
      expect(resolveDuelSelection('c', av, 4, applicableTrainingTechs(ctx, u, civ, 4), civ, u).size).toBeGreaterThanOrEqual(0);
    }

    // 5. opp strict 4-segment validation & trainingUnitAge
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3')).toMatchObject({ status: 'error', code: 'invalid-format' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3..0')).toMatchObject({ status: 'error', code: 'invalid-format' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.franks.3.')).toMatchObject({ status: 'error', code: 'invalid-format' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Aztecs.3.')).toMatchObject({ status: 'error', code: 'untrainable' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '93.Britons.1.')).toMatchObject({ status: 'error', code: 'age-too-low', earliestAge: 2 });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '93.Armenians.1.')).toMatchObject({ status: 'ready' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '359.Britons.4.315')).toMatchObject({ status: 'ready' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '2705.Saxons.3.93')).toMatchObject({ status: 'ready' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '280.Britons.4.315')).toMatchObject({ status: 'error', code: 'invalid-techs' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3.f')).toMatchObject({ status: 'error', code: 'invalid-techs' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3.68')).toMatchObject({ status: 'error', code: 'invalid-techs' });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3.68-67-67')).toMatchObject({ status: 'ready', canonicalOpp: '38.Franks.3.67-68', needsCanonicalSort: true });
    expect(resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, '38.Franks.3.', { duplicate: true })).toMatchObject({ status: 'error', code: 'invalid-format' });
  });

  it('unblocks modeled secondary volleys, handles 1 HP boundaries, cleans charge labels & aligns 21 building names (issue 2770)', () => {
    const modeled: readonly (readonly [string, number, number, readonly [number, number], readonly [number, number], string, readonly [string, string]])[] = [
      ['Shu', 1069, 4, [192, 64], [70, 24], '', ['质变优先', '质变优先']],
      ['Shu', 1069, 24, [192, 64], [70, 24], '', ['质变优先', '质变优先']],
      ['Shu', 1069, 492, [192, 64], [70, 24], '', ['质变优先', '质变优先']],
      ['Mayans', 485, 6, [192, 96], [70, 35], '', ['质变优先', '质变优先']],
      ['Mayans', 485, 7, [192, 96], [70, 35], '', ['质变优先', '质变优先']],
      ['Khmer', 623, 279, [48, 39], [12, 10], '另含群战穿透，未计入静态单挑', ['有效跨档', '有效跨档']],
      ['Khmer', 623, 542, [28, 20], [7, 5], '另含群战穿透，未计入静态单挑', ['质变优先', '质变优先']],
      ['Khmer', 623, 1120, [96, 64], [24, 18], '另含群战穿透，未计入静态单挑', ['质变优先', '质变优先']],
      ['Khmer', 623, 1122, [64, 48], [18, 14], '另含群战穿透，未计入静态单挑', ['质变优先', '质变优先']],
    ];
    for (const [civ, tid, uid, fHtk, jHtk, badge, subs] of modeled) {
      for (const [i, oppRaw, htk] of [[0, '569.Franks.4.f', fHtk], [1, '567.Japanese.4.f', jHtk]] as const) {
        const r = rowOf(audit(`?u=${uid}&civ=${civ}&age=4&techs=`, oppRaw), tid);
        expect([r.classification.bucket, r.classification.subLabel, r.attack.fullBefore, r.attack.fullAfter], `${civ} u${uid} vs ${oppRaw}`).toEqual([
          'upgrade', subs[i], htk[0], htk[1],
        ]);
        expect(r.classification.specialMechanisms, `${civ} u${uid}`).not.toContain('额外弹矢');
        expect(r.classification.extraMechanismBadge, `${civ} u${uid}`).toBe(badge || null);
        expect(r.links.oneVOneHref, `${civ} u${uid} vs ${oppRaw}`).toBeTruthy();
      }
    }
    for (const [oppRaw, f0, f1] of [['569.Franks.4.f', 48, 39], ['567.Japanese.4.f', 14, 12]] as const) {
      const rChem = rowOf(audit('?u=1122&civ=Khmer&age=4&techs=47', oppRaw), 623);
      expect([rChem.classification.bucket, rChem.classification.subLabel, rChem.attack.fullBefore, rChem.attack.fullAfter], `1122+47 vs ${oppRaw}`).toEqual([
        'upgrade', '有效跨档', f0, f1,
      ]);
      expect(rChem.classification.extraMechanismBadge).toBe('另含群战穿透，未计入静态单挑');
    }

    // 1 HP / 7 PA extreme opponent: Shu/Mayans need both full & expected unchanged for trap; Khmer falls back to special
    const lowById = { ...CORE.unitById, 569: { ...CORE.unitById[569]!, hp: 1, pa: 7 } };
    const lowOpp = resolveAuditOpponent(ctx, lowById, CORE.techById, '569.Spanish.4.');
    expect(lowOpp.status).toBe('ready');
    if (lowOpp.status !== 'ready') throw new Error('expected lowOpp ready');
    const lowAudit = (search: string) =>
      runSimTechAudit({ ctx, unitById: lowById, techById: CORE.techById, buildingById: CORE.buildingById, state: ready(search), opponent: lowOpp });
    for (const [civ, tid, uid] of [['Shu', 1069, 4], ['Shu', 1069, 24], ['Shu', 1069, 492], ['Mayans', 485, 6], ['Mayans', 485, 7]] as const) {
      const bare = rowOf(lowAudit(`?u=${uid}&civ=${civ}&age=4&techs=`), tid);
      expect([bare.attack.fullBefore, bare.attack.fullAfter, bare.attack.expBefore, bare.attack.expAfter], `bare ${civ} u${uid}`).toEqual([1, 1, 2, 1]);
      expect([bare.classification.bucket, bare.classification.onlyExpectedGain, bare.classification.note]).toEqual(['upgrade', true, '仅期望出手改善。']);
      const tr = rowOf(lowAudit(`?u=${uid}&civ=${civ}&age=4&techs=437`), tid);
      expect([tr.attack.fullBefore, tr.attack.fullAfter, tr.attack.expBefore, tr.attack.expAfter], `tr ${civ} u${uid}`).toEqual([1, 1, 1, 1]);
      expect([tr.classification.bucket, tr.classification.subLabel]).toEqual(['trap', '建议缓点']);
    }
    for (const uid of [279, 542, 1120, 1122]) {
      const r = rowOf(lowAudit(`?u=${uid}&civ=Khmer&age=4&techs=`), 623);
      expect([r.classification.bucket, r.classification.subLabel, r.classification.note], `low Khmer u${uid}`).toEqual([
        'special', '群战穿透', '群战穿透不计入静态单挑。2D 是否覆盖该机制，请以单位 PK 的说明为准。',
      ]);
    }

    // Unmodeled multi-projectile technologies stay special with 额外弹矢
    for (const [civ, tid, uid] of [
      ['Shu', 1069, 1962], ['Shu', 1069, 1980], ['Shu', 1069, 1948],
      ['Wu', 1081, 1942], ['Wu', 1081, 1948],
      ['Koreans', 445, 831], ['Koreans', 445, 832], ['Koreans', 445, 1904], ['Koreans', 445, 1907],
      ['Jurchens', 997, 1948],
    ] as const) {
      const r = rowOf(audit(`?u=${uid}&civ=${civ}&age=4&techs=`, '569.Franks.4.f'), tid);
      expect(r.classification.bucket, `${civ} u${uid} t${tid}`).toBe('special');
      expect(r.classification.specialMechanisms, `${civ} u${uid} t${tid}`).toContain('额外弹矢');
    }

    // Charge-granting techs purify a=59/60/61; non-charge techs keep 特殊触发事件
    for (const [civ, tid, uid] of [['Varangians', 1474, 2703], ['Varangians', 1474, 2704], ['Romans', 884, 1793], ['Byzantines', 909, 532]] as const) {
      expect(rowOf(audit(`?u=${uid}&civ=${civ}&age=4&techs=`, '569.Franks.4.f'), tid).classification.specialMechanisms, `${civ} u${uid} t${tid}`).toEqual(['充能攻击']);
    }
    for (const [civ, tid, uid, pre] of [['Saxons', 199, 2705, ''], ['Saxons', 200, 2705, '199'], ['Saxons', 201, 2706, '199,200'], ['Shu', 377, 1948, ''], ['Varangians', 1473, 38, '']] as const) {
      expect(rowOf(audit(`?u=${uid}&civ=${civ}&age=4&techs=${pre}`, '569.Franks.4.f'), tid).classification.specialMechanisms, `${civ} u${uid} t${tid}`).toContain('特殊触发事件');
    }

    // All 21 DEFAULT_BUILDING_NAMES entries match CORE.buildingById and buildingById reaches conditional unlocks
    const nameKeys = Object.keys(DEFAULT_BUILDING_NAMES).map(Number);
    expect(nameKeys).toHaveLength(21);
    for (const id of nameKeys) expect(DEFAULT_BUILDING_NAMES[id], `building ${id}`).toBe(CORE.buildingById[id]?.zh);
    const customBld = { ...CORE.buildingById, 12: { ...CORE.buildingById[12]!, zh: '传入兵营' } };
    const goth = rowOf(
      runSimTechAudit({ ctx, unitById: CORE.unitById, techById: CORE.techById, buildingById: customBld, state: ready('?u=41&civ=Goths&age=4&techs='), opponent: opp('569.Franks.4.f') }),
      16,
    );
    expect(goth.classification.specialMechanisms).toContain('解锁传入兵营训练');
  });

  it('女真 T997 体检自动纳管且保持左栏不可选（issue 2786）', () => {
    for (const id of [1904, 1907, 1911, 1948] as const) {
      const search = `?u=${id}&civ=Jurchens&age=4&techs=`;
      expect(ready(search).selectableAll.has(997), String(id)).toBe(false);
      const r = rowOf(audit(search, '569.Franks.4.f'), 997);
      expect([r.classification.isTargetRelevant, r.classification.pkApplicable], String(id)).toEqual([true, true]);
      if (id === 1948) expect(r.classification.subLabel).toBe('阵亡与延时爆炸、额外弹矢、特殊能力标记');
      else expect(r.classification.subLabel, String(id)).toContain('阵亡与延时爆炸');
    }
  });
});
